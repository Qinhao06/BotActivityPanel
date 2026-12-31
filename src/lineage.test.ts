import {test,assert} from 'orca/testing'
import {sample} from './sample'
import {addWorkers,descendant,emptyLines,mainPoints,matchTurn,nativePoints,observations,order,record} from './lineage'
import {Board} from './board'
import {view} from './view'

test('parallel roots and nested children deduplicate repeated rows, titles never establish ownership',async()=>{
  const s=sample(),out=await s.snapshot(true)
  assert.equal(out.children,3)
  assert.equal(out.workers,2)
  assert.equal(out.finished,2)
  assert.equal(out.active,3)
  assert.equal(out.partial,false)
  assert.equal(s.calls['worker-list'],2)
  assert.equal(s.calls['worker-show'],5)
  assert.ok(!s.calls['worker-read']&&!s.calls['task-list'])
  assert.equal(out.points.filter(p=>p.depth===3).length,2)
  assert.ok(out.points.every((x,i)=>!i||x.at>=out.points[i-1].at))
  assert.deepEqual(out.sessions?.map(x=>x.session),['b'])
  assert.ok(!JSON.stringify(out).includes('ctx_other'))
  assert.ok(out.points.some(p=>p.kind==='完成'&&p.segment===0&&p.branch==='ctx_c'&&p.mode==='work-0'))
  assert.equal((await descendant(s.run,s.link('lead'),'ctx_c',new Set())).ref,'ctx_c')
  for(const id of ['ctx_lead','ctx_other','ctx_parallel','ctx_x','--unsafe'])await assert.rejects(descendant(s.run,s.link('lead'),id,new Set()))
  await assert.rejects(descendant(s.run,s.link('parallel'),'ctx_c',new Set()))
  await assert.rejects(descendant(s.run,s.link('lead'),'ctx_c',new Set(['ctx_a'])))
  await assert.rejects(descendant(s.run,s.link('lead'),'ctx_c',new Set(['ctx_c'])))
})
test('reject cycles, remote, wrong task, workspace, depth, conflicting creator or same process',async()=>{
  for(const mutation of ['cycle','host','task','workspace','depth','run','creator','parent','session']){
    const s=sample(),a=s.records.ctx_a
    switch(mutation){
      case 'cycle':a.dispatch.creatorDispatchId='ctx_c';break
      case 'host':a.dispatch.hostScope.kind='remote';break
      case 'task':a.projection.taskId='task_x';break
      case 'workspace':a.worker={worktreeId:'other'};break
      case 'depth':a.dispatch.depth=5;break
      case 'run':a.dispatch.runId=a.projection.runId='run_foreign';break
      case 'creator':a.dispatch.creatorDispatchId='ctx_parallel';break
      case 'parent':a.projection.parent.taskId='task_parallel';break
      case 'session':a.dispatch.processIncarnation='structured:lead';break
    }
    await assert.rejects(descendant(s.run,s.link('lead'),'ctx_c',new Set()))
  }
  const s=sample(),out=emptyLines()
  await assert.rejects(record(s.run,'ctx_no'))
  await addWorkers(out,async(...args)=>args[1]==='worker-list'?{scope:{run:'run_demo'},workers:[],page:{hasMore:true,nextCursor:'repeat'}}:s.run(...args),s.link('lead'),0,new Set(),s.signal,true)
  assert.equal(out.partial,true)
  assert.equal(out.workers,1)
})
test('continuations keep one lane and do not imply children without an explicit parent',async()=>{
  const s=sample()
  s.make('new','lead',2,8,0,'复查主题','a')
  s.records.ctx_new.dispatch.followUpOf='ctx_a'
  s.records.ctx_other.dispatch.followUpOf='ctx_lead'
  const out=await s.snapshot(true)
  assert.equal(out.children,3)
  assert.equal(out.finished,1)
  assert.equal(out.active,4)
  const start=out.points.find(p=>p.branch==='ctx_a')!
  const next=out.points.find(p=>p.branch==='ctx_new')!
  assert.ok(next.name===start.name&&next.kind.startsWith('续派 2'))
  assert.ok(!out.points.some(p=>p.branch==='ctx_other'))
})
test('native anchors require a unique authorized public turn, same path hierarchy and no other item reference',()=>{
  const batch=observations(),w=batch.watch,item={number:5,createdAt:30,closedAt:100,owner:{botId:'A'}}
  w.message('question',10,'turn','user')
  w.message('@"dir/result.pdf"',101,'turn','final_answer')
  const e={at:100,kind:'commented',actor:{kind:'bot',botId:'A'},data:{text:'@"copy/result.pdf"'}}
  assert.equal(matchTurn(batch,item,[e])?.start,10)
  for(const entry of [{...e,hidden:true},{...e,at:1},{...e,at:111},{...e,actor:{kind:'user'}},{...e,actor:{kind:'bot',botId:'B'}}])
    assert.equal(matchTurn(batch,item,[entry]),undefined)
  const act=(key:string,path:string,kind:string,at:number)=>w.activity({agent_thread_id:key.repeat(32),agent_path:path,kind,payload:'SECRET'},at,'turn')
  act('a','/root/helper','completed',80)
  act('a','/root/helper','started',20)
  act('a','/root/helper','started',20)
  act('b','/root/helper/sub','started',22)
  act('b','/root/helper/sub','completed',79)
  act('c','/root/../bad path','started',25)
  const out=emptyLines()
  nativePoints(out,batch.acts,'主线',0,{},true)
  assert.deepEqual(order(out.points).map(p=>p.depth),[1,2,2,1])
  assert.ok(!JSON.stringify(out).includes('SECRET')&&out.points.every(p=>!p.mode))
  assert.equal(out.native,2)
  act('d','/root/helper','started',60)
  const duplicate=emptyLines()
  nativePoints(duplicate,batch.acts,'主线',0,{},true)
  assert.ok(duplicate.partial&&!duplicate.points.some(p=>p.depth===2))
  w.message('item:9',101,'turn','final_answer')
  assert.ok(!matchTurn(batch,item,[e]))
  w.message('item:5',101,'other','final_answer')
  assert.ok(!matchTurn(batch,item,[e]))
})
test('mainline same-second order, duplicate and private activity filtering',()=>{
  const row={kind:'commented',at:1234,data:{text:'公开评论'}}
  const result=order(mainPoints({createdAt:12},[{...row,id:'e10'},{...row,id:'e10'},{...row,id:'e2',data:{text:'进度更新'}},
    {...row,id:'e4',private:true},{...row,id:'e8',data:{text:'<system>internal'}}]))
  assert.deepEqual(result.map(x=>x.event),[undefined,'e2','e10'])
})
test('only exact active child suppressed on overview, independent same-name sibling retained',async()=>{
  const b=new Board({} as any,()=>{})
  const item={number:5,bot:'a',title:'项目',workerCount:1,status:'in_progress',active:1,updated:55,version:2,preview:'',revision:'rev'}
  b.loaded=true
  b.bots=[{id:'a',name:'示例',chat:'空闲',chatIssue:'',paused:false,issue:'',rows:[item]}]
  const tasks=['b','independent'].map(session=>({session,kind:'chat',state:'working',title:'同名任务',agent:'codex'}))
  const w={id:'demo',name:'工作区',bot:'示例',branch:'',tasks,uncertain:false,route:{selector:'demo'}}
  b.projects=[{id:'p',name:'项目',spaces:[w as any]}]
  b.inventory={homes:[],projects:b.projects,warnings:[],incomplete:false}
  const visible=(id:string)=>view(b).includes('data-session="'+id+'"')
  assert.ok(visible('b')&&visible('independent'))
  b.lines.set(b.digestKey(item),{data:await sample().snapshot(true),full:false,at:Date.now()})
  assert.ok(!visible('b')&&visible('independent'))
  w.uncertain=true
  assert.ok(visible('b'))
  w.uncertain=false
  w.id='other'
  assert.ok(visible('b'))
})
