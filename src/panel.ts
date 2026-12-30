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

function focus(id: string) {
  document.getElementById(id)?.focus({preventScroll:true})
}
let origin:{y:number;id:string;filter:string;keyword:string;pageIndex:number;beforeSearch:Board['beforeSearch']}|undefined
let detailAnchor:{id:string;top:number}|undefined
function rememberOverview() {
  if (board.bot || board.metric) return
  const {filter,keyword,pageIndex,beforeSearch}=board
  origin={y:scrollY,id:document.activeElement?.id||'',filter,keyword,pageIndex,beforeSearch}
}
function fold() {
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
    board.select(key)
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
function revealSelection() {
  for (const rail of Array.from(main.querySelectorAll<HTMLElement>('.rings,.strips'))) {
    const selected=rail.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!selected || rail.scrollWidth<=rail.clientWidth) continue
    const box=rail.getBoundingClientRect(), item=selected.getBoundingClientRect()
    if (item.left<box.left+2) rail.scrollLeft+=item.left-box.left-2
    else if (item.right>box.right-2) rail.scrollLeft+=item.right-box.right+2
  }
}
window.addEventListener('resize',revealSelection)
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
        if (search.value!==board.keyword) search.value = board.keyword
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
        const positions=Array.from(current.querySelectorAll('.rings,.strips'),el=>el.scrollLeft)
        current.replaceWith(next)
        next.querySelectorAll('.rings,.strips').forEach((el,i)=>{el.scrollLeft=positions[i]??0})
        revealSelection()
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
function render() {
  rememberProjects()
  const active = document.activeElement
  const focusedProject = active?.matches('.project > summary') ? active.parentElement?.dataset.project : undefined
  const y = window.scrollY
  const anchor = y>40 && Array.from(main.querySelectorAll<HTMLElement>('article,.tools,.flow,[data-project],.identity'))
    .find(el=>el.getBoundingClientRect().bottom>74)
  const top = anchor && anchor.getBoundingClientRect().top
  patch(view(board))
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
    else if (active instanceof HTMLElement && !active.isConnected && active.dataset.bot) {
      Array.from(main.querySelectorAll<HTMLElement>('[data-bot]')).find(el=>
        el.dataset.bot===active.dataset.bot && el.className===active.className)?.focus({preventScroll:true})
    }
  }
  if (anchor && typeof top==='number') {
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
  else if (board.filter!=='open') { board.reset();render() }
  else if (board.metric||board.bot) home(true)
})
main.addEventListener('input', event => {
  const el = event.target
  if (el instanceof HTMLInputElement && !board.busy) {
    board.search(el.value)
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
    if (event.key==='Enter') {event.preventDefault(); main.querySelector<HTMLButtonElement>('.summary')?.click()}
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
  if (id==='refresh' && (event.altKey || event.shiftKey)) {
    info.show()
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
  if (dataset.space || dataset.file) {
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
      if (dataset.file) {
        const d=board.detail
        if (!d) return
        const r=await orca.plugin.request('itemFile',{bot:board.owner,number:d.number,version:d.version,key:dataset.file})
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
  if (dataset.read) {
    const row=button.closest('article')!
    const bot=row.dataset.owner!, number=Number(row.dataset.number)
    const known=board.owner===bot && board.expanded===number ? board.detail : undefined
    readItem({bot,number},board.name(bot),dataset.read,known)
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
const plan=new RefreshPlan()
const info=diagnostics(plan)
watchPanel(board,plan,()=>{
  picker.close(false)
  images.abort()
  snapshot=''
  portraits.clear()
},()=>{
  const modal=document.querySelector<HTMLDialogElement>('.reader[open]')
  if (!modal || board.paused) return
  const row=board.rows.find(i=>i.bot===modal.dataset.bot && i.number===Number(modal.dataset.number))
  refreshReader(row?.version)
},info.draw)
