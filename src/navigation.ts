import { createHash } from 'node:crypto'
import { requireValue, safe, type ReadCli, type Row } from './cli'
import { chunk, indexedChat, plain, publicMessage } from './history'
import type { ChatMessage, ProjectHistory, SessionTarget, SpaceTarget, Workspace } from './protocol'

const changed='工作区或会话身份已变化，请刷新后重试。'
const id=(row:Row)=>typeof row.orcaSessionId==='string'?row.orcaSessionId.replace(/^orca_session_id:/,''):''

// Resolve from the last host inventory, never from a path, title or CLI flag supplied by the frame.
async function verifySpace(run:ReadCli,spaces:Workspace[],q:SpaceTarget) {
  const matches=spaces.filter(w=>w.route && w.id===q.space && w.route.host===q.host && w.route.selector===q.selector)
  requireValue(matches.length===1 && q.host==='local',changed)
  const route=matches[0].route!
  const {worktree:w}=await run('worktree','show','--worktree',route.selector)
  requireValue(w?.id===route.space && w.hostId==='local' && !w.botHome &&
    w.address?.environment==='local' && w.address.worktree===route.selector &&
    (!w.identity || (w.identity.executionHostId==='local' && (!route.selector.startsWith('identity:') ||
     route.selector==='identity:'+w.identity.key))),changed)
  return matches[0]
}
export async function openWorkspace(run:ReadCli,spaces:Workspace[],q:SpaceTarget) {
  const w=await verifySpace(run,spaces,q)
  const selector=w.route!.selector
  requireValue(/^(identity:|id:)/.test(selector),'请在 Orca 侧栏打开文件夹工作区。')
  const result=await run('worktree','activate','--worktree',selector)
  requireValue(result.activated!==false && result.opened!==false && result.navigated!==false,'宿主未确认打开工作区。')
  return true
}
async function verifySession(run:ReadCli,spaces:Workspace[],q:SessionTarget) {
  const w=await verifySpace(run,spaces,q)
  requireValue(typeof q.session==='string' && /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(q.session) &&
    (q.kind==='chat'||q.kind==='terminal') && w.tasks.some(t=>t.session===q.session && t.kind===q.kind),changed)
  const info=await run('agent','show','orca_session_id:'+q.session)
  requireValue(id(info)===q.session && info.kind===q.kind && Array.isArray(info.places),changed)
  const places=info.places.filter((p:Row)=>p.hostId==='local' && p.worktreeId===w.id &&
    id(p)===q.session && p.kind===q.kind && (!p.environment || p.environment.id==='local'))
  requireValue(places.length,changed)
  return places as Row[]
}
export async function focusTerminal(run:ReadCli,spaces:Workspace[],q:SessionTarget) {
  requireValue(q.kind==='terminal',changed)
  const places=await verifySession(run,spaces,q)
  const missing='未找到唯一的在线终端，可在面板阅读记录。'
  requireValue(places.length===1 && places[0].paneKey,missing)
  const r=await run('terminal','list','--worktree',q.selector)
  requireValue(!r.truncated && Array.isArray(r.terminals),missing)
  const hits=r.terminals.filter((t:Row)=>t.worktreeId===q.space && (!t.hostId || t.hostId==='local') &&
    t.tabId+':'+t.leafId===places[0].paneKey && (!t.orcaSessionId || id(t)===q.session))
  requireValue(hits.length===1 && /^term_[a-z0-9_-]+$/i.test(hits[0].handle),missing)
  const switched=await run('terminal','switch','--terminal',hits[0].handle)
  requireValue(switched.navigated!==false && switched.focused!==false,missing)
  return true
}
export async function projectHistory(run:ReadCli,spaces:Workspace[],q:SessionTarget,signal:AbortSignal):Promise<ProjectHistory> {
  const places=await verifySession(run,spaces,q)
  const r=await run('agent','read','orca_session_id:'+q.session,'--limit','100')
  requireValue(id(r)===q.session && r.kind===q.kind && (!r.hostId || r.hostId==='local') &&
    (!r.worktreeId || r.worktreeId===q.space) && (q.kind==='chat'?r.source==='chat':r.source!=='chat') &&
    Array.isArray(r.entries) && r.entries.length<=100,changed)
  const entries:Row[]=r.entries.filter(publicMessage)
  const digest=createHash('sha256').update(JSON.stringify([q.space,q.session,entries])).digest('hex')
  let limited=!!r.limited || r.entries.length===100
  if (q.before) requireValue(q.digest===digest,'消息已更新，请重新加载后查看早期记录。')
  else if (q.digest===digest) return {messages:[],digest,earlier:0,limited,unchanged:true}
  let messages:ChatMessage[]=entries.map(e=>({role:e.role==='user'?'user':e.phase==='commentary'?'progress':'reply',
    text:plain(e.text),...(Number.isSafeInteger(e.timestamp)?{at:e.timestamp}:{})}))
  // Only accept the indexed prefix if both structured IDs and the public tail agree.
  const cwd=q.space.slice(q.space.indexOf('::')+2)
  if (limited && messages.length && q.kind==='chat' && places[0].agent==='codex' && q.space.includes('::') && cwd.startsWith('/') && cwd!=='/') {
    const extra=await safe(async()=>{
      if ((await run('search','--index-status')).enabled!==true) return
      return indexedChat(run,cwd,q.space,q.session,signal,new Map(),256*1024*1024)
    })
    const full=extra.ok && extra.data
    // Earlier rendered replies can differ from the index (file markup, shortening).
    // Demand an exact latest window including a user message, plus alignment of
    // every user turn. Never join on a title, snippet, single answer or cwd.
    const lastUser=messages.map(m=>m.role).lastIndexOf('user')
    const start=Math.min(lastUser,messages.length-4)
    const normalized=(text:string)=>text.replace(/\[image(?: #\d+)?\]/gi,'').trim()
    if (full && full.length>=messages.length && start>=0 && messages.every((m,i)=>{
      const other=full[full.length-messages.length+i]
      return (m.role==='user')===(other.role==='user') &&
        (m.text===other.text || i<start && m.role==='user' && normalized(m.text)===normalized(other.text))
    })) {
      messages=full.map(({images,...m})=>m)
      limited=false
    }
  }
  const page=chunk(messages,q.before)
  return {messages:page.messages,earlier:page.earlier,limited,digest}
}
