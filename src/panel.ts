import { explorer } from './explore'
import { recent,digestOf } from './stream'
import { Board } from './board'
import { view, type Picker } from './view'
import { createPicker } from './picker'
import { styles } from './styles'
import { watchPanel, RefreshPlan } from './lifecycle'
import { diagnostics } from './diagnostics'
import { readItem, readProject, refreshReader } from './reader'

const style = document.createElement('style')
style.textContent = styles
document.head.append(style)
document.documentElement.lang = 'zh-CN'
const main = document.createElement('main')
document.body.append(main)
const board = new Board({
  resolveChats:(q,signal)=>orca.plugin.request('resolveChats',q,{signal}),
  inventory: (_,signal) => orca.plugin.request('inventory',undefined,{signal}),
  pulse:signal=>orca.plugin.request('pulse',undefined,{signal,timeoutMs:9500}),
  dispatch: (q,signal) => orca.plugin.request('dispatch',q,{signal,timeoutMs:12000}),
  directory: (_,signal) => orca.plugin.request('directory',undefined,{signal}),
  list: (q,signal) => orca.plugin.request('list',q,{signal}),
  detail: (q,signal) => orca.plugin.request('detail',q,{signal}),
  openChat: q => orca.plugin.request('openChat', q),
  change: q => orca.plugin.request('change', q)
}, render)

const explore=explorer(board,render)
let composing=false
let shelfOrigin:{y:number;id:string}|undefined
const trail:{id:string;y:number;owner:string;number:number;spot:Board['spotlight']}[]=[]
async function backSource(){
  const prior=trail.pop()
  board.collapse()
  if(prior?.number)await board.expand(prior.number,prior.owner,prior.spot)
  else render()
  if(prior){
    const trace=document.getElementById(prior.id)?.closest('details')
    if(trace)trace.open=true
    window.scrollTo(0,prior.y);focus(prior.id)
  }
}
function focus(id: string) {
  document.getElementById(id)?.focus({preventScroll:true})
}
let origin:{y:number;id:string;explicit:boolean;filter:string;keyword:string;pageIndex:number;beforeSearch:Board['beforeSearch']}|undefined
let detailAnchor:{id:string;top:number}|undefined
function rememberOverview() {
  if (board.bot || board.metric) return
  const {filter,keyword,pageIndex,beforeSearch}=board
  origin={explicit:board.explicit,y:scrollY,id:document.activeElement?.id||'',filter,keyword,pageIndex,beforeSearch}
}
function fold() {
  if(board.spotlight)return void backSource()
  const id='item-'+board.owner+'-'+board.expanded
  board.collapse()
  render()
  const el=document.getElementById(id)
  focus(id)
  if (el && detailAnchor?.id===id) window.scrollBy(0,el.getBoundingClientRect().top-detailAnchor.top)
  else el?.scrollIntoView({block:'nearest'})
  detailAnchor=undefined
}
const picker=createPicker(board,(kind,key)=>{
  if (kind==='scope') {
    if(key==='dynamic')board.reset()
    else if(key==='files'){shelfOrigin={id:'pick-scope',y:scrollY};board.collapse();board.search('');board.explore.library='全部'}
    else board.select(key)
    render()
    window.scrollTo(0,0)
    return
  }
  if (!key) return home()
  if (kind==='bots') choose(key)
  else selectMetric('project:'+key,true)
},showAvatars)
const openProjects = board.openProjects
function rememberProjects() {
  main.querySelectorAll<HTMLDetailsElement>('[data-project]').forEach(el=>{
    if (el.open) openProjects.add(el.dataset.project!)
    else openProjects.delete(el.dataset.project!)
  })
}
// Decode bounded PNG bytes directly. No URL, external image request or HTML injection.
async function thumbnail(name:string,signal:AbortSignal) {
  const r = await orca.plugin.request('avatar',{name},{signal})
  if (!r.ok || !r.data) return
  const bytes = Uint8Array.from(atob(r.data),c=>c.charCodeAt(0))
  const image = await createImageBitmap(new Blob([bytes],{type:'image/png'}),{
    resizeWidth:96,resizeHeight:96,resizeQuality:'high'
  })
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const ctx = canvas.getContext('2d')
  ctx?.drawImage(image,0,0)
  image.close()
  if (ctx) return canvas
}
let snapshot = '', portraitTime = 0
let images = new AbortController()
const portraits = new Map<string,ReturnType<typeof thumbnail>>()
function showAvatars() {
  if (board.paused) return
  const key=JSON.stringify(board.bots.map(b=>[b.id,b.name]))
  if (snapshot !== key || Date.now()-portraitTime>=60000) {
    portraitTime=Date.now()
    images.abort()
    images = new AbortController()
    snapshot = key
    portraits.clear()
  }
  document.querySelectorAll<HTMLElement>('main [data-portrait],#picker-menu [data-portrait]').forEach(async el => {
    const bot = board.bots.find(b=>b.id===el.dataset.portrait)
    if (!bot || board.bots.filter(b=>b.name===bot.name).length!==1 ||
        !board.inventory?.homes.some(h=>h.bot===bot.name)) return
    const {signal} = images
    if (!portraits.has(bot.id)) portraits.set(bot.id,thumbnail(bot.name,signal).catch(()=>undefined))
    const canvas = await portraits.get(bot.id)
    if (!el.isConnected || signal.aborted) return
    if (!canvas) {
      el.querySelector('canvas')?.remove()
      el.title = '看板图形头像'
      return
    }
    const target=el.querySelector('canvas') ?? document.createElement('canvas')
    target.width=target.height=96
    target.getContext('2d')?.drawImage(canvas,0,0)
    if (!target.isConnected) el.append(target)
    el.title = '本机 Bot 头像'
  })
}
// Patch only changed blocks. In particular never detach a live input or rewrite its
// value during composition. Keep the old canvas painted until the new one decodes.
const markup = new WeakMap<Element,string>()
// Keep horizontal navigation independent of the list and reader scroll anchors.
function revealSelection(keepProjectScroll=false) {
  for (const rail of Array.from(main.querySelectorAll<HTMLElement>('.rings,.strips'))) {
    if(keepProjectScroll && rail.classList.contains('strips'))continue
    const selected=rail.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!selected) continue
    const box=rail.getBoundingClientRect(), item=selected.getBoundingClientRect()
    if(item.top<box.top+3)rail.scrollTop+=item.top-box.top-3
    else if(item.bottom>box.bottom-3)rail.scrollTop+=item.bottom-box.bottom+3
    if(rail.scrollWidth<=rail.clientWidth)continue
    if (item.left<box.left+2) rail.scrollLeft+=item.left-box.left-2
    else if (item.right>box.right-2) rail.scrollLeft+=item.right-box.right+2
  }
}
window.addEventListener('resize',()=>revealSelection())
function patch(html:string) {
  const template = document.createElement('template')
  template.innerHTML = html
  const old = Array.from(main.children)
  const keep = new Set<Element>()
  const blocks = Array.from(template.content.children)
  const key = (el:Element)=>el.id || el.tagName+'.'+el.className
  for (const next of blocks) {
    const current = old.find(el=>key(el)===key(next) && !keep.has(el))
    const source = next.outerHTML
    if (current && (markup.get(current)===source || next.matches('.tools'))) {
      if (next.matches('.tools')) {
        const search = current.querySelector('input')!
        if (!composing && search.value!==board.keyword) search.value = board.keyword
        const input=next.querySelector('input')!
        search.placeholder=input.placeholder
        search.setAttribute('aria-label',input.getAttribute('aria-label')!)
        const scope=current.querySelector<HTMLButtonElement>('#pick-scope')!
        const fresh=next.querySelector<HTMLButtonElement>('#pick-scope')!
        if (scope.innerHTML!==fresh.innerHTML) scope.innerHTML=fresh.innerHTML
        scope.className=fresh.className
        scope.setAttribute('aria-label',fresh.getAttribute('aria-label')!)
        current.querySelector<HTMLElement>('#reset')!.hidden=next.querySelector<HTMLElement>('#reset')!.hidden
      }
      keep.add(current)
      continue
    }
    if (current) {
      current.querySelectorAll('[data-portrait] canvas').forEach(canvas=>{
        const target=Array.from(next.querySelectorAll<HTMLElement>('[data-portrait]')).find(el=>
          el.dataset.portrait===canvas.parentElement?.dataset.portrait)
        if (target) { target.append(canvas); target.title='本机 Bot 头像' }
      })
      next.querySelectorAll<HTMLDetailsElement>('details').forEach(d=>{
        const article = d.closest('article')
        if (!article) return
        const prior = Array.from(current.querySelectorAll('article')).find(a=>a.dataset.item===article.dataset.item)
        const similar = Array.from(prior?.querySelectorAll('details') ?? []).filter(other=>
          other.querySelector('summary')?.textContent?.split(' · ')[0]===d.querySelector('summary')?.textContent?.split(' · ')[0])
        const list=Array.from(article.querySelectorAll('details'))
        const index = list.slice(0,list.indexOf(d)).filter(other=>
          other.querySelector('summary')?.textContent===d.querySelector('summary')?.textContent).length
        if (similar[index]) d.open = similar[index].open
      })
      if (next.tagName==='DETAILS') next.toggleAttribute('open',current.hasAttribute('open'))
      if (next.id==='overview') {
        // A status-only refresh must not yank a manually scrolled rail back
        // to a selected project that the user has already scrolled past.
        const selected='.strip[aria-pressed=true]'
        const sameProject=current.querySelector(selected)?.id===next.querySelector(selected)?.id
        const positions=Array.from(current.querySelectorAll('.rings,.strips'),el=>[el.scrollLeft,el.scrollTop])
        current.replaceWith(next)
        next.querySelectorAll('.rings,.strips').forEach((el,i)=>{el.scrollLeft=positions[i]?.[0]??0;el.scrollTop=positions[i]?.[1]??0})
        revealSelection(sameProject)
      } else current.replaceWith(next)
    } else {
      const before = old.find(el=>el.isConnected && !keep.has(el))
      main.insertBefore(next,before ?? null)
    }
    markup.set(next,source)
    keep.add(next)
  }
  for (const el of old) if (!keep.has(el)) el.remove()
}
// A single visible batch at a time. The bridge only reads item metadata and
// events, never a list of chats. Cache entries are scoped to an exact revision.
let pending:AbortController|undefined
let timer:number|undefined
const failed=new Map<string,number>()
function schedule(){
  if(pending || board.paused || timer!==undefined || document.hidden) return
  timer=window.setTimeout(()=>{timer=undefined;void enrich()},80)
}
async function enrich(){
  if(board.paused || document.hidden || pending || document.querySelector('.reader[open]')) return
  if(board.explore.library || board.explore.busy)return
  const items=board.visible.slice(board.pageIndex*board.size,(board.pageIndex+1)*board.size)
  const latest=board.dynamic?recent(board).slice(0,8):[]
  items.push(...latest)
  const batch=items.filter(i=>{
    if(board.expanded===i.number && board.owner===i.bot || !i.revision || board.digests.has(board.digestKey(i)) || (failed.get(board.digestKey(i))||0)>Date.now()) return false
    const r=document.getElementById('item-'+i.bot+'-'+i.number)?.getBoundingClientRect()
    return latest.includes(i) || r && r.bottom>=-60 && r.top<=window.innerHeight+90
  }).slice(0,4)
  if(!batch.length) return
  const ctrl=pending=new AbortController()
  try {
    const r=await orca.plugin.request('summaries',{items:batch.map(i=>({bot:i.bot,number:i.number,revision:i.revision!}))},{signal:ctrl.signal,timeoutMs:15000})
    if(ctrl.signal.aborted) return
    for(const [index,i] of batch.entries()) {
      const key=board.digestKey(i)
      const digest=r.ok && r.data[index]
      if(digest && board.bots.some(b=>b.rows.some(j=>board.digestKey(j)===key))) {
        board.digests.set(key,digest)
        failed.delete(key)
      } else failed.set(key,Date.now()+25000)
    }
    while(board.digests.size>100) board.digests.delete(board.digests.keys().next().value!)
    while(failed.size>100) failed.delete(failed.keys().next().value!)
    if(!document.querySelector('.reader[open]')) render()
  } catch {
    if(!ctrl.signal.aborted) for(const i of batch) failed.set(board.digestKey(i),Date.now()+25000)
  } finally {pending=undefined;schedule()}
}
window.addEventListener('scroll',schedule,{passive:true})
window.addEventListener('resize',schedule)
document.addEventListener('close',()=>{if(!board.paused) render()},true)
// One low-priority visible request at a time. An explicit open preempts hints.
let lineJob:{key:string;ctrl:AbortController;full:boolean}|undefined
let lineTimer=0
function lineSync(){
  const d=board.detail,full=!!d
  const key=d&&board.digestKey({...d,bot:board.owner})
  const modal=!!document.querySelector('.reader[open]')
  if(lineJob&&(lineJob.full!==full || full&&lineJob.key!==key || modal || board.paused || board.explore.busy&&!full)){
    lineJob.ctrl.abort()
    lineJob=undefined
  }
  if(board.paused||document.hidden||modal||lineJob||!board.loaded||!full&&(board.expanded||board.explore.busy||board.explore.library))return
  clearTimeout(lineTimer)
  lineTimer=window.setTimeout(async()=>{
    if(document.hidden||board.paused||lineJob||document.querySelector('.reader[open]'))return
    const rows=d?[{...d,bot:board.owner}]:board.rows.filter(i=>{
      const r=document.getElementById('item-'+i.bot+'-'+i.number)?.getBoundingClientRect()
      return r&&r.bottom>0&&r.top<innerHeight&&!!(i.workerCount||i.chatId)&&!!digestOf(board,i)
    }).sort((a,b)=>b.active-a.active)
    const row=rows.find(i=>{
      const prior=board.lines.get(board.digestKey(i))
      return !prior||!prior.at||full&&!prior.full||(!['done','canceled'].includes(i.status)&&prior.at<board.synced&&Date.now()-prior.at>2000)
    })
    if(!row)return
    const k=board.digestKey(row),ctrl=new AbortController()
    lineJob={key:k,ctrl,full}
    let data:import('./protocol').Lines|undefined
    try{
      const result=await orca.plugin.request('lines',{number:row.number,bot:row.bot,version:row.version,summary:!full},{signal:ctrl.signal,timeoutMs:40000})
      if(result.ok)data=result.data
    }catch{/* Keep the verified item activity available. */}
    if(ctrl.signal.aborted)return
    lineJob=undefined
    if(!board.rows.some(r=>board.digestKey(r)===k))return
    const previous=board.lines.get(k)
    if(!data&&previous?.full)data={...previous.data,partial:true,sessions:[]}
    board.lines.set(k,{data:data||{points:[],workers:0,children:0,rounds:0,active:0,finished:0,partial:true,native:0},full,at:Date.now()})
    if(board.lines.size>80)board.lines.delete(board.lines.keys().next().value!)
    if(!document.querySelector('.reader[open]'))render()
  },full?20:350)
}
window.addEventListener('scroll',lineSync,{passive:true})
let historyScope=''
function render() {
  if(board.detail?.digest && board.detail.revision) board.digests.set(board.digestKey({...board.detail,bot:board.owner}),board.detail.digest)
  explore.sync()
  lineSync()
  schedule()
  rememberProjects()
  const active = document.activeElement
  const focusedItem=active?.closest('article')?.dataset.item
  const focusedSummary=active?.matches('summary')?active.textContent:undefined
  const focusedProject = active?.matches('.project > summary') ? active.parentElement?.dataset.project : undefined
  const visiblePoint=Array.from(main.querySelectorAll<HTMLElement>('.line-body[id]')).find(el=>{
    const box=el.getBoundingClientRect()
    return box.top>=0&&box.top<innerHeight
  })
  const pointY=visiblePoint?.getBoundingClientRect().top
  const y = window.scrollY
  const anchor = y>40 && Array.from(main.querySelectorAll<HTMLElement>('article,.tools,.flow,[data-project],.identity'))
    .find(el=>el.getBoundingClientRect().bottom>74)
  const top = anchor && anchor.getBoundingClientRect().top
  // Replacing the project group after a trace batch must not collapse
  // an already opened history or move keyboard focus to the document.
  const scope=board.projectMode && !board.spotlight?JSON.stringify([board.metric,board.filter,board.keyword]):''
  const history=scope && scope===historyScope?main.querySelector<HTMLDetailsElement>('.group > .trace'):null
  const historyFocus=history && active===history.querySelector('summary')
  historyScope=scope
  patch(view(board))
  if(history && !history.isConnected){
    const fresh=main.querySelector<HTMLDetailsElement>('.group > .trace')
    if(fresh) fresh.open=history.open
    if(historyFocus)fresh?.querySelector('summary')?.focus({preventScroll:true})
  }
  picker.sync()
  showAvatars()
  main.querySelectorAll<HTMLDetailsElement>('[data-project]').forEach(el=>{
    el.open = openProjects.has(el.dataset.project!)
    if (focusedProject===el.dataset.project && !active?.isConnected)
      el.querySelector('summary')?.focus({preventScroll:true})
  })
  main.setAttribute('aria-busy', String(!!board.busy))
  main.querySelector('#refresh')?.classList.toggle('reading',board.checking || !board.loaded)
  if (board.busy) {
    main.querySelectorAll<HTMLInputElement>(':enabled').forEach(el => { el.dataset.lock=''; el.disabled = true })
  } else {
    main.querySelectorAll<HTMLInputElement>('[data-lock]').forEach(el=>{ el.disabled=false; delete el.dataset.lock })
    if (active?.id && !active.isConnected) focus(active.id)
    else if(focusedItem && focusedSummary && !active?.isConnected){
      Array.from(main.querySelectorAll('article summary')).find(x=>x.closest('article')?.dataset.item===focusedItem &&
        x.textContent===focusedSummary)?.closest('summary')?.focus({preventScroll:true})
    }
    else if (active instanceof HTMLElement && !active.isConnected && active.dataset.bot) {
      Array.from(main.querySelectorAll<HTMLElement>('[data-bot]')).find(el=>
        el.dataset.bot===active.dataset.bot && el.className===active.className)?.focus({preventScroll:true})
    }
  }
  const livePoint=visiblePoint&&document.getElementById(visiblePoint.id)
  if(livePoint&&pointY!==undefined){
    window.scrollTo(0,window.scrollY+livePoint.getBoundingClientRect().top-pointY)
  }else if (anchor && typeof top==='number') {
    const current = anchor.isConnected ? anchor : Array.from(main.querySelectorAll<HTMLElement>('article,[data-project],.identity'))
      .find(el=>el.dataset.item && el.dataset.item===anchor.dataset.item ||
        el.dataset.project && el.dataset.project===anchor.dataset.project ||
        el.dataset.owner && el.dataset.owner===anchor.dataset.owner && !anchor.dataset.item)
    window.scrollTo(0,current ? window.scrollY+current.getBoundingClientRect().top-top : y)
  }
}

main.addEventListener('keydown',event=>{
  if (event.key==='Enter' && event.shiftKey && (event.target as HTMLElement)?.id==='refresh') {
    event.preventDefault()
    info.show()
    return
  }
  if ((event.key==='ArrowUp'||event.key==='ArrowDown') && event.target instanceof HTMLElement && event.target.dataset.picker) {
    event.preventDefault()
    return picker.open(event.target.dataset.picker as Picker,event.key==='ArrowUp')
  }
  if (event.key!=='Escape' || event.isComposing || board.busy || event.target instanceof HTMLInputElement) return
  if (board.expanded) fold()
  else if (board.keyword) {board.search('');render()}
  else if(board.explore.library)document.getElementById('leave-library')?.click()
  else if (board.filter!=='open'||board.explicit) { board.reset();render() }
  else if (board.metric||board.bot) home(true)
})
main.addEventListener('input', event => {
  const el = event.target
  if (el instanceof HTMLInputElement && !board.busy && !(event as InputEvent).isComposing) {
    board.search(el.value)
    render()
    window.scrollTo(0,0)
  }
})
main.addEventListener('compositionstart',()=>{composing=true})
main.addEventListener('compositionend',event=>{
  composing=false
  if(event.target instanceof HTMLInputElement&&!board.busy){
    board.search(event.target.value)
    render()
    window.scrollTo(0,0)
  }
})
function home(back=false) {
  const fromProject=board.projectMode
  const prior=back?origin:undefined
  board.home()
  if (prior) {
    board.keyword=prior.keyword
    board.beforeSearch=prior.beforeSearch
    board.explicit=prior.explicit
    board.filter=prior.filter
    board.pageIndex=Math.min(prior.pageIndex,Math.max(0,Math.ceil(board.visible.length/board.size)-1))
  }
  origin=undefined
  void board.enter()
  window.scrollTo(0,prior?.y||0)
  focus(prior?.id && document.getElementById(prior.id)?prior.id:fromProject?'pick-projects':'pick-bots')
}
function choose(id:string) {
  if (!id) return home(true)
  if (id===board.bot && !board.metric) return
  rememberOverview()
  board.selectBot(id)
  void board.enter()
  window.scrollTo(0,0)
  focus('pick-bots')
}
function selectMetric(metric:string,fromMenu=false) {
  if (board.metric===metric) return fromMenu?undefined:home(true)
  rememberOverview()
  board.setMetric(metric)
  void board.enter()
  window.scrollTo(0,0)
}
function scrollToSection(selector: string) {
  main.querySelector(selector)?.scrollIntoView({block:'start'})
}
main.addEventListener('keydown',event=>{
  if (event.target instanceof HTMLInputElement && !event.isComposing && !board.busy) {
    if (event.key==='Enter') {event.preventDefault(); main.querySelector<HTMLButtonElement>('.hit,.summary')?.click()}
    if (event.key==='Escape') {event.preventDefault(); if (board.keyword) board.search(''); else board.reset();render();focus('search')}
  }
})
main.addEventListener('click', async event => {
  const project = event.target instanceof Element && event.target.closest<HTMLDetailsElement>('.project > summary')?.parentElement
  if (project instanceof HTMLDetailsElement && !project.open && !board.busy) {
    event.preventDefault()
    project.open = true
    return
  }
  const button = event.target instanceof Element && event.target.closest('button')
  if (!button || board.busy) return
  const {id, dataset} = button
  if(id==='refresh' && !event.altKey && !event.shiftKey) {
    failed.clear()
    board.explore.retry++
    board.explore.traces.clear()
    board.digests.clear()
    for(const r of board.lines.values())r.at=0
    lineJob?.ctrl.abort();lineJob=undefined
    pending?.abort()
  }
  if (id==='refresh' && (event.altKey || event.shiftKey)) {
    info.show()
    return
  }
  const x=board.explore
  if(id==='return-source')return backSource()
  if(dataset.jump && dataset.who) {
    const row=board.bots.find(o=>o.id===dataset.who)?.rows.find(i=>i.number===Number(dataset.jump))
    if(!row)return
    if(!board.spotlight)trail.length=0
    trail.push({id,y:scrollY,owner:board.owner,number:board.expanded,spot:board.spotlight})
    await board.expand(row.number,row.bot,row)
    if(board.spotlight===row){window.scrollTo(0,0);focus('return-source')}
    return
  }
  if(id==='decide'){board.home();board.select('needs_you');render();window.scrollTo(0,0);return}
  if(id==='library'||dataset.type) {
    if(id==='library'){shelfOrigin={id,y:scrollY};board.collapse()}
    x.library=dataset.type||'全部'
    render()
    focus(id==='library'?'type-0':id)
    window.scrollTo(0,0)
    return
  }
  if(id==='leave-library'){
    x.library='';render();window.scrollTo(0,shelfOrigin?.y||0);focus(shelfOrigin?.id||'pick-scope');return
  }
  if(id==='more-hits'){x.more+=24;render();focus('hit-'+(x.more-24));return}
  if(id==='include'){board.select('all');render();return}
  if(dataset.rescan){x.retry++;render();return}
  if(dataset.thread && dataset.who){
    readProject({bot:dataset.who,chatId:dataset.thread},id,board.name(dataset.who),'Bot',board.name(dataset.who))
    return
  }
  if(dataset.hit){
    const hit=x.hits[Number(dataset.hit)]
    if(!hit)return
    const s=hit.source
    if('item'in s) readItem({bot:s.item.bot,number:s.item.number},board.name(s.item.bot),'work-'+s.index,undefined,hit,board.keyword,id)
    else readProject('thread'in s?s.thread:s.session,id,hit.label,'搜索结果','thread'in s?board.name(s.thread.bot):'执行者',hit,board.keyword)
    return
  }
  if (dataset.picker) return picker.open(dataset.picker as Picker)
  if (id==='home') return home(true)
  if (dataset.metric) {
    selectMetric(dataset.metric)
    focus(document.getElementById(id)?id:board.projectMode?'pick-projects':'pick-bots')
    return
  }
  if (dataset.ring) {
    choose(board.bot===dataset.ring?'':dataset.ring)
    focus(id)
    return
  }
  if(dataset.more) {
    const head=button.closest('article')?.querySelector<HTMLButtonElement>('.summary')
    if(!head) return
    const {number,owner}=head.dataset
    detailAnchor={id:head.id,top:head.getBoundingClientRect().top}
    await board.expand(Number(number),owner)
    if(board.expanded!==Number(number)||board.owner!==owner)return
    const article=document.getElementById(head.id)?.closest('article')
    const files=article?.querySelector<HTMLDetailsElement>('.files')
    if(files) files.open=true
    const target=files?.querySelector('summary') || article?.querySelector<HTMLElement>('.asset') || document.getElementById(head.id)
    target?.focus({preventScroll:true})
    target?.scrollIntoView({block:'nearest'})
    return
  }
  if (dataset.active || dataset.space || dataset.file || dataset.url) {
    const report=(msg:string)=>{
      if (!button.isConnected) return
      const notice=document.createElement('small')
      notice.setAttribute('role','status')
      notice.textContent=msg
      if (button.nextElementSibling?.matches('[role=status]')) button.nextElementSibling.remove()
      button.after(notice)
    }
    try {
      button.disabled=true
      if(dataset.active){
        const bot=board.bots.find(x=>x.id===(dataset.who||board.bot))
        if(!bot || board.activeHome(bot)!==dataset.active) return report('会话已变化，请刷新。')
        const r=await orca.plugin.request('focusHome',{bot:bot.id,chatId:dataset.active})
        if(!r.ok) report(r.message)
        return
      }
      if (dataset.file || dataset.url) {
        const row=button.closest('article')!.dataset
        const bot=row.owner!,number=Number(row.number),version=Number(row.version)
        const entry=board.bots.find(o=>o.id===bot)?.rows.find(i=>i.bot===bot && i.number===number && i.version===version)
        const assets=entry && digestOf(board,entry)?.assets
        if(!assets?.some(a=>dataset.url?a.url===dataset.url:a.key===dataset.file)) return report('事项已变化，请刷新。')
        if(dataset.url){
          const url=new URL(dataset.url)
          if(url.protocol!=='https:' || url.username || url.password) return report('链接不可用。')
          const result=await orca.host.call('shell.openExternal',{url:url.href})
          if(!result.opened) report('未打开链接，请检查宿主确认或权限。')
          return
        }
        const r=await orca.plugin.request('itemFile',{bot,number,version,key:dataset.file!})
        if (!r.ok) report(r.message)
        return
      }
      const matches=board.projects.flatMap(p=>p.spaces).filter(w=>w.id===dataset.space)
      const w=matches[0]
      if (matches.length!==1 || !w.route) return report('工作区已变化，请刷新。')
      if (dataset.session) {
        const t=w.tasks.find(t=>t.session===dataset.session)
        if (!t?.kind || !t.session) return report('会话已变化，请刷新。')
        const target={...w.route,session:t.session,kind:t.kind}
        if (!dataset.terminal) {
          button.disabled=false
          readProject(target,id,t.title,w.name,t.agent)
          return
        }
        const r=await orca.plugin.request('focusTerminal',target)
        if (!r.ok) report(r.message)
      } else {
        const r=await orca.plugin.request('openWorkspace',w.route)
        report(r.ok?'已请求打开工作区':r.message)
      }
    } catch {report('请求失败，请刷新后重试。')}
    finally {button.disabled=false}
    return
  }
  if(dataset.linesRetry&&board.detail){
    board.lines.delete(board.digestKey({...board.detail,bot:board.owner}))
    render()
    return
  }
  if(dataset.route){
    const row=button.closest('article')!.dataset
    const head=button.closest('article')!.querySelector<HTMLElement>('.summary')!
    detailAnchor={id:head.id,top:head.getBoundingClientRect().top}
    await board.expand(Number(row.number),row.owner)
    if(board.owner===row.owner&&board.expanded===Number(row.number)){
      const path=main.querySelector<HTMLElement>('.milestones')
      path?.focus({preventScroll:true});path?.scrollIntoView({block:'start'})
    }
    return
  }
  if(dataset.point!==undefined&&board.detail){
    const d=board.detail,bot=board.owner
    const p=board.lines.get(board.digestKey({...d,bot}))?.data.points[Number(dataset.point)]
    if(p?.mode)readItem({bot,number:d.number},board.name(bot),p.mode,d,undefined,'',id,p)
    return
  }
  if (dataset.read) {
    const row=button.closest('article')!
    const bot=row.dataset.owner!, number=Number(row.dataset.number)
    const known=board.owner===bot && board.expanded===number ? board.detail : undefined
    readItem({bot,number},board.name(bot),dataset.read,known,undefined,'',id)
    return
  }
  const expanded = 'item-' + board.owner + '-' + board.expanded
  if (dataset.bot) {
    if (dataset.link) {
      rememberOverview()
      board.selectBot(dataset.bot)
      board.reset()
      const number = Number(dataset.link)
      board.select('all')
      const index = board.visible.findIndex(i=>i.number===number)
      if (index>=0) board.pageIndex = Math.floor(index/board.size)
      await board.expand(number,dataset.bot)
      if (board.owner!==dataset.bot || board.expanded!==number) return
      scrollToSection('article:has([aria-expanded=true])')
    } else choose(dataset.bot===board.bot?'':dataset.bot)
    return
  }
  if (dataset.number || id === 'fold') {
    const number = Number(dataset.number)
    if (id === 'fold' || id === expanded) {
      return fold()
    }
    detailAnchor={id,top:button.getBoundingClientRect().top}
    await board.expand(number,dataset.owner)
    if (board.owner!==dataset.owner || board.expanded!==number) return
    const article = document.getElementById(id)?.closest('article')
    if (article && (article.getBoundingClientRect().top<68 || article.getBoundingClientRect().bottom > window.innerHeight)) article.scrollIntoView({block:'start'})
  } else switch (id) {
    case 'sync-retry':
    case 'refresh':
    case 'reload': await board.refresh(false,true); return
    case 'retry':
      if (board.expanded) await board.expand(board.expanded,board.owner)
      else await board.refresh()
      break
    case 'reset': board.reset(); render(); window.scrollTo(0,0); focus('search');return
    case 'clear': board.search(''); render(); focus('search'); return
    case 'history': board.select('closed'); render(); focus('pick-scope');return
    case 'next':
    case 'prev':
      board.turn(id === 'next')
      render()
      scrollToSection('#items')
      return
    case 'chat': await board.openChat(); break
    case 'move':
    case 'cancel':
      board.confirm(dataset.move ?? '')
      render()
      focus(board.pending ? 'cancel' : 'move')
      return
    case 'submit': await board.submit(); break
  }
  focus(id)
})
void orca.plugin.request('previous').then(r=>{
  if(!board.loaded && r.ok && r.data?.rows.length){board.explore.previous=r.data;render()}
}).catch(()=>{})
const plan=new RefreshPlan()
const info=diagnostics(plan)
watchPanel(board,plan,()=>{
  clearTimeout(lineTimer)
  lineJob?.ctrl.abort();lineJob=undefined
  explore.stop()
  picker.close(false)
  images.abort()
  pending?.abort()
  snapshot=''
  portraits.clear()
},()=>{
  const modal=document.querySelector<HTMLDialogElement>('.reader[open]')
  if (!modal || board.paused) return
  const row=board.bots.find(b=>b.id===modal.dataset.bot)?.rows.find(i=>i.number===Number(modal.dataset.number))
  refreshReader(row?.version)
},info.draw)
