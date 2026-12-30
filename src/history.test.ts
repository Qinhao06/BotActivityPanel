import { test,assert } from 'orca/testing'
import { failure } from './cli'
import { attachImages, readHistory, verifiedPdf, userText, publicMessage, chunk } from './history'
import { executionHistory } from './execution'
import { createAdapter } from './adapter'

test('explicit session, exact public messages, no metadata or hidden steps',async()=>{
  const source={item:{number:1,chat:{id:'chat:xx'},links:[]},events:[]}
  const result={kind:'chat',source:'chat',orcaSessionId:'xx',state:'done',entries:[
    {kind:'message',role:'user',text:'item:1 question'}, {kind:'message',role:'system',text:'private'},
    {kind:'message',role:'assistant',text:'private',channel:'analysis'}, {kind:'tool',role:'assistant',text:'private'},
    {kind:'message',role:'assistant',text:'Viewed image\n[image]'}, {kind:'message',role:'assistant',text:'Progress'},
    {kind:'message',role:'assistant',text:'NO_REPLY'}, {kind:'message',role:'assistant',text:'Final'}
  ]}
  const h=await readHistory(async()=>result,source,'xx')
  assert.deepEqual(h.turns[0].map(m=>m.text),['item:1 question','Progress','Final'])
  await assert.rejects(readHistory(async()=>({...result,orcaSessionId:'yy'}),source,'xx'))
  await assert.rejects(readHistory(async()=>result,source,'yy'))
  assert.equal(await verifiedPdf('/tmp/outside.pdf'),false)
})
test('multi-dispatch and full text pagination with repeated owner verification',async()=>{
  const item={owner:{botId:'a'},number:7,version:3,links:['ctx_a','ctx_b'].map(ref=>({kind:'dispatch',ref}))}
  const adapter=createAdapter(async command=>command==='list'?{bots:[{id:'a',name:'A'}]}:
    {item,events:Array.from({length:11},(_,i)=>({at:100+i,kind:'commented',data:{text:i?'text':'a'.repeat(16000)}}))})
  const q={bot:'a',number:7,version:3}
  for (const ref of ['ctx_a','ctx_b']) assert.equal((await adapter.execution({...q,ref})).ref,ref)
  await assert.rejects(adapter.execution({...q,ref:'ctx_c'}))
  await assert.rejects(adapter.execution({...q,ref:'ctx_a',version:1}))
  const first=await adapter.activity({...q,offset:0})
  const last=await adapter.activity({...q,offset:first.next})
  assert.equal(first.parts[0].text.length+first.parts[1].text.length,16000)
  assert.equal(last.parts.length,2)
  assert.equal(last.next,0)
})
test('archive refuses cross-dispatch and blocked index never searches',async()=>{
  const link={ref:'ctx_a',startedAt:1,agent:'codex'}
  const signal=new AbortController().signal
  await assert.rejects(executionHistory(async()=>({source:'transcript',dispatchId:'ctx_b'}),link,signal))
  const calls:string[]=[]
  await assert.rejects(executionHistory(async(...args)=>{
    calls.push(args[1])
    if (args[1]==='worker-read') throw failure('archive_unavailable','')
    if (args[1]==='worker-show') return {dispatchId:link.ref,workspace:'test::/tmp/workspace',taskId:'task_test'}
    return {enabled:false}
  },link,signal))
  assert.deepEqual(calls,['worker-read','worker-show','--index-status'])
})

test('host envelopes, mail, hidden blocks and unauthenticated local history are never displayed',async()=>{
  assert.equal(userText('[Your MEMORY.md changed]\nprivate'),'')
  assert.equal(userText('[Orca: you have no items]\n\nquestion'),'question')
  for (const text of ['[Your MEMORY.md changed]\nprivate','──── From: test','[Agent mail.','<analysis>x</analysis>','[Orca: facts]','## 当前任务\nprivate'])
    assert.ok(!publicMessage({role:'user',kind:'message',text}))
  const source={item:{number:9,owner:{name:'A'},chat:{id:'ss'}},events:[]}
  const result=await readHistory(async g=>g==='agent'?{orcaSessionId:'ss',kind:'chat',source:'chat',limited:true,
    entries:[{role:'user',kind:'message',text:'public'}]}:g==='worktree'?{worktrees:[{botHome:true,hostId:'local',bot:'A',worktreeId:'x',path:process.env.HOME+'/.orca/bots/a'}]}:
    {enabled:true,hits:[{structuredSession:{sessionId:'foreign',workspaceId:'x'},cwd:process.env.HOME+'/.orca/bots/a',agent:'codex',source:{presence:'present',filePath:'secret.jsonl'}}]},source,'ss')
  assert.equal(result.warning,undefined)
  assert.equal(result.limited,true)
  assert.equal(result.match,-1)
  assert.equal(result.turns.flat()[0].text,'public')
})
test('image tokens are source specific and ignore private or unrelated files',()=>{
  const path=process.env.HOME+'/Library/Application Support/orca/agent-session-attachments/fixture/image.png'
  const blocks=[{type:'local_image',path},{type:'local_image',path:'/tmp/other.jpg'},{type:'local_image',path,hidden:true}]
  const a=new Map<string,string>(),b=new Map<string,string>()
  attachImages({role:'user',text:''},blocks,'a',a)
  attachImages({role:'user',text:''},blocks,'b',b)
  assert.equal(a.size,1)
  assert.ok(!b.has([...a.keys()][0]))
})
test('multi-page continuation returns all public content without truncation',()=>{
  const source=Array.from({length:1200},(_,i)=>({role:'reply' as const,text:'文本'+i+'😀'.repeat(220)}))
  const first=chunk(source)
  assert.ok(first.earlier)
  let page=first
  const output=page.messages.slice()
  while(page.earlier) {
    page=chunk(source,page.earlier)
    output.unshift(...page.messages)
  }
  assert.deepEqual(output,source)
})
