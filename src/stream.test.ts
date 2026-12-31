import {test,assert} from 'orca/testing'
import {cause,pageArgs,day,latest,elapsed,category,files,itemMatch,relations,messageMatch,sameMessage,byDate} from './stream'
import {Board,type Entry} from './board'
import {view} from './view'
import {digest} from './digest'
import {publicMessage} from './history'
import {inventory} from './inventory'
const row:Entry={bot:'a',number:7,version:1,status:'done',workerCount:0,active:0,updated:12,closed:8,title:'文件归档',preview:'',revision:'rev'}
function make(rows:Entry[]){
  const b=new Board({} as any,()=>{})
  b.loaded=true
  b.bots=[{id:'a',name:'示例',chat:'空闲',chatIssue:'',paused:false,issue:'',rows}]
  b.inventory={homes:[],projects:[],warnings:[],incomplete:false}
  return b
}
test('local completion date outranks later edits across year and month boundaries, pages retain chronological order',()=>{
  const now=new Date(2027,0,1,0,2),prior=new Date(2026,11,31,23,59)
  assert.equal(day(+prior,now),'昨天')
  assert.equal(day(+now,now),'今天')
  assert.equal(day(+prior-86400000,now),'更早')
  assert.equal(latest({...row,updated:+now,closed:+prior}),+prior)
  const rows=Array.from({length:53},(_,i)=>({...row,number:i+1,updated:1000-i,closed:i+1}))
  const b=make(rows.reverse())
  b.select('closed')
  assert.equal(b.visible[b.size-1].number,29)
  b.turn(true)
  assert.equal(b.visible[b.size].number,28)
  assert.ok(view(b).includes('item-a-28')&&!view(b).includes('item-a-29'))
  assert.deepEqual(b.visible,rows.slice().sort(byDate))
})
test('live clocks require verified start, no use of last update, no old clock after closure',async()=>{
  assert.equal(elapsed(0),'')
  assert.equal(elapsed(110,100),'')
  assert.equal(elapsed(1000,61000),'1 分钟')
  const events=[{at:1000,kind:'status',data:{to:'in_progress'}}]
  assert.equal((await digest({item:{...row,status:'in_progress'},events})).start,1000)
  assert.ok(!(await digest({item:row,events})).start)
  const agent={kind:'chat',orcaSessionId:'demo',state:'working',paneKey:'p',worktreeId:'s',hostId:'local'}
  const live=await inventory(async n=>n==='agent'?{agents:[agent]}:n==='repo'?{repos:[]}:
    {worktrees:[{worktreeId:'s',botHome:true,bot:'A',agents:[{...agent,stateStartedAt:123,updatedAt:456,botLatestRequest:{from:'person',text:'核查进度'}}]}]})
  assert.equal(live.homes[0].live?.[0].start,123)
  assert.equal(live.homes[0].live?.[0].topic,'核查进度')
})
test('dynamic zero-open differs from explicit todo, no deliveries presented as ready for an unavailable file',()=>{
  const d={summary:'已生成报告',caption:'完成',timeline:[],at:8,assets:[{name:'研究.pdf',label:'报告',group:'交付物' as const,key:''}]}
  const b=make([{...row,digest:d}])
  assert.match(view(b),/最近完成/)
  assert.ok(!view(b).includes('data-file='))
  b.select('open')
  assert.ok(!view(b).includes('最近完成'))
  assert.match(view(b),/暂无待办/)
  b.reset()
  assert.match(view(b),/最近完成/)
})
test('delivery grouping deduplicates exact identities, preserving same-name distinct assets; summary and filenames searchable',()=>{
  const a={name:'稿件.pdf',label:'查看 PDF',group:'交付物' as const,key:'a'}
  const d={summary:'核对最终版',caption:'结果',timeline:[],at:8,assets:[a,a,{...a,key:'b'}]}
  const b=make([{...row,digest:d}])
  assert.equal(files(b,b.rows,'PDF')[0].assets.length,2)
  assert.deepEqual(['1.png','2.ZIP','3.ts','4.pdf','5.log'].map(name=>category({...a,name})),['图片','压缩包','代码','PDF','其他'])
  assert.equal(itemMatch(row,d,'稿件','A')?.label,'附件')
  assert.equal(itemMatch(row,d,'最终版','A')?.label,'摘要')
  b.search('稿件')
  assert.equal(b.visible.length,1)
})
test('Chinese literal phrases anchor a verified visible message and reject mail, instructions, stale or quoted matches',()=>{
  const m={role:'user' as const,text:'请补齐春季 PDF 目录。',at:1}
  const q='补齐春季 pdf'
  const hit={source:{thread:{bot:'a',chatId:'one',title:'',home:true}},text:messageMatch(m,q),at:1,label:'A',position:9,role:'user',size:m.text.length}
  assert.ok(messageMatch(m,'补齐春季'))
  assert.ok(sameMessage(m,hit,q))
  assert.ok(!sameMessage({...m,at:2},hit,q))
  assert.equal(messageMatch({...m,role:'progress',text:'搜索「补齐春季 pdf」'},q),'')
  for(const text of ['[Agent mail] 补齐春季 pdf','<system>补齐春季 pdf','Another language model started to solve 补齐春季 pdf','You said in chat: 补齐春季 pdf']){
    assert.ok(!publicMessage({kind:'message',role:'user',text}))
    assert.equal(messageMatch({...m,text},q),'')
  }
})
test('only direct, same-session, same-space ordered ancestry labels a predecessor, never a matching name',()=>{
  const a={...row,direct:['old']},c={...row,number:9,direct:['new']}
  const b=make([a,c])
  b.projects=[{id:'p',name:'项目',spaces:[{id:'w',name:'示例',tasks:[],bot:'',branch:'',uncertain:false}]}]
  const nodes=b.explore.traces
  nodes.set('old',{ref:'old',space:'w',session:'s',started:1})
  nodes.set('new',{ref:'new',space:'w',session:'s',started:3,parent:'middle'})
  assert.equal(relations(b,c)[0].role,'同项目')
  nodes.set('middle',{ref:'middle',space:'w',session:'s',started:2,parent:'old'})
  assert.equal(relations(b,c)[0].role,'前次派发')
  assert.equal(relations(b,a)[0].role,'后续派发')
  nodes.get('middle')!.session='another'
  assert.equal(relations(b,a)[0].role,'同项目')
  b.bots[0].rows.push({...a,number:10})
  assert.equal(relations(b,c).length,0)
})

test('bridge pages omit absent cursor fields and failures show only static categories',()=>{
  assert.deepEqual(pageArgs(),{})
  assert.deepEqual(pageArgs(0,''),{})
  assert.deepEqual(pageArgs(7,'stamp'),{before:7,digest:'stamp'})
  for(const code of ['invalid_params','too_large','not_permitted','unknown_method','timeout','rate_limited','unknown-privateMarker']){
    assert.ok(!cause({code,message:'privateMarker'}).includes('privateMarker'))
  }
  assert.equal(cause({code:'invalid_params'}),'参数格式不兼容')
})
test('clock labels identify independent origins and never claim pre-dispatch session time',()=>{
  const now=Date.now()
  const b=make([{...row,status:'in_progress',refs:['ctx_id'],active:1,digest:{start:now-200000,assets:[],timeline:[],caption:'',summary:'',at:now}}])
  Object.assign(b.bots[0],{chat:'忙碌',chatCount:1,hasHome:true})
  b.inventory!.homes=[{bot:'示例',states:['working'],working:['home'],live:[{id:'home',start:now-300000}]}]
  b.dispatches.set('ctx_id',{state:'working',start:now-120000,session:'s',space:'w',at:now,progress:''})
  const task={title:'demo',agent:'example',session:'s',start:now-60000,state:'working'}
  b.projects=[{id:'p',name:'例',spaces:[{id:'w',name:'例',branch:'',uncertain:false,bot:'',tasks:[task]}]}]
  assert.ok(['主聊活跃 5 分钟','事项持续 3 分钟','执行活跃 1 分钟'].every(label=>view(b).includes(label)))
  task.start=now-400000
  assert.ok(view(b).includes('本次派发 2 分钟')&&!view(b).includes('执行活跃'))
})
