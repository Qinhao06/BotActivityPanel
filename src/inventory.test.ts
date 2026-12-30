import { assert, test } from 'orca/testing'
import { inventory, dispatchSpace, resolveChats } from './inventory'
import { running } from './board'
import { Issue } from './cli'

const repos = [{id:'a',displayName:'same'}, {id:'b',displayName:'same'}, {id:'c',displayName:'idle'}]
const executor = {orcaSessionId:'s',paneKey:'p',state:'working',taskTitle:'implementation'}
const spaces = [
  {repoId:'a',worktreeId:'a::1',agents:[executor,executor]},
  {repoId:'b',worktreeId:'b::1',agents:[{...executor,orcaSessionId:'t',paneKey:'t'}]},
  {repoId:'b',worktreeId:'b::2',agents:[{state:'waiting',paneKey:'w'}]},
  {repoId:'c',worktreeId:'c::1',agents:[{state:'done',paneKey:'x'}],isActive:true,lastActivityAt:Date.now(),workspaceStatus:'in-progress'},
  {repoId:'bots',worktreeId:'h',botHome:true,agents:[{state:'working',orcaSessionId:'home'}]}
]
test('ps retries truncated pages, merges session and pane identities, excludes homes and recent idle workspaces',async()=>{
  let limit=''
  const data = await inventory(async(group,action,flag,n)=>{
    if (group==='repo') return {repos}
    if (group==='agent') return {agents:[{...executor,worktreeId:'a::1'},{...executor,worktreeId:'a::1'}]}
    if (!flag) return {truncated:true,totalCount:5,worktrees:spaces.slice(0,1)}
    limit=n
    return {worktrees:spaces}
  })
  assert.equal(limit,'5')
  assert.equal(data.incomplete,false)
  assert.deepEqual(data.projects.map(running),[1,1,0])
  assert.equal(data.homes.length,1)
  assert.equal(data.projects[1].spaces[1].tasks[0].state,'waiting')
  assert.equal(data.projects[1].spaces[1].bot,'')
})
test('truncation and permission failures preserve usable projects',async()=>{
  const data = await inventory(async group=>{
    if (group==='repo') return {repos}
    if (group==='agent') throw new Issue('无权限')
    return {truncated:true,totalCount:5,worktrees:spaces.slice(0,1)}
  })
  assert.equal(data.incomplete,true)
  assert.deepEqual(data.projects.map(running),[1,0,0])
  assert.ok(data.warnings.some(s=>s.includes('无权限')))
  assert.ok(data.warnings.some(s=>s.includes('截断')))
})
test('working agents without ps match only exact project IDs, ignoring similar names',async()=>{
  const data = await inventory(async group=>{
    if (group==='repo') return {repos}
    if (group==='agent') return {agents:[{...executor,worktreeId:'b::test',repo:'same'}]}
    return {worktrees:[]}
  })
  assert.deepEqual(data.projects.map(running),[0,1,0])
  assert.ok(data.incomplete)
})
test('dispatch association verifies id, host and argument before accepting workspace',async()=>{
  let calls = 0
  const read = async()=>{ calls++;return {dispatchId:'ctx_x',workspace:'w'} }
  await assert.rejects(dispatchSpace(read,'--help'))
  assert.equal(calls,0)
  await assert.rejects(dispatchSpace(read,'ctx_y'))
  await assert.rejects(dispatchSpace(async()=>({...await read(),host:'other'}),'ctx_x'))
  assert.equal((await dispatchSpace(read,'ctx_x')).space,'w')
})

test('home metadata ignores terminals, prompt excerpts and nonlocal workspaces',async()=>{
  const h={worktreeId:'h',repoId:'bots',botHome:true,bot:'same',hostId:'local',path:'/test',
    agents:[{orcaSessionId:'a',state:'done',prompt:'secret',lastAssistantMessage:'secret'}]}
  const paths:string[]=[]
  const data=await inventory(async group=>group==='repo'?{repos:[]}:group==='worktree'?
    {worktrees:[h,{...h,hostId:'remote',worktreeId:'r'}]}:
    {agents:[{orcaSessionId:'a',kind:'chat',state:'done',worktreeId:'h',title:'secret'},
      {orcaSessionId:'b',kind:'terminal',state:'working',worktreeId:'h'}]},
    (_,p)=>paths.push(p))
  assert.deepEqual(data.homes,[{bot:'same',states:['done']}])
  assert.deepEqual(paths,['/test'])
  assert.ok(!JSON.stringify(data).includes('secret'))
})

test('real ps shape, session prefix, interrupted and concurrent observations are scoped to one ID',async()=>{
  const id='abc-12',paneKey='structured-agent-session-'+id+':pane'
  const home={botHome:true,bot:'A',worktreeId:'folder:x',agents:[{state:'done',orcaSessionId:id,paneKey}]}
  const place={worktreeId:home.worktreeId,kind:'chat',state:'done',orcaSessionId:'orca_session_id:'+id,paneKey}
  for (const state of ['done','working','unknown','missing','changed']) {
    let reads=0
    const data=await inventory(async(group,action,sid)=>{
      if (group==='repo') throw new Issue('项目读取失败')
      if (group==='worktree') return {worktrees:[home]}
      if (action==='list') return {agents:state==='missing'?[]:[{...place,state}]}
      assert.equal(sid,'orca_session_id:'+id)
      reads++
      return {orcaSessionId:id,places:state==='changed'?[]:[{...place,state:state==='missing'?'done':state}]}
    })
    assert.equal(reads,state==='done'?0:1)
    assert.deepEqual(data.homes[0].states,[state==='changed'?'unknown':state==='missing'?'done':state])
    assert.ok(data.warnings.some(w=>w.includes('项目读取失败')))
    if (state==='done') assert.ok(data.homes[0].verified)
  }
})
test('closed, sleeping and reopened chats require exact current local IDs',async()=>{
  const bot={name:'A',id:'a',paused:false}
  const chats=[{closed:true,id:'old'},{closed:false,id:'chat:orca_session_id:new'}]
  for (const state of ['done','working','missing','unknown']) {
    const result=await resolveChats(async(g,a,id)=>{
      if (g==='bot') return {bot:'A',chats}
      assert.equal(id,'orca_session_id:new')
      return {orcaSessionId:'new',places:state==='missing'?[]:[{orcaSessionId:'new',kind:'chat',state}]}
    },bot)
    assert.deepEqual(result.states,[state==='missing'?'unknown':state])
  }
  await assert.rejects(resolveChats(async g=>g==='bot'?{bot:'A',chats}:{orcaSessionId:'old',places:[]},bot))
})
