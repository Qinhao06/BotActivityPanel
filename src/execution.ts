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

export async function indexedMessages(hit:Row,cwd:string,link:Row,task:string,signal:AbortSignal,base=localRoot,images=new Map<string,string>()) {
  const result:RecordMessage[]=[]
  let matched=false
  await publicEvents(hit,cwd,signal,(m,at)=>{
      if (at<link.startedAt-1000) return true
      const user=m.type==='UserMessage'
      const text=textOnly(m.content,user?'text':'Text')
      if (user && text.startsWith(launch)) {
        // A later dispatch in the same chat is a hard boundary.
        if (matched) return false
        const preamble=text.split('=== TASK ===')[0]
        const pair='--task-id '+task+' --dispatch-id '+link.ref
        requireValue(preamble.includes('Your task ID is: '+task+'\n') &&
          preamble.split('\n').some(line=>line.includes(pair+' ') || line.endsWith(pair)) &&
          at<=link.startedAt+300000 && (!link.settledAt || at<=link.settledAt),missing)
        matched=true
        return true
      }
      if (!matched || !visible(user,text) || (user && !m.client_id)) return true
      const message:RecordMessage={at,role:user?'user':m.phase==='commentary'?'progress':'final',text:plain(text)}
      if (user) attachImages(message,m.content,link.ref,images)
      result.push(message)
      return true
  },base)
  requireValue(matched && result.length,missing)
  return result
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
  for (const query of [link.ref,link.title]) {
    if (typeof query!=='string' || !query.trim() || query.startsWith('-') || query.length>300) continue
    const r=await run('search','--query',query,'--scope','conversation','--path',cwd,'--agent','codex','--limit','8')
    requireValue(Array.isArray(r.hits) && !r.page?.hasMore && !r.truncated?.candidates && !r.truncated?.query,missing)
    const hits=r.hits.filter((h:Row)=>h?.cwd===cwd && h.agent==='codex' && h.source?.presence==='present')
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
  let cursor='', identity='', limited=false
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
    limited=!!r.transcript.limited
    if (!limited || !r.cursor || r.cursor===cursor || typeof r.cursor!=='string' || r.cursor.startsWith('-')) break
    cursor=r.cursor
  }
  return {records,limited}
}

export async function executionHistory(run:ReadCli,link:Row,signal:AbortSignal,before?:number):Promise<ExecutionHistory> {
  const started=link.startedAt,settled=link.settledAt||0
  requireValue(Number.isSafeInteger(started) && started>0 && (!settled || Number.isSafeInteger(settled) && settled>=started),missing)
  let source:ExecutionHistory['source']='archive',records:RecordMessage[],limited=false
  try {
    const data=await archive(run,link.ref)
    records=data.records
    limited=data.limited
  } catch(e) {
    if (!(e instanceof Issue && e.code==='archive_unavailable')) throw e
    records=await fallback(run,link,signal)
    source='index'
  }
  const messages:ChatMessage[]=[],later:ChatMessage[]=[]
  for (const m of records.sort((a,b)=>a.at-b.at)) {
    if (m.at<started-1000 || m.at>Date.now()+60000) continue
    const after=settled && m.at>settled
    if (after && !later.length && m.role!=='user') continue
    if (after) later.push(m)
    else messages.push(m)
  }
  requireValue(messages.length || later.length,missing)
  const report=link.report?.body || link.report?.subject
  if (typeof report==='string' && report.length>30000) limited=true
  const page=chunk([...messages,...later],before)
  return {source,messages:page.messages.filter(m=>!settled || m.at!<=settled),later:page.messages.filter(m=>settled && m.at!>settled),
    earlier:page.earlier,started,settled,limited,report:typeof report==='string'?plain(report.slice(0,30000)):''}
}
