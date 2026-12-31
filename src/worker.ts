import type { OrcaWorkerApi } from 'orca/worker'
import {addHome,addWorkers,descendant,emptyLines,mainPoints,memo,order} from './lineage'
import { projectHistory, openWorkspace, focusTerminal } from './navigation'
import { openItemFile } from './history'
import type { Bot, Workspace, Previous, Thread } from './protocol'
import { inventory, dispatchSpace, resolveChats, pulse } from './inventory'
import { readAvatar } from './avatar'
import { createAdapter,dispatches as projected } from './adapter'
import { client, safe, requireValue, type Row } from './cli'
import { readHistory, openPdf, openImage } from './history'
import { executionHistory, executionImage, historicalSegments, dispatchTime } from './execution'

// The desktop bridge requires a JSON tree on *both* sides. Keep undefined
// off the wire even for optional fields returned by nested history adapters.
async function reply<T>(read:()=>Promise<T>){
  const result=await safe(read)
  return JSON.parse(JSON.stringify(result)) as typeof result
}
export default function activate(orca: OrcaWorkerApi) {
  // Share only the verified directory of this read burst. Item pages still check botId.
  // Details, conversation ownership and mutations always revalidate independently.
  let roster: Bot[] | undefined, expires = 0, directoryRead = 0
  const adapter = (signal: AbortSignal, list=false) => createAdapter((...args) =>
    client(signal)('bot', ...args),list && Date.now()<expires ? roster : undefined)
  let homes = new Map<string,string>()
  let spaces:Workspace[]=[]
  let generation = 0
  // At most three read-only titles, retained only for a quick frame recreation.
  let previous:Previous={at:0,rows:[]}
  let pendingPages=new Map<string,Previous['rows']>()
  orca.panels.handle('previous',()=>reply(async()=>Date.now()-previous.at<120000?previous:{at:0,rows:[]}))
  async function threads(bot:string,signal:AbortSignal):Promise<Thread[]> {
    const owner=await adapter(signal,true).lookup(bot)
    const r=await client(signal)('bot','chats','--bot',owner.name)
    requireValue(r.bot===owner.name && Array.isArray(r.chats) && !r.truncated && !r.nextCursor)
    const seen=new Set<string>()
    return r.chats.map((c:Row)=>{
      const chatId=String(c.id||'').replace(/^(?:chat:)?(?:orca_session_id:)?/i,'')
      requireValue(/^[a-z0-9][a-z0-9_-]{1,127}$/i.test(chatId) && !seen.has(chatId))
      seen.add(chatId)
      return {bot,chatId,home:c.home===true,title:typeof c.title==='string'?c.title.slice(0,100):''}
    })
  }
  orca.panels.handle('threads',(q,{signal})=>reply(()=>threads(q.bot,signal)))
  orca.panels.handle('thread',(q,{signal})=>reply(async()=>{
    const owner=await adapter(signal).lookup(q.bot)
    const selected=(await threads(q.bot,signal)).find(c=>c.chatId===q.chatId)
    requireValue(selected,'会话已变化或无权读取。')
    const item={owner:{name:owner.name},chat:{id:q.chatId}}
    const h=await readHistory(client(signal),{item,events:[]},q.chatId,signal,q.before,q.digest)
    return {messages:h.turns.flat().map(({images,...m})=>m),limited:h.limited||!!h.warning,earlier:h.earlier||0,digest:h.digest||'',...(h.unchanged?{unchanged:true}:{})}
  }))
  orca.panels.handle('traces',(q,{signal})=>reply(async()=>{
    requireValue(Array.isArray(q.refs) && q.refs.length>0 && q.refs.length<=3)
    return Promise.all(q.refs.map(async ref=>{
      try{
        let d:Row|undefined
        const info=await dispatchSpace(client(signal),ref,ref,[],step=>{d=step})
        const started=d && dispatchTime(d.dispatchedAt||d.createdAt)
        if(!d || !started || !info.session || signal.aborted) return null
        const parent=/^ctx_[a-z0-9_-]{1,120}$/i.test(d.followUpOf)?d.followUpOf:undefined
        return {ref,space:info.space,session:info.session,...(parent?{parent}:{}),started}
      }catch{return null}
    }))
  }))
  orca.panels.handle('inventory', (_, { signal }) => reply(async () => {
    const current = ++generation
    const next = new Map<string,string>()
    const data = await inventory(client(signal),(name,path) => next.set(name,next.has(name) ? '' : path))
    if (!signal.aborted && current===generation) {
      homes = next
      spaces=data.projects.flatMap(p=>p.spaces)
    }
    return data
  }))
  orca.panels.handle('openWorkspace',(q,{signal})=>reply(()=>openWorkspace(client(signal),spaces,q)))
  orca.panels.handle('focusTerminal',(q,{signal})=>reply(()=>focusTerminal(client(signal),spaces,q)))
  orca.panels.handle('projectHistory',(q,{signal})=>reply(()=>projectHistory(client(signal),spaces,q,signal)))
  orca.panels.handle('itemFile',(q,{signal})=>reply(async()=>{
    const source=await adapter(signal).show(q)
    return openItemFile(source,q.version,q.key,signal)
  }))
  orca.panels.handle('pulse',(_,{signal})=>reply(()=>pulse(client(signal))))
  orca.panels.handle('dispatch', (q, { signal }) => reply(() => dispatchSpace(client(signal), q.ref,q.origin,q.excluded)))
  orca.panels.handle('resolveChats', (q,{signal})=>reply(async()=>{
    const bot=await adapter(signal,true).lookup(q.bot)
    return resolveChats(client(signal),bot)
  }))
  orca.panels.handle('avatar', q => reply(() => readAvatar(homes.get(q.name))))
  orca.panels.handle('directory', (_, { signal }) => reply(async () => {
    const id=++directoryRead
    expires=0
    const value = await orca.settings.get('bot')
    const result = await adapter(signal).directory(typeof value === 'string' ? value.trim() : '')
    if (!signal.aborted && directoryRead===id && !result.incomplete) {
      pendingPages=new Map()
      roster=result.bots
      expires=Date.now()+2200
    }
    return result
  }))
  orca.panels.handle('list', (q, { signal }) => reply(async() => {
    const pages=pendingPages, at=Date.now()
    const data=await adapter(signal,true).list(q.bot,q.filter,q.cursor)
    const bot=roster?.find(b=>b.id===q.bot)
    if(bot && pages===pendingPages && !signal.aborted && !q.cursor && q.filter==='all') {
      pages.set(q.bot,data.items.slice(0,3).map(i=>({bot:bot.name,number:i.number,title:i.title.slice(0,90)})))
      if(roster?.length===pages.size)previous={at,rows:[...pages.values()].flat().sort((a,b)=>b.number-a.number).slice(0,3)}
    }
    return data
  }))
  orca.panels.handle('summaries',(q,{signal})=>reply(async()=>{
    requireValue(Array.isArray(q.items) && q.items.length>0 && q.items.length<=4)
    const bots=adapter(signal,true)
    const directory=roster && Date.now()<expires?roster:(await bots.directory(' ')).bots
    const a=createAdapter((...args)=>client(signal)('bot',...args),directory)
    const out=[]
    for(let i=0;i<q.items.length;i+=2) {
      requireValue(!signal.aborted)
      out.push(...await Promise.all(q.items.slice(i,i+2).map(t=>a.summarize(t).catch(()=>null))))
    }
    return out
  }))
  orca.panels.handle('detail', (q, { signal }) => reply(() => adapter(signal).read(q)))
  orca.panels.handle('history', (q, {signal}) => reply(async()=>{
    const source = await adapter(signal).conversation(q)
    return readHistory(client(signal),source,q.chatId,signal,q.before,q.digest)
  }))
  orca.panels.handle('activity',(q,{signal})=>reply(()=>adapter(signal).activity(q)))
  // Reading a transcript crosses a different boundary than listing it. Recheck
  // ownership independently of panel data and reject intervening direct claims.
  // A search batch shares a short-lived list of ownership claims only.
  // Every transcript still re-reads its item. Interactive opens always use fresh claims.
  type Claim={bot:string;number:number;version:number;direct:string[];refs:string[]}
  let claims:{at:number;rows:Claim[]}|undefined
  async function owners(signal:AbortSignal,scan=false){
    const at=Date.now()
    if(scan && claims && at-claims.at<8000)return claims.rows
    const dir=await adapter(signal).directory(' ')
    const message='未能核实派发归属，请查看事项活动。'
    requireValue(!dir.incomplete,message)
    const result:Claim[]=[]
    const run=client(signal)
    const a=createAdapter((...args)=>run('bot',...args),dir.bots)
    let pos=0
    await Promise.all(Array.from({length:Math.min(dir.bots.length,3)},async()=>{
      while(pos<dir.bots.length){
        const b=dir.bots[pos++]
        const seen=new Set<string>()
        let cursor=''
        do{
          requireValue(!seen.has(cursor)&&seen.size<100,message)
          seen.add(cursor)
          const page=await a.list(b.id,'all',cursor)
          for(const i of page.items)if(i.direct?.length)result.push({bot:b.id,number:i.number,version:i.version,direct:i.direct,refs:i.refs||[]})
          cursor=page.next
        }while(cursor)
      }
    }))
    if(scan&&!signal.aborted&&(!claims||claims.at<at))claims={at,rows:result}
    return result
  }
  async function verified(q:import('./protocol').DispatchTarget,signal:AbortSignal,run=memo(client(signal)),snapshot?:Claim[]) {
    const a=adapter(signal)
    const link:Row=await a.execution(q)
    const message='未能核实派发归属，请查看事项活动。'
    const others=new Set<string>()
    let owned=false
    const declared=new Set<string>()
    for(const item of snapshot??await owners(signal,q.scan===true&&!q.branch)){
      for(const ref of [...item.direct,...item.refs])declared.add(ref)
      if(item.bot===q.bot && item.number===q.number){
        requireValue(!owned && item.version===q.version && item.direct.includes(link.origin),message)
        owned=true
      }else{
        for(const ref of item.direct)others.add(ref)
        if(link.redirect)requireValue(!item.refs.includes(link.ref),message)
      }
    }
    requireValue(owned && !others.has(link.ref) && !others.has(link.origin),message)
    const chain:Row[]=[]
    const ancestry=link.redirect?await dispatchSpace(run,link.ref,link.origin,[...others],step=>chain.unshift(step)):undefined
    if(link.historical || link.redirect || link.state==='working') {
      const r=await run('orchestration','worker-show','--dispatch',link.ref,'--full')
      const d=r.dispatch,p=r.projection
      requireValue(d?.id===link.ref && p?.dispatchId===link.ref && d.hostScope?.kind==='local' &&
        (!d.hostScope.hostId || d.hostScope.hostId==='local') && p.host?.kind==='local' &&
        (!p.host.id || p.host.id==='local') && p.workspace?.id && (!r.worker?.worktreeId || r.worker.worktreeId===p.workspace.id),message)
      link.startedAt=dispatchTime(d.dispatchedAt||d.createdAt)
      link.settledAt=d.completedAt?dispatchTime(d.completedAt):0
      link.hardEnd=true
      link.session=/^structured:([a-z0-9_-]+)$/i.exec(d.processIncarnation)?.[1]
      link.space=p.workspace.id
      requireValue(!link.session || !d.assigneePaneKey || String(d.assigneePaneKey).startsWith('structured-agent-session-'+link.session+':'),message)
      requireValue(link.startedAt>0 && (link.settledAt>=link.startedAt || (!link.historical && !d.completedAt)),message)
      if(ancestry){
        requireValue(ancestry.session && ancestry.session===link.session && ancestry.space===link.space &&
          chain[0]?.id===link.origin && chain.at(-1)?.id===link.ref,message)
        link.segments=historicalSegments(chain,link.periods,others,link.open)
        requireValue(link.segments.length,message)
        link.incomplete=link.segments.length!==chain.length
        link.startedAt=link.segments[0].start
        link.settledAt=link.segments.at(-1).end
        // Never read a whole-session archive to fill a missing ancestor.
        requireValue(link.agent==='codex',message)
      }
      if(link.historical && link.session && link.agent==='codex' && link.periods.some((e:Row)=>['done','canceled'].includes(e.to))){
        // Projected links may span multiple items. Only restore the unbroken
        // prefix from our direct dispatch, ending before another owner's ref.
        const trace=await safe(()=>dispatchSpace(run,link.tip,link.origin,[],step=>chain.unshift(step)))
        if(trace.ok && trace.data.session===link.session && trace.data.space===link.space) {
          link.segments=historicalSegments(chain,link.periods,others)
          if(link.segments.length) link.settledAt=link.segments.at(-1).end
        }
        const next=chain[link.segments?.length||0]
        link.incomplete=!trace.ok || !link.segments?.length || !!(next && !others.has(next.id))
      }
    }
    if(q.previousRef!==undefined && q.previousRef!==link.ref)
      requireValue(link.segments?.some((s:Row)=>s.ref===q.previousRef),message)
    if(q.branch!==undefined)return descendant(run,link,q.branch,declared)
    return link
  }
  orca.panels.handle('lines',(q,{signal})=>reply(async()=>{
    const a=adapter(signal,true),run=memo(client(signal))
    const {item,events}=await a.source(q)
    requireValue(q.version===item.version&&Number.isSafeInteger(q.version),'事项已变化，请刷新。')
    const out=emptyLines()
    if(!q.summary)out.points=mainPoints(item,events)
    const local=projected(item)
    if(local.length){
      const snapshot=await owners(signal,!!q.summary)
      const declared=new Set(snapshot.flatMap(i=>[...i.direct,...i.refs]))
      for(const [index,w] of local.entries()){
        if(signal.aborted||index>=12){out.partial=true;break}
        try{
          const link=await verified({bot:q.bot,number:q.number,version:q.version,ref:w.ref},signal,run,snapshot)
          await addWorkers(out,run,link,index,declared,signal,!!q.summary)
        }catch{out.partial=true}
      }
    }
    if(item.chat?.id&&(!q.summary||!local.length)){
      try{await addHome(out,run,item,events,signal)}catch{out.partial=true}
    }
    order(out.points)
    if(out.points.length>240){
      out.partial=true
      out.points=[...out.points.slice(0,60),...out.points.slice(-180)]
    }
    if(q.summary)out.points=[]
    return out
  }))
  orca.panels.handle('executionHistory', (q,{signal})=>reply(async()=>{
    const link=await verified(q,signal)
    return executionHistory(client(signal),link,signal,q.before)
  }))
  orca.panels.handle('executionImage',(q,{signal})=>reply(async()=>{
    const link=await verified(q,signal)
    return executionImage(client(signal),link,q.key,signal)
  }))
  orca.panels.handle('image',(q,{signal})=>reply(async()=>{
    const source=await adapter(signal).conversation(q)
    return openImage(client(signal),source,q,signal)
  }))
  orca.panels.handle('pdf', (q, {signal}) => reply(async()=>{
    const source = await adapter(signal).conversation(q)
    return openPdf(source,q.key,signal)
  }))
  orca.panels.handle('focusHome',(q,{signal})=>reply(()=>adapter(signal).focusHome(q)))
  orca.panels.handle('openChat', (q, { signal }) => reply(() => adapter(signal).open(q)))
  orca.panels.handle('change', (q, { signal }) => reply(() => adapter(signal).change(q)))
}
