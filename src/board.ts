import { ExploreState,byDate,digestOf,itemMatch } from './stream'
import type { ReadCause, ReadObserver } from './lifecycle'
import type { PluginRequests, PluginRequestInput, PluginRequestOutput } from 'orca'
import { moves, labels } from './model'
import type { Detail, Directory, Brief, Result, Inventory, Bot, Workspace, Project, DispatchInfo } from './protocol'

export type Requests = {pulse?:(signal?:AbortSignal)=>Promise<Result<string>>; resolveChats?:(input:{bot:string},signal?:AbortSignal)=>Promise<PluginRequestOutput<'resolveChats'>>} & { [K in 'inventory'|'directory'|'dispatch'|'list'|'detail'|'change'|'openChat']: (input: PluginRequestInput<K>, signal?: AbortSignal) => Promise<PluginRequestOutput<K>> }
export type Entry = Brief & { bot: string }
export type Stats = Bot & { rows: Entry[]; issue: string; chat: string; chatIssue: string; lastChat?: string; stale?:boolean }
type Context = { explicit:boolean; filter:string; keyword:string; tools:boolean; pageIndex:number; beforeSearch?:{filter:string;page:number} }
export const itemFilters:Record<string,string>={open:'待办',all:'全部事项',closed:'已结束',...labels}
export const sessionFilters:Record<string,string>={open:'全部会话',working:'执行中',waiting:'等待输入',done:'已结束',idle:'空闲',unknown:'待核实'}
export function sessionState(state:string) {
  if (state==='waiting'||state==='blocked') return 'waiting'
  if (['done','completed','stopped'].includes(state)) return 'done'
  return state==='working'||state==='idle'?state:'unknown'
}
function inFilter(i:Brief,key:string) {
  return key==='all' || (key==='open'?isOpen(i):key==='closed'?!isOpen(i):key===i.status)
}
const priority = ['needs_you', 'in_progress', 'waiting', 'planned']
class PanelError extends Error {}
function unwrap<T>(r: Result<T>) {
  if (r.ok) return r.data
  throw new PanelError(r.message)
}
function message(e: unknown) {
  const code = (e as {code?:string})?.code
  return e instanceof PanelError ? e.message :
    code === 'capability_denied' || code === 'not_permitted' ? '无权限，请检查插件授权。' :
    code === 'too_large' ? '数据量超出面板限制，部分数据不可用。' : '请求未完成，请刷新核实结果。'
}
async function pool<T>(queue: T[], fn: (item:T) => Promise<void>) {
  let pos = 0
  await Promise.all(Array.from({length:Math.min(3,queue.length)},async () => {
    while (pos < queue.length) await fn(queue[pos++])
  }))
}
export const isOpen = (i: Brief) => !['done','canceled'].includes(i.status)
export function running(p: Project) {
  return p.spaces.reduce((n,w) => n+w.tasks.filter(t => t.state==='working').length,0)
}
export function count(n: number, partial: boolean) {
  return partial ? n ? '≥'+n : '—' : String(n)
}
export class Board {
  readonly explore=new ExploreState()
  readonly lines=new Map<string,{data:import('./protocol').Lines;full:boolean;at:number}>()
  spotlight?:Entry
  explicit=false
  get dynamic(){return !this.projectMode && !this.explicit && this.filter==='open' && !this.keyword && !this.explore.library}
  readonly digests=new Map<string,NonNullable<Brief['digest']>>()
  digestKey(i:Entry) { return JSON.stringify([i.bot,i.number,i.revision]) }
  directory?: Directory
  inventory?: Inventory
  bots: Stats[] = []
  projects: Project[] = []
  private lastFull=0
  private reports:{owners:Entry[];reason:string}[]=[]
  get linkIssues(){
    return this.reports.flatMap(({owners,reason})=>{
      const rows=owners.filter(i=>this.scope.some(b=>b.id===i.bot))
      return rows.length?[rows.map(i=>'#'+i.number).join('、')+' 派发 · '+reason]:[]
    })
  }
  get scopeFailure(){
    if(!this.syncIssue) return false
    if(!this.bot && !this.metric) return true
    if(this.projectMode) return !this.inventory || this.inventory.incomplete
    return !!this.directoryIssue || this.scope.some(b=>b.issue||b.stale) || !!this.expanded && !!this.detailIssue
  }
  detailIssue=''
  activeHome(bot?:Stats) {
    if(!bot?.hasHome || bot.chat!=='忙碌' || bot.chatCount!==1 || bot.stale) return
    const ids=this.inventory?.homes.find(h=>h.bot===bot.name)?.working
    return ids?.length===1 && /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(ids[0]) ? ids[0]:undefined
  }
  home() {
    this.metric=this.bot=''
    this.saved=this.context=undefined
    this.reset()
  }
  selectBot(id:string) {
    if (this.metric) this.home()
    if (!id) return this.home()
    this.choose(id)
    const bot=this.bots.find(x=>x.id===id)
    if (bot && bot.chat==='空闲' && !this.busyBot(bot) && !bot.rows.some(isOpen) && bot.rows.some(i=>i.status==='done'))
      this.select('done')
  }
  metric = ''
  private saved?:Context & {bot:string}
  busyBot(x:Stats) {
    return x.chat==='忙碌' || this.projectActive(x) || x.rows.some(i=>this.work(i).length)
  }
  setMetric(key:string) {
    const saved=this.saved
    this.saved=undefined
    const toggle=this.metric===key
    this.metric=''
    this.collapse()
    if (saved) Object.assign(this,saved)
    if (!key || toggle) return
    const {bot,filter,keyword,tools,pageIndex,beforeSearch,explicit}=this
    this.bot=''
    this.reset()
    this.saved={explicit,bot,filter,keyword,tools,pageIndex,beforeSearch}
    this.metric=key
  }
  readonly openProjects = new Set<string>()
  spaces = new Map<string,Entry[]>()
  dispatches = new Map<string,DispatchInfo>()
  warnings: string[] = []
  directoryIssue = ''
  bot = ''
  filter = 'open'
  keyword = ''
  tools = false
  help = false
  pageIndex = 0
  readonly size = 25
  private context?: Context
  detail?: Detail
  expanded = 0
  owner = ''
  pending = ''
  synced = 0
  loaded = false
  syncIssue = ''
  syncing = false
  checking = false
  paused = false
  private flight?: Promise<void>
  private controller?: AbortController
  busy = ''
  error = ''
  notice = ''
  private deferred = false
  observer?: ReadObserver
  constructor(private api: Requests, private render: () => void) {}
  get projectMode() { return !!this.metric && this.metric!=='busy' }
  get scope() { return this.projectMode?[]:this.bots.filter(b=>this.metric==='busy'?this.busyBot(b):!this.bot || b.id === this.bot) }
  get partial() { return !!this.directoryIssue || (!this.bot && !!this.directory?.incomplete) || this.scope.some(b=>b.issue) }
  get rows() { return this.scope.flatMap(b=>b.rows) }
  get matches() {
    const query = this.keyword.trim().toLowerCase()
    if (!query) return this.rows
    const number = /^#?\d+$/.test(query) ? Number(query.replace('#','')) : undefined
    return this.rows.filter(i=>number!==undefined ? i.number===number :
      itemMatch(i,digestOf(this,i),query,this.name(i.bot)))
  }
  beforeSearch?:{filter:string;page:number}
  search(value:string) {
    this.collapse()
    this.explore.library=''
    const numeric=(s:string)=>/^#?\d+$/.test(s.trim())
    if (!value.trim()) {
      this.keyword=''
      if (this.beforeSearch) {
        this.filter=this.beforeSearch.filter
        this.pageIndex=Math.min(this.beforeSearch.page,Math.max(0,Math.ceil(this.visible.length/this.size)-1))
      }
      this.beforeSearch=undefined
      return
    }
    const first=!this.beforeSearch
    this.beforeSearch??={filter:this.filter,page:this.pageIndex}
    if (!this.projectMode && (first || numeric(value)!==numeric(this.keyword))) {
      this.filter=numeric(value)||this.beforeSearch.filter==='open'?'all':this.beforeSearch.filter
    }
    this.keyword=value
    this.pageIndex=0
  }
  get scopedProjects() {
    return this.projects.filter(p=>this.metric==='running'?!!running(p):this.metric==='projects'||this.metric==='project:'+p.id)
  }
  get projectMatches() {
    const query=this.keyword.trim().toLowerCase()
    if (!query) return this.scopedProjects
    const fits=(s:string)=>s.toLowerCase().includes(query)
    return this.scopedProjects.flatMap(p=>{
      const spaces=p.spaces.flatMap(w=>{
        if ([p.name,w.name,w.branch].some(fits)) return [w]
        const tasks=w.tasks.filter(t=>fits(t.title)||fits(t.agent))
        return tasks.length?[{...w,tasks}]:[]
      })
      return spaces.length||fits(p.name)?[{...p,spaces}]:[]
    })
  }
  get visibleProjects() {
    if (this.filter==='open') return this.projectMatches
    return this.projectMatches.flatMap(p=>{
      const spaces=p.spaces.flatMap(w=>{
        const tasks=w.tasks.filter(t=>sessionState(t.state)===this.filter)
        return tasks.length?[{...w,tasks}]:[]
      })
      return spaces.length?[{...p,spaces}]:[]
    })
  }
  get filters() {return this.projectMode?sessionFilters:itemFilters}
  get filterCounts() {
    if (this.projectMode) {
      const tasks=this.projectMatches.flatMap(p=>p.spaces.flatMap(w=>w.tasks))
      return Object.fromEntries(Object.keys(sessionFilters).map(key=>[key,key==='open'?tasks.length:tasks.filter(t=>sessionState(t.state)===key).length]))
    }
    const rows=this.matches
    return Object.fromEntries(Object.keys(itemFilters).map(key=>[key,rows.filter(i=>inFilter(i,key)).length]))
  }
  get counts() {
    const counts: Record<string,number> = Object.fromEntries(Object.keys(labels).map(k=>[k,0]))
    for (const i of this.rows) if (Object.hasOwn(labels,i.status)) counts[i.status]++
    return counts
  }
  get candidates(){return this.rows.filter(i=>inFilter(i,this.filter))}
  get visible() {
    const rank = (s:string) => { const i = priority.indexOf(s); return i < 0 ? priority.length : i }
    return this.matches.filter(i=>inFilter(i,this.filter))
      .sort((a,b)=>this.dynamic? rank(a.status)-rank(b.status) || byDate(a,b):byDate(a,b))
  }
  name(id:string) { return this.bots.find(x=>x.id===id)?.name ?? '' }
  links(w: Workspace) { return this.spaces.get(w.id) ?? [] }
  work(entry:Brief) {
    const known=(entry.refs??[]).map(ref=>this.dispatches.get(ref))
    return known.filter(d=>d?.state==='working')
  }
  projectActive(bot:Stats) {
    return this.bots.filter(x=>x.name===bot.name).length===1 && this.projects.some(p=>
      p.spaces.some(w=>w.bot===bot.name && w.tasks.some(t=>t.state==='working' && (!t.session || ![...this.dispatches.values()].some(d=>d.space===w.id && d.session===t.session)))))
  }
  state(bot:Stats,entry?:Brief) {
    const rows=entry?[entry]:bot.rows
    const home=this.inventory?.homes.find(h=>h.bot===bot.name)
    const chatting=bot.chat==='忙碌' && (!entry || entry.status==='in_progress' &&
      entry.chatId && home?.working?.includes(entry.chatId) &&
      bot.rows.filter(i=>i.chatId===entry.chatId && i.status==='in_progress').length===1)
    const working=rows.some(i=>this.work(i).length)
    if (working && chatting) return '同时处理'
    if (working) return '已派发执行中'
    if (!entry && !chatting && this.projectActive(bot)) return '项目执行中'
    if (chatting) return (entry?.homeChat || (bot.hasHome && bot.chatCount===1))?'主聊处理':'会话处理'
    if (rows.some(i=>i.status==='waiting'||i.refs?.some(ref=>this.dispatches.get(ref)?.state==='waiting')) ||
        !entry && bot.chat==='等待') return '等待'
    if (rows.some(i=>i.active)) return '执行待核实'
    if (!entry && (bot.stale || bot.issue)) return '状态待核实'
    if (!entry && bot.chat==='空闲') return bot.chat
    if (rows.some(i=>i.status==='in_progress' && i.settled)) return '已结束待验收'
    if (rows.some(i=>i.status==='in_progress')) return '状态待核实'
    if (rows.some(i=>i.status==='needs_you')) return '需我决定'
    return entry?'':bot.chat
  }
  get activeChats() {
    return this.bots.flatMap(bot=>{
      if (bot.chat!=='忙碌') return []
      const home = this.inventory!.homes.find(h=>h.bot===bot.name)!
      const ids = home.working ?? home.states.filter(s=>s==='working').map(()=>'')
      return ids.map(id=>{
        const related = id ? bot.rows.filter(i=>i.chatId===id) : []
        const main = (bot.hasHome && bot.chatCount===1) || related.some(i=>i.homeChat)
        return {bot,main,items:related.filter(i=>i.status==='in_progress')}
      })
    })
  }
  private linkFailures = new Set<string>()
  private get detailFailed() {
    return this.detail?.refs?.some(ref=>this.linkFailures.has(ref))
  }
  get allowed() {
    const d = this.detail
    return d && !d.context && !d.decisions.length && !this.error && !this.scopeFailure && !this.detailFailed ? moves(d.status) : []
  }
  private async run(note: string, fn: () => Promise<void>) {
    if (this.busy) return
    this.busy = note
    this.error = this.notice = this.pending = ''
    try {
      // An explicit action takes priority over a poll. Drain it before starting another read.
      if (this.flight) {
        this.deferred = true
        this.controller?.abort()
        await this.flight
      }
      const request = fn()
      this.render()
      await request
    } catch (e) { this.error = message(e) }
    finally {
      this.busy = ''
      this.render()
      if (this.deferred) await this.refresh(true)
    }
  }
  collapse() {
    this.spotlight=undefined
    this.expanded = 0
    this.owner = ''
    this.detailIssue=''
    this.detail = undefined
    this.pending = this.error = this.notice = ''
  }
  reset() {
    this.explicit=false
    this.explore.library=''
    this.beforeSearch=undefined
    this.collapse()
    this.filter = 'open'
    this.keyword = ''
    this.tools = false
    this.pageIndex = 0
  }
  private async readItems(b: Stats, signal: AbortSignal) {
    const rows = new Map<number,Entry>()
    const seen = new Set<string>()
    let cursor = ''
    let expected: Record<string,number> | undefined
    try {
      do {
        if (seen.has(cursor) || seen.size >= 1000) throw new PanelError('分页未完成，请刷新核实。')
        seen.add(cursor)
        if (signal.aborted) return
        const page = unwrap(await this.api.list({bot:b.id,filter:'all',cursor},signal))
        if (expected && Object.entries(page.counts).some(([k,n])=>expected![k]!==n))
          b.issue = '读取期间统计发生变化，请刷新核实。'
        expected ??= page.counts
        for (const i of page.items) {
          const old = rows.get(i.number)
          if (!old || i.version > old.version || (i.version === old.version && i.updated > old.updated))
            rows.set(i.number,{...i,bot:b.id})
        }
        cursor = page.next
      } while (cursor)
      const all = [...rows.values()]
      if (Object.entries(expected).some(([key,n])=>all.filter(i=>i.status===key).length!==n))
        b.issue = '分页与统计不一致，请刷新核实。'
    } catch (e) { b.issue = message(e) }
    b.rows = [...rows.values()]
  }
  private async load(signal:AbortSignal, probe=false) {
    // Only the degraded mode probes metadata. The frame owns its separate
    // calibration deadline. Non-frame clients retain their own stale guard.
    let light=false
    if (probe && this.api.pulse && this.inventory?.pulse && this.directory && !this.syncIssue &&
        !this.reports.length && (!!this.observer || Date.now()-this.lastFull<25_000)) {
      try {
        const pulse=await this.api.pulse(signal)
        light=pulse.ok && pulse.data===this.inventory.pulse
      } catch { /* a failed probe falls back to a complete read */ }
      if (signal.aborted) return
      if (light && !this.expanded && !this.dispatches.size) return
    }
    let inventory: Inventory | undefined
    let dir: Directory | undefined
    const notes: string[] = []
    let directoryIssue = ''
    const bots: Stats[] = []
    const spaces = new Map<string,Entry[]>()
    const dispatches = new Map<string,DispatchInfo>()
    const readProjects = async () => {
      try { inventory = unwrap(await this.api.inventory(undefined,signal)); notes.push(...inventory.warnings) }
      catch (e) { notes.push('项目 · '+message(e)) }
    }
    const readBots = async () => {
      try { dir = unwrap(await this.api.directory(undefined,signal)) }
      catch (e) { directoryIssue = 'Bot 目录 · '+message(e); return }
      if (dir.incomplete) notes.push('Bot 目录被截断，统计仅含已读取的 Bot')
      if (dir.unreachable) notes.push('部分远端或不可达 Bot 未纳入本机统计')
      for (const b of dir.bots) bots.push({...b,rows:[],issue:'',chat:'未知',chatIssue:''})
      await pool(bots, b => this.readItems(b,signal))
    }
    const bot = this.owner, number = this.expanded
    let detail: Detail | undefined
    let detailIssue = ''
    const readDetail = async () => {
      if (!number) return
      try { detail = unwrap(await this.api.detail({bot,number},signal)) }
      catch (e) { detailIssue = message(e) }
    }
    if (light) {
      inventory=this.inventory
      dir=this.directory
      notes.push(...inventory!.warnings)
      bots.push(...this.bots.map(b=>({...b})))
      await readDetail()
    } else await Promise.all([readProjects(),readBots(),readDetail()])
    if (signal.aborted) return
    const freshDirectory = !!dir && !dir.incomplete
    let failed = !inventory || inventory.incomplete || !dir || dir.incomplete || bots.some(b=>b.issue)
    // Keep the last usable values of unavailable sources. Other sources can still advance.
    // Old project names are useful during outages, but old activity is not evidence of idle.
    if (this.inventory && (!inventory || inventory.incomplete)) {
      const projects = inventory?.projects.slice() ?? []
      const seen = new Set(projects.map(p=>p.id))
      for (const p of this.projects) {
        if (!seen.has(p.id)) projects.push({...p,spaces:p.spaces.map(w=>({...w,tasks:[],uncertain:true}))})
      }
      inventory = {projects,homes:inventory?.homes ?? [],warnings:inventory?.warnings ?? [],incomplete:true}
    }
    if (this.directory && (!dir || dir.incomplete && !this.directory.incomplete)) {
      dir = this.directory
      bots.splice(0,bots.length,...this.bots.map(b=>({...b})))
    }
    const resolve=this.api.resolveChats
    if (resolve && freshDirectory) await pool(bots,async b=>{
      const matches=inventory?.homes.filter(h=>h.bot===b.name)??[]
      if (signal.aborted || !b.chatCount || matches.length>1 || bots.some(x=>x.id!==b.id && x.name===b.name) ||
          matches[0]?.states.length===b.chatCount) return
      try {
        const h=unwrap(await resolve({bot:b.id},signal))
        if (h.bot!==b.name) throw new PanelError('会话归属不一致')
        inventory??={projects:[],homes:[],warnings:[],incomplete:true}
        inventory.homes=inventory.homes.filter(x=>x.bot!==b.name).concat(h)
      } catch(e) {
        failed=true
        notes.push(b.name+' · '+message(e))
      }
    })
    if (signal.aborted) return
    for (const b of bots) {
      const old = this.bots.find(x=>x.id===b.id)
      if (!freshDirectory && old && dir===this.directory) b.stale=true
      if (b.issue && old && (!old.issue || old.rows.length)) {
        b.rows = old.rows
        b.stale = true
      }
      const matches = inventory?.homes.filter(h=>h.bot===b.name)
      const unique = matches?.length===1 && bots.filter(other=>other.name===b.name).length===1
      const states = unique ? matches[0].states : undefined
      const completeStatus = freshDirectory && unique && (!inventory?.incomplete || matches[0].verified)
      b.lastChat = old?.name===b.name ? old.lastChat : undefined
      // Never count agents as chats. Avoid claiming idle on partial coverage.
      b.chat = freshDirectory && b.chatCount===0 && !states?.length && !b.hasHome ? '空闲' : !states || !states.length || (b.chatCount !== undefined && states.length > b.chatCount) ? '未知' : states.includes('working') ? '忙碌' :
        states.some(s=>s==='blocked'||s==='waiting') ? '等待' :
        completeStatus && states.length === b.chatCount && states.every(s=>s && ['done','idle','stopped','completed'].includes(s)) ? '空闲' : '未知'
      if (b.chat!=='未知') b.lastChat=b.chat
      b.chatIssue=b.chat==='未知' ? b.lastChat ? '上次'+b.lastChat+'（已过期）' :
        !states?.length ? '暂无会话状态' : states.length!==b.chatCount ? '会话覆盖不全' : '会话状态待核实' : ''
    }
    // Resolve only after every bot and page has joined the snapshot. A projected
    // latest never outranks a direct declaration, including a closed declaration.
    const claims=new Map<string,Entry[]>()
    for (const i of bots.flatMap(b=>b.rows)) for(const ref of i.direct??i.refs?.filter(r=>!i.origins?.[r])??[])
      claims.set(ref,[...(claims.get(ref)??[]),i])
    const refs = new Map<string,Entry[]>()
    for (const b of bots) for (const i of b.rows) {
      const held=(i.refs??[]).filter(ref=>i.origins?.[ref] && claims.has(ref))
      if(held.length) {
        i.refs=i.refs?.filter(ref=>!held.includes(ref))
        i.executors=i.executors?.filter(w=>!held.includes(w.ref))
        i.active=Math.max(0,i.active-held.length)
      }
      for (const ref of i.refs ?? []) refs.set(ref,[...(refs.get(ref) ?? []), i])
    }
    const projects = inventory?.projects ?? []
    const ids = new Set(projects.flatMap(p=>p.spaces.map(w=>w.id)))
    const reports:typeof this.reports=[]
    const linkFailures=new Set<string>()
    for(const [ref,owners] of claims) if(owners.length>1) {
      reports.push({owners,reason:'多个事项直接声明同一派发，已停止关联。'})
      linkFailures.add(ref)
    }
    let changed=false
    await pool([...refs],async ([ref,rows]) => {
      if (signal.aborted || linkFailures.has(ref)) return
      try {
        const origins=new Set(rows.map(i=>i.origins?.[ref]||ref))
        if (origins.size!==1 || rows.length!==1) throw new PanelError('派发来源冲突，已停止关联。')
        if (!freshDirectory || bots.some(b=>b.issue||b.stale)) throw new PanelError('事项列表不完整，无法核对归属。')
        const origin=[...origins][0]
        const excluded=[...claims.keys()].filter(k=>k!==origin)
        const lookup=async()=>unwrap(await this.api.dispatch(origin===ref?{ref}:{ref,origin,excluded},signal))
        let info:DispatchInfo
        try { info=await lookup() }
        catch (error) {
          if (signal.aborted || ['not_permitted','capability_denied','consent_required','unknown_method','too_large','invalid_params','invalid_request'].includes((error as {code?:string})?.code||'') || (error instanceof PanelError && /无权限|归属|不存在|未找到|格式/.test(error.message))) throw error
          await new Promise(resolve=>setTimeout(resolve,220))
          if (signal.aborted) return
          info=await lookup()
        }
        if (!info || typeof info.space!=='string' || !info.space) throw new PanelError('派发未返回有效工作区。')
        if (light && this.dispatches.get(ref)?.state!==info.state) changed=true
        const id=info.space
        dispatches.set(ref,info)
        if (ids.has(id)) spaces.set(id,[...new Set([...(spaces.get(id) ?? []),...rows])])
      } catch (e) {
        if (signal.aborted) return
        const code=(e as {code?:string})?.code
        const reason=e instanceof PanelError ? e.message : code==='timeout'||code==='request_timeout'?'读取超时':
          code==='too_large'?'响应过大':code==='not_permitted'||code==='capability_denied'||code==='consent_required'?'无读取权限':
          code==='rate_limited'?'请求频繁，稍后自动重试':code==='unavailable'?'插件进程暂不可用':
          code==='invalid_request'||code==='invalid_params'?'派发请求格式不兼容':code==='action_failed'?'插件未完成派发查询':
          code==='unknown_method'?'请重新打开插件':'面板暂时未收到执行状态'
        linkFailures.add(ref)
        reports.push({owners:rows,reason})
        if (/归属|冲突/.test(reason)) return
        const old=this.dispatches.get(ref)
        if (old) dispatches.set(ref,{...old,state:'unknown',stale:true})
        for (const [id,previous] of this.spaces) {
          if (ids.has(id) && previous.some(i=>i.refs?.includes(ref)))
            spaces.set(id,[...new Set([...(spaces.get(id) ?? []),...rows])])
        }
      }
    })

    if (signal.aborted) return
    if (number && bot===this.owner && number===this.expanded) {
      if (!bots.some(b=>b.id===bot)) this.collapse()
      else if (detail) {
        if (this.pending && (detail.version!==this.detail?.version || !detail.writable ||
            detail.status!==this.detail?.status || detail.context || detail.decisions.length)) {
          this.pending = ''
          this.notice = '事项已变化，请重新核对。'
        }
        this.detail = detail
        this.error = ''
      } else {
        notes.push('详情 · '+detailIssue)
        if (!this.detail) this.error = detailIssue
      }
    } else detailIssue = ''
    this.inventory = inventory
    this.projects = projects.sort((a,b)=>running(b)-running(a))
    this.directory = dir
    this.bots = bots.sort((a,b)=>Number(b.id===dir?.selected)-Number(a.id===dir?.selected))
    this.spaces = spaces
    this.dispatches = dispatches
    this.warnings = notes
    this.directoryIssue = directoryIssue
    if (this.metric.startsWith('project:') && !inventory?.incomplete && inventory && !this.projects.some(p=>'project:'+p.id===this.metric)) {
      this.home()
      this.notice='所选项目已不可用，已返回总览'
    }
    if (this.bot && !this.name(this.bot)) {
      this.choose('')
      this.notice = '所选 Bot 不可用，已返回总览'
    }
    this.pageIndex = Math.min(this.pageIndex,Math.max(0,Math.ceil(this.visible.length/this.size)-1))
    this.loaded = true
    this.reports=reports
    this.detailIssue=detailIssue
    this.linkFailures=linkFailures
    this.syncIssue = failed || detailIssue ? '部分同步失败' : ''
    if (this.scopeFailure || this.detailFailed) this.pending = ''
    if (!this.syncIssue && !light) this.synced=this.lastFull=Date.now()
    if (changed || light && detail && detail.version!==bots.find(x=>x.id===bot)?.rows.find(i=>i.number===number)?.version)
      this.deferred=true
  }
  pause() {
    this.paused = true
    this.deferred = false
    this.controller?.abort()
  }
  resume(force=false,wake=false) {
    const waking = this.paused || wake
    this.paused = false
    return waking ? this.enter() : this.refresh(force)
  }
  // A user entering a view needs a snapshot that started after the interaction.
  // Do not wait for a cancelled bridge call, which can still finish out of order.
  enter() {
    return this.sync('entry')
  }
  refresh(force = false, manual = false) {
    return this.sync(manual ? 'manual' : force ? 'settings' : 'poll')
  }
  automatic(reason:ReadCause) {
    if (reason==='entry') this.paused=false
    return this.sync(reason)
  }
  private sync(reason:ReadCause): Promise<void> {
    if (this.paused) return Promise.resolve()
    const replace = reason==='entry' || (reason==='manual' && !this.checking)
    if (this.busy || (this.flight && !replace)) {
      if (this.busy || reason==='settings' || this.controller?.signal.aborted) this.deferred = true
      return this.flight ?? Promise.resolve()
    }
    this.controller?.abort()
    this.deferred = false
    this.syncing = true
    this.checking = replace
    const controller = this.controller = new AbortController()
    this.observer?.start(reason)
    this.flight = this.load(controller.signal,reason==='poll').catch(e=>{
      if (controller.signal.aborted) return
      this.syncIssue = message(e)
      this.pending = ''
    }).finally(()=>{
      if (controller !== this.controller) return
      this.controller = this.flight = undefined
      this.checking = this.syncing = false
      this.observer?.finish(!controller.signal.aborted && !this.syncIssue)
      if (this.paused || this.busy) return
      this.render()
      if (this.deferred) return this.refresh(true)
    })
    if (!this.loaded || this.checking) this.render()
    return this.flight
  }
  choose(bot: string) {
    if (this.metric) this.setMetric('')
    if (bot === this.bot) return
    this.collapse()
    if (!this.bot) {
      const {filter,keyword,tools,pageIndex} = this
      this.context = {explicit:this.explicit,filter,keyword,tools,pageIndex,beforeSearch:this.beforeSearch}
    }
    this.bot = bot
    this.reset()
    if (!bot && this.context) {
      Object.assign(this,this.context)
      this.context = undefined
      this.pageIndex = Math.min(this.pageIndex,Math.max(0,Math.ceil(this.visible.length/this.size)-1))
    }
  }
  select(status:string) {
    if (!Object.hasOwn(this.filters,status)) return
    this.collapse()
    this.pageIndex = 0
    this.explicit=true
    this.explore.library=''
    this.filter = status
  }
  decisions(bot:string) {
    this.choose(bot)
    this.beforeSearch=undefined
    this.keyword = ''
    this.select('needs_you')
  }
  turn(next:boolean) {
    this.collapse()
    this.pageIndex = Math.max(0,Math.min(this.pageIndex+(next?1:-1),Math.ceil(this.visible.length/this.size)-1))
  }
  expand(number: number, bot = this.bot || this.visible.find(i=>i.number===number)?.bot || '',focus?:Entry) {
    if (this.busy) return Promise.resolve()
    this.collapse()
    this.spotlight=focus
    this.expanded = number
    this.owner = bot
    return this.enter()
  }
  openChat() {
    const d = this.detail
    if (!d?.chat) return
    return this.run('正在打开…', async () => {
      unwrap(await this.api.openChat({ bot: this.owner, number: d.number, chatId:d.chatId }))
      this.notice = d.homeChat?'已请求打开主聊':'已请求打开所属聊天'
    })
  }
  confirm(move: string) {
    this.pending = this.detail?.writable && this.allowed.includes(move) ? move : ''
  }
  submit() {
    const d = this.detail
    const status = this.pending
    if (!d?.writable || !this.allowed.includes(status)) return
    return this.run('正在提交…', async () => {
      unwrap(await this.api.change({ bot: this.owner, number: d.number, status, version: d.version, confirmed: true }))
      this.collapse()
      this.deferred = true
      this.notice = '事项 #' + d.number + ' 已更新'
    })
  }
}
