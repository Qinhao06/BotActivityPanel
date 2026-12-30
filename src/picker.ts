import type { Board } from './board'
import { choices, type Picker } from './view'

// A floating menu outside the board's patch root keeps the actual focused node
// and scroll offset through a refresh. Re-rank only when the menu opens again.
export function createPicker(board:Board,choose:(kind:Picker,key:string)=>void,paint:()=>void) {
  const menu=document.createElement('div')
  menu.id='picker-menu'
  menu.hidden=true
  menu.setAttribute('role','menu')
  document.body.append(menu)
  const rows=new Map<string,HTMLButtonElement>()
  const markup=new WeakMap<HTMLButtonElement,string>()
  let kind:Picker|undefined
  const trigger=()=>document.getElementById('pick-'+kind)
  function position() {
    if (!kind) return
    const box=document.getElementById('overview')?.getBoundingClientRect()
    const target=trigger()?.getBoundingClientRect()
    if (!box || !target || target.bottom<0 || target.top>innerHeight) return close(false)
    const below=innerHeight-target.bottom-10,above=target.top-10
    const up=below<180 && above>below
    const available=up?above:below
    Object.assign(menu.style,{width:box.width+'px',left:box.left+'px',
      top:up?'auto':Math.max(4,target.bottom+4)+'px',
      bottom:up?Math.max(4,innerHeight-target.top+4)+'px':'auto',
      maxHeight:Math.min(440,Math.max(40,available))+'px'})
  }
  function close(restore=true) {
    if (!kind) return
    const origin=trigger()
    kind=undefined
    origin?.setAttribute('aria-expanded','false')
    menu.hidden=true
    menu.replaceChildren()
    rows.clear()
    if (restore) origin?.focus({preventScroll:true})
  }
  function sync() {
    if (!kind) return
    trigger()?.setAttribute('aria-expanded','true')
    const order=choices(board,kind)
    const existing=new Set(rows.keys())
    const active=document.activeElement as HTMLElement|null
    const top=active && menu.contains(active)?active.getBoundingClientRect().top:null
    for (const choice of order) {
      const {key,html,selected}=choice
      let row=rows.get(key)
      existing.delete(key)
      if (!row) {
        if (choice.group) {
          const label=document.createElement('div')
          label.className='menu-label'
          label.setAttribute('role','presentation')
          label.textContent=choice.group
          menu.append(label)
        }
        row=document.createElement('button')
        row.tabIndex=-1
        row.dataset.choice=key
        row.setAttribute('role','menuitemradio')
        rows.set(key,row)
        menu.append(row)
      }
      row.setAttribute('aria-checked',String(selected))
      row.removeAttribute('aria-disabled')
      if (markup.get(row)!==html) {
        row.innerHTML=html+'<span class="tick" aria-hidden="true">✓</span>'
        markup.set(row,html)
      }
    }
    for (const key of existing) {
      const row=rows.get(key)!
      row.setAttribute('aria-disabled','true')
      row.setAttribute('aria-checked','false')
      const status=row.querySelector('.choice-state')
      if (status) status.textContent='不可用'
      markup.delete(row)
    }
    position()
    if (top!==null && active) menu.scrollTop+=active.getBoundingClientRect().top-top
  }
  const enabled=()=>[...rows.values()].filter(el=>!el.hasAttribute('aria-disabled'))
  function move(row:HTMLElement|undefined) {
    row?.focus({preventScroll:true})
    if (row && row!==enabled()[0]) {
      const {top,bottom}=row.getBoundingClientRect()
      const head=kind==='scope'?menu.getBoundingClientRect().top+4:menu.firstElementChild!.getBoundingClientRect().bottom
      const foot=menu.getBoundingClientRect().bottom-5
      if (top<head) menu.scrollTop+=top-head
      else if (bottom>foot) menu.scrollTop+=bottom-foot
    } else menu.scrollTop=0
  }
  function open(picker:Picker,last=false) {
    if (board.busy) return
    const same=picker===kind
    close()
    if (same) return
    kind=picker
    menu.setAttribute('aria-labelledby','pick-'+kind)
    menu.dataset.kind=kind
    menu.hidden=false
    sync()
    paint()
    const options=enabled()
    move(last?options.at(-1):options.find(el=>el.getAttribute('aria-checked')==='true')||options[0])
  }
  menu.addEventListener('click',e=>{
    const row=e.target instanceof Element && e.target.closest<HTMLButtonElement>('[data-choice]')
    if (!kind || !row || row.hasAttribute('aria-disabled') || board.busy) return
    const which=kind
    close()
    choose(which,row.dataset.choice!)
    document.getElementById('pick-'+which)?.focus({preventScroll:true})
  })
  menu.addEventListener('keydown',e=>{
    if (e.key==='Tab') { close();return }
    const keys=['Escape','ArrowUp','ArrowDown','Home','End','ArrowRight','ArrowLeft']
    if (!keys.includes(e.key)) return
    e.preventDefault()
    if (e.key==='Escape') return close()
    if (e.key==='ArrowRight'||e.key==='ArrowLeft') {
      const kinds:Picker[]=['bots','projects','scope']
      return open(kinds[(kinds.indexOf(kind!)+(e.key==='ArrowRight'?1:2))%3])
    }
    const options=enabled(),index=options.indexOf(document.activeElement as HTMLButtonElement)
    move(e.key==='Home'?options[0]:e.key==='End'?options.at(-1):
      options[(options.length+index+(e.key==='ArrowUp'?-1:1))%options.length])
  })
  document.addEventListener('pointerdown',e=>{
    if (kind && e.target instanceof Element && !menu.contains(e.target) && !e.target.closest('[data-picker]')) close()
  },true)
  document.addEventListener('focusin',e=>{
    if (kind && e.target instanceof Element && !menu.contains(e.target) && !e.target.closest('[data-picker]')) close(false)
  })
  window.addEventListener('resize',position)
  window.addEventListener('scroll',position,{passive:true})
  return {open,sync,close}
}
