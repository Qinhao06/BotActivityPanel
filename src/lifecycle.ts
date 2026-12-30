import type { PluginEvents } from 'orca/host'
import type { Board } from './board'
import type { Evidence } from './protocol'

export const calibration=30_000
export const fallbackInterval=5_000
export const labels={
  entry:'进入或恢复',manual:'手动刷新',event:'状态事件',settle:'结束复核',
  calibration:'定时校准',poll:'降级检查',settings:'设置或补读',retry:'失败重试'
}
export type ReadCause=keyof typeof labels
export type ReadObserver={start:(cause:ReadCause)=>void;finish:(ok:boolean)=>void}
type Status=PluginEvents['agent.status.changed']
type Mode='registered'|'receiving'|'missing'|'missed'
export const modes={registered:'已注册，等待事件',receiving:'已收到事件',missing:'订阅不可用，已降级',missed:'发现未通知的变化，已降级'}
type Sample={cause:ReadCause;at:number;duration?:number;result:string}
type Identity=Pick<Status,'workspaceId'|'workspaceListId'|'paneKey'>
const states={working:'工作中',done:'结束',waiting:'等待',blocked:'受阻'}

function match(rows:Evidence[],e:Identity) {
  const found=rows.filter(r=>r.pane===e.paneKey && (r.space===e.workspaceId || r.space===e.workspaceListId))
  return found.length===1?found[0]:undefined
}
export function source(board:Board,e:Identity) {
  if (board.inventory?.incomplete) return '来源未确认'
  const row=match(board.inventory?.evidence??[],e)
  if (row?.bot) {
    const owners=board.bots.filter(b=>b.name===row.bot && !b.stale)
    if (owners.length===1) return owners[0].hasHome && owners[0].chatCount===1?'Bot 主聊':'Bot 会话'
  }
  if (row && !row.bot) {
    const workers=[...board.dispatches.values()].filter(d=>!d.stale && d.space===row.space && d.session===row.session)
    if (workers.length===1) return '已关联派发'
    if (board.projects.some(p=>p.spaces.some(w=>w.id===row.space))) return '项目会话'
  }
  return '来源未确认'
}

// One deadline queue for the lifetime of this frame. Only a started Board read
// consumes pending work. Events arriving during a read therefore survive it.
export class RefreshPlan {
  mode:Mode='registered'
  received=0
  sources={main:0,dispatch:0,other:0,unknown:0}
  lastStatus=''
  history:Sample[]=[]
  counts=Object.fromEntries(Object.keys(labels).map(k=>[k,0])) as Record<ReadCause,number>
  active=false
  private startTime=0
  private lastEventStart=-Infinity
  private batch=Infinity
  private pending?:'event'|'settings'
  private ended=false
  private verify=false
  private settle=Infinity
  private retry=Infinity
  private retried=false
  private check=Infinity
  private probe=Infinity
  private baseline=''
  private lastReceipt=0
  private accepted=0
  private seen=new Map<string,{state:string;at:number;turn?:number}>()
  get degraded() {return this.mode==='missing'||this.mode==='missed'}
  private invalidate(reason:'event'|'settings',now:number) {
    if (!this.pending || reason==='event') this.pending=reason
    this.batch=Math.min(this.batch,Math.max(now+260,this.lastEventStart+1200))
  }
  settings(now:number) { this.invalidate('settings',now) }
  status(e:Status,now:number,origin:string) {
    if (!e || !Object.hasOwn(states,e.state) || typeof e.paneKey!=='string' || !e.paneKey) return
    this.mode='receiving'
    this.received++
    this.sources[origin==='Bot 主聊'?'main':origin==='已关联派发'?'dispatch':origin==='来源未确认'?'unknown':'other']++
    this.lastStatus=origin+' · '+states[e.state]
    this.probe=Infinity
    // A replay from a host snapshot has a new receivedAt. Deduplicate on
    // identity and actual state/turn instead. Never log keys, payloads or titles.
    const key=JSON.stringify([e.workspaceListId||e.workspaceId,e.paneKey])
    const state=e.state+'/'+(e.mainAgent?.state||'')
    const turn=e.mainAgent?.stateStartedAt
    const old=this.seen.get(key)
    if (old?.turn && turn && turn<old.turn) return
    this.seen.delete(key)
    this.seen.set(key,{state,turn,at:now})
    if (this.seen.size>512) this.seen.delete(this.seen.keys().next().value!)
    if (old && old.state===state && old.turn===turn && (turn || now-old.at<15_000)) return
    this.accepted++
    this.ended ||= e.state==='done' || e.mainAgent?.state==='done'
    this.invalidate('event',now)
  }
  due(now:number):[number,ReadCause] {
    // If a batch is due momentarily it supersedes a nearby timer read.
    const next=this.pending && this.batch-now<=300?this.batch:Math.min(this.batch,this.settle,this.check,this.probe,this.retry)
    return [next-now,next===this.batch?this.pending!:next===this.settle?'settle':
      next===this.retry?'retry':next===this.check?'calibration':'poll']
  }
  start(cause:ReadCause,now:number) {
    if (this.active) this.history[0].result='已替换'
    this.active=true
    this.startTime=now
    this.counts[cause]++
    this.history.unshift({cause,at:Date.now(),result:'读取中'})
    this.history.length=Math.min(this.history.length,8)
    if (cause!=='poll') {
      this.check=now+calibration
      if (this.pending) this.lastEventStart=now
      this.batch=this.retry=Infinity
      this.pending=undefined
      this.verify ||= this.ended
      this.ended=false
      if (now>=this.settle) this.settle=Infinity
    }
    this.probe=Infinity
  }
  finish(ok:boolean,now:number,rows?:Evidence[]) {
    if (!this.active) return
    this.active=false
    const sample=this.history[0]
    sample.duration=Math.round(now-this.startTime)
    sample.result=ok?'完成':'未完整'
    if (ok) {
      this.retried=false
      // An idle frame cannot distinguish silence from subscription failure.
      // Degrade only on independent status evidence, never from time alone.
      if (rows && sample.cause!=='poll') {
        const next=JSON.stringify(rows.map(r=>JSON.stringify([r.space,r.session,r.state])).sort())
        if (sample.cause==='calibration' && !this.degraded && this.baseline && next!==this.baseline &&
            this.accepted===this.lastReceipt && !this.pending) this.mode='missed'
        this.baseline=next
        this.lastReceipt=this.accepted
      }
    } else if (!this.retried) {
      this.retried=true
      this.retry=now+3500
    }
    if (this.verify) {
      this.settle=now+2200
      this.verify=false
    }
    if (this.degraded) this.probe=now+fallbackInterval
    // Even an exceptionally slow CLI must not turn into a tight retry loop.
    this.check=Math.max(this.check,now+1000)
  }
  pause() {
    if (this.active) this.history[0].result='已暂停'
    this.active=this.verify=this.ended=false
    this.pending=undefined
    this.batch=this.check=this.probe=this.settle=this.retry=Infinity
    this.baseline=''
    this.seen.clear()
  }
}

export function watchPanel(board:Board,plan:RefreshPlan,onPause:()=>void,afterRead:()=>void,notify:()=>void) {
  const listeners=new AbortController()
  const options={signal:listeners.signal}
  let visible=false,away=false,frozen=false,intersecting=true,blurred=!document.hasFocus()
  let timer:number|undefined,lastWake=-Infinity
  const now=()=>performance.now()
  function arm() {
    window.clearTimeout(timer)
    if (!visible || plan.active) return
    const [delay]=plan.due(now())
    if (Number.isFinite(delay)) timer=window.setTimeout(()=>{
      if (!visible || plan.active) return
      const [remaining,why]=plan.due(now())
      if (remaining>0 || board.busy) return arm()
      void board.automatic(why)
    },Math.max(delay,board.busy?300:0))
  }
  board.observer={
    start(reason) {plan.start(reason,now());arm();notify()},
    finish(ok) {
      if (!visible) return
      plan.finish(ok,now(),board.inventory?.evidence)
      arm()
      notify()
      if (!board.busy) afterRead()
    }
  }
  function update(wake=false) {
    const was=visible
    visible=!listeners.signal.aborted && !document.hidden && !away && !frozen && intersecting &&
      innerWidth>0 && innerHeight>0
    if (!visible) {
      if (was || !board.paused) {
        plan.pause()
        arm()
        board.pause()
        onPause()
      }
    } else if (!was || (wake && now()-lastWake>120)) {
      lastWake=now()
      blurred=false
      void board.automatic('entry')
    }
  }
  const intersection=new IntersectionObserver(([entry])=>{
    intersecting=entry.isIntersecting
    update()
  })
  intersection.observe(document.documentElement)
  const settings=orca.settings.onDidChange(()=>{if(visible){plan.settings(now());arm()}})
  let events:{dispose():void}|undefined
  try {
    if (!orca.host.has('events.subscribe')) throw Error()
    // orca.on performs events.subscribe itself. Do not subscribe a second time.
    events=orca.on('agent.status.changed',event=>{
      if (!visible || !event) return
      plan.status(event,now(),source(board,event))
      arm()
      notify()
    })
    if (typeof events?.dispose!=='function') plan.mode='missing'
  } catch {plan.mode='missing'}
  document.addEventListener('visibilitychange',()=>update(true),options)
  document.addEventListener('freeze',()=>{frozen=true;update()},options)
  document.addEventListener('resume',()=>{frozen=false;update(true)},options)
  window.addEventListener('resize',()=>update(),options)
  window.addEventListener('blur',()=>{blurred=true;lastWake=-Infinity},options)
  window.addEventListener('focus',()=>{blurred=false;update(true)},options)
  const reenter=()=>{if(blurred){blurred=false;update(true)}}
  document.addEventListener('focusin',reenter,options)
  document.documentElement.addEventListener('pointerenter',reenter,options)
  window.addEventListener('pageshow',e=>{away=false;update(e.persisted)},options)
  window.addEventListener('pagehide',event=>{
    away=true
    update()
    if (!event.persisted) {
      listeners.abort()
      intersection.disconnect()
      settings.dispose()
      events?.dispose?.()
    }
  },options)
  update()
}
