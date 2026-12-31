import type {Row,ReadCli} from './cli'
import {addWorkers,emptyLines,memo,order} from './lineage'

// Only for isolated tests and the loopback fixture. No live identifiers.
export function sample(){
  const base=+new Date(2024,3,15,9,30),records:Record<string,Row>={},tasks:Row[]=[]
  const time=(n:number)=>base+n*60000
  const calls:Record<string,number>={}
  const make=(key:string,creator:string,depth:number,start:number,end:number,title:string,session=key)=>{
    const id='ctx_'+key,taskId='task_'+key,runId='run_demo'
    const dispatch={id,taskId,runId,creatorDispatchId:'ctx_'+creator,depth,processIncarnation:'structured:'+session,
      hostScope:{kind:'local'},dispatchedAt:new Date(time(start)).toISOString(),completedAt:end?new Date(time(end)).toISOString():null}
    const projection={dispatchId:id,taskId,runId,host:{kind:'local'},workspace:{id:'demo'},provider:{id:'codex'},
      parent:creator?{taskId:'task_'+creator}:null,outcome:end?'succeeded':'',liveness:{verdict:end?'ended':'live'},stage:{activity:'working'}}
    records[id]={dispatch,projection}
    tasks.push({id:taskId,dispatchId:id,title})
  }
  make('lead','',1,1,0,'核对发布清单')
  make('parallel','',1,1,0,'检查交付材料')
  make('other','',1,1,0,'无关任务')
  make('a','lead',2,2,6,'核对不同主题')
  make('b','lead',2,2,0,'核对键盘与阅读位置')
  make('c','a',3,3,5,'验证窄栏布局')
  const read:ReadCli=async(_,cmd,...args)=>{
    calls[cmd]=(calls[cmd]||0)+1
    if(cmd==='worker-show')return records[args[1]]
    if(cmd==='task-list')return {runId:'run_demo',tasks}
    if(cmd==='worker-list'){
      const rows=Object.values(records).reverse().map(x=>({...x.projection,projection:x.projection}))
      return {scope:{run:'run_demo'},workers:args.includes('--cursor')?rows.slice(1):rows.slice(0,2),
        page:{hasMore:!args.includes('--cursor'),nextCursor:'next'}}
    }
    if(cmd==='worker-read')return {projection:records[args[1]].projection,source:'transcript',dispatchId:args[1],sourceIdentity:'ok',transcript:{messages:[{source:'transcript',id:'public',timestamp:Date.parse(records[args[1]].dispatch.dispatchedAt),role:'assistant',blocks:[{type:'text',text:'已确认收到任务。'}]}]}}
    throw Error('offline')
  }
  const run=memo(read),signal=new AbortController().signal
  const link=(key:string)=>({ref:'ctx_'+key,agent:'demo',startedAt:time(1),session:key,space:'demo'})
  const snapshot=async(summary=false,reverse=false)=>{
    const out=emptyLines()
    out.points.push({at:base,kind:'创建事项',text:'隔离示例 · 并行验收'})
    const claims=new Set(['ctx_lead','ctx_parallel','ctx_other'])
    await addWorkers(out,run,link('lead'),reverse?1:0,claims,signal,summary)
    await addWorkers(out,run,link('parallel'),reverse?0:1,claims,signal,summary)
    order(out.points)
    return out
  }
  return {calls,make,records,run,read,link,signal,snapshot}
}
