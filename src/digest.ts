import { attachments, itemFiles, plain } from './history'
import { statusText } from './model'
import type { Row } from './cli'
import type { Asset, Digest } from './protocol'

const str=(v:unknown)=>typeof v==='string'?v.trim():''
const ended=(s:string)=>s==='done'||s==='canceled'
const note=(e?:Row)=>str(e?.data?.text||e?.data?.note)
export function initial(i:Row) {
  if(ended(i.status)) return str(i.closeNote?.text||i.closeNote)
  return str(i.question?.decisions?.[0]?.question||i.question?.gist||i.question?.text||i.question) ||
    str(i.wait?.note||i.wait?.reason||i.wait)
}

function cleaned(input:unknown) {
  return plain(str(input).slice(0,12000)).replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)/g,'')
    .replace(/!?\[([^\]\n]*)\]\([^\n)]*\)/g,'$1').replace(/〔文件 · [^〕]*〕/g,'')
    .replace(/https?:\/\/[^\s，。；）]+/gi,'').replace(/^[#> \t*-]+/gm,'')
    .replace(/\*\*|__|\x60/g,'').replace(/[ \t]+/g,' ').trim()
}
// Keep whole sentences. The viewport limit is visual only.
export function short(input:unknown,title:string,max=114) {
  const text=cleaned(input)
  const parts=text.match(/[^。！？\n]+[。！？]?/g)??[]
  let s=''
  for(const raw of parts) {
    const first=raw.split('，')[0].trim()
    const p=(first.length>=6 && title.startsWith(first) && first.endsWith('后')?raw.trim().slice(first.length+1):raw).trim()
    if(!p || p.replace(/[。！？]$/,'')===title || /^(?:You said in chat:|完成标准|验收标准|附件[：:]|[|$]|orca |\/Users\/)|ctx_|orca_session_id|worker_done|--dispatch-id|<system|^[-:：]+$/.test(p)) continue
    if(s && (s.length+p.length>max || s.length>22 && !/v?\d+\.\d+\.\d+/.test(p))) break
    if(p.length>max) {
      const clauses=p.split(/(?<=[，；,;])/)
      for(const c of clauses) if(s.length+c.length<=max) s+=c;else break
      s=s.replace(/[，；,;]$/,'')
      break
    }
    s+=s && /[a-z0-9]$/i.test(s)?' '+p:p
    if(s.length>=52) break
  }
  return s
}
// Test the assertion in its original context before shortening it. Status
// transitions can share a timestamp with the owner's confirming comment.
const outcome=/(?:已(?:经)?(?:完成|提交|核对|验证|恢复|安装|发布|交付|生成|更新|修复|整理|确认|创建|建好|新建|配置|设置|启用|停用|生效|开通|接入|迁移|保存|导出|删除|清理|撤销|撤回|移除|找回|归档|同步|部署|上线|回退|回滚|解决|装到|提供)|已在[^。！？]{1,42}公开|已(?:核实|查明|核验)[^。！？]{1,40}(?:成功|生效|完成|通过|不存在|一致)|(?:创建|配置|安装|部署|导出|提交|上传|发布|生成|修复|同步|迁移|测试|验证|验收|执行)(?:成功|完成|失败|未通过)|(?:验证|测试|验收|检查)(?:已)?通过|恢复\s*(?:到|为|v?\d+\.)|^交付[了《「]|(?:完成|实现|修复|解决|创建|部署)了|(?:核实|核验|确认|结论|结果)[：:]\s*\S|未能(?:完成|创建|交付|生成|恢复|安装|提交|部署))/
const pending=/(?:正在|还在|进行中|下一步|预计|计划(?:于|将|在)|准备(?:开始|继续|创建|安装)|待(?:决定|确认后|审批|授权|回复)|等待(?:用户|你|确认|授权)|需(?:要)?你|请(?:先|选择|确认|决定|点击|回复)|是否|才能|如果|一旦|假如|将会|完成后|验收标准|完成标准|[？?])/
const restriction=/(?:未(?:见|查到|发现|找到|开展|进行|取得|记录|能证实)|不能(?:据此|证明|确认)|暂不(?:作为|作|采用)|已不能|尚未|未能|仍未|并未|没有|无法|不含|不包括|仅限|未(?:生成|创建|提交|发布|消耗|启用|执行|安装|授权|确认|验证|测试|接入|连接|修改|开通|部署|生效|运行|上传|调用|发送|扣费|扣除|覆盖))/
function conclusion(input:string,title:string,explicit=false) {
  const body=cleaned(input)
  if(!body || /^(?:You said in chat:|用户(?:回复|说)[：:]|对话记录|聊天记录)|^[^\n]{0,60}·\s*对话记录/i.test(body)) return
  const sentences=body.split(/(?<=[。！？])|\n+/).map(p=>p.trim()).filter(Boolean)
  const lead=sentences.findIndex(p=>p.replace(/[。！]$/,'')!==title && (explicit || outcome.test(p)))
  if(lead<0) return
  const head=sentences[lead]
  const context=sentences.slice(0,lead+1).join('')
  const next=sentences[lead+1]||''
  const weak=/已(?:经)?(?:核对|验证|检查|确认|提供|整理)/.test(head)
  if(!explicit && weak && pending.test(next) && !/^(?:建议|可以|可选)/.test(next)) return
  if(!explicit && /(?:未|无法|待|正在)(?:核实|核验|确认|证实)[：:]|(?:创建|配置|提交|安装|发布)(?:申请|请求|草稿|卡片|确认卡)|(?:已生成|已发送|已提供|已创建|已提交)(?:[^。！？]{0,12}确认卡|申请|请求|草稿)/.test(head)) return
  if(!explicit && (pending.test(context) || /(?:尚未|没有|无法|不能|未能|未经)(?:核实|核验|证实|确认)[^。]{0,50}已/.test(head))) return
  const first=short(pending.test(next)?head:sentences.slice(lead).join('\n'),title)
  if(!first || !explicit && !outcome.test(first)) return
  // A verified fact and a limitation can occur in consecutive sentences.
  // Keep the original negative clauses intact, including their objects.
  const prior=sentences[lead-1]
  if(prior && restriction.test(prior) && prior.length+head.length<=114) return {summary:prior+head,qualified:true}
  if(!restriction.test(next) || first.includes(next)) return {summary:first,qualified:restriction.test(first)}
  const tail=next.split('，')
  const index=tail.findIndex(c=>restriction.test(c))
  const limit=index>0 && /已(?:提供|附上|发送|交付)$/.test(tail[index-1])?tail.slice(index).join('，'):next
  const fact=!restriction.test(head) && /^已(?:从|在)[^。！？]{1,60}(?:核实|确认|核验)(「[^」]+」已[^，。]+)/.exec(head)?.[1]
  const summary=(fact?fact+'。':head)+limit
  return summary.length<=114?{summary,qualified:true}:{summary:first,qualified:true}
}
// Natural handoffs need evidence in the same owner comment. A bare attachment,
// source citation or work in progress is not an assertion of delivery.
const sourceOnly=/仅供参考|资料见附件|原材料|参考见附件|参考附件|供参考|原文见附件|输入文件|用户提供|输入材料|原始(?:资料|材料|文件)|(?:参考|引用)(?:资料|文件|报告|文档)|未交付|尚未完成|待交付|待安装|草稿|阶段(?:图|稿)|中间产物|示例文件|旧版见附件/
const presentFile=/(?:见附件|随附|另附|附上|[，。；\s]附\s*(?:PDF|HTML|离线|电子版)|^附\s*(?:PDF|HTML)|(?:新|更新|修订|最终|完整)版[^。！？]{1,50}共\s*[一二三四五六七八九十百\d]+\s*页|已将[^。！？]{1,68}(?:整理|汇总|合并|导出|制作|编排)(?:为|成))/i
const finding=/(?:未见|未查到|未找到|无法核对|缺乏|未发现)[^。！？]{0,32}(?:证据|原文|来源|记录|依据|录音|逐字稿|数据|可核实)|(?:核查|对照|核对|比对)(?:后)?(?:发现|显示|表明)/
function handoff(e:Row,title:string){
  const body=cleaned(note(e))
  const head=body.split(/[。！？\n]/,1)[0]
  if(!head || /^[^。！\n]*[?？]/.test(body) || pending.test(head) || /^(?:You said|转述|原文|用户|对话记录|聊天记录)|^(?:将|拟|请)|待核实|预计|如需|尚未完成|撤回|作废|有误|失败/.test(head))return
  const file=presentFile.test(head) && !sourceOnly.test(body) &&
    attachments({item:{},events:[e]}).some(a=>/\.(pdf|html?|zip|md|txt)$/i.test(a.name))
  if(!file && !finding.test(head))return
  const sentences=body.split(/(?<=[。！？])|\n+/).map(s=>s.trim()).filter(Boolean)
  const first=short(sentences[0],title,104)
  if(!first || pending.test(sentences[0]))return
  // Evidence limits matter more than pagination instructions or a table of contents.
  const caveat=sentences.slice(1).find(s=>restriction.test(s) && !pending.test(s))
  const summary=caveat && first.length+caveat.length<=128?first+caveat:first
  return {summary,qualified:restriction.test(summary),delivered:file}
}
function completedComment(events:Row[],item:Row) {
  const ask=events.find(e=>e.kind==='status' && ['needs_you','needs-you','waiting'].includes(e.data?.to))
  for(const e of events) {
    if(ask && e.at<=ask.at) break
    if(e.kind!=='commented' || !note(e)) continue
    if(e.actor?.kind!=='bot' || !e.actor.botId || e.actor.botId!==item.owner?.botId) continue
    const text=note(e)
    if(/^You said in chat:/.test(text)) continue
    const answer=handoff(e,item.title)||conclusion(text,item.title)
    if(answer) return {event:e,...answer}
    // A later correction, unresolved request or progress update invalidates
    // earlier successes. Plain acknowledgements and appended records do not.
    if(!/^(?:\*\*)?(?:对话记录|聊天记录)/.test(text) &&
        (pending.test(text) || /更正|撤回|不再有效|尚未完成|未成功|失败|有误|作废|已取消/.test(text))) break
  }
}
function urlAsset(ref:unknown,body:string):Asset|undefined {
  const value=str(ref)
  if(!/^https:\/\/[a-z0-9.-]+\//i.test(value)||value.length>720||/[\s\\?#@\u0000-\u001f]/.test(value)) return
  try {
    const u=new URL(value)
    if(u.href!==value || !/\.[a-z]{2,}$/i.test(u.hostname) || /\.(?:local|internal|localhost)$/i.test(u.hostname)) return
    const github=u.hostname==='github.com'
    const repo=github && /^\/[\w.-]+\/[\w.-]+\/?$/.test(u.pathname)
    const release=github && /^\/[\w.-]+\/[\w.-]+\/releases(?:\/tag\/[\w.-]+)?\/?$/.test(u.pathname)
    const label=repo?'GitHub 仓库':release?'发布页':u.hostname
    const declared=body.split(/[。\n！？]/).some(s=>(s.includes('('+value+')') || s.split(/\s+/).includes(value)) && /已发布|已在.{0,24}公开|已交付|正式版|开源发布|交付物/.test(s) && !/引用|参考|示例|尚未/.test(s))
    return {url:u.href,label,name:u.href,group:declared?'交付物':'相关材料'}
  } catch {return}
}
function label(name:string) {
  const version=name.match(/\d+\.\d+\.\d+(?:-[\w.]+)?(?=\.zip$)/i)?.[0]
  if(/\.pdf$/i.test(name)) return /报告|研究/.test(name)?'研究报告 PDF':'查看 PDF'
  if(/\.zip$/i.test(name)) return '定位'+(/复核/.test(name)?'复核包':' ZIP')+(version?' '+version:'')
  if(/\.html?$/i.test(name)) return /原型/.test(name)?'定位原型':'定位网页'
  if(/\.md$/i.test(name)) return '定位文档'
  return '定位文件'
}
// The latest progress or closure can have no files. Resolve actual handoffs
// independently, newest first, across all cycles of this one item.
function fileDeliveries(item:Row,events:Row[],available:Set<string>) {
  const current=new Set<string>(),past=new Set<string>(),seen=new Set<string>()
  const editions=new Set<string>()
  const withdrawn=new Set<string>()
  let supersededReport=false,stop=item.status==='canceled'
  const records=item.closeNote?.text?[{kind:'closure',data:item.closeNote},...events]:events
  for(const e of records) {
    if(e.kind!=='closure' && !(e.kind==='status' && ended(e.data?.to)) &&
      (e.kind!=='commented' || e.actor?.kind!=='bot' || !e.actor.botId || e.actor.botId!==item.owner?.botId))continue
    const text=cleaned(note(e))
    if(/^(?:You said in chat:|用户(?:说|回复|提供)|转述|对话记录|聊天记录|原文[：:])/.test(text))continue
    const batch=attachments({item:{},events:[e]}).filter(a=>/\.(pdf|html?|zip|md|txt)$/i.test(a.name))
    const recalled=text.split(/[，；。！？\n]/).filter(s=>/已撤回|^撤回|作废|取消交付|请勿使用|不再有效|已失效/.test(s) && !/未撤回|无需撤回|是否|不撤回/.test(s))
    for(const s of recalled){
      const versions=s.match(/\d+\.\d+\.\d+/g)
      if(versions)for(const v of versions)withdrawn.add(v)
      else if(!/旧版|旧包/.test(s))stop=true
    }
    if(e.kind==='status' || !batch.length)continue
    const head=text.split(/[。！？\n]/,1)[0]
    const lead=head.split(/[，；]/,1)[0]
    const blocked=sourceOnly.test(text) || pending.test(head) ||
      /示例|样例|参考|未完成|未生成|未能交付|^请|失败|有误|无效|未发布|尚未/.test(head) ||
      /仅供回退|仅供回滚|旧(?:包|稿|版)|回退包|备份包/.test(lead)
    const explicit=/已交付|交付《|交付了|已安装|已装到|已完成(?:交付|打包|报告|制作|导出)|附上|已生成|整理好|已发布|已输出|已整理|已更新|已制作|已导出|已在本机运行|安装包已就绪/.test(head)
    const confirmed=!blocked && (explicit || handoff(e,item.title)?.delivered)
    let revision=false
    for(const {key,name} of batch.sort((a,b)=>b.name.localeCompare(a.name,'en',{numeric:true}))){
      if(seen.has(key))continue
      const report=/\.(pdf|html?)$/i.test(name)
      const version=/(\d+\.\d+\.\d+)(?:-[\w.]+)?\.zip$/i.exec(name)
      const family=version?name.slice(0,version.index)+'.zip':name
      const retired=/^(?:旧版|旧稿|旧包|回退包|备份包)|(?:^|[-_.])(?:old|backup|rollback)[-_.]/i.test(name) ||
        /^旧(?:稿|包|版)|^回退包/.test(head) ||
        !!version && text.split(/[，；。！？\n]/).some(s=>s.match(/\d+\.\d+\.\d+/g)?.includes(version[1]) && /旧版|旧包|仅供回退|保留作回退/.test(s))
      if(retired){past.add(key);seen.add(key);continue}
      if(!confirmed || /原始资料|参考资料|示例|样例|原稿|阶段图|(?:^|[-_.])(?:example|sample|draft|input)[-_.]/i.test(name))continue
      seen.add(key)
      if(stop || version && withdrawn.has(version[1]) || editions.has(family) || report && supersededReport)past.add(key)
      else if(available.has(key))current.add(key)
      editions.add(family)
      if(report && /新版|更新版|修订版|最终版|替换|取代/.test(head))revision=true
    }
    supersededReport ||= revision
  }
  return {current,past}
}

// A checksum is a companion, never a second package. Only pair an exact
// filename in the same attachment record, even if each has its own UUID.
function pairChecksums(assets:Asset[],paths:ReturnType<typeof attachments>,item:Row,events:Row[]) {
  const byKey=new Map(paths.map((p,i)=>[p.key,assets[assets.length-paths.length+i]]))
  const pairs=new Map<Asset,Asset>()
  const sources=[{item:{closeNote:item.closeNote},events:[]},...events.map(e=>({item:{},events:[e]})),
    {item:{description:item.description,links:item.links},events:[]}]
  for(const source of sources){
    const batch=attachments(source).map(p=>byKey.get(p.key)!).filter(Boolean)
    const zips=batch.filter(a=>/\.zip$/i.test(a.name))
    for(const zip of zips){
      const sums=batch.filter(a=>a.checksum && a.name.slice(0,-7)===zip.name)
      if(sums.length!==1 || batch.filter(a=>a.name===zip.name).length!==1 || pairs.has(zip))continue
      const sum=sums[0]
      if([...pairs.values()].includes(sum))continue
      sum.group=zip.group==='交付物' && !sum.key?'相关材料':zip.group
      if(sum.group!=='交付物')sum.label='校验 · '+sum.name
      pairs.set(zip,sum)
    }
  }
  const paired=new Set(pairs.values())
  return assets.filter(a=>!paired.has(a)).flatMap(a=>pairs.has(a)?[a,pairs.get(a)!]:[a])
}

export async function digest(source:{item:Row;events:Row[]},files?:Awaited<ReturnType<typeof itemFiles>>):Promise<Digest> {
  const {item}=source
  const events=source.events.filter(e=>Number.isSafeInteger(e.at)).sort((a,b)=>b.at-a.at)
  const reopened=events.find(e=>e.kind==='status' && ended(e.data?.from) && !ended(e.data?.to))?.at||0
  const recent=events.filter(e=>e.at>=reopened)
  const canceled=item.status==='canceled',done=item.status==='done'
  const close=initial(item) || (ended(item.status)?str(recent.find(e=>e.kind==='status' && e.data?.to===item.status)?.data?.note):'')
  const completed=done?completedComment(recent,item):undefined
  const comment=done?completed?.event:recent.find(e=>e.kind==='commented' && note(e) && !/^You said in chat:/.test(note(e)))
  const current=note(comment)
  const closure=done && close && !/^(?:已)?(?:完成|结束|处理|关闭)[。！!]*$/.test(close)?conclusion(close,item.title,true):undefined
  const answer=done?(closure||completed):undefined
  const summary=done?(answer?.summary||''):short(close || (canceled?(/取消|终止/.test(current)?current:''):current||str(item.description)),item.title)
  const caption=canceled?'取消原因':done?(closure?'关闭说明':'结果摘要'):item.status==='needs_you'?'需确认':item.status==='waiting'?'等待原因':!current&&!close&&item.description?'事项说明':'最新进展'
  const assets:Asset[]=[]
  const text=[close,current].join('\n')
  for(const l of item.links??[]) {
    if(l?.kind!=='url') continue
    const a=urlAsset(l.ref,text)
    if(a && !assets.some(x=>x.url===a.url)) assets.push(a)
  }
  const paths=attachments(source)
  const all=files??await itemFiles(source)
  const evidence=fileDeliveries(item,events,new Set(all.map(f=>f.key).filter(Boolean)))
  for(const [i,f] of all.entries()) {
    const k=paths[i].key
    if(/\.sha256$/i.test(f.name)){
      assets.push({group:'相关材料',label:'SHA-256 校验',name:f.name,key:f.key,checksum:true})
      continue
    }
    const log=/\.log$|日志|(?:^|[-_.])logs?[.-]/i.test(f.name)
    const image=f.image
    const group:Asset['group']=image?'截图与图片':log?'日志':evidence.current.has(k)?'交付物':
      evidence.past.has(k)?'历史附件':'相关材料'
    assets.push({group,label:image?'图片':log?'日志':label(f.name),name:f.name,key:f.key})
  }
  const ordered=assets.some(a=>a.checksum)?pairChecksums(assets,paths,item,events):assets
  const rank=(a:Asset)=>a.group==='交付物'?(/\.pdf$/i.test(a.name)?0:1):a.group==='历史附件'?3:2
  ordered.sort((a,b)=>rank(a)-rank(b))
  const timeline:Digest['timeline']=[]
  for(const e of recent) {
    let kind='',text=''
    if(e.kind==='status' && e.data?.to) {
      kind=statusText(String(e.data.to).replaceAll('-','_'))
      if(ended(e.data.from) && !ended(e.data.to)) kind='重新开启'
      text=short(e.data.note,item.title,62)
    } else if(e.kind==='made') kind='创建事项'
    else if(e.kind==='linked' && Array.isArray(e.data?.links)) {
      const refs=e.data.links.map(str)
      if(refs.some((v:string)=>v.startsWith('dispatch:'))) kind='派发执行'
      else if(refs.some((v:string)=>v.startsWith('url:'))) kind='关联链接'
    }
    else if(e.kind==='commented') {
      if(completed?.event===e && !closure) continue
      text=short(note(e),item.title,62)
      if(!text || (summary && (text.startsWith(summary)||summary.startsWith(text))) || timeline.some(t=>t.text===text)) continue
      kind='记录'
    }
    if(kind) timeline.push({kind,text,at:e.at})
    if(timeline.length===5) break
  }
  const phase=recent.find(e=>e.kind==='status' && e.data?.to)
  const start=item.status==='in_progress' && phase?.data?.to==='in_progress' ? phase.at:0
  return {summary,caption,...(start?{start}:{}),...(answer?.qualified?{qualified:true}:{}),at:closure||!done&&close?item.lastActivityAt:comment?.at||0,assets:ordered,timeline:timeline.reverse()}
}
