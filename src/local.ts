import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, relative, resolve, isAbsolute } from "node:path"
import { requireValue, type Row } from "./cli"
const missing='未能核实此执行者的公开对话。可查看该执行者的报告或事项活动。'
export const localRoot=join(homedir(),'.codex','sessions')
// Only the public completion events. Raw response_item records also contain non-public
// summaries marked final_answer, and replacement_history duplicates other turns.
export async function publicEvents(hit:Row,cwd:string,signal:AbortSignal,accept:(m:Row,at:number)=>boolean,base=localRoot,maxBytes=64*1024*1024) {
  const path=hit.source?.filePath
  const sid=hit.sessionId
  requireValue(hit.agent==='codex' && hit.cwd===cwd && hit.source?.presence==='present' &&
    typeof sid==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(sid) &&
    typeof path==='string' && isAbsolute(path) && resolve(path)===path &&
    /^\d{4}\/\d{2}\/\d{2}\/rollout-[0-9T:-]+[a-f0-9-]+\.jsonl$/i.test(relative(base,path)) &&
    path.endsWith('-'+sid+'.jsonl') && await realpath(path)===path,missing)
  const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  let header=false
  try {
    const stat=await file.stat()
    requireValue(stat.isFile() && stat.nlink===1 && stat.size<=maxBytes &&
      (!process.getuid || stat.uid===process.getuid()),missing)
    let consumed=0
    for await(const line of file.readLines({encoding:'utf8',signal,autoClose:false})) {
      consumed+=Buffer.byteLength(line)+1
      requireValue(consumed<=maxBytes,missing)
      if (header && !line.includes('"item_completed"')) continue
      const row=JSON.parse(line)
      const p=row.payload
      const at=Date.parse(row.timestamp)
      if (!header) {
        requireValue(row.type==='session_meta' && p.id===sid && (!p.session_id || p.session_id===sid) &&
          p.cwd===cwd && p.originator==='orca_desktop' && p.source==='vscode' &&
          Number.isFinite(at) && at<Date.now()+60000,missing)
        header=true
        continue
      }
      if (row.type!=='event_msg' || p?.type!=='item_completed') continue
      const m=p.item
      const user=m?.type==='UserMessage'
      if (!user && !(m?.type==='AgentMessage' && ['commentary','final_answer'].includes(m.phase))) continue
      if (!Number.isFinite(at) || at>Date.now()+60000 || m.internal || m.hidden || m.private || m.presentation || p.internal || p.hidden || p.private || (m.channel && !['commentary','final'].includes(m.channel))) continue
      if (!accept(m,at)) break
    }
  } finally { await file.close() }
}
