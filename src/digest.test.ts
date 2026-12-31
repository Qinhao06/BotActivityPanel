import {assert,test} from 'orca/testing'
import {digest,short} from './digest'
import {attachments} from './history'
import {createAdapter} from './adapter'
import {dispatchSpace} from './inventory'
import {executionHistory,historicalSegments} from './execution'

const comment=(text:string,at=3)=>({at,kind:'commented',actor:{kind:'bot',botId:'x'},data:{text}})
const item={status:'done',title:'整理资料',number:1,version:3,owner:{botId:'x'},doneMeans:'必须提交报告'}
test('state-specific extraction excludes requirements, stale progress, private commands and referenced materials',async()=>{
  const events=[comment('正在准备附件。')]
  const result=await digest({item,events})
  assert.equal(result.summary,'')
  assert.deepEqual(result.assets,[])
  assert.equal(short('**整理资料**\n已交付报告。\n@"/demo/doc.pdf"',item.title),'已交付报告。')
  assert.equal(short('orca orchestration send --dispatch-id ctx_x','test'),'')
  assert.equal((await digest({item:{...item,status:'canceled'},events})).summary,'')
  assert.equal((await digest({item:{...item,status:'waiting',wait:{reason:'还缺发票'}},events})).summary,'还缺发票')
  assert.equal((await digest({item:{...item,status:'needs_you',question:{decisions:[{question:'何时出发？'}]}},events})).summary,'何时出发？')
  const links=['javascript:alert(1)','https://demo@example.org/report','https://example.org/token?key=x','http://example.org/doc','https://example.org/doc','https://example.org/doc'].map(ref=>({kind:'url',ref}))
  const d=await digest({item:{...item,links,description:'参考资料 @"/demo/nofile.pdf"'},events:[comment('已完成核对。参考 https://example.org/doc')]})
  assert.equal(d.assets.length,2)
  assert.ok(d.assets.every(a=>a.group==='相关材料'&&!a.key))
  assert.equal(d.assets[0].url,'https://example.org/doc')
})
test('missing files are inert and duplicate paths are coalesced across cycles',async()=>{
  const events=[comment('已交付报告 @"/demo/current.pdf" @"/demo/current.pdf"',5),comment('已交付 @"/demo/old.zip"',1),
    {at:3,kind:'status',data:{from:'done',to:'in_progress'}}]
  const d=await digest({item,events})
  assert.equal(d.assets.length,2)
  assert.equal(d.assets.filter(a=>a.group==='交付物').length,0)
  assert.equal(d.assets.filter(a=>a.key).length,0)
  assert.ok(d.timeline.some(e=>e.kind==='重新开启'))
})
test('closed projection cannot leak successor title, progress or report, including after successor completes',async()=>{
  for(const state of ['working','completed']) {
    const links=[{kind:'dispatch',ref:'ctx_first',latest:'ctx_new',title:'other task',state,report:{body:'foreign'},startedAt:42}]
    const a=createAdapter(async g=>g==='list'?{bots:[{id:'x',name:'A'}]}:{item:{...item,links},events:[comment('已交付报告。')]})
    const q={bot:'x',number:1,version:3}
    const d=await a.read(q)
    assert.equal(d.active,0)
    assert.equal(d.digest!.summary,'已交付报告。')
    assert.equal(d.workers[0].ref,'ctx_first')
    assert.ok(!/foreign|other task|ctx_new/.test(JSON.stringify(d)))
    await assert.rejects(a.execution({...q,ref:'ctx_new'}))
    await assert.rejects(a.summarize({...q,revision:'stale'}))
  }
})
test('intervening owner, foreign identity or workspace invalidates an indirect claim',async()=>{
  const read=async (...args:string[])=>({dispatchId:args[3],followUpOf:args[3]==='ctx_c'?'ctx_b':'ctx_a',workspace:'w',orcaSessionId:'s',liveness:'live',activity:'working'})
  await assert.rejects(dispatchSpace(read,'ctx_c','ctx_a',['ctx_b']))
  await assert.rejects(dispatchSpace(async(...args)=>({...await read(...args),workspace:args[3]==='ctx_a'?'x':'w'}),'ctx_c','ctx_a'))
  await assert.rejects(dispatchSpace(async(...args)=>({...await read(...args),orcaSessionId:args[3]==='ctx_b'?'x':'s'}),'ctx_c','ctx_a'))
})
test('a reused transcript has a hard end even when the host returns the entire later exchange',async()=>{
  const ref='ctx_a'
  const result=await executionHistory(async()=>({source:'transcript',dispatchId:ref,sourceIdentity:'s',projection:{dispatchId:ref,host:{kind:'local'}},
    transcript:{messages:[2001,2100,2200].map((timestamp,i)=>({timestamp,id:String(i),role:i===1?'user':'assistant',source:'transcript',blocks:[{type:'text',text:'msg '+i}]}))}}),
    {ref,startedAt:2000,settledAt:2090,hardEnd:true},new AbortController().signal)
  assert.equal(result.messages.length,1)
  assert.equal(result.later.length,0)
})
test('only one verified open home may be focused, never invoke for an unrelated or ambiguous chat',async()=>{
  let opens=0,duplicate=false
  const a=createAdapter(async(...args)=>{
    if(args[0]==='list')return {bots:[{id:'b',name:'B',chats:{home:true,count:1}}]}
    if(args[1]==='open') {
      opens++
      assert.deepEqual(args,['chats','open','chat:real','--bot','B','--focus'])
      return {opened:true}
    }
    return {bot:'B',chats:Array.from({length:duplicate?2:1},()=>({id:'chat:real',home:true,closed:false}))}
  })
  await assert.rejects(a.focusHome({bot:'b',chatId:'unrelated'}))
  duplicate=true
  await assert.rejects(a.focusHome({bot:'b',chatId:'real'}))
  assert.equal(opens,0)
  duplicate=false
  assert.ok(await a.focusHome({bot:'b',chatId:'real'}))
  assert.equal(opens,1)
})

test('history only joins consecutive proven dispatches inside open periods, stops at another direct ref',()=>{
  const chain=[0,1,2].map(i=>({id:'ctx_'+i,taskId:'task_'+i,followUpOf:'ctx_'+(i-1),
    dispatchedAt:new Date(10_000+i*10000).toISOString(),completedAt:new Date(12_000+i*10000).toISOString()}))
  const events=[{at:41000,to:'done'},{at:15000,to:'in_progress'}]
  assert.equal(historicalSegments(chain,events,new Set()).length,3)
  assert.equal(historicalSegments(chain,events,new Set(['ctx_1'])).length,1)
  assert.equal(historicalSegments(chain,[],new Set()).length,1)
  assert.equal(historicalSegments(chain,[...events,{at:21000,to:'done'}],new Set()).length,1)
})
test('a direct and redirected link within one item count the direct worker once',async()=>{
  const links=[{kind:'dispatch',ref:'ctx_first',latest:'ctx_new',state:'working'},{kind:'dispatch',ref:'ctx_new',state:'working'}]
  const a=createAdapter(async g=>g==='list'?{bots:[{id:'x',name:'A'}]}:{item:{...item,status:'in_progress',links}})
  const d=await a.read({bot:'x',number:1})
  assert.deepEqual(d.refs,['ctx_new'])
  assert.deepEqual(d.origins,{})
  assert.equal(d.active,1)
})

const transition=(from:string,to:string,at:number)=>({at,kind:'status',data:{from,to}})
const botNote=(text:string,at:number)=>({...comment(text,at),actor:{kind:'bot',botId:'x'}})
test('trusted completion can precede or follow the decision response, including a shared transition timestamp',async()=>{
  const events=[botNote('已核对模板，正在等待你选择。',1),transition('in_progress','needs_you',2),
    botNote('You said in chat: 可以',5),transition('needs_you','in_progress',6),transition('in_progress','done',10)]
  for(const at of [4,6,7]) {
    const answer=botNote('已从设备清单核实「演示节点」已创建，标识与申请一致。说明已提供，本次未启用服务或发起扣费，尚未确认远程连接。',at)
    const d=await digest({item,events:[...events,answer,botNote('收到。',9)].reverse()})
    assert.ok(d.summary.includes('「演示节点」已创建'))
    assert.match(d.summary,/未启用服务或发起扣费，尚未确认远程连接/)
    assert.ok(d.qualified && !d.assets.length)
    assert.equal(d.at,at)
    assert.ok(!d.timeline.some(e=>e.at===at && e.kind==='记录'))
  }
})
test('do not promote prompts, superseded statements, foreign comments, goals or quoted claims',async()=>{
  const ask=transition('in_progress','needs_you',4)
  const resume=transition('needs_you','in_progress',6)
  for(const text of ['已提供确认卡。需要你点击才会启用。','已核对条件，正在创建。','创建成功了吗？','如果已创建，接下来就能测试。','完成标准：已创建节点。','尚未确认节点已创建。','You said in chat: 已完成设置','结果待核实','请确认是否已发布。','创建申请已提交。','已生成创建确认卡。请确认。']) {
    const d=await digest({item,events:[botNote('已安装旧版。',1),ask,resume,botNote(text,7)]})
    assert.equal(d.summary,'',text)
  }
  const yes=botNote('订阅已生效。',7)
  for(const events of [
    [botNote('已生成申请。',4),ask,resume],
    [yes,transition('done','in_progress',8)],
    [yes,botNote('更正，上一条有误。',9)],
    [{...yes,actor:{kind:'user'}}],
    [{...yes,actor:undefined}],
    [{...yes,actor:{kind:'bot'}}],
    [{...yes,actor:{kind:'bot',botId:'another'}}]
  ]) assert.equal((await digest({item,events})).summary,'')
})
test('ordinary text stays text, explicit negative and verified handover take precedence over generic closing labels',async()=>{
  for(const text of ['导出失败，未生成文件。','接入设置已生效。','迁移完成，数据未修改。']) {
    const d=await digest({item:{...item,closeNote:{text:'已完成'}},events:[botNote(text,5)]})
    assert.equal(d.summary,text)
    assert.equal(d.at,5)
    assert.deepEqual(d.assets,[])
  }
  const d=await digest({item:{...item,closeNote:{text:'已回退，未发布。'}},events:[botNote('已安装。',5)]})
  assert.equal(d.summary,'已回退，未发布。')
})
test('only grounded handoffs promote current documents and keep evidence limits',async()=>{
  const latest=comment('修订版《技术速览》共三页，附 PDF 与离线 HTML。第二页是附录。未查到原始访谈。 @"/demo/a.html" @"/demo/a.pdf"',6)
  const previous=comment('旧稿见附件。 @"/demo/b.pdf"',2)
  const available=(events:ReturnType<typeof comment>[])=>digest({item,events},
    attachments({item,events}).map(({name,key})=>({name,key,image:false})))
  const d=await available([previous,latest])
  assert.equal(d.at,6)
  assert.ok(d.qualified && d.summary.includes('未查到原始访谈'))
  assert.deepEqual(d.assets.map(a=>[a.name,a.group]),[['a.pdf','交付物'],['a.html','交付物'],['b.pdf','历史附件']])
  assert.ok(d.assets.every(a=>a.key))
  for(const text of ['原始资料见附件。','用户提供的报告见附件。','阶段图见附件。','请检查报告是否见附件？','等待确认新版报告共三页。','新版已撤回，等待确认。','原文见附件。']){
    const result=await available([comment(text+' @"/demo/raw.pdf"')])
    assert.ok(!result.assets.some(a=>a.group==='交付物'),text)
  }
  const notOwner=await available([{...latest,actor:{kind:'bot',botId:'other'}}])
  assert.ok(!notOwner.summary && !notOwner.assets.some(a=>a.group==='交付物'))
  const text=await digest({item,events:[comment('报告提到十人，未见可对照的录音。不能据此确认结论。')]})
  assert.ok(text.qualified&&text.summary.includes('未见可对照的录音')&&!text.assets.length)
})
