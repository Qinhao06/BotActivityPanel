import { elapsed,day,byDate,latest,types,files,relations,digestOf,recent,itemMatch } from './stream'
import { type Board, type Entry, type Stats, running, count, isOpen, sessionState, sessionFilters } from './board'
import type { Asset, Digest, Detail, Project, Point, Lines } from './protocol'
import { labels, statusText } from './model'

const icons = {
  all:'M4 5h16M4 12h16M4 19h16',
  closed:'M4 7h16v13H4zM3 4h18v3H3zm6 7h6',
  canceled:'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M9 9l6 6m0-6-6 6',
  folder:'M3 6h7l2 2h9v12H3zM3 10h18',
  back:'M20 12H4m7-7-7 7 7 7',
  bot: 'M12 8V4H9M4 8h16v12H4zM1 13v3m22-3v3M9 13v2m6-2v2',
  down: 'm6 9 6 6 6-6',
  filter: 'M3 7h5m5 0h8M3 17h9m5 0h4M8 4h5v6H8zm4 10h5v6h-5z',
  refresh: 'M20 4v6h-6m6 0a8.5 8.5 0 1 0 .1 5',
  planned: 'M4 6h16v15H4zM8 3v6m8-6v6M4 11h16M8 15h3',
  in_progress: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0m6-3.2 5 3.2-5 3.2z',
  done: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0m5 0 3 3 5-6',
  waiting: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0m9-5v5l3 2',
  needs_you: 'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-9l-6 4v-4H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm8 4v3m0 3h.01',
  flow: 'M3 4h6v5H3zm12 11h6v5h-6zm0-11h6v5h-6zM9 6.5h6M6 9v6a2.5 2.5 0 0 0 2.5 2.5H15',
  open: 'M10 5H4v15h15v-6M13 4h7v7m0-7L10 14',
  close: 'm6 6 12 12m0-12L6 18',
  worker: 'M4 5h16v14H4zM8 9l3 3-3 3m6 0h2',
  alert: 'M12 3 2 20h20zM12 10v4m0 3h.01'
}
function icon(name: keyof typeof icons) {
  return `<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`
}
// Escape every untrusted string, including text in attributes and code blocks.
function esc(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
}
function button(id: string, glyph: keyof typeof icons, title: string, active = false) {
  return `<button id="${id}" class="tool${active ? ' active' : ''}" title="${title}" aria-label="${title}"${id === 'tools' ? ' aria-expanded="' + active + '"' : ''}>${icon(glyph)}</button>`
}
function stamp(at: number) {
  const d = new Date(at)
  if (!at || !Number.isFinite(+d)) return ''
  const time = d.toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit', hour12:false})
  const date = d.toDateString() === new Date().toDateString() ? time :
    (d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '/') + (d.getMonth()+1) + '/' + d.getDate()
  return `<time title="${d.toLocaleString('zh-CN')}">${date}</time>`
}
const workerLabels: Record<string, string> = {
  historical:'历史段', working: '运行中', completed: '已结束', failed: '失败', stopped: '已停止',
  blocked: '受阻', waiting: '等待中', starting: '启动中', lost: '失联'
}
const tone = (s: string) => Object.hasOwn(labels, s) || Object.hasOwn(workerLabels, s) ? s : 'other'
function dispatchWorkspace(b:Board,ref:string,seen:Set<string>) {
  const info=b.dispatches.get(ref)
  const w=info && !info.stale && b.projects.flatMap(p=>p.spaces).find(w=>w.id===info.space)
  if (!w || seen.has(w.id)) return ''
  seen.add(w.id)
  return w.route && !w.route.selector.startsWith('folder:')?`<button class="link" data-space="${esc(w.id)}" title="${esc(w.name)}">打开工作区 ${icon('open')}</button>`:''
}
function execution(b:Board,d: Detail) {
  if (!d.workers.length) return ''
  const seen=new Set<string>()
  return `<section class="execution">${d.workers.map((w,index)=>`
    <div class="${tone(w.state)}">
      <div class="row"><strong>${esc(w.agent||'执行者')} · ${index+1}</strong>
        <span class="badge">${esc(w.state==='working' && (!w.ref || !b.dispatches.has(w.ref) || b.dispatches.get(w.ref)?.state==='unknown')?'待核实':w.state==='working' && w.ref && b.dispatches.get(w.ref)?.state==='waiting'?'等待中':Object.hasOwn(workerLabels,w.state)?workerLabels[w.state]:w.state)}</span></div>
      ${w.ref ? `<button class="link" data-read="work-${index}" title="在面板阅读执行对话">读执行对话 · ${esc(w.title)} ›</button>` : esc(w.title)}
      ${w.ref?dispatchWorkspace(b,w.ref,seen):''}
      ${isOpen(d) && w.latest ? `<p>${esc(w.latest)}</p>`:''}
      ${w.report ? `<details><summary>执行报告</summary><p>${esc(w.report)}</p></details>` : ''}
    </div>`).join('')}</section>`
}
function management(b: Board, d: Detail) {
  if (!d.writable) return ''
  return b.allowed.map(move => {
      const label = '标记为' + statusText(move)
      if (b.pending !== move) return `<button id="move" data-move="${move}">${label}</button>`
      return `<section class="question"><b>确认修改真实事项？</b><p>#${d.number} ${esc(d.title)}</p>
        <p>${esc(statusText(d.status))} → ${statusText(move)} · 版本 ${d.version}</p>
        <div class="row"><button id="cancel">取消</button><button id="submit">确认修改</button></div></section>`
    }).join('')
}
function asset(a:Asset,id:string) {
  const title=esc(a.name)
  if(!a.key && !a.url) return `<small title="${title}">${esc(a.label.replace(/^定位|^查看/,''))} · 不可用</small>`
  const action=a.url?'外部打开':!(/\.(pdf|png|jpe?g)$/i.test(a.name))?'在访达中显示':'预览'
  return `<button id="${id}" class="asset" ${a.url?'data-url="'+esc(a.url)+'"':'data-file="'+esc(a.key!)+'"'} title="${action} · ${title}" aria-label="${action} · ${esc(a.label)} · ${title}">${icon(a.url?'open':'folder')}${esc(a.label)}</button>`
}
function materials(items:Asset[],id:string,open:boolean) {
  const primary=items.filter(a=>a.group==='交付物' && (a.key||a.url))
  const limit=primary[1]?.checksum || primary.length===2 && primary.every(a=>a.url)?2:1
  const rows=primary.slice(0,open?primary.length:limit).map((a,i)=>asset(a,id+'-primary-'+i))
  const groups=['交付物','截图与图片','日志','相关材料','历史附件']
  const more=items.filter(a=>!primary.includes(a))
  const current=more.filter(a=>a.group!=='历史附件')
  const count=current.length+Math.max(0,primary.length-limit)
  if(!open && count) {
    const only=current.every(a=>a.group===current[0].group) && !primary.length
    rows.push(`<button class="more" id="${id}-more" data-more="true" title="展开查看交付物与材料">${only?current[0].group+' · '+count:'另 '+count+(current.length?' 份材料':' 份交付')}${icon('down')}</button>`)
  }
  if(open) for(const [g,group] of groups.entries()) {
    const all=more.filter(a=>a.group===group)
    if(!all.length) continue
    rows.push(`<details class="files"><summary id="${id}-files-${g}">${group==='交付物'?'不可用的交付物':group} · ${all.length}</summary>
      <div>${all.map((a,i)=>asset({...a,label:a.label+(all.length>1&&!a.checksum&&!/\.zip$/i.test(a.name)?' '+(i+1):'')},id+'-f-'+g+'-'+i)).join('')}</div></details>`)
  }
  return rows.join('')
}
function laneSummary(n:Lines){
  return [n.workers?n.workers+' 条执行线':'',n.rounds?'共 '+(n.rounds+n.workers)+' 轮':'',
    n.children?n.children+' 个子任务':'',n.active?'执行中 '+n.active+'/'+(n.children+n.workers):n.finished===n.workers+n.children&&n.finished?'全部结束':n.finished?'已结束 '+n.finished:''].filter(Boolean).join(' · ')
}
function timeline(b:Board,d:Detail){
  const record=b.lines.get(b.digestKey({...d,bot:b.owner}))
  const data=record?.full?record.data:undefined
  const points=data?.points.length?data.points:d.digest?.timeline||[]
  const summary=data?laneSummary(data):''
  if(!points.length&&!summary&&!d.workerCount&&!data?.partial)return ''
  const years=new Set(points.map(x=>new Date(x.at).getFullYear()))
  const dates=points.map(x=>new Date(x.at).toLocaleDateString('zh-CN',{...(years.size>1?{year:'numeric' as const}:{}),month:'numeric',day:'numeric'}))
  const spans=dates[0]!==dates.at(-1)
  const ids=new Map<string,number>()
  function node(p:Point,k:number){
    const depth=p.depth||0,stamp=new Date(p.at)
    const label=stamp.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
    const head=depth?(p.parent&&p.parent!=='主线'&&!/完成|失败|已结束|进展/.test(p.kind)?esc(p.parent.split(' · ')[0])+' → ':'')+esc(p.name||'执行者'):''
    const title=p.mode==='chat'?'定位主聊原文':p.mode==='activity'?'定位事项原文':p.branch?'读子任务对话':'读执行对话'
    const key=p.at+'-'+depth+'-'+(p.lane||0)
    const index=ids.get(key)||0
    ids.set(key,index+1)
    const inner=`<span class="line-head">${head?'<b>'+head+'</b>':''}<span>${esc(p.kind)}</span>${p.mode?icon('open'):''}</span>${p.text?'<span class="line-text">'+esc(p.text)+'</span>':''}`
    const action=p.mode?`<button class="line-body" id="point-${d.number}-${key}-${index}" data-point="${k}" title="${title}">${inner}</button>`:`<div class="line-body">${inner}</div>`
    return (spans&&dates[k-1]!==dates[k]?'<li class="line-date">'+dates[k]+'</li>':'')+
      `<li class="line-event level-${Math.min(3,depth)} lane-${(p.lane||0)%3}" data-at="${p.at}"><time title="${esc(stamp.toLocaleString('zh-CN'))}">${label}</time><div class="line-track">${action}</div></li>`
  }
  return `<section class="milestones" tabindex="-1"><h3>时间线${summary?'<small>'+summary+'</small>':''}</h3>
    ${data?.native?'<small class="line-limit">原生子线仅显示名称和状态，暂无独立正文。</small>':''}
    ${!data?'<small role="status">正在核对执行记录…</small>':''}
    <ol>${points.map(node).join('')}</ol>
    ${data?.partial?'<button class="link" data-lines-retry="true">部分记录未核实 · 重试</button>':''}</section>`
}
function clock(start:number|undefined,label='会话活跃') {
  const value=elapsed(start)
  return value?'<small class="elapsed" data-start="'+start+'" title="'+label+'起点 · '+new Date(start!).toLocaleString('zh-CN')+'">'+label+' '+value+'</small>':''
}
function linked(b:Board,i?:Entry){
  if(i&&!i.direct?.length)return ''
  const query=!i?b.keyword.trim():''
  const list=relations(b,i).filter(({row:r})=>!query || (/^#?\d+$/.test(query)?
    r.number===Number(query.replace('#','')):!!itemMatch(r,digestOf(b,r),query,b.name(r.bot))))
  const x=b.explore
  if(!list.length&&!x.pending&&!x.unresolved)return ''
  return `<details class="trace"${query?' open':''}><summary>${i?'关联派发与同项目事项':'项目历次事项'} · ${!list.length&&(x.pending||x.unresolved)?'—':list.length}${x.pending?' · 核对中':''}</summary>
    ${list.map(({row:r,role})=>`<button class="trail" id="trail-${esc(r.bot)}-${r.number}" data-jump="${r.number}" data-who="${esc(r.bot)}"><small>${role} · ${esc(b.name(r.bot))} #${r.number}</small>${esc(r.title)}</button>`).join('')}
    ${x.unresolved?'<button class="link" data-rescan="true">'+esc(x.traceReason||'部分来源待核实')+' · 重试</button>':''}</details>`
}
function head(label:string,action='',id=''){
  return `<div class="block-title"><h3>${label}</h3>${action?`<button class="link" id="${id}">${action} ›</button>`:''}</div>`
}
function library(b:Board){
  const x=b.explore,full=!!x.library
  const rows=full?b.rows.slice().sort(byDate):recent(b).slice(0,8)
  const groups=files(b,rows,x.library||'全部',full)
  const total=groups.reduce((n,g)=>n+g.assets.length,0)
  const controls=full?`<div class="types">${types.map((t,i)=>`<button id="type-${i}" data-type="${t}" aria-pressed="${x.library===t}">${t===x.library?'✓ ':''}${t}</button>`).join('')}</div>
      <small role="status">${x.busy?'查找中 · ':''}${total} 份${x.partial||b.partial?' · 部分来源不可用':''}${!x.busy&&!total&&!x.partial&&!b.partial?' · 没有此类文件或链接':''}</small>${x.partial?'<button class="link" data-rescan="true">重试</button>':''}`:''
  const title=full?head('交付与附件','返回','leave-library'):head(groups.length?'最近交付':'交付与附件','查看全部','library')
  return `<section class="shelf">${title}${controls}${(full?groups:groups.slice(0,2)).map(({i,assets})=>{
    const key='shelf-'+esc(i.bot)+'-'+i.number
    const titled=!full&&assets.some(a=>/\.(pdf|html?)$/i.test(a.name))
    const notes=full?[...new Set(assets.map(a=>a.group))].sort((a,c)=>Number(c==='交付物')-Number(a==='交付物')):['交付物']
    return `<article class="${full?'collection':titled?'document':'compact'}" data-item="${key}" data-number="${i.number}" data-owner="${esc(i.bot)}" data-version="${i.version}">
      <button id="${key}" data-jump="${i.number}" data-who="${esc(i.bot)}" class="from" title="${esc(i.title)}"><span class="cut">${titled?esc(i.title):esc(b.name(i.bot))+(full?'　'+esc(i.title):'')}</span><b>${titled?esc(b.name(i.bot))+' · ':''}#${i.number} ›</b></button>
      ${notes.map(g=>{
        const a=assets.filter(v=>v.group===g)
        const buttons=a.map((v,k)=>asset({...v,label:full && !v.url?(v.checksum?'校验 · ':'')+v.name:titled&&/\.pdf$/i.test(v.name)?'预览 PDF':titled&&/\.html?$/i.test(v.name)?'定位 HTML':v.label},key+'-asset-'+assets.indexOf(v)))
        if(!full)return buttons.slice(0,2).join('')+(buttons.length>2?`<button class="link" data-who="${esc(i.bot)}" data-jump="${i.number}">另 ${buttons.length-2} 份交付</button>`:'')
        return `<details ${a.length<=2?'open':''}><summary>${g} · ${a.length}</summary>${buttons.join('')}</details>`
      }).join('')}</article>`
  }).join('')}</section>`
}
function marked(text:string,q:string){
  const needle=q.trim().replace(/\s+/g,' ')
  const at=text.toLowerCase().indexOf(needle.toLowerCase())
  return at<0?esc(text):esc(text.slice(0,at))+'<mark>'+esc(text.slice(at,at+needle.length))+'</mark>'+esc(text.slice(at+needle.length))
}
function results(b:Board){
  const x=b.explore
  if(!b.keyword.trim()||/^#?\d+$/.test(b.keyword.trim()))return ''
  const count=x.hits.length
  const narrow=!b.projectMode&&b.filter!=='all'
  return `<div class="query"><div role="status"><small>${x.busy?'搜索中 · '+x.scanned+'/'+(x.total||'…')+' 批':x.partial||b.partial||x.outdated?'部分结果':'搜索完成'} · ${count} 条消息${x.partial?' · '+x.partial+' 处受限':''}</small>
    ${x.outdated?'<small>事项已更新</small>':''}
    ${!x.busy?'<button data-rescan="true" class="link">重查</button>':''}</div>
    ${x.partial?`<small class="limits">${esc([...x.limits].join(' · '))}</small>`:''}
    ${narrow?'<button class="link" id="include">含主聊，查全部状态 ›</button>':''}
    ${x.hits.slice(0,x.more).map((h,k)=>`<button class="hit" id="hit-${k}" data-hit="${k}"><small>${esc(h.label)} · ${h.role==='user'?'你':'回复'} ${stamp(h.at||0)}</small><span>${marked(h.text,b.keyword)}</span></button>`).join('')}
    ${count>x.more?'<button class="link" id="more-hits">更多消息 ›</button>':''}</div>`
}
function dated(b:Board,rows:Entry[]) {
  let prior=''
  return rows.map(i=>{
    const label=day(latest(i)),title=prior!==label?'<div class="day">'+esc(label)+'</div>':''
    prior=label
    return title+card(b,i,true)
  }).join('')
}
function sessionLine(b:Board,x:Stats) {
  const h=b.inventory?.homes.find(h=>h.bot===x.name)
  if(x.chat!=='忙碌' || !h || x.stale)return ''
  return (h.working||[]).map((id,n)=>{
    const live=h.live?.find(l=>l.id===id)
    const home=b.activeHome(x)===id
    const subject=live?.topic
    return `<div class="chatline">${subject?`<span>最近请求 · ${esc(subject)}</span>`:''}
      ${clock(live?.start,home?'主聊活跃':'会话活跃')}<button class="link" id="${b.bot&&home?'active-home':'live-'+esc(x.id)+'-'+n}" data-who="${esc(x.id)}" ${home?'data-active':'data-thread'}="${esc(id)}">${home?'打开主聊':'读会话 '+(n+1)} ›</button></div>`
  }).join('')
}
function detail(b: Board, d: Detail) {
  const ask = d.context || d.decisions.length
  return `${ask ? `<section class="question">${d.context && !d.decisions.some(q=>q.question===d.context)?`<p>${esc(d.context)}</p>`:''}
    ${d.decisions.map(q=>`<b>${esc(q.question)}</b>
      ${q.choices.length?`<ol>${q.choices.map(c=>`<li>${esc(c)}</li>`).join('')}</ol>`:''}`).join('')}</section>` : ''}
    ${d.wait ? `<section class="question"><b>等待原因</b><p>${esc(d.wait)}</p></section>` : ''}
    ${timeline(b,d)}${linked(b,{...d,bot:b.owner})}
    <div class="context-links"><button class="link" data-read="activity" title="查看事项活动全文">事项活动全文</button>
      ${d.chat?`<button class="link" id="chat">${d.homeChat?'打开主聊':'打开所属聊天'}${icon('open')}</button>`:''}</div>
    ${d.workers.length?`<details><summary>执行记录 · ${d.workers.length}</summary>${execution(b,d)}</details>`:''}
    ${d.doneMeans ? `<details class="criteria"><summary>完成标准<span class="cut">${esc(d.doneMeans)}</span></summary><p>${esc(d.doneMeans)}</p></details>`:''}
    ${d.description && d.description!==d.doneMeans ? `<details><summary>说明</summary><p>${esc(d.description)}</p></details>`:''}
    ${d.closeNote ? `<details><summary>关闭说明</summary><p>${esc(d.closeNote)}</p></details>`:''}
    ${d.limited ? '<small>部分内容已省略，请在原事项查看完整记录。</small>' : ''}
    ${management(b,d)}
    <button class="link" id="fold">收起详情 ${icon('down')}</button>`
}

function notices(b: Board) {
  if (b.error) return `<div class="error" role="alert">${icon('alert')}<span>${esc(b.error)}</span><button id="retry">重试</button></div>`
  return b.busy || b.notice ? `<div class="message" role="status">${esc(b.busy || b.notice)}</div>` : ''
}
function workLabel(state:string) {
  const live=['项目执行中','已派发执行中','同时处理','主聊处理','会话处理'].includes(state)
  return `<small class="state ${live?'live':state==='等待'||state==='需我决定'?'hold':''}" title="${state==='同时处理'?'会话和派发执行者同时工作':state}">${statusLabel(state==='同时处理'?'会话 + 派发':state)}</small>`
}
function workBranch(b:Board,entry:Entry) {
  if (!isOpen(entry)) return ''
  const owner=b.bots.find(bot=>bot.id===entry.bot)
  if (!owner) return ''
  const status=b.state(owner,entry)
  const seen=new Set<string>()
  const workers=(entry.refs??[]).map(ref=>{
    const info=b.dispatches.get(ref)
    const project=info && b.projects.find(p=>p.spaces.some(w=>w.id===info.space))
    const executor=entry.executors?.find(x=>x.ref===ref)
    const live=info?.session?project?.spaces.filter(w=>w.id===info.space&&!w.uncertain)
      .flatMap(w=>w.tasks.filter(t=>t.session===info.session && t.state==='working' && t.start && (!info.start || t.start>=info.start))):[]
    return {info,project,executor,ref,started:live?.length===1?live[0].start:undefined}
  })
  return `<div class="work-tree">
    ${!workers.length && status && status!==b.state(owner) && status!=='需我决定' && status!=='等待' ? workLabel(status):''}
    ${workers.map(({info,project,executor,ref,started})=>{
      const label=`${icon('folder')}<span>${esc(project?.name??'项目待核实')} · ${esc(executor?.agent||'执行者')}${executor?' '+(executor.index+1):''} · ${statusLabel(info?.stale?'已过期':info?.state==='working'?'执行中':info?.state==='waiting'?'等待':'待核实')}</span>`
      return `<div class="dispatch-links"><small class="branch">${label}</small>${info?.state==='working'&&!info.stale?clock(started||info.start,started?'执行活跃':'本次派发'):''}${executor&&info&&!info.stale?`<button class="link" data-read="work-${executor.index}">读执行 ›</button>`:''}${workers.length>1&&info?.progress&&!info.stale?`<small>${esc(info.progress)}</small>`:''}${dispatchWorkspace(b,ref,seen)}</div>`
    }).join('')}
  </div>`
}
function card(b: Board, entry: Entry,inline=false) {
  const open = b.expanded === entry.number && b.owner === entry.bot
  const d = open && b.detail
  const i = d || entry
  const key='item-'+esc(entry.bot)+'-'+i.number
  const data=i.digest || digestOf(b,entry)
  const hit=itemMatch(entry,data,b.keyword,b.name(entry.bot))
  const recentProgress=(entry.refs??[]).map(ref=>b.dispatches.get(ref)).filter(x=>x&&!x.stale&&x.progress).sort((a,c)=>c!.at-a!.at)[0]
  const progress=(entry.refs?.length||0)<2 && recentProgress && i.status==='in_progress' && recentProgress.at>(data?.at||0) && recentProgress.progress!==i.title?recentProgress.progress:''
  const summary=progress || data?.summary || (d && !data && isOpen(i)?d.events.find(e=>e.kind==='评论')?.text:'') || i.preview
  const caption=progress?'执行进展':data?.caption||'最新进展'
  const assets=data?.assets || (d?d.files??[]:[]).map(f=>({...f,label:f.name,group:'相关材料' as const}))
  const promoted=!open&&b.dynamic&&files(b,recent(b).slice(0,8)).slice(0,2).some(g=>g.i.bot===entry.bot&&g.i.number===entry.number)
  const lines=b.lines.get(b.digestKey(entry))?.data
  const label=(lines&&laneSummary(lines))||(entry.workerCount?entry.workerCount+' 条派发记录':'')
  const mode=i.chatId?'chat':i.workerCount && i.readableWorker!==false?'work-'+(i.readableWorker??0):'activity'
  return `<article class="${tone(i.status)}" data-item="${esc(entry.bot)}-${i.number}" data-owner="${esc(entry.bot)}" data-number="${i.number}" data-version="${i.version}">
    <button class="summary" id="${key}" data-owner="${esc(entry.bot)}" data-number="${i.number}" aria-expanded="${open}">
      <span class="row">
        <span class="badge">${icon(Object.hasOwn(icons,i.status)?i.status as keyof typeof icons:'all')}${esc(statusText(i.status))}</span><small class="origin">#${i.number}</small>
        ${inline&&!b.bot?`<small class="cut">${esc(b.name(entry.bot))}</small>`:''}${i.status==='in_progress'&&!b.bots.find(o=>o.id===entry.bot)?.stale?clock(data?.start,'事项持续'):''}${stamp(latest(entry))}${icon('down')}
      </span>
      <strong title="${esc(i.title)}">${esc(i.title)}</strong>
      ${summary && summary!==i.title && !(d && (d.wait===summary||d.context===summary||d.decisions.some(q=>q.question===summary)))?`<span class="preview${data?.qualified?' qualified':''}" title="${esc(summary)}">${open?`<b>${esc(caption)}</b>`:''}${esc(summary)}</span>`:''}
    </button>
    ${hit?`<small class="found">${hit.label} · ${marked(hit.value,b.keyword)}</small>`:''}
    ${workBranch(b,entry)}
    ${!open&&label?`<button class="line-jump" id="${key}-route" data-route="true">${icon('flow')}<span>${esc(label)}</span>时间线 ›</button>`:''}
    <div class="read-links">
      ${materials(promoted?assets.filter(a=>a.group!=='交付物'):assets,key,open)}
      <button id="${key}-read" class="read" data-read="${mode}" title="在面板切换对话与事项活动">${mode==='activity'?'读活动':'读对话'} ›</button>
    </div>
    ${open ? `<div class="detail">${notices(b)}${d ? detail(b,d) : b.syncing ? '<small role="status">正在读取详情…</small>' : ''}</div>` : ''}
  </article>`
}
function quantity(b:Board,n:number) {
  if (b.projectMode) return count(n,!b.inventory || b.inventory.incomplete || b.scopedProjects.some(p=>p.spaces.some(w=>w.uncertain)))
  if (b.scope.some(x=>x.stale)) return '旧 '+n
  return count(n,b.partial || b.metric==='busy' && b.bots.some(x=>x.chat==='未知'))
}
function empty(b:Board) {
  if(b.keyword&&(b.explore.busy||b.explore.hits.length||b.explore.partial||b.explore.outdated))return ''
  const search=!!b.keyword.trim()
  const restoring=search||b.filter!=='open'
  const bot=b.bots.find(x=>x.id===b.bot)
  const partial=b.projectMode?!b.inventory||b.inventory.incomplete:b.partial
  const busy=bot?.chat==='忙碌' && !restoring
  const title=partial?'数据不完整，暂时无法确认':search?'没有匹配结果':b.filter==='all'?'此范围暂无事项':b.filter!=='open'?'暂无'+b.filters[b.filter]+(b.projectMode?'会话':'事项'):
    b.projectMode?'暂无运行项目':b.metric==='busy'?'暂无已确认忙碌的 Bot':busy?'会话进行中，暂无待办事项':'暂无待办事项'
  const history=b.rows.filter(i=>!isOpen(i)).length
  const link=search?'<button id="clear">清空搜索</button>':!restoring && !b.projectMode && history?
    '<button id="history">查看已结束 · '+quantity(b,history)+' ›</button>':''
  const home=busy && !partial && b.activeHome(bot)
  return `<div class="empty" role="status">${icon(partial?'alert':search?'filter':busy?'bot':'done')}<span>${title}</span>${home?`<button id="active-home" data-active="${esc(home)}">打开主聊 ${icon('open')}</button>`:''}${link}</div>`
}
export function items(b: Board) {
  if(b.spotlight) {
    const i=b.bots.find(x=>x.id===b.owner)?.rows.find(r=>r.number===b.expanded)
    return '<button class="link" id="return-source">‹ 返回原位置</button>'+(i?'<section class="owner">'+card(b,i,true)+'</section>':'<small>来源已变化，请刷新。</small>')
  }
  if (b.projectMode) {
    const list=b.visibleProjects
    const history=b.filter==='open'?linked(b):''
    const none=!b.keyword && list.length && list.every(p=>p.spaces.every(w=>!w.tasks.length&&!w.uncertain))&&!b.inventory?.incomplete
    return results(b)+(list.length||history?`<div class="group">${none&&history?'<small>当前无会话，可查看项目历次事项</small>':''}${list.map(p=>project(b,p)).join('')}${history}</div>`:empty(b))
  }
  if(b.explore.library)return library(b)
  const visible = b.visible
  const search = !!b.keyword.trim()
  const pages = Math.ceil(visible.length/b.size)
  const reset = b.filter !== 'open' || search
  const offset = b.pageIndex*b.size
  const page = visible.slice(offset,offset+b.size)
  const pin = b.detail && b.expanded && !page.some(i=>i.bot===b.owner && i.number===b.expanded)
    ? `<small>${esc(b.name(b.owner))} · 已展开事项 · 不在当前页</small>${card(b,{...b.detail,bot:b.owner})}` : ''
  const groups=new Map<string,Entry[]>()
  for (const item of page) {
    if (!groups.has(item.bot)) groups.set(item.bot,[])
    groups.get(item.bot)!.push(item)
  }
  const overview=b.dynamic && !offset
  // Only remove a proven live child on its own workspace. Never suppress a
  // different task simply because it shares the project or the display name.
  const childSessions=page.flatMap(i=>isOpen(i)&&!b.bots.find(x=>x.id===i.bot)?.stale?
    b.lines.get(b.digestKey(i))?.data.sessions||[]:[])
  const separate=overview ? b.projects.map(p=>({...p,spaces:p.spaces.flatMap(w=>{
    // Extract unlinked work. A project with extra workers stays discoverable;
    // assigned dispatch summaries live only on their item.
    const linked=[...b.dispatches.values()].filter(d=>d.space===w.id)
    const tasks=w.tasks.filter(t=>['working','blocked','waiting'].includes(t.state) &&
      !linked.some(d=>t.session && d.session===t.session) &&
      !(!w.uncertain && t.session && childSessions.filter(c=>c.space===w.id&&c.session===t.session&&(!t.start||t.start>=c.start)).length===1))
    return tasks.length ? [{...w,tasks}] : []
  })})).filter(p=>p.spaces.length) : []
  const assigned=new Map<string,Project[]>()
  const independent:Project[]=[]
  for (const p of separate) {
    const owners=b.bots.filter(x=>p.spaces.every(w=>w.bot===x.name))
    if (owners.length===1) {
      const id=owners[0].id
      assigned.set(id,[...(assigned.get(id)??[]),p])
    } else if (!b.bot && !b.metric) independent.push(p)
  }
  if (overview) for (const x of b.scope) if (!groups.has(x.id) &&
      (!b.bot && (x.chat==='忙碌' || x.chat==='等待') || assigned.has(x.id)) && !x.rows.some(isOpen)) groups.set(x.id,[])
  const urgent=overview?page.filter(i=>['needs_you','waiting'].includes(i.status)):[]
  const grouped=Array.from(groups,([id,entries])=>{
    const bot=b.bots.find(x=>x.id===id)!
    const active=entries.filter(i=>!urgent.includes(i))
    if(overview&&!active.length&&!assigned.has(id)&&!['忙碌','等待','未知'].includes(bot.chat))return ''
    return `<section class="owner">
      ${!b.bot?ownerRow(b,bot):''}
      ${overview?sessionLine(b,bot):''}${active.map(i=>card(b,i)).join('')}
      ${(assigned.get(id)??[]).map(p=>project(b,p,true)).join('')}
    </section>`
  }).join('')
  const other=independent.length ? `<section class="independent"><h3>${b.linkIssues.length || b.bots.some(x=>x.rows.some(i=>i.active>(i.refs?.length||0))) || independent.some(p=>p.spaces.some(w=>b.links(w).length))?'项目会话':'独立项目'}</h3>${independent.map(p=>project(b,p,true)).join('')}</section>`:''
  const unknown=overview && !b.bot && !b.metric ? b.bots.filter(x=>x.chat==='未知' && !groups.has(x.id) && !x.rows.some(isOpen)).map(x=>ownerRow(b,x)).join(''):''
  const done=recent(b)
  const show=overview?done.slice(0,4):[]
  const attention=urgent.length?head('需决定与等待 · '+urgent.length)+'<section class="owner">'+urgent.map(i=>card(b,i,true)).join('')+'</section>':''
  const past=overview && (done.length || b.rows.length)?library(b)+(show.length?head('最近完成','查看已结束 · '+quantity(b,b.filterCounts.closed),'history')+'<section class="owner">'+dated(b,show)+'</section>':''):''
  const single=b.bots.find(x=>x.id===b.bot)
  const active=overview&&single&&!single.rows.some(isOpen)&&single.chat==='忙碌'&&!assigned.has(single.id)?'<small>会话进行中，暂无待办事项</small>'+sessionLine(b,single):''
  const now=active+grouped+other
  const selected=overview?attention+(now?head('当前动态')+now:!attention&&!show.length?empty(b):'')+past:
    !page.length?empty(b):'<section class="owner">'+dated(b,page)+'</section>'
  const hidden=b.expanded&&!page.some(i=>i.bot===b.owner&&i.number===b.expanded)&&!show.some(i=>i.bot===b.owner&&i.number===b.expanded)
  return `${results(b)}${hidden?pin:''}${selected}
  ${pages > 1 ? `<div class="row pager">
    <button id="prev" ${!b.pageIndex ? 'disabled' : ''}>上一页</button>
    <small>${b.pageIndex+1} / ${pages} 页</small><button id="next" ${b.pageIndex+1===pages ? 'disabled' : ''}>下一页</button>
  </div>` : ''}${unknown}`
}
const portraits = [
  [/开发|代码|dev/i,'#2764c4','M3 4h18v12H3zM8 20h8m-4-4v4M7 8l2 2-2 2m5 0h3'],
  [/运动|训练|fitness/i,'#008066','M16 5a1.6 1.6 0 1 1 0-3.2A1.6 1.6 0 1 1 16 5ZM5 10l4-3 5 1 3 4h4m-7-4-4 6 5 2 1 5m-6-7-3 5H2'],
  [/配置|设置|config/i,'#7251ba','M3 6h10m4 0h4M3 12h4m4 0h10M3 18h10m4 0h4M13 4h4v4h-4zM7 10h4v4H7zm6 6h4v4h-4z'],
  [/音乐|录音|audio/i,'#bc5228','M4 13V11a8 8 0 0 1 16 0v2M4 12h4v8H6a3 3 0 0 1-3-3v-3q0-2 1-2Zm16 0h-4v8h2a3 3 0 0 0 3-3v-3q0-2-1-2Z'],
  [/编辑|文稿|editor/i,'#a33e74','M13 3H5v18h14v-6M8 8h3m-3 4h2m2 5 1-4 7-7 2 2-7 7z']
] as const
function portrait(x:Stats) {
  const match = portraits.find(([pattern])=>pattern.test(x.name))
  let hash = 0
  for (const c of x.id) hash = (Math.imul(31,hash)+c.charCodeAt(0))>>>0
  const color = match?.[1] ?? `hsl(${hash%360} 56% 38%)`
  const symbol = match ? `<svg viewBox="0 0 24 24"><path d="${match[2]}"/></svg>` :
    esc(Array.from(x.name.trim())[0] || 'B')
  return `<span class="portrait" aria-hidden="true" data-portrait="${esc(x.id)}" title="看板图形头像" style="background:${color}">${symbol}</span>`
}
// Fixed labels only. The panel can swap text while checking without detaching a click target.
function statusLabel(value:string) {
  return `<span data-status="${esc(value)}">${esc(value)}</span>`
}
function ownerRow(b:Board,x:Stats) {
  const chats=x.chatCount??'未知'
  const state=b.state(x)
  const label=state==='需我决定'||(state==='空闲' && x.rows.some(i=>i.status==='needs_you'))?'':workLabel(state)
  const reason=x.lastChat ? x.chatIssue : state!=='未知' && x.chatIssue ? '会话未知' : ''
  const notes=[x.paused?'已暂停':'',reason,x.stale && !b.directoryIssue && x.rows.length?'事项已过期':''].filter(Boolean)
  const title='主聊天和新建聊天各算 1 个，同一聊天内多次问答只算 1 个'
  return `<div class="identity" data-owner="${esc(x.id)}">
    <button class="owner-title" data-bot="${esc(x.id)}" title="${esc(x.name)}">
      ${portrait(x)}<strong class="cut">${esc(x.name)}</strong>
      <small class="chats" aria-label="会话数 ${chats}" title="${title}">${chats} 会话</small>${label}
    </button>
    ${notes.length?`<small class="why">${notes.map(esc).join(' · ')}</small>`:''}
  </div>`
}
function project(b: Board, p: Project, standalone=false) {
  const n=running(p)
  const unknown=b.inventory?.incomplete || p.spaces.some(w=>w.uncertain)
  const waiting=p.spaces.some(w=>w.tasks.some(t=>['blocked','waiting'].includes(t.state)))
  const label=n?count(n,!!unknown)+' 个执行者':waiting?'等待输入':unknown?'状态待核实':'空闲'
  const key=(standalone?'live-':'')+p.id
  const rows=[...p.spaces].sort((a,c)=>Number(c.tasks.some(t=>t.state==='working'))-Number(a.tasks.some(t=>t.state==='working')))
  function session(w:Project['spaces'][number],t:typeof w.tasks[number],quick=false) {
    const data=`data-space="${esc(w.id)}" data-session="${esc(t.session||'')}"`
    const suffix=w.tasks.filter(x=>x.title===t.title).length>1?' · '+(w.tasks.indexOf(t)+1):''
    const title=esc(t.title+suffix)
    const readable=w.route && t.session && t.kind
    const state=sessionFilters[sessionState(t.state)]
    const id=encodeURIComponent(JSON.stringify([key,w.id,t.session,quick]))
    const link=readable?`<button id="session-${id}" class="link session" ${data} title="在面板阅读 · ${title}">${title}<span aria-hidden="true">›</span></button>`:title
    if (quick) return link+(t.state==='working'?clock(t.start):'')
    return `<div class="task"><small class="${t.state==='working'?'live':state==='等待输入'?'hold':''}">${state} ${t.state==='working'?clock(t.start):''} · ${esc(t.agent)}${readable?' · 面板阅读':''}</small>
      ${link}${readable && t.kind==='terminal' && t.state==='working'?`<button class="link" data-terminal="true" ${data}>定位终端 ${icon('open')}</button>`:''}</div>`
  }
  const first=standalone && rows.find(w=>w.tasks.length)
  const single=b.metric==='project:'+p.id
  const inner=`<div class="spaces">${rows.map(w=>{

      const direct=b.bots.filter(x=>x.name===w.bot)
      const addressable=w.route && !w.route.selector.startsWith('folder:')
      const same=p.spaces.filter(x=>x.name===w.name).length>1
      const title=esc(w.name+(same?' · '+(p.spaces.indexOf(w)+1):''))
      return `<div class="space">
        ${addressable?`<button class="link workspace" data-space="${esc(w.id)}"><b>${title}</b><span>打开工作区 ${icon('open')}</span></button>`:`<b>${title}</b><small> · ${w.route?'文件夹工作区':'地址待核实'}</small>`}
        ${w.branch && w.name!==w.branch ? `<small>${esc(w.branch.replace(/^refs\/heads\//,''))}</small>` : ''}
        ${[...w.tasks].sort((a,c)=>Number(c.state==='working')-Number(a.state==='working')).map(t=>session(w,t)).join('')}
        ${!w.tasks.length?`<small>${statusLabel(w.uncertain || unknown?'状态待核实':'空闲')}</small>`:''}
        ${w.bot ? direct.length===1 ? `<button class="link" data-bot="${esc(direct[0].id)}">工作区 Bot · ${esc(w.bot)}</button>` : `<p>工作区 Bot · ${esc(w.bot)}</p>` : ''}
        ${b.links(w).map(i=>`<button class="link" data-link="${i.number}" data-bot="${esc(i.bot)}">${icon('bot')}${esc(b.name(i.bot))} · #${i.number}</button>`).join('')}
      </div>`
    }).join('') || `<small>${unknown?'工作区信息不完整':'暂无工作区'}</small>`}
    </div>`
  if (single) return inner
  return `<details class="project" data-project="${esc(key)}">
    <summary><span class="row"><strong class="cut" title="${esc(p.name)}">${esc(p.name)}</strong>
      <small class="state ${n?'live':''}">${statusLabel(label)}</small>${icon('down')}</span></summary>
    ${inner}</details>${first?`<div class="quick">${session(first,first.tasks.find(t=>t.state==='working')??first.tasks[0],true)}</div>`:''}`
}
function warnings(b:Board) {
  const all=!b.bot && !b.metric
  const failure=b.scopeFailure
  const scopeNotes=all?b.warnings:b.projectMode?(failure?['项目数据不完整，请刷新核对。']:[]):
    [b.detailIssue,...b.scope.flatMap(x=>b.warnings.filter(msg=>msg.startsWith(x.name+' · ')))]
  const issues=[...new Set([b.projectMode?'':b.directoryIssue,...scopeNotes,...b.scope.map(x=>x.issue && x.name+' · '+x.issue)].filter(Boolean))]
  const links=b.linkIssues
  if (!failure && !issues.length && !links.length) return ''
  issues.push(...links)
  const time=failure && b.synced ? new Date(b.synced).toLocaleTimeString('zh-CN',{hour12:false}) : ''
  return `<details class="warnings${issues.some(t=>/无权限|授权/.test(t))?' urgent':''}" id="issues"><summary>${failure?'读取失败':links.length?'部分派发待核实':'数据范围有限'}${failure && time?' · 部分数据已过期':''}</summary>
    ${issues.map(i=>`<p>${esc(i)}</p>`).join('') || esc(b.syncIssue)}
    ${time?`<p>上次读取列表 ${time}</p>`:''}
    <button id="sync-retry">重试</button></details>`
}
// Use the same disambiguation in the menu, status controls and current scope.
function displayName(item:{name:string;id:string},items:{name:string;id:string}[]) {
  const peers=items.filter(x=>x.name===item.name).map(x=>x.id).sort()
  return item.name+(peers.length>1?' · '+(peers.indexOf(item.id)+1):'')
}
function profile(b:Board) {
  if (!b.bot && !b.metric) return ''
  const bot=b.bots.find(x=>x.id===b.bot)
  const project=b.projects.find(p=>b.metric==='project:'+p.id)
  const scopeBot=!!b.bot||b.metric==='busy'
  const name=bot?displayName(bot,b.bots):project?displayName(project,b.projects):
    b.metric==='busy'?'忙碌 Bot':b.metric==='running'?'运行项目':b.projectMode?'所选项目待核实':'所选 Bot 待核实'
  const chats=bot?.chatCount??'未知'
  const info=bot?`<small class="chats" title="主聊天和新建聊天各算 1 个，同一聊天内多次问答只算 1 个" aria-label="会话数 ${chats}">${bot.paused?'已暂停 · ':''}${chats} 会话</small>${workLabel(b.state(bot))}`:
    scopeBot?`<small>${quantity(b,b.scope.length)} 个 Bot</small>`:project?`<small>${count(project.spaces.length,!!b.inventory?.incomplete)} 工作区</small>${workLabel(running(project)?'项目执行中':b.inventory?.incomplete||project.spaces.some(w=>w.uncertain)?'状态待核实':project.spaces.some(w=>w.tasks.some(t=>sessionState(t.state)==='waiting'))?'等待':'空闲')}`:
    `<small>${count(b.scopedProjects.length,!!b.inventory?.incomplete)} 个项目</small>`
  return `<div class="profile" role="group" aria-label="当前范围">
    <button id="home" aria-label="返回总览">${icon('back')}总览</button>
    <strong title="${esc(name)}">${esc(name)}</strong>
    <span class="profile-info">${info}</span></div>
    ${bot?.chatIssue?`<small class="why">${esc(bot.chatIssue)}</small>`:''}`
}
// Keep the initial project order in this strip across status-driven
// resorting of the activity list. Match by project identity, never name.
const stripOrder=new WeakMap<Board,string[]>()
function stripProjects(b:Board){
  const byId=new Map(b.projects.map(p=>[p.id,p]))
  const list:Project[]=[]
  for(const id of stripOrder.get(b)||[]){
    const p=byId.get(id)
    if(p){list.push(p);byId.delete(id)}
  }
  list.push(...byId.values())
  stripOrder.set(b,list.map(p=>p.id))
  return list
}
function overview(b:Board) {
  const decisions=b.bots.reduce((sum,o)=>sum+o.rows.filter(i=>i.status==='needs_you').length,0)
  const busy=b.bots.filter(x=>b.busyBot(x))
  const incomplete=!!b.directoryIssue || !!b.directory?.incomplete
  const unknown=incomplete || b.bots.some(x=>x.chat==='未知' || x.issue || x.rows.some(i=>i.active>b.work(i).length))
  const partial=!b.inventory || b.inventory.incomplete
  const projects=b.projects.filter(running)
  const uncertain=partial || b.projects.some(p=>p.spaces.some(w=>w.uncertain))
  function stat(id:string,label:string,value:string,total:string,hint:string) {
    const bot=id==='busy'
    const kind=bot?'bots':'projects'
    const selected=bot?!!b.bot||b.metric===id:b.projectMode
    return `<div class="gauge-title">
      <button class="picker${selected?' chosen':''}" id="pick-${kind}" data-picker="${kind}" aria-expanded="false" aria-controls="picker-menu" aria-haspopup="menu">
        ${bot?'全部 Bot':'全部项目'}${icon('down')}</button>
      <button id="meter-${id}" class="stat" data-metric="${id}" aria-pressed="${b.metric===id}" title="${hint}" aria-label="${label} ${value} / ${total}">
        ${bot?'忙碌':'运行'}<strong>${value}</strong><span>/${total}</span></button></div>`
  }
  return `<header id="overview">
    <div class="gauges" role="group" aria-label="全局运行情况">
      <div class="gauge">
        ${stat('busy','忙碌 Bot',count(busy.length,!!unknown),count(b.bots.length,incomplete),'会话、已核实派发或所属项目正在运行的 Bot')}
        <div class="rings">${[...busy,...b.bots.filter(x=>!busy.includes(x))].map(x=>{
          const state=b.state(x)
          const title=esc(displayName(x,b.bots)+' · '+state)
          const cls=busy.includes(x)?x.chat==='忙碌'?'on':'on delegated':x.chat==='未知'||state.includes('核实')?'unsure':x.chat==='等待'?'attention':''
          return `<button id="ring-${esc(x.id)}" class="ring ${cls}" data-ring="${esc(x.id)}" aria-label="${title}" title="${title}" aria-pressed="${b.bot===x.id}">${portrait(x)}</button>`
        }).join('') || '<small>无记录</small>'}<button class="decide ${decisions?'hold':''}" id="decide" aria-label="全局需我决定 ${count(decisions,incomplete)}">待决定 ${count(decisions,incomplete||b.bots.some(o=>o.issue))}</button></div>
      </div>
      <div class="gauge">
        ${stat('running','运行项目',count(projects.length,uncertain),count(b.projects.length,partial),'筛选正在运行的项目')}
        <div class="strips" role="group" aria-label="切换项目">${stripProjects(b).map(p=>{
          const active=running(p)
          const state=active?'执行中':p.spaces.some(w=>w.uncertain)||partial?'待核实':p.spaces.some(w=>w.tasks.some(t=>['waiting','blocked'].includes(t.state)))?'等待输入':'空闲'
          const title=esc(displayName(p,b.projects)+' · '+state)
          const key='project:'+p.id
          return `<button id="strip-${esc(p.id)}" class="strip ${active?'on':state==='待核实'?'unsure':state==='等待输入'?'attention':''}" data-metric="${esc(key)}" aria-pressed="${b.metric===key}" title="${title}" aria-label="${title}"><span class="cut">${esc(displayName(p,b.projects))}</span></button>`
        }).join('')||'<small>无记录</small>'}</div>
      </div>
    </div>
    ${profile(b)}
  </header>`
}

export function view(b: Board) {
  if (!b.loaded) return `<section class="loading"><div class="row"><small>${b.explore.previous?.rows.length?'上次快照 · 正在更新':'正在读取看板…'}</small>${button('refresh','refresh','刷新')}</div>${b.explore.previous?.rows.map(i=>`<p>${esc(i.bot)} · #${i.number}<br>${esc(i.title)}</p>`).join('')||'<i></i><i></i><i></i>'}</section>`
  const label=b.explore.library?'交付':b.dynamic?'动态':b.filters[b.filter]
  const value=quantity(b,b.filterCounts[b.filter]??0)
  const placeholder=b.projectMode?'工作区、会话、事项编号':b.filter==='open'||b.filter==='all'?'搜事项、文件和对话':'标题 · 编号跨状态'
  return `${overview(b)}
    <div class="tools" id="toolbar">
      <button id="pick-scope" data-picker="scope" class="picker ${b.filter!=='open'?'chosen':''}" aria-label="筛选 · ${label} · ${value}" aria-expanded="false" aria-controls="picker-menu" aria-haspopup="menu">
        <span>${label}</span><b>${b.dynamic||b.explore.library?'':value}</b>${icon('down')}</button>
      <button id="reset" title="还原筛选" aria-label="还原筛选" ${(b.filter!=='open'||b.explicit||b.explore.library)&&!b.keyword.trim()?'':'hidden'}>${icon('close')}</button>
      <input id="search" type="search" aria-label="${b.projectMode?'查找当前项目内的工作区、会话或消息':'搜索事项、附件和会话，编号跨状态，清空恢复筛选'}" maxlength="120" placeholder="${placeholder}" value="${esc(b.keyword)}">
      ${button('refresh','refresh','刷新')}
    </div>
    ${warnings(b)}${!b.expanded ? notices(b) : ''}
    <section id="items" aria-label="看板列表">${items(b)}</section>`
}

export type Picker='bots'|'projects'|'scope'
type Choice={key:string;active:boolean;selected:boolean;html:string;group?:string}
export function choices(b:Board,kind:Picker):Choice[] {
  if (kind==='scope') {
    const counts=b.filterCounts
    const options:Choice[]=Object.entries(b.filters).map(([key,label],index)=>{
      const glyph=key==='open'?'all':key==='working'?'in_progress':key==='idle'?'done':key==='unknown'?'alert':key==='all'?'flow':key as keyof typeof icons
      const group=index===0?(b.projectMode?'会话范围':'常用范围'):index===(b.projectMode?1:3)?'具体状态':undefined
      return {key,group,active:false,selected:key===b.filter&&!b.dynamic&&!b.explore.library,html:`<span class="mark ${key}">${icon(glyph)}</span>
        <span>${label}</span><small>${quantity(b,counts[key])}</small>`}
    })
    if(!b.projectMode){
      options[0].group=undefined
      options.unshift({key:'dynamic',group:'常用范围',active:false,selected:b.dynamic,html:'<span class="mark">'+icon('flow')+'</span><span>动态概览</span><small></small>'})
      options.splice(4,0,{key:'files',active:false,selected:!!b.explore.library,html:'<span class="mark">'+icon('folder')+'</span><span>交付与附件</span><small></small>'})
    }
    return options
  }
  const bots=kind==='bots'
  const list=bots?b.bots:b.projects
  const selected=bots?b.bot:b.metric.startsWith('project:')?b.metric.slice(8):''
  const choices=list.map(x=>{
    const bot='chat' in x
    const active=bot?b.busyBot(x):!!running(x)
    const pending=bot?x.rows.some(isOpen):false
    const status=bot ? b.state(x) : active?'运行中':x.spaces.some(w=>w.tasks.some(t=>['blocked','waiting'].includes(t.state)))?'等待输入':
      b.inventory?.incomplete || x.spaces.some(w=>w.uncertain)?'待核实':'空闲'
    const name=displayName(x,list)
    const hint=bot ? [x.paused?'已暂停':'',x.chatIssue || (x.chatCount??'未知')+' 会话',
      pending ? x.rows.filter(isOpen).length+' 待办':x.rows.some(i=>i.status==='done')?'可看已完成':''].filter(Boolean).join(' · '):
      x.spaces.length+' 工作区'+(x.spaces.some(w=>w.tasks.length)?' · '+x.spaces.reduce((n,w)=>n+w.tasks.length,0)+' 会话':'')
    return {key:x.id,active,selected:selected===x.id,html:`${bot?portrait(x):'<span class="directory-icon">'+icon('folder')+'</span>'}
      <span class="choice-text"><strong>${esc(name)}</strong><small>${esc(hint)}</small></span>
      <small class="choice-state ${active?'live':/等|核实|未知|决定/.test(status)?'hold':''}">${esc(status)}</small>`}
  }).sort((a,c)=>Number(c.active)-Number(a.active))
  choices.unshift({key:'',active:false,selected:!selected,html:`<span class="directory-icon">${icon(bots?'bot':'folder')}</span>
    <strong>${bots?'全部 Bot':'全部项目'} · ${list.length}</strong><small>总览</small>`})
  return choices
}
