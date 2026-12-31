import { createHash } from 'node:crypto'
import {eventOrder} from './adapter'
import {requireValue,type ReadCli,type Row} from './cli'
import {short} from './digest'
import {attachments,indexed,publicMessage,type Observers} from './history'
import {dispatchTime,executionHistory} from './execution'
import {statusText} from './model'
import type {Lines,Point} from './protocol'

const valid=(v:unknown):v is string=>typeof v==='string'&&/^ctx_[a-z0-9_-]{1,120}$/i.test(v)
const time=(v:any)=>Number.isSafeInteger(v)&&v>0?v:0
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
function clean(t:unknown){
  if(typeof t!=='string'||!publicMessage({kind:'message',role:'assistant',text:t})||
    /(?:^|\s)(?:task_|ctx_|run_|structworker_)|<[^>]*(?:system|instructions?)|^\s*(?:\{|\[Orca|---|\/Users\/)/i.test(t))return ''
  return short(t,'',88)
}
export function mainPoints(item:Row,events:Row[]){
  const points:Point[]=[],seen=new Set<string>()
  for(const e of [...events].sort(eventOrder)){
    if(!time(e.at)||e.hidden||e.private||e.internal||e.presentation||e.data?.hidden||e.data?.private||e.data?.internal)continue
    const event=/^e[0-9]+$/.test(e.id)?e.id:undefined
    if(event&&seen.has(event))continue
    if(event)seen.add(event)
    const d=e.data||{}
    let kind='',text=''
    if(e.kind==='made')kind='创建事项'
    if(e.kind==='status'&&typeof d.to==='string'){
      kind=['done','canceled'].includes(d.from)?'重新开启':statusText(d.to.replaceAll('-','_'))
      text=clean(d.note)
    }
    if(e.kind==='commented'){
      text=clean(d.text)
      if(!text)continue
      kind=e.actor?.kind==='bot'&&e.actor.botId===item.owner?.botId?'进展':'记录'
    }
    if(!kind)continue
    if(text&&points.at(-1)?.text===text)text=''
    if(!text&&e.kind==='commented')continue
    points.push({at:e.at,kind,text,...event?{event,mode:'activity'}:{}})
  }
  if(!points.some(p=>p.kind==='创建事项')&&time(item.createdAt))points.unshift({at:item.createdAt,kind:'创建事项',text:''})
  return points
}
type Native={id:string;path:string;turn:string;at:number;kind:string}
type Anchor={turn:string;at:number;refs:number[];files:string[]}
export function observations(){
  const acts:Native[]=[],anchors:Anchor[]=[],users=new Map<string,number[]>(),explicit=new Map<string,Set<number>>()
  const watch:Observers={
    activity(m,at,turn){
      if(!turn||m.private||m.hidden||m.internal||m.presentation||!time(at)||!['started','completed','failed','cancelled','canceled','interacted','stopped'].includes(m.kind)||
        !/^[0-9a-f-]{32,40}$/i.test(m.agent_thread_id)||typeof m.agent_path!=='string'||
        !/^\/root(?:\/[\p{L}\p{N}_.-]{1,64}){1,10}$/u.test(m.agent_path))return
      if(acts.length<3000)acts.push({turn,at,id:m.agent_thread_id,kind:m.kind,path:m.agent_path})
    },
    message(text,at,turn,phase){
      if(phase==='user'){users.set(turn,[...(users.get(turn)||[]),at]);return}
      const refs=[...new Set(Array.from(text.matchAll(/(?:^|[^a-z0-9_])item:(\d+)(?!\d)/gi),m=>Number(m[1])))]
      if(refs.length)explicit.set(turn,new Set([...(explicit.get(turn)||[]),...refs]))
      if(phase!=='final_answer')return
      const files=attachments({item:{},events:[{data:{text}}]}).map(f=>hash(f.name))
      if(refs.length||files.length)anchors.push({turn,at,refs,files})
    }
  }
  return {acts,anchors,users,explicit,watch}
}
// Cache only linkage metadata, timestamps and one-way filename digests, never chat text.
const homes=new Map<string,{at:number;batch:ReturnType<typeof observations>}>()
async function home(run:ReadCli,item:Row,signal:AbortSignal){
  const id=item.chat?.id?.replace(/^(?:chat:)?(?:orca_session_id:)?/i,'')
  if(!id||!item.owner?.botId)return
  const key=JSON.stringify([item.owner.botId,item.owner.name,id]),cached=homes.get(key)
  if(cached&&Date.now()-cached.at<20000)return cached.batch
  const batch=observations()
  if(!await indexed(run,item,id,signal,new Map(),batch.watch)||signal.aborted)return
  homes.set(key,{at:Date.now(),batch})
  if(homes.size>12)homes.delete(homes.keys().next().value!)
  return batch
}
export function matchTurn(batch:ReturnType<typeof observations>,item:Row,events:Row[]){
  const deliveries=events.filter(e=>e.kind==='commented'&&e.actor?.kind==='bot'&&
    e.actor.botId===item.owner.botId&&!e.hidden&&!e.private&&!e.internal&&!e.presentation&&!e.data?.hidden&&!e.data?.private&&!e.data?.internal)
  // A filename alone is ambiguous. Require it in the owner's structured
  // hand-off on this item, within this public turn, near confirmed closure.
  const matches=batch.anchors.filter(a=>{
    if(a.refs.length)return a.refs.length===1&&a.refs[0]===item.number
    if(!item.closedAt||!a.files.length)return false
    const ask=batch.users.get(a.turn)?.[0]
    return !!ask&&deliveries.some(e=>e.at>=ask&&e.at<=a.at&&Math.abs(e.at-item.closedAt)<300000&&
      attachments({item:{},events:[e]}).some(f=>/\.(pdf|html?|zip|md)$/i.test(f.name)&&a.files.includes(hash(f.name))))
  })
  if(matches.length!==1)return
  const a=matches[0],asks=batch.users.get(a.turn)
  if(!asks||asks.length!==1||!time(asks[0])||asks[0]>a.at||a.at<item.createdAt||
    (item.closedAt&&Math.abs(item.closedAt-a.at)>300000)||
    [...(batch.explicit.get(a.turn)||[])].some(n=>n!==item.number))return
  return {turn:a.turn,start:asks[0],end:a.at}
}
type Route=Pick<Point,'mode'|'branch'|'segment'>
export function nativePoints(out:Lines,list:Native[],base:string,depth:number,route:Route,ended:boolean){
  const groups=new Map<string,Native[]>()
  for(const a of [...list].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id))){
    const k=a.turn+'|'+a.id
    if(!groups.has(k))groups.set(k,[])
    const rows=groups.get(k)!
    if(!rows.some(b=>b.at===a.at&&b.kind===a.kind))rows.push(a)
  }
  const parents=new Map<string,string[]>()
  let seq=0
  for(const rows of [...groups.values()].sort((a,b)=>a[0].path.split('/').length-b[0].path.split('/').length||a[0].at-b[0].at)){
    const first=rows[0],parts=first.path.split('/'),label=parts.pop()!
    const parent=parts.length===2?[base]:parents.get(first.turn+'|'+parts.join('/'))
    if(!parent||parent.length!==1||rows.some(a=>a.path!==first.path)){out.partial=true;continue}
    const name='子线 '+(++seq)+' · '+label,key=first.turn+'|'+first.path
    const start=rows.find(a=>a.kind==='started'||a.kind==='interacted')
    const end=rows.filter(a=>a!==start&&a.kind!=='started'&&a.kind!=='interacted').at(-1)
    if(!start||end&&end.at<start.at||rows.some(a=>a.at<start.at)){out.partial=true;continue}
    parents.set(key,[...(parents.get(key)||[]),name])
    out.native++;out.children++
    if(end)out.finished++
    else if(!ended)out.active++
    else out.partial=true
    const line={name,parent:parent[0],depth:depth+parts.length-1,lane:seq,...route}
    out.points.push({...line,at:start.at,kind:start.kind==='interacted'?'继续':end?'启动':ended?'结束未核实':'执行中',text:''})
    if(end)out.points.push({...line,at:end.at,kind:end.kind==='completed'?'完成':end.kind==='failed'?'失败':'已停止',text:''})
  }
}
export function emptyLines():Lines{return {points:[],children:0,workers:0,rounds:0,active:0,finished:0,partial:false,native:0}}
export function order(points:Point[]){
  const rank=(x:Point)=>x.kind==='收到请求'?-2:x.kind==='创建事项'?-1:
    !x.depth&&['已完成','已取消'].includes(x.kind)?100:/完成|失败|已停止/.test(x.kind)?50-(x.depth||0):x.depth||0
  return points.sort((a,b)=>a.at-b.at||rank(a)-rank(b))
}
export async function addHome(out:Lines,run:ReadCli,item:Row,events:Row[],signal:AbortSignal){
  const batch=await home(run,item,signal)
  if(!batch)return
  const a=matchTurn(batch,item,events)
  if(!a)return
  const activities=batch.acts.filter(x=>x.turn===a.turn&&x.at>=a.start&&x.at<=a.end)
  if(!activities.length)return
  out.points.push({kind:'收到请求',text:'',at:a.start,mode:'chat',pinAt:a.start})
  nativePoints(out,activities,'主线',0,{},true)
  out.points.push({kind:'主聊回复',text:'',at:a.end,mode:'chat',pinAt:a.end})
}

const unverified='未核实子任务归属，请重新打开时间线。'
export function memo(run:ReadCli):ReadCli{
  const requests=new Map<string,Promise<Row>>()
  return (...args)=>{
    if(args[0]!=='orchestration'||!['worker-show','task-list','worker-list'].includes(args[1]))return run(...args)
    const key=JSON.stringify(args)
    if(!requests.has(key))requests.set(key,run(...args))
    return requests.get(key)!
  }
}
export async function record(run:ReadCli,id:string){
  requireValue(valid(id),unverified)
  const result=await run('orchestration','worker-show','--dispatch',id,'--full')
  const d=result.dispatch,p=result.projection
  requireValue(d?.id===id&&d.hostScope?.kind==='local'&&(!d.hostScope.hostId||d.hostScope.hostId==='local')&&
    p?.dispatchId===id&&p.host?.kind==='local'&&(!p.host.id||p.host.id==='local')&&
    p.workspace?.id&&(!result.worker?.worktreeId||result.worker.worktreeId===p.workspace.id)&&
    /^task_[a-z0-9_-]+$/i.test(d.taskId)&&p.taskId===d.taskId&&/^run_[a-z0-9_-]+$/i.test(d.runId)&&p.runId===d.runId,unverified)
  const start=dispatchTime(d.dispatchedAt||d.createdAt),end=d.completedAt?dispatchTime(d.completedAt):0
  const session=/^structured:([a-z0-9_-]{1,128})$/i.exec(d.processIncarnation)?.[1]
  requireValue(start>0&&(!d.completedAt||end>=start)&&(!session||!d.assigneePaneKey||
    String(d.assigneePaneKey).startsWith('structured-agent-session-'+session+':')),unverified)
  return {id,d,p,start,end,session,space:p.workspace.id,run:d.runId,agent:[p.provider?.id,result.worker?.startOptions?.agent].find(x=>typeof x==='string'&&/^(codex|claude|gemini|opencode|cursor)$/i.test(x))||'Worker'}
}
type Rec=Awaited<ReturnType<typeof record>>
function parentId(p:Row){
  const v=p.parent
  return typeof v==='string'?v:(v?.dispatchId||v?.creatorDispatchId||v?.id)
}
function matchesParent(p:Row,r:Rec){
  // The host's list projects the parent Task, while the full durable
  // dispatch identifies its exact creator. Neither replaces the other.
  const id=parentId(p),task=p.parent?.taskId
  return !!(id||task)&&(!id||id===r.id)&&(!task||task===r.d.taskId)
}
export function edge(a:Rec,b:Rec,claims:Set<string>){
  return a.id!==b.id && b.d.creatorDispatchId===a.id && matchesParent(b.p,a)&&
    b.d.depth===a.d.depth+1&&b.run===a.run&&!claims.has(b.id)&&
    b.start>=a.start && (!a.end||b.start<=a.end) && (!b.session||b.session!==a.session)
}
function segments(link:Row):string[]{
  return link.segments?.length?link.segments.map((s:Row)=>s.ref):[link.ref]
}
function childLink(child:Rec){
  return {ref:child.id,origin:child.id,startedAt:child.start,settledAt:child.end,
    host:'local',hardEnd:true,session:child.session,space:child.space,agent:child.agent}
}
// Never authorize a read from the rendered graph. Prove each hop again from
// the child's durable creator and a verified segment of the selected item.
export async function descendant(run:ReadCli,link:Row,id:string,claims:Set<string>){
  const roots=new Set(segments(link)),seen=new Set<string>()
  requireValue(!claims.has(id)&&!roots.has(id),unverified)
  const child=await record(run,id)
  let cur=child
  for(let depth=0;depth<10;depth++){
    requireValue(!seen.has(cur.id)&&!roots.has(cur.id),unverified)
    seen.add(cur.id)
    const parent=await record(run,cur.d.creatorDispatchId)
    requireValue(edge(parent,cur,claims),unverified)
    if(roots.has(parent.id))return childLink(child)
    cur=parent
  }
  throw Error(unverified)
}
async function directory(run:ReadCli,id:string){
  const entries=new Map<string,Row>(),seen=new Set<string>()
  let cursor=''
  for(let page=0;page<8;page++){
    const r=await run('orchestration','worker-list','--run',id,'--full',...(cursor?['--cursor',cursor]:[]))
    requireValue(r.scope?.run===id&&Array.isArray(r.workers),unverified)
    for(const row of r.workers){
      if(row.runId!==id||!valid(row.dispatchId)||!row.projection?.parent)continue
      const prior=entries.get(row.dispatchId)
      requireValue(!prior||parentId(prior.projection)===parentId(row.projection)&&prior.projection.parent.taskId===row.projection.parent.taskId&&prior.taskId===row.taskId,unverified)
      entries.set(row.dispatchId,row)
    }
    if(!r.page?.hasMore)return [...entries.values()]
    cursor=r.page.nextCursor
    requireValue(typeof cursor==='string'&&cursor&&!cursor.startsWith('-')&&cursor.length<32000&&!seen.has(cursor),unverified)
    seen.add(cursor)
  }
  throw Error(unverified)
}
function status(r:Rec){
  if(r.end)return r.p.outcome==='succeeded'?'完成':r.p.outcome==='failed'?'失败':'已结束'
  if(r.p.liveness?.verdict==='live'&&!r.d.capabilityRevokedAt)
    return ['waiting','blocked'].includes(r.p.stage?.activity)?'等待':r.p.stage?.activity==='working'?'执行中':'已派发'
  return '待核实'
}
export async function addWorkers(out:Lines,run:ReadCli,link:Row,index:number,claims:Set<string>,signal:AbortSignal,summary:boolean){
  const refs=segments(link)
  if(link.incomplete)out.partial=true
  const visited=new Set<string>()
  const counters=new Map<string,number>()
  const mode='work-'+index
  const rootName='执行 '+(index+1)
  const results=new Map<number,string>()
  const observed=new Map<number,ReturnType<typeof observations>>()
  if(!summary){
    try{
      const history=await executionHistory(run,{...link,observe:(m:Row,at:number,turn:string,n:number)=>{
        if(!observed.has(n))observed.set(n,observations())
        observed.get(n)!.watch.activity(m,at,turn)
      }},signal)
      for(const m of history.messages)if(m.verifiedFinal)results.set(m.segment||0,clean(m.text))
    }catch{out.partial=true}
  }
  async function visit(r:Rec,path:string,depth:number,parent:string,round:number,latest=true){
    if(signal.aborted||depth>10||visited.has(r.id)||visited.size>=48){out.partial=true;return}
    visited.add(r.id)
    const agent=r.agent==='Worker'&&depth===1?link.agent||r.agent:r.agent
    const name=depth===1?rootName+' · '+agent:'子线 '+path+' · '+agent
    const route:Route=depth===1?{mode,segment:round}:{mode,branch:r.id,segment:0}
    const line={name,parent,depth,lane:Number(path.split('.').at(-1))+depth-1,...route}
    let title=''
    if(!summary)try{
      const tasks=await run('orchestration','task-list','--run',r.run)
      const matches=tasks.tasks?.filter((t:Row)=>t.id===r.d.taskId&&(!t.dispatchId||t.dispatchId===r.id))
      if(tasks.runId===r.run&&matches?.length===1)title=clean(matches[0].title)
    }catch{/* name and task status remain independently verified */}
    const state=status(r)
    if(depth>1&&r.session&&!r.end&&state!=='待核实'){
      out.sessions??=[]
      out.sessions.push({space:r.space,session:r.session,start:r.start})
    }
    if(depth>1){if(!round)out.children++}
    else if(round>0)out.rounds++
    else out.workers++
    if(depth>1?latest:round===refs.length-1){
      if(r.end)out.finished++
      else if(state!=='待核实')out.active++
    }
    const kind=round?'续派 '+(round+1):'派发'
    out.points.push({...line,at:r.start,kind:r.end?kind:kind+' · '+state,text:title})
    const progress=clean(r.d.progressNote),at=dispatchTime(r.d.progressUpdatedAt)
    if(progress&&at>=r.start&&(!r.end||at<r.end)&&!r.end)out.points.push({...line,kind:'进展',at,text:progress})
    let result=depth===1?results.get(round)||'':''
    if(depth>1&&!summary&&r.end&&visited.size<=8){
      try{
        const batch=observations()
        const h=await executionHistory(run,{...childLink(r),observe:batch.watch.activity},signal)
        nativePoints(out,batch.acts,name,depth,{},true)
        result=clean(h.messages.filter(m=>m.verifiedFinal).at(-1)?.text)
      }catch{out.partial=true}
    }
    if(r.end)out.points.push({...line,at:r.end,kind:state,text:result})
    if(depth===1&&observed.has(round))nativePoints(out,observed.get(round)!.acts,name,depth,{},!!r.end)
    const rows=await directory(run,r.run).catch(()=>{out.partial=true;return []})
    const kids=rows.filter(row=>matchesParent(row.projection,r)).sort((a,b)=>a.dispatchId.localeCompare(b.dispatchId))
    const confirmed:Rec[]=[]
    for(const row of kids){
      if(signal.aborted||visited.size+confirmed.length>=48){out.partial=true;break}
      try{
        const child=await record(run,row.dispatchId)
        requireValue(edge(r,child,claims)&&row.taskId===child.d.taskId,unverified)
        confirmed.push(child)
      }catch{out.partial=true}
    }
    // A continuation needs two independently proven edges to this exact
    // parent, plus an unbroken, non-overlapping, same-session follow-up.
    const lanes=new Map<string,{path:string;round:number}>(),continued=new Set<string>()
    confirmed.sort((a,b)=>a.start-b.start||a.id.localeCompare(b.id))
    for(const c of confirmed){
      const before=confirmed.find(x=>x.id===c.d.followUpOf),prev=before&&lanes.get(before.id)
      if(before&&prev&&before.end&&before.end<=c.start&&c.session&&before.session===c.session&&
         before.space===c.space&&confirmed.filter(x=>x.d.followUpOf===before.id).length===1){
        lanes.set(c.id,{path:prev.path,round:prev.round+1})
        continued.add(before.id)
      }else{
        const n=(counters.get(path)||0)+1
        counters.set(path,n)
        lanes.set(c.id,{path:path+'.'+n,round:0})
      }
    }
    for(const c of confirmed){
      const lane=lanes.get(c.id)!
      await visit(c,lane.path,depth+1,name,lane.round,!continued.has(c.id))
    }
  }
  for(const [round,id] of refs.entries()){
    if(signal.aborted)break
    try{
      const r=await record(run,id)
      if(link.session)requireValue(link.session===r.session&&link.space===r.space,unverified)
      await visit(r,String(index+1),1,'主线',round)
    }catch{out.partial=true}
  }
}
