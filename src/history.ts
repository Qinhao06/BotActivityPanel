import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { requireValue, safe, type ReadCli, type Row } from './cli'
import { publicEvents } from './local'
import type { ChatMessage, History, HistoryTarget } from './protocol'

type Source = {item:Row; events:Row[]}
const root = join(homedir(),'Library','Application Support','orca','agent-session-attachments')
const filename = (p:string)=>basename(p).normalize('NFC')
const marker = /@"([^"\r\n]+)"|:codex-file-citation\{path="([^"\r\n]+)"[^}\r\n]*\}/g
export function plain(text:string) {
  return text.replace(marker,(_,a,b)=>'〔文件 · '+filename(a||b)+'〕')
}
function attachments({item,events}:Source) {
  const paths = new Set<string>()
  for (const value of [item.closeNote?.text,item.description,...events.map(e=>e.data?.text)]) {
    if (typeof value!=='string') continue
    for (const m of value.matchAll(marker)) paths.add(m[1]||m[2])
  }
  for (const e of events) for (const image of Array.isArray(e.data?.images)?e.data.images:[]) {
    if (typeof image?.path==='string') paths.add(image.path)
  }
  for (const link of item.links??[]) {
    if (link.kind==='file' && typeof link.ref==='string') paths.add(link.ref)
  }
  return [...paths].filter(p=>p.length<=4096 && filename(p)).map(path=>({
    path,name:filename(path),key:createHash('sha256').update(path).digest('hex')
  }))
}
// Only an attachment explicitly referenced on this item, never a chat-supplied path.
// Reject aliases, additional directory levels, symlinks and non-PDF content.
export async function verifiedPdf(path:string,base=root,image=false) {
  if (resolve(path)!==path || dirname(dirname(path))!==base ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(basename(dirname(path))) ||
      !(image ? /\.(png|jpe?g)$/i : /\.pdf$/i).test(path) || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(path)) return false
  try {
    if (await realpath(path)!==path) return false
    const file=await open(path,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW)
    try {
      const st=await file.stat()
      if (!st.isFile() || st.nlink!==1 || st.size<5) return false
      const bytes=Buffer.alloc(8)
      await file.read(bytes)
      return image ? (/\.png$/i.test(path)?bytes.toString('hex')==='89504e470d0a1a0a':bytes.toString('hex',0,3)==='ffd8ff') :
        bytes.toString('ascii',0,5)==='%PDF-'
    } finally { await file.close() }
  } catch { return false }
}
export async function itemFiles(source:Source) {
  const files=[]
  for (const f of attachments(source)) {
    const image=/\.(png|jpe?g)$/i.test(f.path)
    const available=process.platform==='darwin' && await verifiedPdf(f.path,root,image)
    files.push({image,key:available?f.key:'',name:f.name.slice(0,300)})
  }
  return files
}
export async function openItemFile(source:Source,version:number,key:string,signal:AbortSignal) {
  requireValue(version && source.item.version===version,'事项已变化，请刷新。')
  const file=attachments(source).find(f=>f.key===key)
  if (file && /\.(png|jpe?g)$/i.test(file.path)) return previewImage(file.path,signal)
  return openPdf(source,key,signal)
}
export async function openPdf(source:Source,key:string,signal:AbortSignal) {
  const file=attachments(source).find(f=>f.key===key)
  requireValue(process.platform==='darwin' && file && await verifiedPdf(file.path),
    '未找到可安全打开的 PDF，请在原会话查看。')
  await promisify(execFile)('/usr/bin/open',['-a','Preview',file.path],{signal,timeout:8000})
  return true
}

export function publicMessage(e:Row) {
  if (e?.kind!=='message' || !['user','assistant'].includes(e.role) || typeof e.text!=='string' ||
      e.hidden || e.presentation || e.from?.kind==='agent' || e.from?.orchestration || e.internal || e.private || (e.channel && !['commentary','final'].includes(e.channel)) ||
      (e.phase && !['commentary','final_answer','final'].includes(e.phase))) return false
  const s=e.text.trim()
  return !!s && !/^(?:NO_REPLY|Viewed image(?:\s*\[image\])?|\[image\])$/i.test(s) &&
    !/^(?:─+\s*From:|\[Agent mail\b|\[Orca\b|\[Your (?:MEMORY|SOUL)|Orca:|Subject:|## First run|<environment_context>|<system-reminder>|You are working inside Orca, a multi-agent IDE|::browser-complete|## 当前任务\s|<turn_aborted>)/i.test(s) &&
    !/(?:--dispatch-id\s+ctx_|\[Agent mail\.|orca orchestration\b|\bworker_done\b|\[Payload:|\[Reply:|\[To give this worker|=== AFTER YOU SEND worker_done ===)/i.test(s) &&
    !/<\/?(?:think|thinking|analysis|tool_call|tool_result|system|developer)(?:\s|>)/i.test(s)
}


// Prefer exact structured identity. The index is a lookup, never evidence based
// on the wording of a search hit or the name of a Bot.
async function indexed(run:ReadCli,item:Row,chatId:string,signal:AbortSignal,images:Map<string,string>) {
  if (!item.owner?.name || !(await run('search','--index-status')).enabled) return
  const ps=await run('worktree','ps')
  const homes=ps.worktrees.filter((w:Row)=>w.botHome && w.hostId==='local' && w.bot===item.owner.name)
  const cwd=homes[0]?.path
  if (homes.length!==1 || !cwd || dirname(cwd)!==join(homedir(),'.orca','bots') || resolve(cwd)!==cwd) return
  return indexedChat(run,cwd,homes[0].worktreeId,chatId,signal,images)
}

export async function indexedChat(run:ReadCli,cwd:string,space:string,chatId:string,signal:AbortSignal,images:Map<string,string>,maxBytes?:number) {
  let cursor=''
  let hit:Row|undefined
  for (let i=0;i<5 && !hit;i++) {
    const result=await run('search',...(cursor?['--cursor',cursor]:['--query','Orca','--scope','conversation',
      '--path',cwd,'--agent','codex','--sort','newest','--limit','50']))
    const matches=result.hits.filter((h:Row)=>h.structuredSession?.sessionId===chatId &&
      h.structuredSession.workspaceId===space && h.cwd===cwd && h.agent==='codex' &&
      h.source?.presence==='present' && h.source.filePath?.endsWith('.jsonl'))
    if (matches.length>1) return
    hit=matches[0]
    cursor=result.page?.cursor
    if (!result.page?.hasMore || !cursor || typeof cursor!=='string' || cursor.startsWith('-') || cursor.length>32000) break
  }
  if (!hit) return
  const out:ChatMessage[]=[]
  await publicEvents(hit,cwd,signal,(m,at)=>{
    const user=m.type==='UserMessage'
    if (!Array.isArray(m.content) || (user && (!m.client_id || m.from?.kind==='agent'))) return true
    const blocks=m.content.filter((c:Row)=>c && !c.internal && !c.hidden && !c.private && !c.presentation)
    const texts=blocks.filter((c:Row)=>c.type===(user?'text':'Text') && typeof c.text==='string')
    const text=texts.map((c:Row)=>user?userText(c.text):c.text).filter(Boolean).join('\n')
    if (!publicMessage({kind:'message',role:user?'user':'assistant',text})) return true
    const message:ChatMessage={at,role:user?'user':m.phase==='final_answer'?'final':'progress',text:plain(text)}
    if (user) attachImages(message,blocks,chatId,images)
    out.push(message)
    return true
  },undefined,maxBytes)
  return out
}

// Only strip recognized, terminated host envelopes. Never expose an
// unterminated memory/rules block or the body of an agent mail notice.
export function userText(value:string) {
  let text=value.trim()
  if (/^(?:\[Orca\b|\[Your (?:MEMORY|SOUL))/.test(text)) {
    const boundaries=[...text.matchAll(/^(?:>>>|If your owner's message[^\n]*|\[Orca: (?:you have no |if you asked|no other )[^\n]*\])\n\n/gm)]
    const end=boundaries.at(-1)
    if (!end) return ''
    text=text.slice(end.index!+end[0].length).trim()
    if (/^(?:If your owner|Your name|[A-Z][A-Za-z -]+:|<<<|>>>|# |## )/.test(text)) return ''
  }
  return text
}

// Return the newest complete chunk, and an exclusive upper bound for the
// preceding one. Split oversized messages without dropping Unicode characters.
export function chunk(records:ChatMessage[],before?:number) {
  const all:ChatMessage[]=[]
  for (const m of records) {
    let text=m.text
    while (text.length>24000) {
      const n=/[\uD800-\uDBFF]/.test(text[23999])?23999:24000
      all.push({...m,text:text.slice(0,n),images:undefined})
      text=text.slice(n)
    }
    all.push({...m,text})
  }
  const end=before??all.length
  requireValue(Number.isSafeInteger(end) && end>=0 && end<=all.length,'历史已变化，请重新读取。')
  let start=end,bytes=0
  while (start && end-start<500) {
    bytes+=Buffer.byteLength(JSON.stringify(all[start-1]))
    if (bytes>580*1024) break
    start--
  }
  requireValue(start<end || !end,'单条记录超出面板限制。')
  return {messages:all.slice(start,end),earlier:start,all}
}

export function attachImages(m:ChatMessage,blocks:Row[],id:string,files:Map<string,string>) {
  for (const c of blocks) {
    if (!c || c.internal || c.hidden || c.private || c.presentation ||
        c.type!=='local_image' || typeof c.path!=='string' || dirname(dirname(c.path))!==root ||
        !/\.(png|jpe?g)$/i.test(c.path) || c.path.length>4096) continue
    const key=createHash('sha256').update(id+'\0'+c.path).digest('hex')
    files.set(key,c.path)
    const images=m.images??=[]
    images.push(key)
  }
}

export async function previewImage(path:string|undefined,signal:AbortSignal) {
  requireValue(process.platform==='darwin' && path && await verifiedPdf(path,root,true),'无法安全打开此图片，请在原会话查看。')
  await promisify(execFile)('/usr/bin/open',['-a','Preview',path],{signal,timeout:8000})
  return true
}
export async function openImage(run:ReadCli,source:Source,q:HistoryTarget & {key:string},signal:AbortSignal) {
  const files=new Map<string,string>()
  await indexed(run,source.item,q.chatId,signal,files)
  return previewImage(files.get(q.key),signal)
}

export async function readHistory(run:ReadCli,source:Source,chatId:string,signal=new AbortController().signal,
  before?:number,digest?:string):Promise<History> {
  const {item}=source
  requireValue(/^[a-z0-9][a-z0-9_-]{1,127}$/i.test(chatId) &&
    item.chat?.id?.replace(/^(?:chat:)?(?:orca_session_id:)?/i,'')===chatId,'无法确认会话。')
  const r=await run('agent','read','orca_session_id:'+chatId,'--limit','100')
  requireValue(r.kind==='chat' && r.source==='chat' && typeof r.orcaSessionId==='string' &&
    r.orcaSessionId.replace(/^orca_session_id:/,'')===chatId && Array.isArray(r.entries) && r.entries.length<=100,
    '原会话与读取结果不一致，未显示聊天。')
  const entries=(r.entries as Row[]).filter(publicMessage)
  const fingerprint=createHash('sha256').update(JSON.stringify([chatId,item.version,entries])).digest('hex')
  const result:History={turns:[],match:-1,evidence:'',shortened:false,limited:false,files:[],reports:[]}
  if (!before && fingerprint===digest) return {...result,unchanged:true}
  const recent:ChatMessage[]=entries.map(e=>({role:e.role==='user'?'user':e.phase==='commentary'?'progress':
    e.phase==='final_answer'?'final':'reply',text:plain(e.text),...(Number.isSafeInteger(e.timestamp)?{at:e.timestamp}:{})}))
  if (recent.at(-1)?.role==='reply' && r.state==='done') recent.at(-1)!.role='final'
  const supplement=await safe(()=>indexed(run,item,chatId,signal,new Map()))
  const full=supplement.ok ? supplement.data : undefined
  if (!supplement.ok) result.warning='历史补全失败，已保留近期消息'
  else if (full?.length || !r.limited) result.digest=fingerprint
  let records=recent
  if (full?.length) {
    records=full
    // A live reply may not yet be indexed. Append only a proven suffix.
    const last=full.at(-1)!
    const overlap=recent.map((m,i)=>m.text===last.text && (m.role==='user')===(last.role==='user')?i:-1).filter(i=>i>=0)
    if (overlap.length===1) records=full.concat(recent.slice(overlap[0]+1))
  } else result.limited=!!r.limited || r.entries.length===100
  const page=chunk(records,before)
  result.earlier=page.earlier
  const files=attachments(source).filter(f=>!/\.(png|jpe?g)$/i.test(f.path))
  const matches=new Map<number,string>()
  const ref=new RegExp('(?:^|[^a-z0-9_])item:'+item.number+'(?![0-9])','i')
  let question=-1
  for (const [index,m] of page.all.entries()) {
    if (m.role==='user') question=index
    if (question===-1) continue
    if (ref.test(m.text)) matches.set(question,'引用事项编号')
    else if (m.role!=='user' && files.some(f=>m.text.includes('〔文件 · '+f.name+'〕')) &&
        (!m.at || !item.closedAt || Math.abs(m.at-item.closedAt)<300000))
      matches.set(question,'交付文件与事项一致')
  }
  if (matches.size===1) [result.anchor,result.evidence]=[...matches][0]
  for (const [offset,m] of page.messages.entries()) {
    if (m.role==='user'||!result.turns.length) result.turns.push([])
    if (page.earlier+offset===result.anchor) result.match=result.turns.length-1
    result.turns.at(-1)!.push(m)
  }
  if (before) return result
  for (const f of files.slice(0,32)) {
    const available=process.platform==='darwin' && await verifiedPdf(f.path)
    result.files.push({name:f.name.slice(0,300),key:available?f.key:''})
  }
  let bytes=0
  for (const link of item.links??[]) {
    const body=link.report?.body || link.report?.subject
    if (link.kind!=='dispatch' || typeof body!=='string' || !body) continue
    const report={title:plain(String(link.title||'执行报告').slice(0,200)),body:plain(body.slice(0,60000))}
    bytes+=Buffer.byteLength(JSON.stringify(report))
    if (bytes>200000 || result.reports.length===24) { result.shortened=true;break }
    if (body.length>60000) result.shortened=true
    result.reports.push(report)
  }
  return result
}
