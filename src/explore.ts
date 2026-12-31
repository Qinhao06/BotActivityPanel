import { type Board,type Entry,sessionState } from './board'
import {byDate,digestOf,messageMatch,readPage,pageArgs,cause,type TargetMessage} from './stream'
import type {ChatMessage,Result} from './protocol'
function unwrap<T>(value:Result<T>){
  if(!value.ok)throw {code:/超时/.test(value.message)?'timeout':/权限/.test(value.message)?'not_permitted':/已变化/.test(value.message)?'conflict':'worker'}
  return value.data
}
// Only an explicit query walks conversations. Keep snippets in the panel for
// the current query. Never feed the query to a shell or keep a transcript index.
export function explorer(b:Board,paint:()=>void){
  const x=b.explore
  // A longer literal cannot match an unchanged, fully scanned negative.
  // Keep just source keys for short-lived refinements; no message bodies.
  const absent=new Set<string>()
  let previous='',scope='',at=0
  let stamp='',job:AbortController|undefined,delay=0,traceKey='',traceJob:AbortController|undefined
  function sync(){
    if(!b.loaded || b.paused)return
    const query=b.keyword.trim(),numeric=/^#?\d+$/.test(query)
    const mode=x.library?'library':query&&!numeric?'find':''
    const rows=(x.library?b.rows:b.candidates).slice().sort(byDate)
    const key=mode?JSON.stringify([mode,b.bot,b.metric,b.filter,query,x.retry,b.scope.map(c=>c.id).sort(),
      x.library?rows.map(i=>[i.bot,i.number,i.revision,i.version]):null,b.scopedProjects.flatMap(p=>p.spaces.flatMap(w=>w.tasks.map(t=>[w.id,t.session,t.kind,b.filter==='open'?'':t.state]))) ]):''
    const revision=JSON.stringify(rows.map(i=>[i.bot,i.number,i.revision,i.version]))
    if(mode==='find'&&key===x.key&&stamp!==revision){
      x.outdated=true
      x.hits=x.hits.filter(({source:s})=>!('item' in s)||rows.some(r=>r.bot===s.item.bot&&r.number===s.item.number&&r.revision===s.item.revision))
    }
    stamp=revision
    if(key!==x.key){
      const next=JSON.stringify([b.bot,b.metric,b.filter,x.retry])
      if(mode!=='find' || next!==scope || !previous || !query.toLowerCase().includes(previous) || Date.now()-at>60000){
        absent.clear();at=Date.now()
      }
      previous=query.toLowerCase();scope=next
      x.outdated=false
      job?.abort()
      clearTimeout(delay)
      x.key=key
      x.hits=[]
      x.more=24
      x.scanned=x.total=x.partial=0
      x.limits.clear()
      x.extra.clear()
      x.busy=!!mode
      if(mode){
        const ctrl=job=new AbortController()
        delay=window.setTimeout(()=>void perform(rows,query,mode==='library',ctrl.signal),x.library?10:650)
      }
    }
    // Trace only when a detail or project is actually visible.
    const refs=[...new Set(b.bots.flatMap(o=>o.rows.flatMap(r=>r.direct||[])))].sort()
    const trace=(b.detail?.direct?.length || b.projectMode && b.filter==='open') && refs.length?JSON.stringify([refs,x.retry]):''
    if(trace!==traceKey){
      traceKey=trace
      traceJob?.abort()
      x.pending=!!trace
      x.unresolved=false
      x.traceReason=''
      if(trace){
        traceJob=new AbortController()
        void loadTraces(refs,traceJob.signal)
      }
    }
  }
  async function loadTraces(refs:string[],signal:AbortSignal){
    const seen=new Set<string>()
    while(refs.length && !signal.aborted && seen.size<400){
      const batch:string[]=[]
      while(batch.length<3 && refs.length){
        const id=refs.shift()!
        if(seen.has(id))continue
        seen.add(id)
        const prev=x.traces.get(id)
        if(prev?.parent)refs.push(prev.parent)
        if(!prev)batch.push(id)
      }
      if(!batch.length)continue
      try{
        const list=unwrap(await orca.plugin.request('traces',{refs:batch},{signal,timeoutMs:12000}))
        if(signal.aborted)return
        list.forEach((n,i)=>{
          if(!n||n.ref!==batch[i]){x.unresolved=true;x.traceReason='派发身份或时间待核实';return}
          x.traces.set(n.ref,n)
          if(n.parent)refs.push(n.parent)
        })
      }catch(err){if(!signal.aborted){x.unresolved=true;x.traceReason=cause(err)}}
    }
    if(!signal.aborted){x.pending=false;if(refs.length){x.unresolved=true;x.traceReason='关联层数超限'}paint()}
  }
  async function perform(rows:Entry[],q:string,library:boolean,signal:AbortSignal){
    const request={signal,timeoutMs:30000}
    const active=()=>!signal.aborted && !b.paused
    const update=()=>{if(active()&&!document.querySelector('.reader[open]'))paint()}
    const work:(()=>Promise<void>)[]=[]
    const chats:typeof work=[]
    let running=false
    const limit=(reason:string)=>{x.partial++;x.limits.add(reason)}
    function task(label:string,fn:()=>Promise<void>) {
      return async()=>{
        try{await fn()}catch(err){if(active())limit(label+' · '+cause(err))}
      }
    }
    const known=new Set<string>()
    const enqueue=(source:TargetMessage,label:string)=>{
      const id='thread'in source?'c:'+source.thread.chatId:'session'in source?'s:'+source.session.session:'w:'+source.ref
      if(known.has(id))return
      known.add(id)
      const revision='item'in source&&source.item.closed?JSON.stringify([id,b.digestKey(source.item)]):''
      if(revision&&absent.has(revision))return
      if(running)x.total++
      const queue=running?chats:work
      queue.push(task('item'in source?'执行对话':'thread'in source?'Bot 会话':'项目会话',async()=>{
        let matched=false
        let before=0,digest='',limited=false,reason=''
        for(let page=0;page<24 && active();page++){
          let messages:ChatMessage[],earlier:number
          if('item'in source){
            const {item,ref}=source
            const r=unwrap(await orca.plugin.request('executionHistory',{bot:item.bot,number:item.number,version:item.version,ref,scan:true,...pageArgs(before)},request))
            // Later questions can belong to another assignment. Never attribute them here.
            messages=r.messages
            earlier=r.earlier||0
            limited||=r.limited
            if(r.limited)reason=r.scope?.includes('归档')?'仅有归档片段':
              r.scope?.includes('派发未核实')?'部分派发未核实':'正式回复未核实'
          }else{
            const r=unwrap(await readPage('thread'in source?source.thread:source.session,signal,before,digest))
            messages=r.messages
            earlier=r.earlier
            limited||=r.limited
            digest=r.digest
          }
          if(!active())return
          if('item'in source&&!b.rows.some(r=>r.bot===source.item.bot&&r.number===source.item.number&&r.revision===source.item.revision))return
          for(let j=messages.length-1;j>=0;j--){
            const m=messages[j],text=messageMatch(m,q)
            if(!text)continue
            if(x.hits.length>=500){limit('最多显示 500 条消息');return}
            matched=true
            x.hits.push({source,label,text,position:earlier+j,at:m.at,role:m.role,size:m.text.length})
          }
          if(!earlier){
            if(limited)limit(reason || '部分会话仅含近期或可核实记录')
            else if(!matched&&revision)absent.add(revision)
            return
          }
          if(before && earlier>=before)throw Error()
          before=earlier
          update()
        }
        if(active())limit('单个来源最多 24 页')
      }))
    }
    if(!library){
      if(b.projectMode){
        for(const p of b.scopedProjects)for(const w of p.spaces)for(const t of w.tasks){
          if(b.filter!=='open' && sessionState(t.state)!==b.filter)continue
          if(t.session&&t.kind&&w.route)enqueue({session:{...w.route,session:t.session,kind:t.kind}},p.name+' · '+w.name+' · '+t.title)
          else limit('会话缺少可靠地址')
        }
      }else if(b.filter==='all'){
        for(const bot of b.scope)work.push(task('会话列表',async()=>{
          const list=unwrap(await orca.plugin.request('threads',{bot:bot.id},request))
          if(!active())return
          const ids=new Set(list.map(t=>t.chatId))
          if(rows.some(i=>i.bot===bot.id && i.chatId && !ids.has(i.chatId)))limit('部分所属聊天已不可见')
          for(const t of list)enqueue({thread:t},bot.name+' · '+(t.home?'主聊':t.title||'会话'))
        }))
      }
    }
    const needs=rows.filter(i=>i.revision&&!digestOf(b,i))
    for(let n=0;n<needs.length;n+=4){
      const batch=needs.slice(n,n+4)
      work.push(task('事项摘要',async()=>{
        const list=unwrap(await orca.plugin.request('summaries',{items:batch.map(i=>({bot:i.bot,number:i.number,revision:i.revision!}))},request))
        if(!active())return
        batch.forEach((i,k)=>{
          const d=list[k]
          if(!d){limit('部分事项已变化或暂不可读');return}
          const key=b.digestKey(i)
          x.extra.set(key,d)
          b.digests.set(key,d)
          while(b.digests.size>100)b.digests.delete(b.digests.keys().next().value!)
        })
      }))
    }
    const batchStart=work.length
    if(!library){
      for(const i of rows) for(const w of i.searchWorkers||[]){
        enqueue({item:i,ref:w.ref,index:w.index},b.name(i.bot)+' · #'+i.number+' · 执行 '+(w.index+1))
      }
    }
    // Reserve one lane for summaries and filenames even if both the contact
    // list and conversation history are slow. Idle lanes steal from the other.
    const early=!library&&!b.projectMode&&b.filter==='all'?b.scope.length:0
    const batches=work.splice(early,batchStart-early)
    const workers=work.splice(early)
    x.total=work.length+workers.length+batches.length
    running=true
    async function drain(itemsFirst:boolean){
      while(active()){
        const next=(itemsFirst?batches.shift():undefined)??chats.shift()??work.shift()??workers.shift()??batches.shift()
        if(!next)return
        await next()
        if(!active())return
        x.scanned++
        update()
      }
    }
    await Promise.all([drain(true),drain(false)])
    if(active()){x.total=x.scanned;x.busy=false;update()}

  }
  return {sync,stop(){absent.clear();previous='';job?.abort();traceJob?.abort();traceKey=x.key='';clearTimeout(delay);x.busy=x.pending=false;x.hits=[];x.extra.clear()}}
}
