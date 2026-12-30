import { mkdir, mkdtemp, realpath, rm, writeFile, symlink, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readAvatar } from './avatar'
import { assert, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { createAdapter } from './adapter'
import { failure, safe } from './cli'

test('permission and version failures are distinct and omit raw content', () => {
  assert.match(failure('permission_denied', 'private').message, /无权限/)
  assert.match(failure('conflict', 'private').message, /版本/)
  assert.equal(failure('invalid_argument', 'private').message.includes('private'), false)
})

test('worker refuses unconfirmed mutations before running any CLI command', async () => {
  const worker = await mountWorker(main)
  const response = await worker.request('change', { bot: 'x', number: 9, status: 'done', version: 5, confirmed: false })
  assert.equal(response.ok, false)
  assert.deepEqual(worker.logs, [])
  await worker.deactivate()
})

test('authorized chat, expected version and status allowlist are required', async () => {
  const writes: string[][] = []
  let self = false
  const adapter = createAdapter(async (...args) => {
    if (args[0] === 'list') return { bots: [{ id: 'x', name: 'test' }] }
    if (args[2] === '--here') return {botId:'x', items:[{number:9,chat:{id:self?'chat1':'different'}}]}
    if (args[1] === 'show') return { item: { owner: { botId: 'x' }, number: 9, status: 'in_progress', version: 5, chat: { id: 'chat1' } } }
    writes.push(args)
    return {}
  })
  const request = { bot: 'x', number: 9, status: 'done', version: 5, confirmed: true }
  await assert.rejects(adapter.change(request), /无权限/)
  self = true
  await assert.rejects(adapter.change({ ...request, version: 4 }), /版本/)
  await assert.rejects(adapter.change({ ...request, status: 'canceled' }), /不支持/)
  assert.equal(writes.length, 0)
  await adapter.change(request)
  assert.deepEqual(writes, [['item', 'set', '9', '--expected-version', '5', '--status', 'done']])
})

test('counts use server totals only, missing or invalid done totals stay unknown', async () => {
  let counts: unknown = {done: 42, needs_you: 3}
  const adapter = createAdapter(async () => ({
    bots:[{id:'x', name:'test'}], botId:'x', counts, nextCursor:'more',
    items:[{number:1, title:'work',status:'done',links:[{kind:'dispatch',state:'working',latest:{text:'progress'}}]}]
  }))
  const p = await adapter.list('x','done','')
  assert.equal(p.counts.done,42)
  assert.equal(p.counts.planned,0)
  assert.equal(p.items[0].preview,'progress')
  for (counts of [undefined, {}, {done:-1}, {done:'4'}, {done:null}]) {
    assert.equal((await adapter.list('x','done','')).counts.done,undefined)
  }
})

test('malformed and foreign data cannot appear as an empty list or another bot’s item', async () => {
  const adapter = createAdapter(async () => ({bots: [{id: 'x',name: 'test'}], botId:'x', item:{number: 1,owner:{botId:'y'}}}))
  assert.equal((await safe(() => adapter.list('x', 'open', ''))).ok, false)
  await assert.rejects(adapter.read({ bot: 'x', number: 1 }), /不匹配/)
})

test('configured name precedes current context, missing preference never silently picks another bot', async () => {
  const adapter = createAdapter(async () => ({ bots: [{id: 'x', name: 'first'}, {id: 'y', name: 'current'}], botId: 'y' }))
  assert.equal((await adapter.directory('')).selected, 'y')
  assert.equal((await adapter.directory('first')).selected, 'x')
  assert.equal((await adapter.directory('not-there')).selected, '')
})

test('open uses only the verified owner and chat from the item, not input text', async () => {
  const calls: string[][] = []
  const adapter = createAdapter(async (...args) => {
    calls.push(args)
    return { bots: [{id: 'x', name: 'test'}], item: {number: 7, owner:{botId:'x'}, chat:{id:'chat7'}} }
  })
  await adapter.open({ bot: 'x', number: 7 })
  assert.deepEqual(calls.at(-1), ['chats', 'open', 'chat7', '--bot', 'test', '--focus'])
})

// Run this read-only integration check explicitly. Assert on aggregates, never on private strings.
test('catalog deduplicates IDs and rejects ambiguous names, wrong page owners and invalid continuation', async()=>{
  const x={id:'x',name:'one'}
  const adapter=createAdapter(async()=>({bots:[x,x,{id:'y',name:'one'}],botId:'x'}))
  assert.equal((await adapter.directory('one')).bots.length,2)
  await assert.rejects(adapter.list('x','all',''),/同名/)
  const foreign=createAdapter(async()=>({bots:[x],botId:'x',items:[{owner:{botId:'y'},number:1}]}))
  await assert.rejects(foreign.list('x','all',''),/归属/)
  const truncated=createAdapter(async()=>({bots:[x],botId:'x',items:[],truncated:true}))
  await assert.rejects(truncated.list('x','all',''),/分页/)
})

test('catalog uses only official chats.count, including home exactly once',async()=>{
  for (const value of [1,7,0,undefined,null,-1,1.5,'4',Number.MAX_SAFE_INTEGER+1]) {
    const adapter=createAdapter(async(...args)=>{
      assert.deepEqual(args,['list'])
      return {bots:[{id:'a',name:'a',messages:20,items:9,chats:{count:value,home:true}}]}
    })
    const b=(await adapter.directory('a')).bots[0]
    assert.equal(b.chatCount,typeof value==='number' && [0,1,7].includes(value)?value:undefined)
  }
})

test('dedicated local avatar only, no path traversal, symlink, invalid image or oversized payload',async()=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'panel-avatar-')))
  try {
    const home=join(root,'sample'), file=join(home,'avatar.png')
    await mkdir(home)
    assert.equal(await readAvatar(home,root),'')
    // Minimal synthetic header and trailer for the avatar bounds check.
    const stub=Buffer.alloc(48)
    stub.write('89504e470d0a1a0a0000000d49484452',0,'hex')
    stub.writeUInt32BE(1,16)
    stub.writeUInt32BE(1,20)
    stub.write('0000000049454e44ae426082',36,'hex')
    const png=stub.toString('base64')
    await writeFile(file,Buffer.from(png,'base64'))
    assert.equal(await readAvatar(home,root),png)
    assert.equal(await readAvatar(home+'/../sample',root),'')
    assert.equal(await readAvatar(home,join(root,'different')),'')
    await symlink(home,join(root,'alias'))
    assert.equal(await readAvatar(join(root,'alias'),root),'')
    await writeFile(file,'<svg onload="bad"/>')
    assert.equal(await readAvatar(home,root),'')
    await writeFile(file,Buffer.alloc(740*1024))
    assert.equal(await readAvatar(home,root),'')
    await unlink(file)
    await writeFile(join(root,'elsewhere'),Buffer.from(png,'base64'))
    await symlink(join(root,'elsewhere'),file)
    assert.equal(await readAvatar(home,root),'')
  } finally { await rm(root,{recursive:true,force:true}) }
})

test('chat focus failure is surfaced, cross-bot requests fail closed',async()=>{
  const calls:string[][]=[]
  const adapter=createAdapter(async(...args)=>{
    if (args[0]==='list') return {bots:[{id:'a',name:'one'},{id:'b',name:'two'}]}
    if (args[0]==='item') return {item:{owner:{botId:'b'},number:7,chat:{id:'chat:orca_session_id:real'}}}
    calls.push(args)
    return {focused:false}
  })
  await assert.rejects(adapter.open({bot:'a',number:7}),/不匹配/)
  await assert.rejects(adapter.open({bot:'b',number:7}),/未能切换/)
  assert.deepEqual(calls,[['chats','open','chat:orca_session_id:real','--bot','two','--focus']])
})

// Opt-in local snapshot. Capture the last hop, never execute a navigation or write.

test('no hidden preference or ambiguous name fallback', async () => {
  const adapter=createAdapter(async cmd=>cmd==='list'
    ? {bots:[{id:'a',name:'Demo'},{id:'b',name:'Demo'}]} : {})
  assert.equal((await adapter.directory('')).selected,'')
  assert.equal((await adapter.directory('Demo')).selected,'')
})
