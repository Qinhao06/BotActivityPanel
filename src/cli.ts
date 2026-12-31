import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import type { Result } from './protocol'

export class Issue extends Error {
  constructor(message:string,readonly code?:string) { super(message) }
}
export function requireValue(value: unknown, message = 'Orca 返回的数据格式不匹配，请检查版本。'): asserts value {
  if (!value) throw new Issue(message)
}
export async function safe<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    return { ok: false, message: e instanceof Issue ? e.message : '请求失败，请检查 Orca 运行状态和插件权限。' }
  }
}

export function failure(code: string, message: string): Issue {
  if (code==='archive_unavailable') return new Issue('执行对话归档已不可用。',code)
  if (/denied|forbidden|permission|not_permitted|unauth|fenced/.test(code) ||
      /run this from|from (?:a |the )?bot.{0,4} chat|not allowed|no access|only its own|not authorized/i.test(message)) {
    return new Issue('无权限或缺少 Bot 会话身份，请在所属 Bot 的会话中处理。')
  }
  if (/conflict|version/.test(code) || /version|changed since/i.test(message))
    return new Issue('事项版本已变化，请刷新后重新确认。')
  if (code === 'ENOENT') return new Issue('未找到 Orca CLI，请检查 Orca 安装和 ORCA_CLI_COMMAND。')
  if (code === 'timeout') return new Issue('请求超时，请刷新核实结果。')
  if (/not_found|unknown_bot/.test(code)) return new Issue('未找到目标，可能已移除，请刷新。')
  if (/runtime_/.test(code)) return new Issue('无法连接本机 Orca，请检查运行状态。')
  const tag = /^[a-z_]{1,48}$/.test(code) ? '（' + code + '）' : ''
  return new Issue('Orca 命令未成功' + tag + '，请刷新核实或进入所属会话处理。')
}

function executable() {
  const configured = process.env.ORCA_CLI_COMMAND
  if (configured && isAbsolute(configured)) return configured
  const mac = '/Applications/Orca.app/Contents/Resources/bin/orca'
  if (process.platform === 'darwin' && existsSync(mac)) return mac
  return process.platform === 'linux' ? 'orca-ide' : process.platform === 'win32' ? 'orca.exe' : 'orca'
}

export type Row = Record<string, any>
export type ReadCli = (...args: string[]) => Promise<Row>
// These fields can accompany project status in the CLI. Discard them at the JSON boundary.
const excerpts = new Set(['prompt','lastAsked','lastSaid','lastAssistantMessage','toolInput','preview','activity','children','subagentObservation'])
function metadata(key:string, value:unknown) { if(key==='botLatestRequest') {
    const r=value as Row
    return r?.from==='person' && typeof r.text==='string' && !r.hidden && !r.private && !r.internal ? {from:'person',text:r.text.slice(0,220)}:undefined
  }
  return excerpts.has(key) ? undefined : value }

export function client(signal: AbortSignal): ReadCli {
  return (...args) => new Promise((resolve, reject) => {
    execFile(executable(), [...args, '--environment', 'local', '--json'],
      { encoding: 'utf8', signal, timeout: 8000, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        // Do not pass raw CLI output, stack traces or subprocess errors to the UI or logs.
        let value
        try {
          value = JSON.parse(stdout, args[0]==='agent' || args[0]==='worktree' || args[1]==='chats' ? metadata :
            args[1]==='worker-show' && args.includes('--full') ? (key,v)=>
              key==='startOptions'&&v?.agent==='codex'?{agent:'codex'}:
              ['startOptions','effects','archive','lastError','terminal','lastFailure','residualResources'].includes(key)?undefined:v : undefined)
        } catch { /* handled below */ }
        if (err || value?.ok !== true || !value.result) {
          const code = err?.killed ? 'timeout' : value?.error?.code || err?.code || 'invalid_response'
          reject(failure(String(code), String(value?.error?.message ?? '')))
          return
        }
        resolve(value.result)
      })
  })
}
