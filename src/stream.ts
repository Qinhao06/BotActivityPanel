import type { Board,Entry } from './board'
import type { Asset,ChatMessage,SessionTarget,Thread,Trace,Previous,Digest } from './protocol'
export type TargetMessage={thread:Thread}|{session:SessionTarget}|{item:Entry;ref:string;index:number}
export type Hit={source:TargetMessage;label:string;text:string;position:number;at?:number;role:string;size:number}
export const types=['全部','PDF','图片','压缩包','代码','其他']
export const latest=(i:Entry)=>i.closed||i.updated
export const byDate=(a:Entry,b:Entry)=>latest(b)-latest(a)||b.number-a.number||a.bot.localeCompare(b.bot)
export function day(at:number,now=new Date()){
  if(!at || !Number.isFinite(at))return '日期未知'
  const d=new Date(at),today=new Date(now.getFullYear(),now.getMonth(),now.getDate())
  const yesterday=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1)
  if(d.toDateString()===today.toDateString())return '今天'
  if(d.toDateString()===yesterday.toDateString())return '昨天'
  return at<+yesterday?'更早':d.toLocaleDateString('zh-CN')
}
export function elapsed(start?:number,now=Date.now()){
  if(!start || !Number.isSafeInteger(start) || start>now || start<1)return ''
  const n=Math.floor((now-start)/60000)
  return !n?'不足 1 分钟':n<60?n+' 分钟':Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分':'')
}
export function category(a:Asset) {
  if(a.label==='GitHub 仓库'||/\.(?:tsx?|jsx?|mjs|py|go|rs|swift|java|css|vue|sh|cpp|c|html?)$/i.test(a.name))return '代码'
  if(/\.pdf$/i.test(a.name))return 'PDF'
  if(a.group==='截图与图片'||/\.(png|jpe?g|webp|gif)$/i.test(a.name))return '图片'
  return /\.(zip|tar|tgz|gz|rar|7z)$/i.test(a.name)?'压缩包':'其他'
}
export function excerpt(text:string,q:string){
  const s=text.replace(/\s+/g,' ').trim()
  const i=s.toLowerCase().indexOf(q.trim().toLowerCase().replace(/\s+/g,' '))
  if(i<0)return ''
  const start=Math.max(i-22,0),end=i+q.length+36
  return (start?'…':'')+s.slice(start,end)+(end<s.length?'…':'')
}
export function itemMatch(i:Entry,d:Digest|undefined,q:string,name:string){
  if(!q.trim() || /^#?\d+$/.test(q.trim()))return
  const fields=[['标题',i.title],['摘要',d?.summary||''],['简述',i.preview],['Bot',name],...(d?.assets||[]).map(a=>['附件',a.name])]
  for(const [label,text] of fields){
    const value=excerpt(text,q)
    if(value)return {label,value}
  }
}
export function messageMatch(m:ChatMessage,q:string) {
  if(!['user','progress','reply','final'].includes(m.role) ||
    /(?:You said in chat:|^用户(?:回复|说)[：:]|^─+ From:|^Subject:|Agent mail|^\[Orca|ctx_[a-z0-9]{8}|orca_session_id:|worker_done|^=== TASK ===|<[/]?(?:system|analysis|developer|think|tool_|environment_context)|You are working inside Orca|Another language model started|^#{1,3} AGENTS\.md|^> |^转述[：:])/im.test(m.text))return ''
  // Ignore reported search terms and forwarded requests, even in a public reply.
  const body=m.role==='user'?m.text:m.text.replace(/(?:搜索?|原话|提问|原文|原问题|检索|输入|转述|关键词|短语|避免|试过)[：:\s]*[“「『"][^”」』"\n]{1,200}[”」』"]/g,'')
  return excerpt(body,q)
}
// Explicitly project the request: UI titles/home flags never cross the bridge.
export function pageArgs(before?:number,digest?:string) {
  return {...(before?{before}:{}),...(digest?{digest}:{})}
}
export function readPage(target:SessionTarget|{bot:string;chatId:string},signal:AbortSignal,before?:number,digest?:string){
  const paging=pageArgs(before,digest)
  const options={signal,timeoutMs:30000}
  if('chatId'in target)return orca.plugin.request('thread',{bot:target.bot,chatId:target.chatId,...paging},options)
  const {space,host,selector,session,kind}=target
  return orca.plugin.request('projectHistory',{space,host,selector,session,kind,...paging},options)
}
// No raw messages, paths, identifiers or user queries in diagnostics.
export function cause(err:unknown) {
  const code=(err as {code?:unknown})?.code
  switch(code) {
    case 'invalid_request':case 'invalid_params':return '参数格式不兼容'
    case 'too_large':return '数据超限'
    case 'unknown_method':return '接口未注册'
    case 'timeout':return '请求超时'
    case 'rate_limited':return '请求过密'
    case 'consent_required':case 'not_permitted':case 'capability_denied':return '访问受限'
    case 'unavailable':return '服务不可用'
    case 'action_failed':return '宿主处理失败'
    case 'cancelled':return '已取消'
    case 'conflict':return '记录已变更'
    case 'worker':return '本机记录无法核实'
    default:return '请求未完成'
  }
}
export function sameMessage(m:ChatMessage|undefined,hit:Hit,q:string){
  return !!m && m.at===hit.at && m.role===hit.role && hit.size===m.text.length && messageMatch(m,q)===hit.text
}
export class ExploreState {
  previous?:Previous
  hits:Hit[]=[]
  key=''
  busy=false
  partial=0
  limits=new Set<string>()
  outdated=false
  scanned=0
  total=0
  more=24
  library=''
  extra=new Map<string,Digest>()
  traces=new Map<string,Trace>()
  pending=false
  traceReason=''
  unresolved=false
  retry=0
}
export function digestOf(b:Board,i:Entry){
  return i.digest||b.digests.get(b.digestKey(i))||b.explore.extra.get(b.digestKey(i))
}
export function recent(b:Board){
  return b.rows.filter(i=>i.status==='done').sort(byDate)
}
export function files(b:Board,rows:Entry[],type='全部',all=false){
  const seen=new Set<string>()
  return rows.flatMap(i=>{
    const assets=(digestOf(b,i)?.assets||[]).filter(a=>{
      if(!all && (a.group!=='交付物'||!a.key&&!a.url))return false
      if(type!=='全部' && category(a)!==type)return false
      const id=a.key||a.url
      if(id && seen.has(id))return false
      if(id)seen.add(id)
      return true
    })
    return assets.length?[{i,assets}]:[]
  })
}
// Same workspace or project is context only. An arrow requires a continuous
// parent chain with the same session and workspace, never a projected latest.
export function relations(b:Board,i?:Entry) {
  const nodes=b.explore.traces
  const rows=b.bots.flatMap(x=>x.rows)
  const direct=new Map<string,Entry[]>()
  for(const r of rows) for(const ref of r.direct||[])direct.set(ref,[...direct.get(ref)||[],r])
  const steps=(r:Entry)=> (r.direct||[]).flatMap(id=>direct.get(id)?.length===1 && nodes.has(id)?[nodes.get(id)!]:[])
  const parents=(a:Trace)=>{
    const seen=new Set([a.ref])
    while(a.parent && !seen.has(a.parent)){
      const p=nodes.get(a.parent)
      if(!p||p.space!==a.space||!a.session||a.session!==p.session||a.started<p.started)return
      if(direct.has(p.ref))return direct.get(p.ref)?.length===1?direct.get(p.ref)![0]:undefined
      seen.add(p.ref);a=p
    }
  }
  const projects=i?b.projects.filter(p=>p.spaces.some(w=>steps(i).some(t=>t.space===w.id))):b.scopedProjects
  const spaces=new Set(projects.flatMap(p=>p.spaces.map(w=>w.id)))
  const same=(a?:Entry,c?:Entry)=>!!a && !!c && a.bot===c.bot && a.number===c.number
  const before=i?steps(i).map(parents):[]
  return rows.slice().sort(byDate).flatMap(r=>{
    if(same(i,r))return []
    const list=steps(r)
    const role=i && !b.bots.some(x=>x.issue||x.stale) && !b.directory?.incomplete?
      before.some(x=>same(x,r))?'前次派发':list.some(t=>same(parents(t),i))?'后续派发':'':''
    if(!role && !list.some(t=>spaces.has(t.space)))return []
    return [{row:r,role:role||'同项目'}]
  }).sort((a,c)=>Number(a.role==='同项目')-Number(c.role==='同项目'))
}
