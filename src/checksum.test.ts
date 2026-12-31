import {test,assert} from 'orca/testing'
import {link,mkdir,mkdtemp,realpath,rm,symlink,unlink,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {attachments,verifiedPdf,openItemFile} from './history'
import {digest} from './digest'
import {category,files,itemMatch} from './stream'
import {Board,type Entry} from './board'
import {view} from './view'

test('only safe local SHA-256 records allow Finder reveal, never preview or invocation',async()=>{
  const root=await realpath(await mkdtemp(join(tmpdir(),'panel-sum-')))
  try {
    const dir=join(root,'00000000-0000-0000-0000-000000000001')
    await mkdir(dir)
    const hash='aB'.repeat(32),file=join(dir,'sample.zip.sha256')
    const reveal=(p:string)=>verifiedPdf(p,root,false,true)
    for(const s of [hash,hash+'  sample.zip\n',hash+' *sample.zip\r\n']){
      await writeFile(file,s)
      assert.ok(await reveal(file))
      assert.ok(!await verifiedPdf(file,root))
      assert.ok(!await verifiedPdf(file,root,true))
      assert.ok(!await verifiedPdf(file,undefined,false,true))
    }
    for(const s of [hash+'  another.zip\n',hash+'  ../sample.zip',hash+'\n'+hash,hash+'  sample.zip\0','Z'.repeat(64),'#! /bin/sh\nexit 1',hash.slice(1),hash.repeat(17)]){
      await writeFile(file,s)
      assert.ok(!await reveal(file))
    }
    await writeFile(file,hash)
    for(const invalid of ['.sha256','sample.zip.sha256.command','sample.zip\u202e.sha256','sample.zip\u200b.sha256']){
      const p=join(dir,invalid)
      await writeFile(p,hash)
      assert.ok(!await reveal(p))
    }
    assert.ok(!await reveal(dir+'/../'+dir.split('/').at(-1)+'/sample.zip.sha256'))
    const alias=join(dir,'other.sha256')
    await symlink(file,alias)
    assert.ok(!await reveal(alias))
    await unlink(alias)
    await link(file,alias)
    assert.ok(!await reveal(file))
    await unlink(file)
    assert.ok(!await reveal(file))
    const signal=new AbortController().signal
    const source={item:{version:1,links:[{kind:'file',ref:file}]},events:[]}
    const key=attachments(source)[0].key
    await assert.rejects(openItemFile(source,1,key,signal))
    await assert.rejects(openItemFile(source,1,'bad',signal))
    await assert.rejects(openItemFile(source,2,key,signal))
  }finally{await rm(root,{recursive:true,force:true})}
})

const item={owner:{botId:'a'},number:7,title:'构建发布包',version:1,status:'done'}
const release=(at:number,...names:string[])=>({actor:{kind:'bot',botId:'a'},kind:'commented',at,
  data:{text:'已交付正式版。\n'+names.map((s,i)=>'@"/demo/'+at+'-'+i+'/'+s+'"').join('\n')}})
const a='demo-1.2.0.zip',b='demo-1.10.0.zip',sum=(s:string)=>s+'.sha256'
async function fixture(events:ReturnType<typeof release>[],invalid=''){
  const source={item,events}
  return digest(source,attachments(source).map(({name,key})=>({name,key:name===invalid?'':key,image:false})))
}
test('current package leads, companion follows only exact ZIP from same record, old edition stays together',async()=>{
  for(const events of [[release(1,sum(a),a),release(2,sum(b),b)],[release(2,sum(a),b,a,sum(b))]]){
    const d=await fixture(events)
    assert.deepEqual(d.assets.map(x=>x.name),[b,sum(b),a,sum(a)])
    assert.deepEqual(d.assets.map(x=>x.group),['交付物','交付物','历史附件','历史附件'])
    assert.equal(category(d.assets[1]),'其他')
    const i:Entry={...item,bot:'a',active:0,updated:2,workerCount:0,preview:'',digest:d}
    assert.equal(itemMatch(i,d,sum(b),'')?.label,'附件')
    const board=new Board({} as any,()=>{})
    board.loaded=true
    board.bots=[{id:'a',name:'示例',chat:'空闲',chatIssue:'',paused:false,issue:'',rows:[i]}]
    board.inventory={homes:[],projects:[],warnings:[],incomplete:false}
    assert.deepEqual(files(board,[i],'压缩包',true)[0].assets.map(x=>x.name),[b,a])
    assert.deepEqual(files(board,[i],'其他',true)[0].assets.map(x=>x.name),[sum(b),sum(a)])
    assert.deepEqual(files(board,[i])[0].assets.map(x=>x.name),[b,sum(b)])
    const html=view(board)
    assert.ok(html.includes('定位 ZIP 1.10.0') && html.includes('SHA-256 校验') && !html.includes('定位 ZIP 1.2.0'))
  }
})
test('unmatched, ambiguous or invalid companions cannot replace a package',async()=>{
  for(const events of [[release(2,sum(b))],[release(2,sum(b),a)],[release(1,sum(b)),release(2,b)],[release(2,b,sum(b),b)]]){
    const d=await fixture(events)
    assert.equal(d.assets.find(x=>x.checksum)?.group,'相关材料')
  }
  const zipMissing=await fixture([release(2,sum(b),b)],b)
  assert.ok(!zipMissing.assets.some(x=>x.group==='交付物' && x.key))
  const sumMissing=await fixture([release(2,sum(b),b)],sum(b))
  assert.equal(sumMissing.assets[0].name,b)
  assert.ok(!sumMissing.assets[1].key)
})
const message=(at:number,text:string,...names:string[])=>{
  const e=release(at,...names)
  e.data.text=e.data.text.replace('已交付正式版。',text)
  return e
}
const current=(d:Awaited<ReturnType<typeof digest>>)=>d.assets.filter(x=>x.group==='交付物').map(x=>x.name)
test('later evidence, closure and reopening preserve the actual release until the next handoff',async()=>{
  const next='demo-1.11.0.zip'
  const issued=[release(1,a,sum(a)),message(2,'已更新到 1.10.0。旧版 1.2.0 保留作回退。',b,sum(b))]
  const later=[message(3,'已安装，验证通过。','check.png'),message(4,'已确认版本，权限不变。'),
    {kind:'status',at:5,data:{from:'in_progress',to:'done',note:'复验通过。'}},
    {kind:'status',at:6,data:{from:'done',to:'in_progress'}},message(7,'正在检查后续问题。'),
    release(8,sum(next),next),message(9,'已完成验收。','result.png')]
  for(let n=0;n<=later.length;n++){
    const events=[...issued,...later.slice(0,n)].reverse()
    const closed=n===3 || n===later.length
    const source={item:{...item,status:closed?'done':'in_progress',closeNote:closed?{text:'复验通过。'}:null},events}
    const d=await digest(source,attachments(source).map(({name,key})=>({name,key,image:name.endsWith('.png')})))
    const pkg=n>=6?next:b
    assert.deepEqual(current(d),[pkg,sum(pkg)])
    assert.equal(d.assets.filter(x=>x.group==='截图与图片').length,Number(n>0)+Number(n===7))
    const old=d.assets.filter(x=>x.group==='历史附件')
    assert.equal(old.length,n>=6?4:2)
    for(let j=0;j<old.length;j+=2)assert.equal(old[j+1].name,sum(old[j].name))
    const i:Entry={...source.item,bot:'a',active:0,updated:9,workerCount:0,preview:'',digest:d}
    const board=new Board({} as any,()=>{})
    board.loaded=true
    board.bots=[{id:'a',name:'示例',chat:'空闲',chatIssue:'',paused:false,issue:'',rows:[i]}]
    board.inventory={homes:[],projects:[],warnings:[],incomplete:false}
    for(const bot of ['','a']){
      board.bot=bot
      const html=view(board)
      assert.equal(html.split('title="在访达中显示 · '+pkg+'"').length,2)
      assert.ok(!html.includes('定位 ZIP 1.2.0'))
      assert.deepEqual(files(board,[i],'压缩包',true)[0].assets.map(x=>x.group),n>=6?['交付物','历史附件','历史附件']:['交付物','历史附件'])
      for(const name of [pkg,sum(pkg),a,sum(a)])assert.equal(itemMatch(i,d,name,'')?.label,'附件')
    }
  }
})
test('inputs, example files, rollbacks and validation alone cannot displace the real release',async()=>{
  const combined=message(3,'已交付 1.10.0，旧版 1.2.0 仅供回退。',a,sum(a),b,sum(b))
  assert.deepEqual(current(await fixture([combined])),[b,sum(b)])
  for(const event of [message(3,'附上旧包供回退。',b),message(3,'示例包已生成。',b),
      message(3,'用户提供的原始文件见附件。',b),message(3,'已完成验收。',b),message(3,'待确认是否已交付。',b),
      message(3,'已生成示例。',b),release(3,'sample-2.0.0.zip'),release(3,'backup-2.0.0.zip'),
      {...release(3,b),actor:{kind:'user',botId:'a'}},{...release(3,b),actor:{kind:'bot',botId:'other'}}]){
    assert.deepEqual(current(await fixture([release(1,a,sum(a)),event])),[a,sum(a)],event.data.text)
  }
})
test('a withdrawn or inaccessible release cannot promote its checksum or resurrect an older package',async()=>{
  const versions=[release(1,a,sum(a)),release(2,b,sum(b))]
  for(const text of ['已撤回 1.10.0。','安装包已作废。','请勿使用。']){
    assert.deepEqual(current(await fixture([...versions,message(3,text)])),[])
  }
  assert.deepEqual(current(await fixture([...versions,message(3,'旧版 1.2.0 已撤回。')])),[b,sum(b)])
  assert.deepEqual(current(await fixture(versions,b)),[])
  assert.deepEqual(current(await fixture(versions,sum(b))),[b])
})
test('report and offline page remain paired through a later verification without attachments',async()=>{
  const d=await fixture([message(1,'全本见附件。','first.pdf','first.html'),
    message(2,'新版研究报告共四页，另附离线 HTML。','report.html','report.pdf'),message(3,'已核对页数。')])
  assert.deepEqual(current(d),['report.pdf','report.html'])
  assert.equal(d.assets.filter(a=>a.group==='历史附件').length,2)
})
