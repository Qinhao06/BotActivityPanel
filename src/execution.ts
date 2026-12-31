import { dispatchSpace } from './inventory'
import { publicEvents, localRoot } from "./local"
import { isAbsolute, resolve } from 'node:path'
import { Issue, requireValue, type ReadCli, type Row } from './cli'
import { attachImages, chunk, previewImage, plain, publicMessage } from './history'
import type { ChatMessage, ExecutionHistory } from './protocol'

const missing='未能核实此执行者的公开对话。可查看该执行者的报告或事项活动。'
type RecordMessage = ChatMessage & {at:number}
const launch='You are working inside Orca, a multi-agent IDE.'
function textOnly(blocks:unknown,kind:string) {
  if (!Array.isArray(blocks)) return ''
  return blocks.filter(b=>b?.type===kind && typeof b.text==='string' && !b.presentation && !b.hidden && !b.internal && !b.private)
    .map(b=>b.text).join('\n')
}
function visible(user:boolean,text:string) {
  return publicMessage({kind:'message',role:user?'user':'assistant',text}) &&
    !/^(?:<[^>]*(?:context|instruction|system|notification|reminder|summary)|\[.*(?:mail|orchestration)\]|This session is being continued|A previous model|You are a dispatched worker)/i.test(text.trim())
}

export function dispatchTime(s:string){
  return Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s)?s.replace(' ','T')+'Z':s)
}
export function historicalSegments(chain:Row[],periods:Row[],others:Set<string>,open=false) {
  const ended=(v:string)=>['done','canceled'].includes(v)
  const events=periods.slice().sort((a,b)=>a.at-b.at)
  const segments:{start:number;end:number;task:string;ref:string}[]=[]
  for(const d of chain) {
    const start=dispatchTime(d.dispatchedAt||d.createdAt),end=d.completedAt?dispatchTime(d.completedAt):0
    const previous=segments.at(-1)
    if(others.has(d.id) || !/^task_[a-z0-9_-]+$/i.test(d.taskId) || !(start>0 && (end>=start || open && !d.completedAt && d===chain.at(-1)))) break
    if(previous) {
      if(d.followUpOf!==previous.ref || previous.end>start) break
      // CLI dispatch starts have one-second precision. Require an open
      // in-progress interval, either closed or still open on this item.
      const before=events.filter(e=>e.at<=start+999).at(-1)
      const close=events.find(e=>e.at>start && ended(e.to))
      if(before?.to!=='in_progress' || (close ? !end || close.at<end : !open)) break
    }
    segments.push({start,end,task:d.taskId,ref:d.id})
  }
  return segments
}

// Only the launch turn may supply its formal reply after worker_done.
// Never infer ownership by proximity or accept a late progress message.
export function executionCollector(link:Row,task:string,images=new Map<string,string>()) {
  const records:RecordMessage[]=[]
  const segments:Row[]=link.segments?.length?link.segments:[{task,ref:link.ref,start:link.startedAt,end:link.settledAt}]
  let index=-1,launchTurn='',later=false
  const seen=new Set<number>(),finals=new Set<number>()
  function accept(m:Row,at:number,turn:string) {
    if(at<link.startedAt-1000) return true
    const user=m.type==='UserMessage'
    const text=textOnly(m.content,user?'text':'Text')
    if(user && text.trimStart().startsWith(launch)) {
      const next=segments[index+1]
      if(!next) return false
      const preamble=text.split('=== TASK ===')[0]
      const pair='--task-id '+next.task+' --dispatch-id '+next.ref
      const exact=preamble.includes('Your task ID is: '+next.task+'\n') &&
        preamble.split('\n').some(line=>line.includes(pair+' ') || line.endsWith(pair)) &&
        next.start-1000<=at && at<=next.start+300000 && (!next.end || at<=next.end)
      if(!exact) return false
      index++
      launchTurn=turn
      return true
    }
    if(index<0) return true
    const segment=segments[index]
    const after=!!segment.end && at>segment.end
    const same=!!launchTurn && turn===launchTurn
    const final=!user && m.phase==='final_answer'
    const confirmed=final && same && !finals.has(index) && !later
    if(after && user && m.client_id && !m.from?.orchestration && m.from?.kind!=='agent' && visible(true,text))
      launchTurn='' // A real follow-up can share the old turn, even after completion.
    if(after && !confirmed && link.hardEnd) return true
    if(!after && link.hardEnd && launchTurn && !same) return true
    if(after && !confirmed && !later && !user) return true
    if(m.from?.kind==='agent' || m.from?.orchestration || !visible(user,text) || (user && !m.client_id)) return true
    if(after && !confirmed) later=true
    if(!later && finals.has(index)) return true
    const message:RecordMessage={at,role:user?'user':final?'final':'progress',text:plain(text)}
    if(segments.length>1 && !later)message.segment=index
    if(confirmed) {
      message.verifiedFinal=true
      finals.add(index)
    }
    if(index>0 && !seen.has(index)) message.reopened=true
    seen.add(index)
    if(user) attachImages(message,m.content,segment.ref,images)
    records.push(message)
    return true
  }
  function finish(){
    requireValue(seen.size && records.length,missing)
    const absent=segments.some((s,i)=>s.end && !finals.has(i) && !(later && i===index))
    const gap=seen.size<segments.length || link.incomplete
    return {records,limited:!!(absent || gap),scope:[
      link.incomplete?'已读 '+seen.size+' 段':segments.length>1?'已读 '+seen.size+'/'+segments.length+' 段':'',
      finals.size?finals.size+' 条正式回复':'',
      gap?'部分派发未核实':absent?'正式回复未核实':later?'追问单列，不计入派发':''
    ].filter(Boolean).join(' · ')}
  }
  return {accept,finish,activity:(m:Row,at:number,turn:string)=>{
    const seg=segments[index]
    if(seg && turn && turn===launchTurn && !later && !finals.has(index) && at>=seg.start && (!seg.end || at<=seg.end))link.observe?.(m,at,turn,index)
  }}
}

export async function indexedMessages(hit:Row,cwd:string,link:Row,task:string,signal:AbortSignal,base=localRoot,images=new Map<string,string>()) {
  const collector=executionCollector(link,task,images)
  await publicEvents(hit,cwd,signal,collector.accept,base,link.session?256*1024*1024:undefined,link.observe?collector.activity:undefined)
  return collector.finish()
}

async function fallback(run:ReadCli,link:Row,signal:AbortSignal,images?:Map<string,string>) {
  requireValue(link.agent==='codex' && (!link.host || link.host==='local'),missing)
  const info=await run('orchestration','worker-show','--dispatch',link.ref)
  const workspace=info.workspace
  requireValue(info.dispatchId===link.ref && (!info.host || info.host==='local') &&
    typeof workspace==='string' && workspace.includes('::') && /^task_[a-z0-9_-]+$/i.test(info.taskId),missing)
  const cwd=workspace.slice(workspace.indexOf('::')+2)
  requireValue(isAbsolute(cwd) && resolve(cwd)===cwd && cwd!=='/',missing)
  const index=await run('search','--index-status')
  requireValue(index.enabled===true,'归档不可用，本机历史索引未开启。可查看执行报告或事项活动。')
  const binding=link.session?{session:link.session,space:link.space}:
    await dispatchSpace(run,link.ref)
  requireValue(binding.space===workspace,missing)
  for (const query of new Set([link.origin,link.ref,link.title])) {
    if (typeof query!=='string' || !query.trim() || query.startsWith('-') || query.length>300) continue
    const r=await run('search','--query',query,'--scope','conversation','--path',cwd,'--agent','codex','--limit','8')
    requireValue(Array.isArray(r.hits) && !r.page?.hasMore && !r.truncated?.candidates && !r.truncated?.query,missing)
    const hits=r.hits.filter((h:Row)=>(!h.structuredSession && !link.session || binding?.session && h.structuredSession?.sessionId===binding.session && h.structuredSession?.workspaceId===binding.space) && h?.cwd===cwd && h.agent==='codex' && h.source?.presence==='present')
    if (!hits.length) continue
    requireValue(hits.length===1,missing)
    return indexedMessages(hits[0],cwd,link,info.taskId,signal,localRoot,images)
  }
  throw new Issue(missing)
}

export async function executionImage(run:ReadCli,link:Row,key:string,signal:AbortSignal) {
  const images=new Map<string,string>()
  await fallback(run,link,signal,images)
  return previewImage(images.get(key),signal)
}

async function archive(run:ReadCli,ref:string) {
  let cursor='', identity='', limited=false,omitted=false
  const records:RecordMessage[]=[]
  const seen=new Set<string>()
  for (let page=0;page<20;page++) {
    const r=await run('orchestration','worker-read','--dispatch',ref,'--source','transcript',
      '--limit','100',...(cursor?['--cursor',cursor]:[]))
    requireValue(r.source==='transcript' && r.dispatchId===ref && r.sourceIdentity &&
      (!identity || identity===r.sourceIdentity) && r.projection?.dispatchId===ref &&
      r.projection?.host?.kind==='local' && Array.isArray(r.transcript?.messages),missing)
    identity=r.sourceIdentity
    for (const m of r.transcript.messages) {
      if (m?.source!=='transcript' || !m.id || seen.has(m.id) || !Number.isSafeInteger(m.timestamp) ||
          !['user','assistant'].includes(m.role) || m.hidden || m.internal || m.private || m.presentation || m.from?.kind==='agent' || m.from?.orchestration || (m.channel && !['commentary','final'].includes(m.channel)) || (m.phase && !['commentary','final','final_answer'].includes(m.phase))) continue
      seen.add(m.id)
      const text=textOnly(m.blocks,'text')
      if (visible(m.role==='user',text)) records.push({at:m.timestamp,role:m.role==='user'?'user':'reply',text:plain(text)})
    }
    omitted ||= !!(cursor && !r.transcript.messages.length) ||
      !!r.warnings?.some((w:unknown)=>typeof w==='string' && /omitted|truncated/i.test(w))
    limited=!!r.transcript.limited
    if (!limited || !r.cursor || r.cursor===cursor || typeof r.cursor!=='string' || r.cursor.startsWith('-')) break
    cursor=r.cursor
  }
  return {records,limited:limited || omitted}
}

export async function executionHistory(run:ReadCli,link:Row,signal:AbortSignal,before?:number):Promise<ExecutionHistory> {
  const started=link.startedAt,settled=link.settledAt||0
  requireValue(Number.isSafeInteger(started) && started>0 && (!settled || Number.isSafeInteger(settled) && settled>=started),missing)
  let source:ExecutionHistory['source']='archive',scope=''
  let data:{records:RecordMessage[];limited:boolean}|undefined
  const anchored=link.hardEnd && link.agent==='codex' && link.session
  if(!anchored){
    try { data=await archive(run,link.ref) }
    catch(e) { if(!(e instanceof Issue && e.code==='archive_unavailable')) throw e }
  }
  if(!data || link.agent==='codex' && (data.limited || settled || !data.records.length)){
    try {
      const full=await fallback(run,link,signal)
      data=full
      source='index'
      scope=full.scope
    } catch(e) {
      if(signal.aborted || link.historical || link.redirect) throw e
      if(!data) {
        if(!anchored) throw e
        data=await archive(run,link.ref)
      }
      data.limited=true
      scope='仅含可核实的归档片段'
    }
  }
  let {records,limited}=data
  const messages:ChatMessage[]=[],later:ChatMessage[]=[]
  for (const m of records.sort((a,b)=>a.at-b.at)) {
    if (m.at<started-1000 || m.at>Date.now()+60000) continue
    const after=settled && m.at>settled && !m.verifiedFinal
    if (after && link.hardEnd) continue
    if (after && !later.length && m.role!=='user') continue
    if (after) later.push(m)
    else messages.push(m)
  }
  requireValue(messages.length || later.length,missing)
  const report=link.report?.body || link.report?.subject
  if (typeof report==='string' && report.length>30000) limited=true
  const page=chunk([...messages,...later],before)
  limited ||= !!link.incomplete || link.segments?.length>1 && records.filter(r=>r.reopened).length+1<link.segments.length
  const inTask=(m:ChatMessage)=>!settled || m.at!<=settled || !!m.verifiedFinal
  return {source,scope:scope || (limited?'仅含可核实的执行记录':''),messages:page.messages.filter(inTask),later:page.messages.filter(m=>!inTask(m)),
    earlier:page.earlier,started,settled,limited,report:typeof report==='string'?plain(report.slice(0,30000)):''}
}
