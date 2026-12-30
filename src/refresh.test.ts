import { test, assert } from 'orca/testing'
import { createAdapter } from './adapter'
import { dispatchSpace } from './inventory'

test('reopen requires a local verified ancestry, consistent session and workspace',async()=>{
  const record=(id:string,followUpOf:string,host='local')=>({
    dispatch:{id,followUpOf,processIncarnation:'structured:abc-1',hostScope:{kind:host},assigneePaneKey:'structured-agent-session-abc-1:leaf'},
    projection:{dispatchId:id,workspace:{id:'w'},host:{kind:'local',id:'local'},liveness:{verdict:'live'},stage:{activity:'working'}}
  })
  const read=async (...args:string[])=>record(args[3],args[3]==='ctx_3'?'ctx_2':'ctx_1')
  assert.deepEqual(await dispatchSpace(read,'ctx_3','ctx_1'),{space:'w',session:'abc-1',state:'working',progress:'',at:0})
  await assert.rejects(dispatchSpace(read,'ctx_3','ctx_0'))
  await assert.rejects(dispatchSpace(async()=>record('ctx_3','ctx_1','remote'),'ctx_3','ctx_1'))
  const conflict=record('ctx_3','ctx_1')
  conflict.dispatch.assigneePaneKey='structured-agent-session-other:leaf'
  await assert.rejects(dispatchSpace(async()=>conflict,'ctx_3','ctx_1'))
})

test('latest is a dispatch identity and malformed followups cannot redirect or reveal private ids',async()=>{
  const item={title:'demo',version:2,number:1,status:'in_progress',owner:{botId:'a'},
    links:[{kind:'dispatch',ref:'ctx_old',latest:'ctx_live',state:'working',host:'local'}]}
  const adapter=createAdapter(async(g,action)=>g==='list'?{bots:[{id:'a',name:'A'}]}:
    action==='show'?{item}:{botId:'a',items:[item]})
  const q={number:1,bot:'a'}
  const d=await adapter.read(q)
  assert.deepEqual(d.refs,['ctx_live'])
  assert.deepEqual(d.origins,{ctx_live:'ctx_old'})
  assert.equal(d.preview,'')
  assert.equal(d.workers[0].latest,'')
  await assert.rejects(adapter.execution({...q,ref:'ctx_old',version:2}))
  item.links[0].latest='ctx_invalid --secret'
  const invalid=await adapter.read(q)
  assert.deepEqual(invalid.refs,[])
  assert.equal(invalid.workers[0].ref,undefined)
  assert.equal(invalid.preview,'')
})
