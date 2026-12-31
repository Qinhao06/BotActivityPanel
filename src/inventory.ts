import { publicMessage } from './history'
import { short } from './digest'
import { createHash } from 'node:crypto'
import { requireValue, safe, type ReadCli, type Row } from './cli'
import type { Bot, Inventory, Project, Workspace, Home, DispatchInfo } from './protocol'

const str = (s: unknown) => typeof s === 'string' ? s : ''
const local = (r: Row) => (!r.hostId || r.hostId === 'local') && (!r.identity?.executionHostId || r.identity.executionHostId==='local') && (!r.address?.environment || r.address.environment==='local') && (!r.environment?.id || r.environment.id === 'local')
const session = (a: Row) => str(a.orcaSessionId).trim().replace(/^(?:chat:)?(?:orca_session_id:)?/i, '')
const known = ['working', 'blocked', 'waiting', 'done', 'idle', 'stopped', 'completed']

const validRef=(ref:string)=>typeof ref==='string' && /^ctx_[A-Za-z0-9_-]{1,120}$/.test(ref)
const unresolved='无法核对本机派发归属，请刷新后重试。'
export async function dispatchSpace(run:ReadCli,ref:string,origin=ref,excluded:string[]=[],observe?:(d:Row)=>void):Promise<DispatchInfo> {
  requireValue(validRef(ref) && validRef(origin),unresolved)
  const read=async (key:string)=>{
    const r=await run('orchestration','worker-show','--dispatch',key,'--full')
    // The full projection, unlike the concise response, exposes both host and
    // structured session. A terminal handle or display name cannot replace it.
    if (r.dispatch && r.projection) {
      const d=r.dispatch,p=r.projection
      requireValue(d.id===key && p.dispatchId===key && d.hostScope?.kind==='local' &&
        (!d.hostScope.hostId || d.hostScope.hostId==='local') && p.host?.kind==='local' &&
        (!p.host.id || p.host.id==='local') && str(p.workspace?.id) &&
        (!r.worker?.worktreeId || r.worker.worktreeId===p.workspace.id),unresolved)
      const sid=/^structured:([a-z0-9_-]{1,128})$/i.exec(str(d.processIncarnation))?.[1]
      requireValue(!sid || !d.assigneePaneKey || str(d.assigneePaneKey).startsWith('structured-agent-session-'+sid+':'),unresolved)
      observe?.(d)
      return {space:p.workspace.id,session:sid||'',parent:str(d.followUpOf),live:p.liveness?.verdict==='live' &&
        !d.completedAt && !d.capabilityRevokedAt,activity:p.stage?.activity,started:str(d.dispatchedAt),note:str(d.progressNote),updated:d.progressUpdatedAt}
    }
    requireValue(r.dispatchId===key && str(r.workspace) && (!r.host || r.host==='local'),unresolved)
    return {space:r.workspace,session:session(r),parent:str(r.followUpOf),live:r.liveness==='live',
      activity:r.activity,started:'',note:str(r.progress),updated:r.progressUpdatedAt}
  }
  const current=await read(ref)
  let ancestor=current.parent
  const seen=new Set([ref])
  while(origin!==ref) {
    requireValue(current.session && validRef(ancestor) && !seen.has(ancestor) && seen.size<32 && !excluded.includes(ancestor),unresolved)
    seen.add(ancestor)
    const parent=await read(ancestor)
    requireValue(parent.session===current.session && parent.space===current.space,unresolved)
    if(ancestor===origin) break
    ancestor=parent.parent
  }
  const state=current.live && current.activity==='working'?'working':
    current.live && ['waiting','blocked'].includes(current.activity)?'waiting':'unknown'
  const at=Date.parse(str(current.updated))
  const start=Date.parse(current.started.replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/,'$1T$2Z'))
  return {...(state==='working' && start>0 && start<=Date.now()?{start}:{}),space:current.space,...(current.session?{session:current.session}:{}),state,
    progress:/worker_done|ctx_|orca_session_id|orca orchestration|task_[a-f0-9]/i.test(current.note)?'':short(current.note,''),
    at:Number.isFinite(at)?at:0}
}

// Changes are invalidations only. No message text or input is transmitted.
function fingerprint(agents:Row[]) {
  const rows=agents.filter(local).map(a=>JSON.stringify([a.hostId,a.worktreeId,session(a),a.paneKey,
    a.kind,a.state,!!a.interrupted,a.title,a.agent])).sort()
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex')
}
export async function pulse(run:ReadCli) {
  const result=await run('agent','list')
  requireValue(Array.isArray(result.agents) && !result.truncated && !result.nextCursor)
  return fingerprint(result.agents)
}

export async function inventory(run: ReadCli, registerHome?: (name:string, path:string)=>void): Promise<Inventory> {
  const warnings = new Set<string>()
  let incomplete = false
  const warn = (note: string) => { incomplete = true; warnings.add(note) }
  async function read(group: string, action: string, field: string, label: string) {
    const data = await safe(async () => {
      let r = await run(group, action)
      if (group === 'worktree' && r.truncated && Number.isSafeInteger(r.totalCount) && r.totalCount > 0) {
        const retry = await safe(() => run(group, action, '--limit', String(r.totalCount)))
        if (retry.ok && Array.isArray(retry.data[field])) r = retry.data
        else if (!retry.ok) warn(label+' · '+retry.message)
      }
      requireValue(Array.isArray(r[field]))
      if (r.truncated || r.nextCursor || r.totalCount > r[field].length) warn(label + '列表被截断')
      if (r.hostScope?.omittedHostIds?.includes('local')) warn(label + '未覆盖本机')
      return r[field] as Row[]
    })
    if (!data.ok) { warn(label + ' · ' + data.message); return [] }
    return data.data.filter(r => {
      if (!r || typeof r !== 'object') { warn(label + '记录缺失'); return false }
      if (!local(r)) { warnings.add('仅统计本机，已排除其他主机'); return false }
      return true
    })
  }
  const [repos, spaces, agents] = await Promise.all([
    read('repo', 'list', 'repos', '项目'), read('worktree', 'ps', 'worktrees', '工作区'),
    read('agent', 'list', 'agents', '执行者')
  ])
  const projects = new Map<string,Project>()
  const index = new Map<string,Workspace>()
  const homes = new Map<string,Home>()
  const activity = new Map<string,Row>()
  const conflicts = new Set<string>()
  // A structured session has a pane scoped to that *same* session. ps does not
  // return kind, and its workspace sidebar status is not an agent state.
  function kind(a:Row) {
    const id=session(a)
    return str(a.kind) || (id && str(a.paneKey).startsWith('structured-agent-session-'+id+':') ? 'chat' : '')
  }
  const panes = new Map<string,string>()
  function add(a: Row, space: string, fromList: boolean) {
    if (a && !local(a)) return
    if (!a || !space || (!session(a) && !str(a.paneKey))) { warn('部分执行者缺少身份'); return }
    const pane = a.paneKey ? JSON.stringify([space,a.paneKey]) : ''
    const key = session(a) ? JSON.stringify([space,session(a)]) : panes.get(pane) || 'pane:' + pane
    const prior = activity.get(key) || (!session(a) || panes.get(pane)?.startsWith('pane:') ? activity.get(panes.get(pane) || '') : undefined)
    const state = a.interrupted && a.state==='working' ? 'unknown' :
      known.includes(a.state) ? a.state : 'unknown'
    if (prior && session(a) && (prior.space!==space || prior.state!==state ||
        prior.kind && kind(a) && prior.kind!==kind(a))) conflicts.add(key)
    if (pane && panes.get(pane)?.startsWith('pane:') && panes.get(pane) !== key) activity.delete(panes.get(pane)!)
    if (pane) panes.set(pane, key)
    // agent list carries the host's latest session state. ps contributes the task title.
    // Retain only metadata. CLI summaries may also carry conversation excerpts.
    const start=Number.isSafeInteger(a.stateStartedAt)?a.stateStartedAt:prior?.start
    const request=a.botLatestRequest
    const topic=request?.from==='person' && publicMessage({kind:'message',role:'user',text:request.text})?
      short(request.text,'',100):prior?.topic
    activity.set(key, { start,topic,conflict:conflicts.has(key),space, kind:kind(a) || prior?.kind, listed:fromList, id:session(a)||prior?.id, workspace:str(a.workspace),
      agentType:str(a.agentType) || str(a.agent) || prior?.agentType,
      taskTitle:homes.has(space) ? '' : prior?.taskTitle || str(a.taskTitle) || str(a.title) || str(a.conversationName) || str(a.displayName),
      state})
  }
  for (const r of repos) {
    if (!str(r.id)) { warn('部分项目没有 ID'); continue }
    projects.set(r.id, {id:r.id, name:str(r.displayName) || r.id, spaces:[]})
  }
  function attach(w: Row) {
    const id = str(w.worktreeId)
    if (!id || (!w.botHome && !str(w.repoId))) { warn('部分工作区缺少项目标识'); return }
    if (index.has(id)) {
      const existing=index.get(id)!
      if (existing.route?.selector!==w.address?.worktree) {
        existing.route=undefined
        existing.uncertain=true
        warn('工作区标识冲突，已停用不明确的入口')
      }
      return
    }
    if (w.botHome === true) {
      const bot = str(w.bot)
      homes.set(id,{bot,states:[]})
      if (bot && w.hostId === 'local') registerHome?.(bot,str(w.path))
      return
    }
    let p = projects.get(w.repoId)
    if (!p) {
      if (w.workspaceKind === 'folder-workspace') {
        warnings.add('有独立文件夹工作区未登记为项目')
        return
      }
      p = {id:w.repoId,name:str(w.repo) || '未登记项目',spaces:[]}
      projects.set(w.repoId,p)
      warn('部分工作区未在项目目录中登记')
    }
    const selector=str(w.address?.worktree)
    const exact=w.hostId==='local' && w.address?.environment==='local' &&
      (selector==='id:'+id || (w.identity?.key && selector==='identity:'+w.identity.key) ||
       (w.workspaceKind==='folder-workspace' && selector===id && id.startsWith('folder:')))
    const space: Workspace = {id,route:exact ? {space:id,host:'local',selector}:undefined, name:str(w.displayName) || str(w.branch) || id, branch:str(w.branch),
      bot:str(w.bot), tasks:[], uncertain:!!w.unverifiableTerminalCount}
    p.spaces.push(space)
    index.set(id,space)
  }
  for (const w of spaces) {
    attach(w)
    if (!Array.isArray(w.agents)) { warn('部分工作区缺少执行者信息'); continue }
    for (const a of w.agents) add(a, str(w.worktreeId), false)
  }
  for (const a of agents) add(a,str(a.worktreeId),true)
  // Reconcile only changed or missing sessions, with bounded concurrency. Never
  // assign a terminal, a different workspace or an old pane to the current chat.
  const checks=[...activity].filter(([id,a])=>a.id && (conflicts.has(id) ||
    !!index.get(a.space)?.route && (!a.kind || !a.listed && a.state==='working') ||
    homes.get(a.space)?.bot && (!a.listed || !a.kind || a.state==='unknown') && a.kind!=='terminal'))
  let cursor=0
  await Promise.all(Array.from({length:Math.min(checks.length,3)},async()=>{
    while (cursor<checks.length) {
      const [key,a]=checks[cursor++]
      const id=a.id
      if (!/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id)) { a.state='unknown'; continue }
      const result=await safe(async()=>{
        const info=await run('agent','show','orca_session_id:'+id)
        requireValue(session(info)===id && Array.isArray(info.places))
        return info.places.filter((p:Row)=>local(p) && session(p)===id && p.worktreeId===a.space)
      })
      if (!result.ok) {
        warn((homes.get(a.space)?.bot || '执行者')+' · '+result.message)
        // A verified structured ps observation remains independent evidence.
        if (conflicts.has(key) || !a.listed && index.has(a.space)) a.state='unknown'
        continue
      }
      const places:Row[]=result.data
      const first=places[0]
      if (!first || places.some(p=>p.state!==first.state || p.kind!==first.kind)) {
        a.state='unknown'
        continue
      }
      a.kind=kind(first)
      a.state=known.includes(first.state) && !first.interrupted ? first.state : 'unknown'
    }
  }))
  for (const a of activity.values()) {
    const state = str(a.state)
    const start=state==='working' && !a.conflict && a.start>0 && a.start<=Date.now()?a.start:undefined
    const home = homes.get(a.space)
    if (home) {
      if (a.kind === 'chat' && a.id) {
        home.states.push(state)
        if (state==='working') {
          (home.working ??= []).push(a.id)
          if (start || a.topic && !a.conflict) (home.live??=[]).push({id:a.id,start,topic:a.conflict?'':a.topic})
        }
      }
      continue
    }
    if (!index.has(a.space) && (state === 'working' || a.id)) {
      const repoId = a.space.split('::')[0]
      if (a.space.includes('::') && projects.has(repoId)) {
        attach({worktreeId:a.space,repoId,displayName:a.workspace})
        warn('部分工作区仅在执行者列表中可见')
      } else warn('有运行会话未能关联到项目')
    }
    const w = index.get(a.space)
    if (!w) continue
    if (!known.includes(state)) w.uncertain = true
    const sid=/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(a.id)?a.id:undefined
    if (sid || ['working','waiting','blocked'].includes(state)) w.tasks.push({
      ...(start?{start}:{}),session:sid,kind:['chat','terminal'].includes(a.kind)?a.kind:undefined,
      state, agent:(str(a.agentType) || 'Agent').slice(0,60),
      title:(str(a.taskTitle) || '未命名会话').slice(0,240)
    })
  }
  if (incomplete) for (const home of homes.values()) {
    home.verified=home.states.length>0 && home.states.every(state=>known.includes(state))
  }
  // Missing states belong to their rows. Only read failures are global notices.
  // Source attribution requires the listed pane AND the local workspace.
  // Never treat an event's sessionId (an agent.resume token) as an Orca session ID.
  const evidence=agents.flatMap(a=>{
    const space=str(a.worktreeId), pane=str(a.paneKey), id=session(a)
    const record=activity.get(JSON.stringify([space,id]))
    if (!space || !pane || !id || !record || (!homes.has(space) && !index.has(space))) return []
    const bot=record.kind==='chat' && homes.get(space)?.bot
    return [{space,pane,session:id,state:str(record.state),...(bot?{bot}:{})}]
  })
  return {evidence,pulse:fingerprint(agents),projects:[...projects.values()],homes:[...homes.values()],warnings:[...warnings],incomplete}
}

// When a workspace is temporarily absent or its coverage disagrees with
// chats.count, ask Orca for open chat identities. No transcript fallback.
export async function resolveChats(run:ReadCli,bot:Bot):Promise<Home> {
  const r=await run('bot','chats','--bot',bot.name)
  requireValue(r.bot===bot.name && Array.isArray(r.chats) && !r.truncated && !r.nextCursor)
  const ids=new Set<string>()
  for (const c of r.chats) {
    if (c.closed!==false) continue
    const id=session({orcaSessionId:c.id})
    requireValue(/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id) && !ids.has(id))
    ids.add(id)
  }
  const home:Home={bot:bot.name,states:[],verified:true}
  for (const id of ids) {
    const info=await run('agent','show','orca_session_id:'+id)
    requireValue(session(info)===id && Array.isArray(info.places))
    const places=info.places.filter((p:Row)=>local(p) && session(p)===id && p.kind==='chat')
    const value=places[0]?.state
    const state=known.includes(value) && places.every((p:Row)=>!p.interrupted && p.state===value) ? value : 'unknown'
    home.states.push(state)
    if (state==='working') (home.working??=[]).push(id)
  }
  return home
}
