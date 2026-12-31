import {test,assert} from 'orca/testing'
import {executionCollector,executionHistory,historicalSegments} from './execution'
import {rolloutName} from './local'
const segments=[1,2,3].map(i=>({task:'task_'+i,ref:'ctx_'+i,start:i*10000,end:i===3?0:i*10000+1000}))
const chain=segments.map((s,i)=>({id:s.ref,taskId:s.task,followUpOf:segments[i-1]?.ref,
  dispatchedAt:new Date(s.start).toISOString(),completedAt:s.end?new Date(s.end).toISOString():null}))
const user=(text:string)=>({type:'UserMessage',client_id:'yes',content:[{type:'text',text}]})
const pre=(i:number)=>user('You are working inside Orca, a multi-agent IDE.\nYour task ID is: task_'+i+'\n--task-id task_'+i+' --dispatch-id ctx_'+i)
const post=(text:string,phase='final_answer')=>({type:'AgentMessage',phase,content:[{type:'Text',text}]})
const reader=()=>executionCollector({segments,hardEnd:true,startedAt:10000},'task_1')
test('live continuation requires consecutive verified ancestry, open item and distinct claims',()=>{
  const events=[{at:13500,to:'in_progress'}]
  assert.deepEqual(historicalSegments(chain,events,new Set(),true),segments)
  assert.equal(historicalSegments(chain,events,new Set()).length,1)
  assert.equal(historicalSegments(chain,events,new Set(['ctx_2']),true).length,1)
  assert.equal(historicalSegments(chain,[...events,{at:18000,to:'done'}],new Set(),true).length,1)
  assert.equal(historicalSegments(chain.slice().reverse(),events,new Set(),true).length,0)
  const closed=chain.map(c=>({...c,completedAt:c.completedAt||new Date(33000).toISOString()}))
  assert.equal(historicalSegments(closed,[{at:34000,to:'done'},...events],new Set()).length,3)
})
test('only the public final from the exact launch turn may follow completion',()=>{
  const r=reader()
  for(let i=1;i<=3;i++){
    const t=i*10000,k='turn'+i
    assert.ok(r.accept(pre(i),t,k))
    assert.ok(r.accept(post('p'+i,'commentary'),t+1,k))
    if(i===3)break
    r.accept(post('foreign'),t+1100,'foreign')
    r.accept(post('no identity'),t+1110,'')
    r.accept(post('progress','commentary'),t+1120,k)
    r.accept({...post('not visible'),content:[{type:'Text',text:'private',hidden:true}]},t+1130,k)
    r.accept(post('f'+i),t+2500,k)
    r.accept(post('duplicate'),t+2540,k)
  }
  assert.ok(!r.accept(pre(4),38000,'foreign'))
  const h=r.finish()
  assert.deepEqual(h.records.map(m=>m.text),['p1','f1','p2','f2','p3'])
  assert.equal(h.records.filter(m=>m.reopened).length,2)
  assert.equal(h.records.filter(m=>m.verifiedFinal).length,2)
  assert.equal(h.limited,false)
})
test('unverified gaps remain visible and later user prompts never donate a final',()=>{
  const r=reader()
  r.accept(pre(1),10000,'a')
  r.accept(post('progress','commentary'),10100,'a')
  r.accept(user('follow-up'),12000,'a')
  r.accept(post('not task'),12100,'a')
  assert.ok(!r.accept(pre(3),30000,'b'))
  assert.equal(r.finish().records.length,1)
  assert.ok(r.finish().limited && r.finish().scope.includes('1/3'))
  const s=executionCollector({ref:'ctx_1',startedAt:10000,settledAt:11000},'task_1')
  s.accept(pre(1),10000,'a')
  s.accept(post('progress','commentary'),10100,'a')
  s.accept(user('follow-up'),12000,'a')
  s.accept(post('answer'),13000,'a')
  assert.equal(s.finish().records.length,3)
  assert.ok(!s.finish().records.some(m=>m.verifiedFinal))
})
test('empty cursor page cannot erase an omission warning',async()=>{
  let n=0
  const r=await executionHistory(async()=>({source:'transcript',dispatchId:'ctx_a',sourceIdentity:'abc',cursor:'c',
    projection:{dispatchId:'ctx_a',host:{kind:'local'}},transcript:{limited:n===0,messages:n++?[]:[
      {source:'transcript',id:'m',role:'assistant',timestamp:10100,blocks:[{type:'text',text:'first'}]}]}}),
    {ref:'ctx_a',startedAt:10000},new AbortController().signal)
  assert.ok(r.limited && r.scope)
  assert.equal(n,2)
})
test('only exact UUID suffix on structured local rollout paths',()=>{
  const id='00000000-0000-0000-0000-000000000001',extra='00000000-0000-0000-0000-000000000002'
  const name='2024/02/01/rollout-2024-02-01T09-00-00-'+id
  assert.ok(rolloutName(name+'.jsonl',id,false))
  assert.ok(rolloutName(name+'_'+extra+'.jsonl',id,true))
  assert.ok(!rolloutName(name+'_'+extra+'.jsonl',id,false))
  assert.ok(!rolloutName(name+'_'+extra+'.jsonl',extra,true))
  assert.ok(!rolloutName(name+'_x.jsonl',id,true))
  assert.ok(!rolloutName('../'+name+'.jsonl',id,true))
})
