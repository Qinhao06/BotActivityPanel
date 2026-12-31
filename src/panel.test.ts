import { assert, test } from 'orca/testing'
import { Board, type Requests } from './board'
import type { Brief, Change, Detail, Directory, Page, Result } from './protocol'
import { view, choices } from './view'

function ok<T>(data: T): Result<T> { return { ok: true, data } }
const directory: Directory = {
  bots: [{id:'a',name:'测试 A',paused:false,chatCount:1},{id:'b',name:'测试 B',paused:true}],
  selected:'a', source:'测试', unreachable:0
}
const entry: Brief = {
  number:1,status:'in_progress',title:'测试执行任务',preview:'检查进度',workerCount:1,active:1,updated:1,version:3
}
const detail: Detail = {
  ...entry, context:'', decisions:[], description:'测试详情', doneMeans:'测试通过',
  closeNote:'',wait:'',chat:true,writable:true,limited:false,
  workers:[{ title:'测试子任务',agent:'测试',state:'working',latest:'测试进度',report:'执行记录',at:1 }],
  events:[{at:1,kind:'创建事项',text:''}]
}
const page: Page = {
  items:[entry,{...entry,number:2,status:'needs_you',title:'测试决策',preview:'测试选项？',workerCount:0,active:0}],
  counts:{in_progress:1,needs_you:1},next:''
}
async function create(overrides: Partial<Requests> = {}, render = () => {}) {
  const board = new Board({
    inventory:async()=>ok({projects:[],homes:[],incomplete:false,warnings:[]}),
    dispatch:async()=>ok({space:'w',state:'working',progress:'',at:0}),
    directory:async () => ok(directory), list:async ({bot}) => ok(bot==='a'?page:{items:[],counts:{},next:''}), detail:async () => ok(detail),
    openChat:async () => { throw Error('unexpected open') },
    change:async () => { throw Error('unexpected change') },
    ...overrides
  },render)
  await board.refresh(true)
  return board
}

test('all bots, duplicate pages, cross-page search, same number and back context',async()=>{
  const requests: string[] = []
  const b = await create({list:async ({bot,filter,cursor})=>{
    requests.push([bot,filter,cursor].join('/'))
    if (bot==='b') return ok({items:[{...entry,title:'second'}],counts:{in_progress:1},next:''})
    const items = Array.from({length:29},(_,i)=>({...entry,number:i+1,title:'item '+i}))
    return ok({items:cursor?items.slice(20):items.slice(0,25),counts:{in_progress:29},next:cursor?'':'more'})
  }})
  assert.equal(b.bot,'')
  assert.equal(b.visible.length,30)
  assert.equal(b.counts.in_progress,30)
  assert.equal(requests.length,3)
  b.tools=true
  b.keyword='item 28'
  assert.equal(b.visible.length,1)
  b.keyword='测试 B'
  assert.equal(b.visible[0].title,'second')
  b.keyword='item'
  b.select('in_progress')
  b.turn(true)
  b.choose('b')
  assert.match(view(b),/已暂停/)
  assert.equal(b.visible.length,1)
  b.choose('')
  assert.deepEqual([b.pageIndex,b.keyword,b.tools,b.filter],[1,'item',true,'in_progress'])
  await b.refresh()
  assert.equal(b.pageIndex,1)
  b.reset()
  assert.equal(b.visible.length,30)
  assert.equal(b.pageIndex,0)
})

test('grouped choices share one predicate for scoped counts and visible results',async()=>{
  const b=await create()
  assert.equal(b.filterCounts.done,0)
  assert.equal(choices(b,'scope').length,11)
  assert.equal(choices(b,'scope').find(c=>c.selected)?.key,'dynamic')
  assert.ok(!/id="stage-|<select/.test(view(b)))
  b.select('all')
  for (const key of ['planned','in_progress','waiting','needs_you','done']) {
    b.select(key)
    assert.equal(b.filter,key)
    assert.ok(b.visible.every(i=>i.status===key))
    assert.equal(choices(b,'scope').find(c=>c.selected)?.key,key)
    b.select('all')
    assert.equal(b.filter,'all')
    assert.equal(b.visible.length,2)
  }
})
test('partial page, cursor cycle, count mismatch and denied chat never appear complete',async()=>{
  const b=await create({
    inventory:async()=>({ok:false,message:'无权限'}),
    list:async ({bot,cursor})=>bot==='a' && cursor?{ok:false,message:'无权限'}:ok({...page,next:'repeat'})
  })
  assert.equal(b.visible.length,4)
  assert.equal(b.partial,true)
  assert.equal(b.bots[0].chat,'未知')
  assert.match(choices(b,'scope').find(c=>c.key==='done')!.html,/—/)
  assert.match(view(b),/≥4/)
  assert.match(view(b),/分页未完成/)
  const mismatch=await create({list:async()=>ok({...page,counts:{done:4}})})
  assert.match(view(mismatch),/统计不一致/)
})
test('a working item and an idle chat are distinct from a running project',async()=>{
  const b=await create({
    inventory:async()=>ok({projects:[
      {id:'a',name:'测试 A',spaces:[]},
      {id:'b',name:'真实执行项目',spaces:[{id:'w',name:'main',branch:'',bot:'',uncertain:false,
        tasks:[{title:'运行任务',agent:'Codex',state:'working'}]}]}],
      homes:[{bot:'测试 A',states:['done']},{bot:'测试 B',states:['working']}],warnings:[],incomplete:false}),
    list:async({bot})=>ok({...page,items:[{...entry,refs:bot==='a'?['ctx_demo']:[]}],counts:{in_progress:1}})
  })
  assert.equal(b.bots[0].chat,'空闲')
  assert.equal(b.bots[1].chat,'忙碌')
  assert.equal(b.projects[0].id,'b')
  assert.equal(b.links(b.projects[0].spaces[0])[0].bot,'a')
  assert.match(view(b),/运行<strong>1</)
  assert.match(view(b),/运行任务/)
  await b.expand(1,'b')
  assert.equal(b.owner,'b')
  assert.equal(view(b).match(/class="detail"/g)?.length,1)
})
test('missing Bot directory does not hide independent projects',async()=>{
  const b=await create({directory:async()=>({ok:false,message:'无权限'}),
    inventory:async()=>ok({projects:[{id:'x',name:'项目 <a>',spaces:[]}],homes:[],warnings:[],incomplete:false})})
  b.setMetric('project:x')
  assert.match(view(b),/暂无工作区/)
  assert.match(view(b),/项目 &lt;a&gt;/)
  assert.match(view(b),/全部会话/)
  assert.ok(!view(b).includes('已完成'))
})
test('denied differs from empty and retry clears the error', async () => {
  let denied = true
  const b = await create({list:async () => denied ? {ok:false,message:'无权限'} : ok({...page,items:[],counts:{}})})
  assert.match(view(b),/无权限/)
  assert.equal(view(b).includes('暂无待办事项'),false)
  denied = false
  await b.refresh()
  assert.match(view(b),/暂无待办事项/)
  assert.equal(b.error,'')
})

test('read-only decision shows options and only explicit links, opens chat only on request', async () => {
  let opens = 0
  const b = await create({
    detail:async () => ok({...detail,writable:false,status:'needs_you',context:'测试上下文',
      decisions:[{question:'请选择',choices:['推荐 · 选项一']}]}),
    openChat:async () => { opens++;return ok(true) }
  })
  await b.expand(1)
  const text = view(b)
  assert.match(text,/推荐 · 选项一/)
  assert.match(text,/测试进度/)
  assert.match(text,/执行记录/)
  assert.equal(text.includes('标记为已完成'),false)
  assert.equal(opens,0)
  await b.openChat()
  assert.equal(opens,1)
  b.collapse()
  assert.equal(view(b).includes('执行记录'),false)
})

test('management requires explicit confirmation with version, supports cancel, disables stale actions', async () => {
  const changes: Change[] = []
  const b = await create({change:async q=>{changes.push(q);return {ok:false,message:'版本冲突'}}})
  await b.expand(1)
  b.confirm('canceled')
  await b.submit()
  b.confirm('done')
  assert.match(view(b),/确认修改真实事项/)
  b.confirm('')
  await b.submit()
  assert.deepEqual(changes,[])
  b.confirm('done')
  await b.submit()
  assert.match(view(b),/版本冲突/)
  assert.equal(view(b).includes('id="move"'),false)
  await b.submit()
  assert.deepEqual(changes,[{bot:'a',number:1,version:3,confirmed:true,status:'done'}])
})

test('escapes HTML in bot names, titles, previews, worker details, choices and search text', async () => {
  const bad = '"><img src=x onerror=alert(1)>'
  const b = await create({
    directory:async () => ok({...directory,bots:[{id:'a',name:bad,paused:false}]}),
    list:async () => ok({...page,items:[{...entry,title:bad,preview:bad+'!'}]}),
    detail:async () => ok({...detail,title:bad,workers:[{...detail.workers[0],agent:bad,report:bad}],
      decisions:[{question:bad,choices:[bad]}]})
  })
  b.tools = true
  b.keyword = bad
  assert.equal(view(b).includes('<img'),false)
  await b.expand(1)
  assert.equal(view(b).includes('<img'),false)
  assert.match(view(b),/&lt;img/)
})

test('busy action blocks duplicate requests and applies settings change after load', async () => {
  let reads = 0
  const b = await create({list:async () => { reads++;return ok(page) }})
  const p = b.refresh()
  assert.equal(b.syncing,true)
  assert.equal(b.busy,'')
  const duplicate = b.refresh()
  const deferred = b.refresh(true)
  await Promise.all([p,duplicate,deferred])
  assert.equal(reads,6)
  assert.equal(b.filter,'open')
  assert.equal(b.busy,'')
})

test('truncated Bot directory never turns into zero or a complete global total',async()=>{
  const b=await create({directory:async()=>ok({...directory,incomplete:true})})
  assert.match(view(b),/Bot 目录被截断/)
  assert.match(choices(b,'scope').find(c=>c.key==='done')!.html,/—/)
  b.choose('a')
  assert.equal(b.partial,false)
})

test('counts include home, refresh independently of item filters and survive incomplete states',async()=>{
  let n=12
  const b=await create({
    directory:async()=>ok({...directory,bots:[{...directory.bots[0],chatCount:n},directory.bots[1]]}),
    inventory:async()=>ok({homes:[{bot:'测试 A',states:['done']}],projects:[],warnings:[],incomplete:false})
  })
  assert.equal(b.bots[0].chat,'未知')
  assert.equal(view(b).match(/data-portrait=/g)?.length,4)
  assert.match(view(b),/会话数 未知/)
  b.choose('a')
  b.select('done')
  assert.match(view(b),/会话数 12/)
  assert.equal(b.rows.length,2)
  assert.equal(b.filterCounts.needs_you,1)
  assert.equal(view(b).match(/data-portrait=/g)?.length,b.bots.length)
  assert.match(view(b),/id="ring-b"[^>]*aria-pressed="false"/)
  n=1
  await b.refresh()
  assert.equal(b.bots[0].chat,'空闲')
  assert.match(view(b),/会话数 1"/)
  assert.equal(b.filter,'done')
})
test('stable distinct local fallback portraits include generic long names and escape unsafe text',async()=>{
  const bots=['开发','训练','配置','音乐','编辑','<恶意>'.repeat(40)].map((name,i)=>({name,id:String(i),paused:false}))
  const b=await create({directory:async()=>ok({...directory,bots})})
  const colors=()=>view(b).match(/style="background:[^"]+"/g)
  assert.equal(new Set(colors()).size,6)
  const before=colors()
  await b.refresh()
  assert.deepEqual(colors(),before)
  assert.ok(!view(b).includes('<恶意>'))
})

test('silent refresh reads all sources and open detail, preserving filters and invalidating stale confirmations',async()=>{
  let version=1, writes=0
  const b=await create({
    list:async({bot})=>ok<Page>(bot==='a'?{items:[{...entry,version,active:0}],counts:{in_progress:1},next:''}:{items:[],counts:{},next:''}),
    detail:async()=>ok({...detail,version,description:'current '+version}),
    change:async()=>{writes++;return ok(true)}
  })
  b.choose('a')
  b.tools=true
  b.keyword='执行'
  b.select('in_progress')
  await b.expand(1)
  b.confirm('done')
  version++
  await b.refresh()
  assert.deepEqual([b.bot,b.filter,b.keyword,b.tools,b.pageIndex,b.owner,b.expanded,b.pending,b.detail?.version,b.rows[0].version],
    ['a','in_progress','执行',true,0,'a',1,'',2,2])
  assert.match(view(b),/current 2/)
  assert.ok(!view(b).includes('row sync'))
  assert.ok(!view(b).includes('自动刷新'))
  assert.ok(!view(b).includes('jump-'))
  assert.match(view(b),/主聊天和新建聊天各算 1 个，同一聊天内多次问答只算 1 个/)
  await b.submit()
  assert.equal(writes,0)
})
test('failed reads retain selected bot, pages, project and detail without advancing last success, then recover',async()=>{
  let fail=false
  const denied={ok:false as const,message:'测试故障'}
  const b=await create({
    inventory:async()=>fail?denied:ok({projects:[{id:'p',name:'project',spaces:[]}],homes:[],warnings:[],incomplete:false}),
    directory:async()=>fail?denied:ok(directory),
    detail:async()=>fail?denied:ok(detail)
  })
  b.choose('a')
  await b.expand(1)
  b.synced=100
  fail=true
  await b.refresh()
  assert.deepEqual([b.synced,b.bot,b.projects.length,b.visible.length,b.detail?.description,b.expanded],[100,'a',1,2,detail.description,1])
  assert.match(view(b),/部分数据已过期/)
  assert.deepEqual(b.allowed,[])
  fail=false
  await b.refresh()
  assert.equal(b.syncIssue,'')
  assert.ok(b.synced>100)
})
test('one bot list failure keeps the previous items while healthy bots still advance',async()=>{
  let tick=0
  const b=await create({list:async({bot})=>bot==='a' && tick?{ok:false,message:'读取失败'}:
    ok({items:[{...entry,version:tick+1}],next:'',counts:{in_progress:1}})})
  tick++
  await b.refresh()
  assert.deepEqual(b.rows.map(r=>r.version),[1,2])
  assert.ok(b.syncIssue)
})
test('pause aborts an in-flight poll, resume coalesces, late completions cannot overwrite',async()=>{
  let release!:()=>void
  let aborted=false
  let counter=0
  const b=await create({directory:async(_,signal)=>{
    counter++
    if (counter===2) {
      await new Promise<void>(resolve=>{release=resolve})
      aborted=!!signal?.aborted
      return ok({...directory,bots:[]})
    }
    return ok(directory)
  }})
  const p=b.refresh()
  b.pause()
  await b.refresh()
  assert.equal(counter,2)
  const r=b.resume()
  const r2=b.resume()
  release()
  await Promise.all([p,r,r2])
  assert.deepEqual([counter,aborted,b.bots.length,b.syncing],[3,true,2,false])
})
test('a click supersedes an old poll immediately, even when the bridge ignores abort',async()=>{
  let release!:()=>void, reads=0
  let oldSignal: AbortSignal | undefined
  const b=await create({inventory:async(_,signal)=>{
    const n=++reads
    if (n===2) {
      oldSignal=signal
      await new Promise<void>(resolve=>{release=resolve})
    }
    return ok({homes:[{bot:'测试 A',states:[n>2?'working':'done']}],incomplete:false,warnings:[],
      projects:[{id:'p',name:'project',spaces:[{id:'w',name:'main',branch:'',bot:'',uncertain:false,
        tasks:n>2?[{agent:'test',state:'working',title:'new task'}]:[]}]}]})
  }})
  assert.equal(b.bots[0].chat,'空闲')
  const poll=b.refresh()
  assert.equal(b.checking,false)
  const next=b.enter()
  assert.ok(oldSignal?.aborted)
  assert.deepEqual([reads,b.checking,b.busy],[3,true,''])
  await next
  assert.equal(b.bots[0].chat,'忙碌')
  release()
  await poll
  assert.match(view(b),/new task/)
  assert.deepEqual([b.bots[0].chat,b.syncing,b.checking],['忙碌',false,false])
})
test('rapid navigation does not lock controls or allow late detail to replace a new selection',async()=>{
  let release!:()=>void, reads=0, details=0
  const b=await create({directory:async()=>{ reads++;return ok(directory) },list:async()=>ok(page),
    detail:async({bot})=>{
      details++
      if (bot==='a') await new Promise<void>(resolve=>{release=resolve})
      return ok({...detail,title:bot})
    }})
  b.choose('a')
  const first=b.expand(1)
  assert.deepEqual([b.busy,reads,details],['',2,1])
  b.choose('b')
  const second=b.expand(1)
  assert.deepEqual([reads,details],[3,2])
  await second
  release()
  await first
  assert.deepEqual([b.bot,b.owner,b.detail?.title],['b','b','b'])
})
test('unavailable sources cannot confirm idle, a partial result can still reveal activity',async()=>{
  let mode='ok'
  const b=await create({inventory:async()=>mode==='down'?{ok:false,message:'连接失败'}:
    ok({projects:[{id:'p',name:'project',spaces:[]}],incomplete:mode!=='ok',warnings:[],
      homes:[{bot:'测试 A',states:[mode==='active'?'working':'done']}]})})
  b.setMetric('project:p')
  assert.match(view(b),/空闲/)
  for (mode of ['down','partial','active']) {
    await b.enter()
    assert.ok(b.syncIssue)
    assert.match(view(b),/状态待核实/)
    assert.ok(!view(b).includes('data-status="空闲"'))
    assert.equal(b.bots[0].chat,mode==='active'?'忙碌':'未知')
  }
})
test('a closed card stays closed if its delayed response arrives after a filter change',async()=>{
  let release!:()=>void
  let started!:()=>void
  const ready=new Promise<void>(resolve=>{started=resolve})
  let delayed=false
  const b=await create({detail:async()=>{
    if (delayed) { started(); await new Promise<void>(resolve=>{release=resolve}) }
    return ok(detail)
  }})
  await b.expand(1,'a')
  delayed=true
  const p=b.refresh()
  await ready
  b.select('waiting')
  release()
  await p
  assert.deepEqual([b.expanded,b.detail,b.filter],[0,undefined,'waiting'])
})
test('busy home chats and actual projects are independent, no same-name or unrelated in-progress association',async()=>{
  let running=true
  const b=await create({
    directory:async()=>ok({...directory,bots:directory.bots.map(x=>({...x,chatCount:1,hasHome:true}))}),
    inventory:async()=>ok({projects:[{id:'p',name:'测试 A',spaces:[{id:'w',name:'main',branch:'',bot:'',uncertain:false,
      tasks:running?[{title:'project task',agent:'Codex',state:'working'}]:[]}]}],
      homes:directory.bots.map(x=>({bot:x.name,states:['working'],working:['chat'+x.id]})),warnings:[],incomplete:false}),
    list:async({bot})=>ok({items:[{...entry,number:48,active:0,chatId:bot==='a'?'chata':'other'}],next:'',counts:{in_progress:1}})
  })
  assert.deepEqual(b.activeChats.map(c=>[c.main,c.items.length]),[[true,1],[true,0]])
  assert.match(view(b),/忙碌<strong>2</)
  assert.match(view(b),/运行<strong>1</)
  assert.equal(b.state(b.bots[0],b.bots[0].rows[0]),'主聊处理')
  assert.equal(b.state(b.bots[1],b.bots[1].rows[0]),'状态待核实')
  assert.equal(b.spaces.size,0)
  running=false
  await b.refresh()
  assert.match(view(b),/忙碌<strong>2</)
  assert.match(view(b),/运行<strong>0</)
})
test('decision count routes to exactly that bot and clears stale search, back restores global context',async()=>{
  const b=await create({list:async()=>ok(page)})
  b.keyword='不存在'
  b.tools=true
  b.select('done')
  b.decisions('b')
  assert.deepEqual([b.bot,b.filter,b.keyword,b.visible.map(i=>i.bot)],['b','needs_you','',['b']])
  b.choose('')
  assert.deepEqual([b.bot,b.keyword,b.filter,b.tools],['','不存在','done',true])
  b.reset()
  b.select('needs_you')
  assert.deepEqual(b.visible.map(i=>i.bot),['a','b'])
})
test('one owner hierarchy for simultaneous, delegated, waiting and unverifiable work',async()=>{
  let active=true
  const b=await create({
    inventory:async()=>ok({homes:[{bot:'测试 A',states:[active?'working':'idle'],working:active?['main']:[]}],
      projects:[{id:'p',name:'Project X',spaces:[{id:'w',name:'main',bot:'',branch:'',uncertain:false,
        tasks:[{title:'old title',state:'working',agent:'Codex'}]}]}],warnings:[],incomplete:false}),
    list:async({bot})=>ok({items:bot==='a'?[{...entry,chatId:'main',homeChat:true,refs:['ctx_new']}]:[],next:'',counts:{}}),
    dispatch:async()=>ok({space:'w',state:'working',progress:'latest note',at:1234})
  })
  assert.equal(b.state(b.bots[0]),'同时处理')
  assert.ok(view(b).includes('old title'),'same state and workspace alone cannot hide another session')
  assert.match(view(b),/latest note/)
  assert.equal(view(b).match(/测试执行任务<\/strong>/g)?.length,1)
  active=false
  await b.enter()
  const owner=b.bots[0]
  assert.equal(b.state(owner),'已派发执行中')
  b.dispatches.clear()
  assert.equal(b.state(owner),'执行待核实')
  assert.equal(b.state(owner,{...entry,active:0,settled:true}),'已结束待验收')
  assert.equal(b.state(owner,{...entry,active:0}),'状态待核实')
  assert.equal(b.state(owner,{...entry,status:'waiting'}),'等待')
})

test('four unknown chats are local, stale values are labeled, no warning wall, next update clears',async()=>{
  let missing=false
  const bots=Array.from({length:4},(_,i)=>({...directory.bots[0],id:String(i),name:'Bot'+i}))
  const b=await create({directory:async()=>ok({...directory,bots}),inventory:async()=>ok({
    homes:bots.map(bot=>({bot:bot.name,states:missing?[]:['done']})),projects:[],incomplete:false,warnings:[]})})
  assert.ok(b.bots.every(x=>x.chat==='空闲'))
  missing=true
  await b.enter()
  assert.ok(b.bots.every(x=>x.chat==='未知'))
  assert.equal(view(b).match(/上次空闲（已过期）/g)?.length,4)
  assert.ok(!view(b).includes('warnings'))
  missing=false
  await b.refresh()
  assert.ok(!view(b).includes('过期'))
})
test('cross-status number lookup is temporary, local and preserves canceled access',async()=>{
  const b=await create({list:async()=>ok({items:['done','canceled','planned'].map((status,n)=>({...entry,status,number:n+10,title:'发布'+n})),next:'',counts:{}})})
  b.selectBot('a')
  assert.equal(b.visible.length,1)
  assert.equal(b.filterCounts.closed,2)
  assert.equal(b.filterCounts.done,1)
  b.search('发布')
  assert.equal(b.visible.length,3)
  b.search('')
  b.select('canceled')
  b.search('#10')
  assert.deepEqual(b.visible.map(i=>i.status),['done'])
  assert.equal(b.filterCounts.all,1)
  assert.equal(b.filterCounts.canceled,0)
  b.search('')
  assert.equal(b.filter,'canceled')
  assert.equal(b.visible[0].number,11)
  b.search('10')
  assert.equal(b.visible[0].bot,'a')
  b.search('')
  b.reset()
  assert.equal(b.bot,'a')
  assert.equal(b.filter,'open')
})

test('project strip keeps complete labels and stable keyboard order through status changes and scope switches',async()=>{
  const names=['plantCalendar','Garden','SpringFieldGuide','测试 & <名称>','A'.repeat(160)]
  let active=-1
  const b=await create({
    inventory:async()=>ok({homes:[],projects:names.map((name,n)=>({name,id:'p'+n,spaces:[{
      id:'w'+n,name,branch:'',bot:'',uncertain:false,
      tasks:n===active?[{state:'working',title:'工作',agent:'codex'}]:[]
    }]})),warnings:[],incomplete:false})
  })
  const strip=()=>view(b).split('class="strips"')[1].split('</div>')[0]
  const order=()=>Array.from(strip().matchAll(/id="strip-(p\d+)"/g),m=>m[1])
  const ids=names.map((_,n)=>'p'+n)
  assert.deepEqual(order(),ids)
  assert.ok(!strip().includes('<wbr>')&&strip().includes('测试 &amp; &lt;名称&gt;'))
  for(const name of names.filter(n=>!n.includes('&'))){
    assert.ok(strip().includes('>'+name+'</span>')&&strip().includes('title="'+name+' · 空闲"'))
  }
  b.selectBot('a')
  b.select('done')
  assert.deepEqual(order(),ids)
  b.setMetric('project:p2')
  active=2
  await b.refresh(true)
  assert.deepEqual(order(),ids)
  assert.match(strip(),/id="strip-p2" class="strip on"[^>]*aria-pressed="true"[^>]*aria-label="SpringFieldGuide · 执行中"/)
  active=1
  await b.refresh(true)
  assert.deepEqual(order(),ids)
  assert.match(strip(),/id="strip-p2"[^>]*aria-pressed="true"[^>]*title="SpringFieldGuide · 空闲"/)
  assert.match(strip(),/id="strip-p1"[^>]*aria-pressed="false"[^>]*title="Garden · 执行中"/)
  b.setMetric('project:p2')
  assert.equal(b.bot,'a')
  assert.equal(b.filter,'done')
  names.push('新增')
  await b.refresh(true)
  assert.deepEqual(order(),[...ids,'p5'])
  names.pop()
  await b.refresh(true)
  assert.deepEqual(order(),ids)
  assert.ok(view(b).includes('id="pick-projects"'))
})

test('overview segments select exact projects, preserve prior search, never count completed sessions',async()=>{
  const b=await create({
    inventory:async()=>ok({homes:directory.bots.map(x=>({bot:x.name,states:['done']})),
      projects:['done','working'].map((state,i)=>({id:String(i),name:'same',spaces:[{
        id:'w'+i,name:'same',branch:'',bot:'',uncertain:false,route:{space:'w'+i,host:'local',selector:'id:w'+i},
        tasks:[{kind:'chat',session:'s'+i,state,title:'same',agent:'codex'}]}]})),warnings:[],incomplete:false}),
    list:async({bot})=>ok({items:bot==='a'?[{...entry,active:0}]:[],counts:{},next:''})
  })
  b.keyword='#999'
  assert.equal(b.visible.length,0)
  assert.equal(b.counts.in_progress,1)
  assert.equal(b.bots.filter(x=>b.busyBot(x)).length,0)
  b.setMetric('project:0')
  assert.match(view(b),/data-session="s0"/)
  assert.match(view(b),/id="strip-0"[^>]+aria-pressed="true"/)
  assert.match(view(b),/id="strip-1"[^>]+aria-pressed="false"/)
  assert.match(view(b),/运行项目 1 \/ 2/)
  assert.match(view(b),/title="same · 1">same · 1<\/strong>/)
  assert.equal(view(b).match(/data-ring=/g)?.length,b.bots.length)
  assert.ok(!view(b).includes('data-session="s1"'))
  b.setMetric('running')
  assert.match(view(b),/data-session="s1"/)
  assert.ok(!view(b).includes('data-session="s0"'))
  b.setMetric('running')
  assert.equal(b.keyword,'#999')
  b.setMetric('busy')
  assert.equal(b.visible.length,0)
  b.setMetric('')
  assert.equal(b.keyword,'#999')
})
test('read-only detail leads with current comment, full criteria, native chat label and no CLI or empty sections',async()=>{
  const b=await create({detail:async()=>ok({...detail,workers:[],workerCount:0,writable:false,chatId:'home',homeChat:true,
    events:[{kind:'评论',at:2,text:'最新批注'},{kind:'评论',at:1,text:'以前的批注'}],
    files:[{image:false,name:'报告.pdf',key:'abcd'}],doneMeans:'全文'.repeat(2500)+'结束标记'})})
  await b.expand(1,'a')
  const html=view(b)
  assert.ok(html.indexOf('最新批注')<html.indexOf('读对话') && html.includes('最新进展'))
  assert.ok(html.includes('打开主聊') && html.includes('报告.pdf') && html.includes('结束标记'))
  assert.ok(!/如何标记|只读|orca bot|暂无关联|事项说明|以前的批注|id="move"/.test(html))
})

test('dispatch transient retry, same session dedup, local errors and automatic recovery',async()=>{
  let mode='transient',calls=0
  const rows=[{...entry,refs:['ctx_focus']}]
  const b=await create({
    inventory:async()=>ok({homes:[{bot:'测试 A',states:['idle']}],warnings:[],incomplete:false,
      projects:[{id:'p',name:'Project X',spaces:[{id:'w',name:'main',bot:'',branch:'',uncertain:false,
        route:{space:'w',host:'local',selector:'id:w'},
        tasks:['current','second'].map(session=>({session,title:session+' title',state:'working',agent:'Codex',kind:'chat'}))}]}]}),
    list:async({bot})=>ok({items:bot==='a'?rows:[],next:'',counts:{}}),
    dispatch:async()=>{
      calls++
      if (mode==='transient' && calls===1 || mode==='timeout' || mode==='not_permitted')
        throw Object.assign(Error('private log'),{code:mode})
      return ok({space:'w',session:'current',state:'working',progress:'',at:123})
    }
  })
  assert.equal(calls,2)
  assert.ok(!b.linkIssues.length && !view(b).includes('current title') && view(b).includes('second title'))
  mode='timeout'
  await b.refresh()
  assert.equal(calls,4)
  assert.equal(b.syncIssue,'')
  assert.equal(b.dispatches.get('ctx_focus')?.state,'unknown')
  assert.equal(b.state(b.bots[0]),'执行待核实')
  assert.match(view(b),/部分派发待核实/)
  assert.match(view(b),/#1 派发 · 读取超时/)
  assert.ok(!/private log|独立项目|current title/.test(view(b)))
  mode='not_permitted'
  await b.refresh()
  assert.equal(calls,5)
  assert.match(view(b),/无读取权限/)
  mode='ok'
  await b.refresh()
  assert.equal(calls,6)
  assert.equal(b.linkIssues.length,0)
  assert.equal(b.state(b.bots[0]),'已派发执行中')
  rows.push({...entry,number:2,refs:['ctx_focus']})
  await b.refresh()
  assert.match(view(b),/#1、#2 派发 · 多个事项直接声明/)
  assert.equal(b.dispatches.size,0)
  assert.equal(calls,6)
})
test('quiet poll checks one fingerprint, invalidation or failed probe falls back to full read',async()=>{
  let checks=0, directories=0, lists=0, current='a'
  const b=await create({
    inventory:async()=>ok({pulse:current,homes:[],projects:[],warnings:[],incomplete:false}),
    pulse:async()=>{checks++; if(current==='fail') throw Error();return ok(current)},
    directory:async()=>{directories++;return ok(directory)},
    list:async()=>{lists++;return ok(page)}
  })
  await Promise.all([b.refresh(),b.refresh(),b.refresh()])
  assert.deepEqual([checks,directories,lists],[1,1,2])
  current='b'
  await b.refresh()
  await b.refresh()
  assert.deepEqual([checks,directories,lists],[3,2,4])
  current='fail'
  await b.refresh()
  assert.deepEqual([checks,directories,lists],[4,3,6])
  await b.enter()
  assert.deepEqual([checks,directories,lists],[4,4,8])
})
test('idle bot opens completed history and project to bot clears incompatible filters',async()=>{
  const b=await create({
    inventory:async()=>ok({homes:[{bot:'测试 A',states:['idle']}],warnings:[],incomplete:false,
      projects:[{id:'p',name:'Project X',spaces:[]},{id:'z',name:'Project X',spaces:[]}]}),
    list:async()=>ok({items:[{...entry,active:0,status:'done',number:48}],next:'',counts:{done:1}})
  })
  b.keyword='unrelated'
  b.setMetric('project:p')
  b.selectBot('a')
  assert.deepEqual([b.bot,b.metric,b.filter,b.keyword,b.visible[0].number],['a','','done','',48])
  assert.equal(choices(b,'bots').filter(c=>c.selected)[0].key,'a')
  const before=choices(b,'projects').find(c=>c.key==='z')!.html
  b.projects.reverse()
  assert.equal(choices(b,'projects').find(c=>c.key==='z')!.html,before)
  b.home()
  assert.deepEqual([b.bot,b.metric,b.filter,b.keyword],['','','open',''])
  assert.ok(!view(b).includes('空闲 Bot') && !view(b).includes('id="catalog"'))
})

test('every count and list remain local, including busy chats with no pending items',async()=>{
  const b=await create({
    inventory:async()=>ok({homes:[{bot:'测试 A',states:['working'],working:['chat']}],warnings:[],incomplete:false,projects:[]}),
    list:async({bot})=>ok({items:(bot==='a'?['done','canceled']:['needs_you','planned','done']).map((status,i)=>({...entry,number:i+1,status,active:0})),counts:{},next:''})
  })
  b.selectBot('a')
  assert.match(view(b),/会话进行中，暂无待办事项/)
  assert.match(view(b),/查看已结束 · 2/)
  assert.match(view(b),/全部 Bot/)
  assert.match(view(b),/全部项目/)
  assert.match(view(b),/id="ring-a"[^>]+aria-pressed="true"/)
  assert.equal(b.filterCounts.needs_you,0)
  for(const key of Object.keys(b.filters)) {
    b.select(key)
    assert.equal(b.bot,'a')
    assert.equal(b.filterCounts[key],b.visible.length)
    assert.ok(b.visible.every(i=>i.bot==='a'))
  }
  b.setMetric('busy')
  b.select('closed')
  assert.equal(b.metric,'busy')
  assert.equal(b.visible.length,2)
  b.search('#1')
  assert.equal(b.visible.length,1)
  b.search('')
  assert.equal(b.filter,'closed')
  b.reset()
  assert.equal(b.metric,'busy')
})
test('project filter and search use only that project and never drop into Bot items',async()=>{
  const b=await create({
    inventory:async()=>ok({homes:[],warnings:[],incomplete:false,projects:['a','b'].map(id=>({id,name:'同名',
      spaces:[{name:'工作区',id,bot:'',branch:'main',uncertain:false,tasks:['done','waiting','working','unknown','stopped'].map((state,i)=>({state,agent:'Codex',title:'任务'+i,session:id+i,kind:'chat'}))}]}))})
  })
  b.setMetric('project:a')
  assert.equal(b.rows.length,0)
  assert.equal(b.filterCounts.open,5)
  assert.equal(b.filterCounts.done,2)
  b.select('done')
  b.search('任务0')
  assert.equal(b.filterCounts.done,1)
  assert.equal(b.visibleProjects[0].spaces[0].tasks[0].session,'a0')
  b.search('工作区')
  assert.equal(b.filterCounts.done,2)
  b.search('')
  assert.equal(b.filter,'done')
  b.select('needs_you')
  assert.equal(b.filter,'done')
  assert.equal(b.metric,'project:a')
  b.reset()
  assert.equal(b.metric,'project:a')
})
test('search and clearing restore prior pagination within selected Bot',async()=>{
  const b=await create({list:async()=>ok({items:Array.from({length:53},(_,i)=>({...entry,number:100+i,status:'done',active:0})),counts:{done:53},next:''})})
  b.choose('a')
  b.select('done')
  b.turn(true)
  b.search('#118')
  assert.deepEqual([b.pageIndex,b.filter,b.visible.length],[0,'all',1])
  await b.automatic('event')
  b.search('')
  assert.deepEqual([b.pageIndex,b.filter,b.visible.length,b.bot],[1,'done',53,'a'])
})

test('alerts stay with the declaring owner across pages and event updates, busy home is separate from work',async()=>{
  let failing=true,reverse=false
  const done={...entry,active:0,workerCount:0,status:'done',refs:[],direct:[]}
  const archive=Array.from({length:7},(_,n)=>({...done,number:n+1,status:n===6?'canceled':'done'}))
  const current={...entry,number:301,refs:['ctx_active'],direct:['ctx_active']}
  const old={...done,number:302,refs:['ctx_active'],direct:['ctx_early'],active:1,status:'in_progress',origins:{ctx_active:'ctx_early'}}
  const b=await create({
    directory:async()=>ok({...directory,bots:directory.bots.map(bot=>({...bot,hasHome:true,chatCount:1}))}),
    inventory:async()=>ok({homes:[{bot:'测试 A',states:['idle']},{bot:'测试 B',states:['working'],working:['chat73']}],
      projects:[{id:'p',name:'unrelated',spaces:[]}],warnings:[],incomplete:false}),
    list:async({bot,cursor})=>ok(bot==='b'?{items:archive,next:'',counts:{}}:{
      items:[(!!cursor===reverse)?current:old],next:cursor?'':'more',counts:{}}),
    dispatch:async q=>{assert.equal(q.origin,undefined);if(failing) throw Object.assign(Error(),{code:'not_permitted'})
      return ok({space:'w',session:'current',state:'working',progress:'',at:1})}
  })
  assert.match(view(b),/#301 派发 · 无读取权限/)
  assert.ok(!view(b).includes('#302 派发'))
  b.synced=1
  b.selectBot('b')
  reverse=true
  await b.automatic('event')
  assert.ok(b.synced>1)
  assert.equal(b.visible.length,0)
  assert.equal(b.filterCounts.closed,7)
  assert.equal(b.filterCounts.done,6)
  assert.equal(b.filterCounts.canceled,1)
  assert.match(view(b),/会话进行中，暂无待办事项/)
  assert.match(view(b),/id="active-home"/)
  assert.ok(!/部分派发|#301|已过期|读取失败/.test(view(b)))
  b.setMetric('project:p')
  assert.ok(!/部分派发|#301|已过期|读取失败/.test(view(b)))
  b.selectBot('a')
  assert.match(view(b),/#301 派发 · 无读取权限/)
  assert.match(view(b),/id="item-a-301"/)
  assert.equal(b.rows.filter(i=>i.refs?.includes('ctx_active')).length,1)
  failing=false
  await b.automatic('event')
  assert.equal(b.linkIssues.length,0)
  assert.equal(b.work(b.rows.find(i=>i.number===301)!).length,1)
  assert.equal(b.work(b.rows.find(i=>i.number===302)!).length,0)
})
test('one failed item list does not mark unrelated projects and bots stale',async()=>{
  const b=await create({list:async({bot})=>bot==='a'?{ok:false,message:'局部失败'}:ok({items:[],next:'',counts:{}}),
    inventory:async()=>ok({projects:[{id:'p',name:'Project',spaces:[]}],homes:[],warnings:[],incomplete:false})})
  assert.ok(view(b).includes('局部失败'))
  b.selectBot('b')
  assert.ok(!/局部失败|读取失败|部分数据已过期/.test(view(b)))
  b.setMetric('project:p')
  assert.ok(!/局部失败|读取失败|部分数据已过期/.test(view(b)))
})
