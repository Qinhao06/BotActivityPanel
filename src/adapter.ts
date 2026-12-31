import { digest, short, initial } from './digest'
import { itemFiles, plain } from './history'
import { labels, moves, statusText } from './model'
import { requireValue, type ReadCli, type Row } from './cli'
import type { Bot, Directory, Brief, Page, Detail, Target, HistoryTarget, DispatchTarget, Change, ActivityPage } from './protocol'

const text = (s: unknown, limit = 3000) =>
  typeof s !== 'string' ? '' : s.length <= limit ? s : s.slice(0, limit - 1) + '…'
const time = (v: unknown) => typeof v === 'number' && v > 0 && Number.isSafeInteger(v) ? v : 0
function rows(v: unknown): Row[] {
  requireValue(Array.isArray(v) && v.every(x => x && typeof x === 'object'))
  return v
}
const dispatchId=(v:unknown):v is string=>typeof v==='string' && /^ctx_[A-Za-z0-9_-]{1,120}$/.test(v)
// The link remains anchored to its first dispatch. On follow-up latest is an ID,
// never progress text. A closed item may point at another item's live assignment.
export const dispatches=(item:Row):Row[]=>rows(item.links??[]).filter(l=>l.kind==='dispatch').map(l=>{
  const next=typeof l.latest==='string' && l.latest.startsWith('ctx_') && l.latest!==l.ref
  const ended=['done','canceled'].includes(item.status)
  const replaced=next && item.links.some((other:Row)=>other.kind==='dispatch' && other.ref===l.latest && (!other.host || other.host==='local'))
  if (next && (ended || replaced) || ended && l.state==='working')
    return {kind:l.kind,origin:l.ref,ref:l.ref,host:l.host,agent:l.agent,state:'historical',title:'历史派发',historical:true}
  const ref=next ? dispatchId(l.ref) && dispatchId(l.latest)?l.latest:'' : l.ref
  if (next) return {origin:l.ref,ref,host:l.host,agent:l.agent,state:l.state,title:'续派记录',redirect:true,startedAt:l.startedAt,settledAt:l.settledAt}
  return {...l,ref,origin:l.ref,latest:l.latest===l.ref?null:l.latest}
})
const shortState = (s: unknown) => text(s, 64).replaceAll('-', '_')
const waiting = (item: Row) => text(item.wait?.note || item.wait?.reason || item.wait)

function brief(item: Row): Brief {
  const workers = dispatches(item)
  const status = shortState(item.status)
  const closed=['done','canceled'].includes(status)
  const latest = workers.filter(w=>w.state==='working' && w.latest)
    .sort((a,b)=>time(b.latest.at)-time(a.latest.at))[0]?.latest
  requireValue(time(item.number) && text(item.title) && status)
  return {
    created:time(item.createdAt),closed:closed?time(item.closedAt):0,
    searchWorkers:workers.flatMap((w,index)=>(!w.host||w.host==='local') && dispatchId(w.ref)?[{ref:w.ref,index}]:[]),
    number: item.number, status, version: time(item.version), title: text(item.title, 3000),
    updated: time(item.lastActivityAt || item.updatedAt),
    chatId: validChat(item.chat?.id) ? item.chat.id.replace(/^(?:chat:)?(?:orca_session_id:)?/i,'') : undefined,
    homeChat: item.chat?.kind==='home',
    revision:JSON.stringify([time(item.version),item.lastEventId,status,time(item.lastActivityAt||item.updatedAt)]),
    direct:[...new Set(workers.filter(w=>(!w.host||w.host==='local') && dispatchId(w.origin)).map(w=>String(w.origin)))],
    preview: short(initial(item) || (!closed && (latest?.text || latest?.note || latest || item.description)),item.title),
    origins:Object.fromEntries(workers.filter(w=>dispatchId(w.ref) && w.origin!==w.ref).map(w=>[w.ref,w.origin])),
    refs: [...new Set(workers.filter(w => !closed && w.state === 'working' && (!w.host || w.host === 'local') &&
      typeof w.ref === 'string' && /^ctx_[A-Za-z0-9_-]{1,120}$/.test(w.ref)).map(w => String(w.ref)))],
    readableWorker: workers.map((w,index)=>({w,index})).find(({w})=>
      (!w.host || w.host==='local') && typeof w.ref==='string' && /^ctx_[A-Za-z0-9_-]{1,120}$/.test(w.ref))?.index??false,
    workerCount: workers.length, active: workers.filter(w => !closed && w.state === 'working').length,
    settled:workers.length>0 && workers.every(w=>w.state==='completed' && time(w.settledAt)),
    executors:workers.flatMap((w,index)=>!closed && w.state==='working' && (!w.host || w.host==='local') &&
      typeof w.ref==='string' && /^ctx_[A-Za-z0-9_-]{1,120}$/.test(w.ref) ?
      [{ref:w.ref,agent:text(w.agent,48)||'执行者',index}]:[])
  }
}

export function eventOrder(a:Row,b:Row){
  return time(a.at)-time(b.at) || String(a.id||'').localeCompare(String(b.id||''),'en',{numeric:true})
}
function detail(item: Row, activity: Row[], writable: boolean): Detail {
  const q = item.question
  const decisions = rows(q?.decisions ?? [])
  const workers = dispatches(item)
  const events = activity.filter(e=>e.data?.text || e.data?.note || e.kind==='status').sort((a,b)=>time(b.at)-time(a.at))
  const progress=events.find(e=>e.kind==='commented' && e.data?.text)
  events.splice(12)
  if (progress && !events.includes(progress)) events.push(progress)
  const summary = brief(item)
  const eventNames: Record<string, string> = {
    made: '创建事项', commented: '评论', linked: '添加关联', status: '状态变化', edited: '编辑事项'
  }
  return {
    ...summary,
    description: text(item.description), doneMeans: text(item.doneMeans,Number.MAX_SAFE_INTEGER), wait: waiting(item),
    closeNote: text(item.closeNote?.text || item.closeNote),
    context: text(q?.text || q?.gist || q),
    decisions: decisions.slice(0, 12).map(d => ({
      question: text(d.question, 500),
      choices: rows(d.replies ?? []).slice(0, 12).map(r =>
        (r.recommended ? '推荐 · ' : '') + text(r.label, 160) + (r.detail ? ' ｜ ' + text(r.detail, 180) : ''))
    })),
    workers: workers.map(w => ({
      ref: (!w.host || w.host==='local') && typeof w.ref==='string' && /^ctx_[A-Za-z0-9_-]{1,120}$/.test(w.ref) ? w.ref : undefined,
      title: text(w.title, 220) || '执行任务', agent: text(w.agent, 60), state: text(w.state, 60) || '未知',
      latest: text(w.latest?.text || w.latest?.note || w.latest || w.reason, 500),
      report: text(w.report?.body || w.report?.subject, 750),
      at: time(w.latest?.at || w.settledAt || w.startedAt)
    })),
    events: events.map(e => ({
      at: time(e.at),
      kind: Object.hasOwn(eventNames, e.kind) ? eventNames[e.kind] : text(e.kind, 60),
      text: e.kind === 'status' ? [e.data?.from, e.data?.to].filter(Boolean)
        .map(x => statusText(shortState(x))).join(' → ') : plain(text(e.data?.text || e.data?.note, 1000))
    })),
    chat: validChat(item.chat?.id), writable: writable && summary.version > 0,
    limited: decisions.length > 12 || decisions.some(d => d.replies?.length > 12)
  }
}
function validChat(id: unknown): id is string {
  return typeof id === 'string' && /^(?:chat:)?(?:orca_session_id:)?[a-z0-9][a-z0-9_-]{1,127}$/i.test(id)
}

export function createAdapter(run: ReadCli, recent?: Bot[]) {
  async function catalog() {
    const result = await run('list')
    const local = rows(result.bots).filter(b =>
      !b.server && !b.on && !b.onClient && !b.remote && (!b.host || b.host === 'local'))
    const bots: Bot[] = local.map(b => {
      requireValue(typeof b.id === 'string' && b.id && typeof b.name === 'string' &&
        b.name && !b.name.startsWith('-') && b.name.length < 250)
      // The home chat is already part of this count. Never infer it from activity.
      const count = b.chats?.count
      return { id: b.id, name: b.name, paused: b.paused === true, hasHome:b.chats?.home===true,
        chatCount: Number.isSafeInteger(count) && count >= 0 ? count : undefined }
    })
    const unique = new Map(bots.map(b => [b.id, b]))
    return { bots: [...unique.values()], unreachable: (result.unreachable?.length || 0) +
      result.bots.length - bots.length, incomplete:!!(result.truncated || result.nextCursor ||
        result.totalCount > result.bots.length) }
  }
  async function directory(config: string): Promise<Directory> {
    const { bots, unreachable, incomplete } = await catalog()
    let found: Bot | undefined
    let source = ''
    if (config) {
      const matches = bots.filter(b => b.name === config)
      found = matches.length === 1 ? matches[0] : undefined
      source = found ? '默认设置' : '默认 Bot 不可用，请重新选择'
    } else if (bots.length) {
      const current = await run('item', 'list', '--limit', '1').catch(() => null)
      found = bots.find(b => b.id === current?.botId)
      source = '当前会话'
      if (!found && bots.length === 1) {
        found = bots[0]
        source = '本机唯一'
      }
    }
    return { bots, unreachable, incomplete, selected: found?.id ?? '', source: found || config ? source : '请选择 Bot' }
  }
  async function lookup(id: string, roster?: Bot[]) {
    const bots = roster ?? (await catalog()).bots
    const bot = bots.find(b => b.id === id)
    requireValue(bot, '此 Bot 不可用或无权限，请刷新列表。')
    requireValue(bots.filter(b => b.name === bot.name).length === 1, '存在同名 Bot，无法确认身份。')
    return bot
  }
  async function list(botId: string, filter: string, cursor: string): Promise<Page> {
    const bot = await lookup(botId,recent)
    requireValue(filter === 'all' || filter === 'open' || Object.hasOwn(labels, filter))
    requireValue(typeof cursor === 'string' && cursor.length < 4096 && !cursor.startsWith('-'))
    const flags = filter === 'open' ? [] : filter === 'all' ? ['--all'] : ['--status', filter.replaceAll('_', '-')]
    const result = await run('item', 'list', '--bot', bot.name, '--limit', '100', ...flags,
      ...(cursor ? ['--cursor', cursor] : []))
    requireValue(result.botId === bot.id, 'Bot 身份不匹配，请刷新。')
    const counts: Record<string, number> = {}
    // CLI counts span pages and filters. Missing closed counts must not be derived from a page.
    if (result.counts && typeof result.counts === 'object' && !Array.isArray(result.counts)) {
      for (const key of Object.keys(labels)) {
        const n = result.counts[key]
        if (Number.isSafeInteger(n) && n >= 0) counts[key] = n
        else if (n === undefined && key !== 'done' && key !== 'canceled') counts[key] = 0
      }
    }
    const next = result.nextCursor ?? ''
    requireValue(typeof next === 'string' && next.length < 4096 && !next.startsWith('-') &&
      (!result.truncated || next), '分页信息异常，事项可能不完整。')
    const items = rows(result.items).map(item => {
      requireValue(!item.owner?.botId || item.owner.botId === bot.id, '事项归属不匹配。')
      return brief(item)
    })
    return { items, next, counts }
  }
  async function show(target: Target) {
    requireValue(time(target.number))
    const bot = await lookup(target.bot,recent)
    const result = await run('item', 'show', String(target.number))
    const item = result.item
    requireValue(item?.owner?.botId === bot.id && item.number === target.number, '事项与当前 Bot 不匹配，请刷新。')
    return { bot, item, events: rows(result.events ?? []) }
  }
  async function ownChat(item: Row) {
    if (!validChat(item.chat?.id)) return false
    // --here is scoped by Orca to the calling chat. Fail closed without that identity.
    // Avoid bot chats, whose output includes excerpts from unrelated conversations.
    const seen = new Set<string>()
    let cursor = ''
    do {
      seen.add(cursor)
      const r = await run('item','list','--here','--limit','100',...(cursor ? ['--cursor',cursor] : [])).catch(()=>null)
      if (!r || r.botId !== item.owner.botId || !Array.isArray(r.items)) return false
      if (r.items.some((i: Row) => i?.number === item.number && i.chat?.id === item.chat.id)) return true
      cursor = r.nextCursor
    } while (typeof cursor === 'string' && cursor && !cursor.startsWith('-') && cursor.length < 4096 &&
      !seen.has(cursor) && seen.size < 1000)
    return false
  }
  return {
    directory, list, show, lookup:(id:string)=>lookup(id,recent),
    source:show,
    async summarize(target: Target & {revision:string}) {
      const source=await show(target)
      requireValue(brief(source.item).revision===target.revision)
      return digest(source)
    },
    async read(target: Target) {
      const { item, events } = await show(target)
      const data=detail(item, events, !item.question && moves(shortState(item.status)).length > 0 && await ownChat(item))
      data.files=await itemFiles({item,events})
      data.digest=await digest({item,events},data.files)
      return data
    },
    async conversation(target: HistoryTarget) {
      const result = await show(target)
      const {item} = result
      requireValue(item.version===target.version && time(target.version),
        '事项状态或版本已变化，请重新打开详情。')
      requireValue(validChat(item.chat?.id) && brief(item).chatId===target.chatId,
        '无法核实原会话，请重新打开详情。')
      return result
    },
    async activity(target:Target & {version:number;offset:number;sourceAt?:number;event?:string}):Promise<ActivityPage> {
      const {item,events}=await show(target)
      requireValue(item.version===target.version && time(target.version),'事项已变化，请重新打开详情。')
      const names:Record<string,string>={made:'创建事项',commented:'评论',linked:'添加关联',status:'状态变化',edited:'编辑事项'}
      const parts:ActivityPage['parts']=[]
      const positions:number[]=[]
      for (const e of events.sort(eventOrder)) {
        if(e.hidden||e.private||e.internal||e.presentation||e.data?.hidden||e.data?.private||e.data?.internal||e.data?.presentation)continue
        if(target.event && target.event===e.id)positions.push(parts.length)
        const d=e.data??{}
        const value=e.kind==='status' ? [d.from,d.to].filter(Boolean).map(s=>statusText(shortState(s))).join(' → ')+(typeof d.note==='string'?'\n'+d.note:'') :
          [d.text,d.note,d.title,d.description,d.doneMeans].filter(v=>typeof v==='string' && v).join('\n\n')
        const kind=Object.hasOwn(names,e.kind)?names[e.kind]:'事项动态'
        let pos=0
        do {
          let end=pos+12000
          if (/[\uD800-\uDBFF]/.test(value.charAt(end-1))) end--
          parts.push({at:time(e.at),kind,text:value.slice(pos,end),continued:!!pos})
          pos=end
        } while (pos<value.length)
      }
      if(target.event)requireValue(positions.length===1,'原活动已变化，请重新打开事项。')
      const matches=target.event?positions:target.sourceAt?parts.flatMap((p,n)=>p.at===target.sourceAt && p.kind==='评论' && !p.continued?[n]:[]):[]
      const anchor=matches.length===1?matches[0]:undefined
      const offset=anchor===undefined?target.offset:Math.floor(anchor/10)*10
      requireValue(Number.isSafeInteger(offset) && offset>=0 && offset<=parts.length)
      return {offset,anchor,parts:parts.slice(offset,offset+10),next:offset+10<parts.length?offset+10:0,total:parts.length}
    },
    async execution(target: DispatchTarget) {
      const {item,events} = await show(target)
      const links=dispatches(item).filter(w=>w.ref===target.ref)
      requireValue(item.version===target.version && time(target.version) &&
        typeof target.ref==='string' && /^ctx_[A-Za-z0-9_-]{1,120}$/.test(target.ref) &&
        links.length===1 && (!links[0].host || links[0].host==='local'),
        '无法核实本机执行任务归属，请重新打开详情。')
      const link=links[0]
      if(link.historical || link.redirect) {
        link.open=item.status==='in_progress'
        link.tip=item.links.find((l:Row)=>l.kind==='dispatch' && l.ref===link.ref)?.latest
        link.periods=events.filter(e=>e.kind==='status' && time(e.at)).map(e=>({at:e.at,from:e.data?.from,to:e.data?.to}))
      }
      return link
    },
    async focusHome(target:{bot:string;chatId:string}){
      const bot=await lookup(target.bot)
      const message='无法核对当前主聊，请刷新。'
      requireValue(bot.hasHome && bot.chatCount===1 && validChat(target.chatId),message)
      const r=await run('chats','--bot',bot.name)
      const current=rows(r.chats).filter(c=>c.closed===false)
      requireValue(!r.nextCursor && !r.truncated && r.bot===bot.name && current.length===1 && current[0].home===true &&
        validChat(current[0].id) && current[0].id.replace(/^(?:chat:)?(?:orca_session_id:)?/i,'')===target.chatId,message)
      const opened=await run('chats','open',current[0].id,'--bot',bot.name,'--focus')
      requireValue(opened.focused!==false && opened.opened!==false,'未能切换到主聊。')
      return true
    },
    async open(target: Target & {chatId?:string}) {
      const { bot, item } = await show(target)
      requireValue(validChat(item.chat?.id), '该事项没有可打开的所属会话。')
      requireValue(target.chatId===undefined || brief(item).chatId===target.chatId, '所属会话已变化，请重新打开详情。')
      const opened = await run('chats', 'open', item.chat.id, '--bot', bot.name, '--focus')
      requireValue(opened.focused!==false && opened.opened!==false, '未能切换到所属会话，请在对应 Bot 中查看。')
      return true
    },
    async change(input: Change) {
      requireValue(input.confirmed === true && time(input.version), '请先核对并确认变更。')
      const { item } = await show(input)
      requireValue(item.version === input.version, '事项版本已变化，请刷新后重新确认。')
      requireValue(!item.question && moves(shortState(item.status)).includes(input.status), '不支持此状态变更。')
      requireValue(await ownChat(item), '无权限，请在所属 Bot 会话内处理。')
      await run('item', 'set', String(input.number), '--expected-version', String(input.version),
        '--status', input.status.replaceAll('_', '-'))
      return true
    }
  }
}
