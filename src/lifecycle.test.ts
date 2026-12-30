import {assert,test} from 'orca/testing'
import {RefreshPlan,calibration,fallbackInterval,source} from './lifecycle'
import {Board,type Requests} from './board'

const working={workspaceId:'w',paneKey:'p',state:'working' as const,receivedAt:123}
const done={...working,state:'done' as const}
const evidence=[{space:'w',pane:'p',session:'s',state:'working'}]
function open() {
  const p=new RefreshPlan()
  p.start('entry',0)
  p.finish(true,800,evidence)
  return p
}
test('quiet registration needs no five second read; pure item calibration is independent of silence',()=>{
  const p=open()
  assert.deepEqual(p.due(5000),[calibration-5000,'calibration'])
  p.start('calibration',calibration)
  p.finish(true,calibration+500,evidence)
  assert.equal(p.degraded,false)
  assert.deepEqual(p.due(calibration+500),[calibration-500,'calibration'])
})
test('burst, identical host replays, delayed final reconciliation, and a new event in flight',()=>{
  const p=open()
  for (let i=0;i<82;i++) p.status({...working,receivedAt:100+i},1000+i,'来源未确认')
  assert.equal(p.received,82)
  assert.deepEqual(p.due(1260),[0,'event'])
  p.start('event',1260)
  p.status({...working,receivedAt:900},1400,'来源未确认')
  assert.deepEqual(p.due(1550),[calibration-290,'calibration'])
  p.status(done,1600,'来源未确认')
  p.finish(true,2800,evidence)
  assert.ok(p.due(2800)[0]<=0)
  p.start('event',2800)
  p.finish(true,3900,evidence)
  assert.deepEqual(p.due(3900),[2200,'settle'])
  p.start('settle',6100)
  p.status({...done,receivedAt:6100},6200,'来源未确认')
  p.finish(true,7100,evidence)
  assert.deepEqual(p.due(7100),[calibration-1000,'calibration'])
  assert.equal(p.counts.event,2)
})
test('missed local state triggers fallback and an actual event restores priority; no fabricated idle inference',()=>{
  const p=open()
  p.start('calibration',30000)
  p.finish(true,30800,[{...evidence[0],state:'done'}])
  assert.equal(p.mode,'missed')
  assert.deepEqual(p.due(30800),[fallbackInterval,'poll'])
  p.status(working,31000,'来源未确认')
  assert.equal(p.mode,'receiving')
  p.start('event',31260)
  p.finish(true,32000,evidence)
  assert.equal(p.due(32000)[1],'calibration')
})
test('replacement ignores old schedules, no repeated retry, paused state is quiet',()=>{
  const p=open()
  p.status(done,1000,'来源未确认')
  p.start('event',1260)
  p.start('entry',2000)
  assert.equal(p.history[1].result,'已替换')
  p.pause()
  p.finish(true,2400,evidence)
  assert.equal(p.due(5000)[0],Infinity)
  p.start('entry',8000)
  p.finish(false,9000)
  assert.deepEqual(p.due(9000),[3500,'retry'])
  p.start('retry',12500)
  p.finish(false,13000)
  assert.equal(p.due(13000)[1],'calibration')
})
test('no attribution by counts, approximate titles, sessionId or a single ambiguous or stale pane',()=>{
  const b=new Board({} as Requests,()=>{})
  b.inventory={projects:[],homes:[],evidence,warnings:[],incomplete:false}
  b.dispatches.set('x',{space:'w',session:'s',state:'working',progress:'',at:0})
  assert.equal(source(b,working),'已关联派发')
  assert.equal(source(b,{...working,workspaceId:'other'}),'来源未确认')
  assert.equal(source(b,{...working,paneKey:'other'}),'来源未确认')
  b.inventory.evidence=[...evidence,...evidence]
  assert.equal(source(b,working),'来源未确认')
  b.inventory.evidence=evidence
  b.dispatches.get('x')!.stale=true
  assert.equal(source(b,working),'来源未确认')
})
