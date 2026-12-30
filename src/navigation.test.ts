import { assert, test } from 'orca/testing'
import { inventory } from './inventory'
import { running } from './board'
import { projectHistory, openWorkspace, focusTerminal } from './navigation'
import type { SessionTarget } from './protocol'

test('same names, multiple workspaces, done, unknown, remote and exact session routing',async()=>{
  const base={hostId:'local',repoId:'r',displayName:'same',workspaceKind:'git'}
  const place={worktreeId:'r::/a',hostId:'local',orcaSessionId:'abc',kind:'chat',title:'same',state:'done'}
  const ps=['a','b'].map((n,i)=>({...base,worktreeId:'r::/'+n,identity:{executionHostId:'local',key:n},
    address:{environment:'local',worktree:'identity:'+n},agents:[{...place,worktreeId:'r::/'+n,state:i?'working':'done'},
      {...place,worktreeId:'r::/'+n,orcaSessionId:'xyz',state:undefined}]}))
  const data=await inventory(async g=>g==='repo'?{repos:[{id:'r'}]}:g==='worktree'?{worktrees:[...ps,{...ps[0],hostId:'remote'}]}:{agents:[place,{...place,worktreeId:'r::/b',state:'working'}]})
  const p=data.projects[0],w=p.spaces[0]
  assert.equal(p.spaces.length,2)
  assert.equal(running(p),1)
  assert.deepEqual(w.tasks.map(t=>t.state),['done','unknown'])
  const q:SessionTarget={...w.route!,session:'abc',kind:'chat'}
  const signal=new AbortController().signal
  let fail='',opened=0
  const run=async(g:string,a:string,...args:string[])=>{
    if(g==='worktree'){
      assert.deepEqual(args,['--worktree','identity:a'])
      if (a==='activate') {opened++;return {activated:true}}
      return {worktree:{...ps[0],id:fail==='workspace'?'r::/b':q.space}}
    }
    assert.equal(args[0],'orca_session_id:abc')
    if (a==='show') return {...place,places:[{...place,hostId:fail==='host'?'other':'local'}]}
    assert.equal(a,'read')
    return {...place,source:'chat',orcaSessionId:fail==='read'?'other':'abc',entries:[
      {kind:'message',role:'user',text:'hello'},{kind:'tool',text:'private'},{kind:'message',role:'assistant',text:'private',channel:'analysis'}]}
  }
  assert.equal((await projectHistory(run,p.spaces,q,signal)).messages.length,1)
  await assert.rejects(focusTerminal(run,p.spaces,q))
  await openWorkspace(run,p.spaces,q)
  await assert.rejects(openWorkspace(run,p.spaces,{...q,selector:'name:same'}))
  for(fail of ['read','workspace','host']) await assert.rejects(projectHistory(run,p.spaces,q,signal))
  assert.equal(opened,1)
})

test('native terminal focus requires one exact place, pane and live handle',async()=>{
  const q:SessionTarget={session:'abc',kind:'terminal',space:'r::/w',selector:'id:r::/w',host:'local'}
  const spaces=[{id:q.space,route:q,name:'w',bot:'',branch:'',uncertain:false,tasks:[{...q,title:'same',agent:'codex',state:'working'}]}]
  let count=1, focused=0
  const run=async(g:string,a:string,...args:string[])=>{
    if (g==='worktree') return {worktree:{id:q.space,hostId:'local',address:{environment:'local',worktree:q.selector}}}
    if (g==='agent') return {orcaSessionId:q.session,kind:q.kind,places:[{
      orcaSessionId:q.session,kind:q.kind,paneKey:'x:y',hostId:'local',worktreeId:q.space}]}
    if (a==='list') return {terminals:Array.from({length:count},()=>({tabId:'x',leafId:'y',worktreeId:q.space,handle:'term_abc'}))}
    assert.deepEqual([g,a,...args],['terminal','switch','--terminal','term_abc'])
    focused++
    return {navigated:true}
  }
  assert.ok(await focusTerminal(run,spaces,q))
  for(count of [0,2]) await assert.rejects(focusTerminal(run,spaces,q))
  assert.equal(focused,1)
})
