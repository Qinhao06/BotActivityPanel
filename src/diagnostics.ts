import { labels, modes, type RefreshPlan } from './lifecycle'

// Opt-in, in-memory only. The view only consumes static labels, times and counts.
export function diagnostics(plan:RefreshPlan) {
  const dialog=document.createElement('dialog')
  dialog.id='refresh-info'
  dialog.setAttribute('aria-label','刷新诊断')
  dialog.innerHTML='<div class="row"><strong>刷新诊断</strong><button>关闭</button></div><div class="observations"></div>'
  const close=dialog.querySelector('button')!
  close.onclick=()=>dialog.close()
  dialog.onclose=()=>{dialog.remove();document.getElementById('refresh')?.focus({preventScroll:true})}
  function draw() {
    if (!dialog.open) return
    const body=dialog.querySelector('.observations')!
    const line=(...texts:string[])=>{
      const p=document.createElement('div')
      for (const text of texts) {
        const part=document.createElement('span')
        part.textContent=text
        p.append(part)
      }
      return p
    }
    const c=plan.counts,s=plan.sources
    body.replaceChildren(line(modes[plan.mode]),line('收到事件 '+plan.received,plan.lastStatus),
      line('主聊 '+s.main,'派发 '+s.dispatch,'其他 '+s.other,'未确认 '+s.unknown),
      line('事件读取 '+c.event,'结束复核 '+c.settle),
      line('定时校准 '+c.calibration,'降级检查 '+c.poll),
      line('最近读取','本次打开期间'),
      ...plan.history.map(s=>line(new Date(s.at).toLocaleTimeString('zh-CN',{hour12:false}),labels[s.cause],
        s.result+(s.duration===undefined?'':' '+(s.duration/1000).toFixed(1)+'s'))))
  }
  function show() {
    if (!dialog.open) {
      document.body.append(dialog)
      dialog.showModal()
    }
    draw()
  }
  return {show,draw}
}
