import type { OrcaWorkerApi } from 'orca/worker'
import { projectHistory, openWorkspace, focusTerminal } from './navigation'
import { openItemFile } from './history'
import type { Bot, Workspace } from './protocol'
import { inventory, dispatchSpace, resolveChats, pulse } from './inventory'
import { readAvatar } from './avatar'
import { createAdapter } from './adapter'
import { client, safe } from './cli'
import { readHistory, openPdf, openImage } from './history'
import { executionHistory, executionImage } from './execution'

export default function activate(orca: OrcaWorkerApi) {
  // Share only the verified directory of this read burst. Item pages still check botId.
  // Details, conversation ownership and mutations always revalidate independently.
  let roster: Bot[] | undefined, expires = 0, directoryRead = 0
  const adapter = (signal: AbortSignal, list=false) => createAdapter((...args) =>
    client(signal)('bot', ...args),list && Date.now()<expires ? roster : undefined)
  let homes = new Map<string,string>()
  let spaces:Workspace[]=[]
  let generation = 0
  orca.panels.handle('inventory', (_, { signal }) => safe(async () => {
    const current = ++generation
    const next = new Map<string,string>()
    const data = await inventory(client(signal),(name,path) => next.set(name,next.has(name) ? '' : path))
    if (!signal.aborted && current===generation) {
      homes = next
      spaces=data.projects.flatMap(p=>p.spaces)
    }
    return data
  }))
  orca.panels.handle('openWorkspace',(q,{signal})=>safe(()=>openWorkspace(client(signal),spaces,q)))
  orca.panels.handle('focusTerminal',(q,{signal})=>safe(()=>focusTerminal(client(signal),spaces,q)))
  orca.panels.handle('projectHistory',(q,{signal})=>safe(()=>projectHistory(client(signal),spaces,q,signal)))
  orca.panels.handle('itemFile',(q,{signal})=>safe(async()=>{
    const source=await adapter(signal).show(q)
    return openItemFile(source,q.version,q.key,signal)
  }))
  orca.panels.handle('pulse',(_,{signal})=>safe(()=>pulse(client(signal))))
  orca.panels.handle('dispatch', (q, { signal }) => safe(() => dispatchSpace(client(signal), q.ref,q.origin)))
  orca.panels.handle('resolveChats', (q,{signal})=>safe(async()=>{
    const bot=await adapter(signal,true).lookup(q.bot)
    return resolveChats(client(signal),bot)
  }))
  orca.panels.handle('avatar', q => safe(() => readAvatar(homes.get(q.name))))
  orca.panels.handle('directory', (_, { signal }) => safe(async () => {
    const id=++directoryRead
    expires=0
    const value = await orca.settings.get('bot')
    const result = await adapter(signal).directory(typeof value === 'string' ? value.trim() : '')
    if (!signal.aborted && directoryRead===id && !result.incomplete) {
      roster=result.bots
      expires=Date.now()+2200
    }
    return result
  }))
  orca.panels.handle('list', (q, { signal }) => safe(() => adapter(signal,true).list(q.bot, q.filter, q.cursor)))
  orca.panels.handle('detail', (q, { signal }) => safe(() => adapter(signal).read(q)))
  orca.panels.handle('history', (q, {signal}) => safe(async()=>{
    const source = await adapter(signal).conversation(q)
    return readHistory(client(signal),source,q.chatId,signal,q.before,q.digest)
  }))
  orca.panels.handle('activity',(q,{signal})=>safe(()=>adapter(signal).activity(q)))
  orca.panels.handle('executionHistory', (q,{signal})=>safe(async()=>{
    const link=await adapter(signal).execution(q)
    if (link.origin!==link.ref) await dispatchSpace(client(signal),link.ref,link.origin)
    return executionHistory(client(signal),link,signal,q.before)
  }))
  orca.panels.handle('executionImage',(q,{signal})=>safe(async()=>{
    const link=await adapter(signal).execution(q)
    if (link.origin!==link.ref) await dispatchSpace(client(signal),link.ref,link.origin)
    return executionImage(client(signal),link,q.key,signal)
  }))
  orca.panels.handle('image',(q,{signal})=>safe(async()=>{
    const source=await adapter(signal).conversation(q)
    return openImage(client(signal),source,q,signal)
  }))
  orca.panels.handle('pdf', (q, {signal}) => safe(async()=>{
    const source = await adapter(signal).conversation(q)
    return openPdf(source,q.key,signal)
  }))
  orca.panels.handle('openChat', (q, { signal }) => safe(() => adapter(signal).open(q)))
  orca.panels.handle('change', (q, { signal }) => safe(() => adapter(signal).change(q)))
}
