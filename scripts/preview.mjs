// Local demo only. No worker, local Bot discovery, real files or credentials.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

function demo() {
  document.documentElement.className = location.search === '?dark' ? 'dark' : ''
  const bots = ['文稿编辑', '开发助手', '音乐笔记', '运动计划'].map((name, i) =>
    ({ id: 'demo' + i, name, chatCount: 1, hasHome: true, paused: false }))
  const homes = bots.map(({ name }, i) =>
    ({ bot: name, states: [i === 1 ? 'working' : 'done'], working: i === 1 ? ['demo-chat'] : [] }))
  const makeSpace = (id, name, branch, title, state) => ({
    id, name, branch, bot: '', uncertain: false,
    route: { host: 'local', space: id, selector: 'id:' + id },
    tasks: [{ title, agent: 'Codex', state, kind: 'chat', session: 'demo-' + id }]
  })
  const projects = [
    { id: 'atlas', name: '纸上花园', spaces: [
      makeSpace('calendar', '花期日历', 'feature/calendar', '核对春季花期数据', 'working'),
      makeSpace('layout', '图鉴排版', 'feature/guide', '调整图鉴卡片的行距', 'done')
    ] },
    { id: 'samples', name: '练习册', spaces: [
      makeSpace('draft', '练习题', 'main', '整理第五章练习', 'done')
    ] },
    { id: 'notes', name: '示例手册', spaces: [] }
  ]
  const time = new Date().setHours(10, 25, 0, 0)
  const items = [
    ['demo0', 'needs_you', '确定本期专栏封面', '封面用植物线稿，还是手绘水彩？'],
    ['demo1', 'in_progress', '完善图鉴中的季节筛选', '已补充月份标签，正在核对跨季植物。'],
    ['demo2', 'planned', '整理周末合奏曲目', ''],
    ['demo0', 'done', '完成三月专栏初稿', '文字校对完成。'],
    ['demo3', 'canceled', '安排周末室外练习', '']
  ].map(([bot, status, title, preview], i) => ({
    bot, number: 101 + i, version: 1, status, title, preview, updated: time - i * 240000,
    chatId: 'demo-chat', homeChat: true, workerCount: 0, active: 0
  }))
  const ok = data => ({ ok: true, data })
  window.orca = {
    host: { has: () => true },
    on: () => ({ dispose() {} }),
    settings: { onDidChange: () => ({ dispose() {} }) },
    plugin: { async request(name, q) {
      switch (name) {
        case 'directory': return ok({ bots, selected: '', source: '演示', unreachable: 0 })
        case 'inventory': return ok({ projects, homes, warnings: [], incomplete: false, pulse: 'demo' })
        case 'avatar': return ok('')
        case 'pulse': return ok('demo')
        case 'list': return ok({ items: items.filter(i => i.bot === q.bot), next: '', counts: {} })
        case 'detail': {
          const item = items.find(i => i.number === q.number && i.bot === q.bot)
          return ok({ ...item, description: '', doneMeans: '确认并记录最终方案。', closeNote: '',
            wait: '', context: '', decisions: [], workers: [], events: [], chat: true, writable: false })
        }
        case 'activity': return ok({ parts: [{ kind: '评论', text: '已记录示例进度。', at: time }], total: 1, next: 0 })
        case 'history': return ok({ match: 0, evidence: '模拟对话', turns: [[
          { role: 'user', text: '请整理当前进度。' }, { role: 'final', text: '已整理演示内容。' }
        ]], files: [], reports: [], limited: false, shortened: false })
        case 'projectHistory': return ok({ digest: 'sample', unchanged: !!q.digest, earlier: 0, limited: false,
          messages: [{ role: 'user', text: '核对一下示例数据。' }, { role: 'reply', text: '已检查月份标签。' }] })
        default: return { ok: false, message: '演示模式不连接宿主。' }
      }
    } }
  }
}

const modules = new Map()
for (const name of ['panel', 'picker', 'board', 'view', 'model', 'styles', 'lifecycle', 'reader', 'diagnostics']) {
  const file = new URL('../src/' + name + '.ts', import.meta.url)
  modules.set('/' + name, ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText)
}
const server = createServer((req, res) => {
  const path = req.url.split('?')[0]
  if (req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(403).end()
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  if (path === '/') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res.end('<!doctype html><meta charset="utf-8"><title>看板演示 · 模拟数据</title><body><script>(' +
      demo + ')()</script><script type="module" src="/panel"></script>')
  }
  if (!modules.has(path)) return res.writeHead(404).end()
  res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
  res.end(modules.get(path))
})
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'))
