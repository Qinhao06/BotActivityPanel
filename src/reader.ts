import {sameMessage,readPage,cause,type Hit} from './stream'
import type {ThreadQuery,Point} from './protocol'
import type { SessionTarget, ChatMessage, Detail, Result, Target } from './protocol'

// The modal lives outside the board patch tree. Only the current source may append.
let updateReader: ((version?:number)=>void)|undefined
export function refreshReader(version?:number) { updateReader?.(version) }
function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls='') {
  const n=document.createElement(tag)
  if (text) n.textContent=text
  if (cls) n.className=cls
  return n
}
function action(label:string,fn:()=>void) {
  const b=el('button',label)
  b.onclick=fn
  return b
}
const date=(n:number)=>n ? new Date(n).toLocaleString('zh-CN',{hour12:false}) : ''
// Text nodes only. No HTML, embeds, external resources or executable links.
function markdown(text:string) {
  const box=el('div','','markdown')
  let code:HTMLElement|undefined
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) {
      if (code) code=undefined
      else { code=el('pre');box.append(code) }
      continue
    }
    if (code) { code.append(line+'\n');continue }
    if (!line.trim()) {box.append(el('div','','spacer'));continue}
    const row=el(/^#{1,5} /.test(line)?'h3':line.startsWith('> ')?'blockquote':'p')
    let pos=0
    const value=line.replace(/^(?:#{1,5}|>) /,'').replace(/^[-*] /,'• ')
    for (const match of value.matchAll(/\*\*([^*\n]+)\*\*|`([^`\n]+)`/g)) {
      row.append(value.slice(pos,match.index),el(match[1]?'strong':'code',match[1]||match[2]))
      pos=match.index!+match[0].length
    }
    row.append(value.slice(pos))
    box.append(row)
  }
  return box
}
function disclosure(title:string,body:string) {
  const d=el('details')
  d.append(el('summary',title),el('p',body))
  return d
}
class ReadError extends Error {}
function unpack<T>(r:Result<T>) {
  if (r.ok) return r.data
  throw new ReadError(r.message)
}
function explanation(err:unknown) {
  return err instanceof ReadError ? err.message : cause(err)+'，请重试或查看事项活动。'
}
function readerFrame(sourceId:string,label:string) {
  const dialog=el('dialog','','reader')
  dialog.setAttribute('aria-label',label)
  const head=el('div','','reader-head')
  const title=el('div','','row')
  const close=action('返回',leave)
  const heading=el('strong',label,'cut')
  title.append(close,heading)
  const modes=el('select')
  modes.setAttribute('aria-label','对话与活动来源')
  modes.hidden=true
  const body=el('div','','reader-body')
  body.tabIndex=0
  const bar=el('div','','row reader-bar')
  const tools=el('div','','reader-actions')
  const hint=el('small','','scope-note')
  bar.append(modes,tools)
  head.append(title,bar,hint)
  dialog.append(head,body)
  document.body.append(dialog)
  const previous=window.scrollY
  const relative=document.getElementById(sourceId)?.getBoundingClientRect().top
  dialog.showModal()
  const request=new AbortController()
  function leave() {
    if (!dialog.isConnected) return
    updateReader=undefined
    request.abort()
    dialog.close()
    dialog.remove()
    const origin=document.getElementById(sourceId)
    origin?.focus({preventScroll:true})
    window.scrollTo(0,origin && relative!==undefined?window.scrollY+origin.getBoundingClientRect().top-relative:previous)
  }
  dialog.onclose=leave
  return {dialog,heading,modes,body,tools,hint,request}
}

export function readProject(target:SessionTarget|ThreadQuery,sourceId:string,title:string,workspace:string,agent:string,hit?:Hit,query='') {
  const {heading,body,hint,tools,request}=readerFrame(sourceId,'项目对话')
  heading.textContent=title
  heading.title=title
  const {signal}=request
  let digest='',cursor=0,from=0,busy=false,all:ChatMessage[]=[]
  const stream=el('div','','messages')
  const earlier=action('加载更早消息',()=>void prepend())
  earlier.className='earlier'
  const latest=action('最新 ↓',()=>{
    stream.lastElementChild?.scrollIntoView({block:'start'})
    latest.textContent='最新 ↓'
    latest.classList.remove('fresh')
  })
  const reload=action('重新读取',()=>void load())
  reload.hidden=true
  tools.append(reload,latest)
  let matched:ChatMessage|undefined
  const bubble=(m:ChatMessage)=>{
    const block=el('section','','bubble '+m.role)
    if(m===matched){block.classList.add('pin');block.append(el('small','搜索命中','marker'))}
    const row=el('div','','row')
    row.append(el('b',m.role==='user'?'你':agent))
    if (m.role==='progress') row.append(el('small','进展'))
    if (m.at) row.append(el('time',date(m.at)))
    block.append(row,markdown(m.text))
    return block
  }
  const read=(before?:number)=>readPage(target,signal,before,digest).then(unpack)
  function controls() { earlier.hidden=!cursor&&!from; latest.hidden=!all.length }
  async function prepend() {
    if (busy || signal.aborted || (!from && !cursor)) return
    busy=earlier.disabled=true
    try {
      if (!from) {
        const page=await read(cursor)
        if (signal.aborted) return
        if (page.earlier>=cursor) throw new ReadError('历史已变化，请重新读取。')
        cursor=page.earlier
        from=page.messages.length
        all=page.messages.concat(all)
      }
      const height=body.scrollHeight,end=from
      from=Math.max(0,from-20)
      stream.prepend(...all.slice(from,end).map(bubble))
      controls()
      body.scrollTop+=body.scrollHeight-height
    } catch { reload.hidden=false }
    finally {busy=earlier.disabled=false}
  }
  async function load(poll=false) {
    if (busy || signal.aborted || (poll && document.hidden)) return
    busy=true
    if (!poll) {
      digest=''
      reload.hidden=latest.hidden=true
      body.replaceChildren(el('small','正在核实会话…'))
    }
    try {
      const page=await read()
      if (signal.aborted || page.unchanged) return
      hint.textContent=workspace+' · '+(page.limited?'仅近期公开消息':'chatId' in target?'会话原文':'项目对话')
      if (poll && all.length) {
        // Agent reads use a rolling window. Require an unambiguous suffix before appending.
        const tail=all.slice(-Math.min(4,all.length))
        const hits=page.messages.flatMap((_,i)=>tail.every((m,j)=>{
          const other=page.messages[i+j]
          return other && (other.role==='user')===(m.role==='user') && other.text===m.text
        })?[i+tail.length]:[])
        if (hits.length!==1 || page.earlier || cursor) {reload.hidden=false;return}
        const added=page.messages.slice(hits[0])
        if (added.length) {
          all.push(...added)
          stream.append(...added.map(bubble))
          latest.textContent='新消息 ↓'
          latest.classList.add('fresh')
        }
      } else {
        cursor=page.earlier
        all=page.messages
        if(hit) {
          while(cursor>hit.position){
            const prev=await read(cursor)
            if(signal.aborted)return
            if(prev.earlier>=cursor)throw new ReadError('记录已变化，请重新搜索。')
            all=prev.messages.concat(all)
            cursor=prev.earlier
          }
          matched=all[hit.position-cursor]
          if(!sameMessage(matched,hit,query))throw new ReadError('命中记录已变化，请重新搜索。')
        }
        from=Math.max(0,matched?all.indexOf(matched)-5:all.length-20)
        stream.replaceChildren(...all.slice(from).map(bubble))
        if (!all.length) stream.append(el('small','暂无公开消息'))
        body.replaceChildren(earlier,stream)
        controls()
        const index=all.map(m=>m.role).lastIndexOf('user')
        if (matched)stream.querySelector('.pin')?.scrollIntoView({block:'start'})
        else stream.children[Math.max(0,Math.max(index,all.length-4)-from)]?.scrollIntoView({block:'start'})
      }
      digest=page.digest
    } catch(e) {
      if (!signal.aborted) {
        if (!poll) body.replaceChildren(el('p',e instanceof ReadError?e.message:'读取失败，请重试。','error'))
        else hint.textContent='更新失败 · 已保留上次读取的消息'
        reload.hidden=false
      }
    } finally {busy=false}
  }
  body.onscroll=()=>{if (body.scrollTop<36) void prepend()}
  updateReader=()=>void load(true)
  void load()
}
export function readItem(target:Target,name:string,initial:string,known?:Detail,hit?:Hit,query='',sourceId='',point?:Point) {
  let selected=point?.branch?'child':initial
  const frame=readerFrame(sourceId||'item-'+target.bot+'-'+target.number,'事项对话与活动')
  const {dialog,heading,modes,body,tools,hint}=frame
  dialog.dataset.bot=target.bot
  dialog.dataset.number=String(target.number)
  let request=new AbortController()
  frame.request.signal.addEventListener('abort',()=>request.abort(),{once:true})
  const error=(e:unknown,again:()=>void)=>{
    body.replaceChildren(el('p',explanation(e),'error'),action('重试',again))
    if (!modes.hidden && modes.value!=='activity') body.append(action('查看事项活动',()=>{modes.value='activity';void load()}))
  }
  let d:Detail
  async function start() {
    body.replaceChildren(el('small','正在核实事项…'))
    const {signal}=request
    try {
      d=known ?? unpack(await orca.plugin.request('detail',target,{signal}))
      if (signal.aborted) return
      if (d.number!==target.number) throw new ReadError('事项编号不一致，请重新进入。')
      if(hit && 'item' in hit.source) {
        const {item,ref,index}=hit.source
        const current=d.workers[index]?.ref
        if(item.number!==target.number || item.bot!==target.bot || !current ||
           (item.origins?.[ref] || ref)!==(d.origins?.[current] || current))
          throw new ReadError('执行来源已变化，请重新搜索。')
      }
      heading.title=d.title
      heading.textContent='#'+target.number+' · '+d.title
      modes.length=0
      const add=(label:string,value:string)=>modes.add(new Option(label,value))
      if (d.chatId) add(d.homeChat?'主聊天':'所属聊天','chat')
      d.workers.forEach((w,i)=>w.ref && add('执行对话 '+(i+1)+' · '+w.title,'work-'+i))
      if(point?.branch)add(point.name||'子任务','child')
      add('事项活动 · 全文','activity')
      modes.hidden=false
      modes.value=selected
      if (!modes.value) modes.value='activity'
      modes.onchange=()=>{void load()}
      void load()
    } catch(e) { if (!signal.aborted) error(e,start) }
  }
  async function load(offset=0,locate=true) {
    updateReader=undefined
    body.onscroll=null
    tools.replaceChildren()
    hint.textContent=''
    request.abort()
    request=new AbortController()
    const {signal}=request
    const mode=modes.value
    const q={...target,version:d.version}
    const chat={...q,chatId:d.chatId!}
    body.scrollTop=0
    body.replaceChildren(el('small','正在读取…'))
    const article=el('div','','reading-pane')

    try {
      if (mode==='activity') {
        const event=locate&&point?.event
        const sourceAt=!event&&locate && d.digest?.summary?d.digest.at:undefined
        const page=unpack(await orca.plugin.request('activity',{...q,offset,...(event?{event}:{}),...(sourceAt?{sourceAt}:{})},{signal}))
        offset=page.offset??offset

        if (!page.total) article.append(el('p','没有可用的事项活动。'))
        for (const [index,part] of page.parts.entries()) {
          const note=el('section','','bubble event')
          if(page.anchor===offset+index) {
            note.classList.add('pin')
            note.append(el('small',event?'时间线原文':'摘要原文','marker'))
          }
          note.append(el('b',part.kind+(part.continued?'（续）':'')),el('time',date(part.at)))
          note.append(el('p',part.text || '此活动没有正文。'))
          article.append(note)
        }
        if (page.total>10) {
          const pager=el('div','','row')
          if (offset) pager.append(action('上一页',()=>load(offset-10,false)))
          pager.append(el('small',(offset/10+1)+' / '+Math.ceil(page.total/10)+' 页'))
          if (page.next) pager.append(action('下一页',()=>load(page.next,false)))
          article.append(pager)
        }
      } else {
        const branch=mode==='child'?{branch:point!.branch!}:{}
        const seek=mode===(point?.branch?'child':initial)?point:undefined
        let worker=mode==='chat'?undefined:d.workers[Number((mode==='child'?initial:mode).slice(5))]
        const origin=worker?.ref && (d.origins?.[worker.ref] || worker.ref)
        if (mode!=='chat' && !worker?.ref) throw new ReadError('无法核实此执行者的本机记录。')
        const earlier=action('加载更早消息',()=>void prepend())
        earlier.className='earlier'
        const stream=el('div','','messages')
        const footer=el('div','','materials')
        article.append(earlier,stream,footer)
        const avatar=Array.from(document.querySelectorAll<HTMLElement>('main [data-portrait]')).find(n=>n.dataset.portrait===target.bot)
        let anchorIndex:number|undefined
        let pin:ChatMessage|undefined,followup:ChatMessage|undefined,digest:string|undefined
        let all:ChatMessage[]=[],from=0,cursor=0,busy=false,scope=''
        function file(label:string,key:string,image=false) {
          const open=action(label,async()=>{
            open.disabled=true
            try {
              if (worker?.ref && image) unpack(await orca.plugin.request('executionImage',{...q,...branch,ref:worker.ref,key},{signal}))
              else unpack(await orca.plugin.request(image?'image':'pdf',{...chat,key},{signal}))
            }
            catch(e) {open.textContent=explanation(e)}
            finally {open.disabled=false}
          })
          open.className='file'
          return open
        }
        function bubble(m:ChatMessage) {
          const block=el('section','','bubble '+m.role)
          if (m===pin) {
            block.classList.add('pin')
            block.append(el('small',hit&&mode===initial?'搜索命中':seek?'时间线定位':worker?'执行开始':'关联提问 · #'+target.number,'marker'))
          }
          if (m.reopened) block.append(el('small','后续派发','marker'))
          if (m===followup) block.append(el('small','执行结束后的同会话追问','marker'))
          const row=el('div','','row')
          const user=m.role==='user'
          const author=user?'你':mode==='child'?point!.name||'子任务':worker?.agent || name
          const pic=!user && !worker && avatar?avatar.cloneNode(true) as HTMLElement:
            el('span',user?'你':Array.from(author)[0],'portrait')
          const canvas=avatar?.querySelector('canvas')
          if (canvas) pic.querySelector('canvas')?.getContext('2d')?.drawImage(canvas,0,0)
          row.append(pic,el('b',author,'cut'))
          if (m.role==='progress') row.append(el('small','进展'))
          if (m.verifiedFinal) row.append(el('small','正式回复'))
          if (m.at) {
            const time=el('time',new Date(m.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}))
            time.title=date(m.at)
            row.append(time)
          }
          block.append(row,markdown(m.images?.length?m.text.replace(/\[Image #\d+\]/gi,'').trim():m.text))
          m.images?.forEach((key,i)=>block.append(file('查看图片 '+(i+1),key,true)))
          return block
        }
        function jump(node?:Element|null) {
          if (!node) return
          body.scrollTop+=node.getBoundingClientRect().top-body.getBoundingClientRect().top-10
        }
        const locate=action('定位',()=>jump(stream.querySelector('.pin')))
        const latest=action('最新 ↓',()=>{
          jump(stream.lastElementChild)
          latest.textContent='最新 ↓'
          latest.classList.remove('fresh')
        })
        tools.append(locate,latest)
        async function fetchPage(before?:number,poll=false) {
          if (worker) {
            // A projected ref can change without a version bump. Rebind by
            // unique direct origin, then prove the previous ref in the worker.
            const previousRef=!poll && !before && hit && mode===initial && 'item' in hit.source?hit.source.ref:worker.ref!
            const fresh=before?undefined:unpack(await orca.plugin.request('detail',target,{signal}))
            if(signal.aborted)return
            const candidates=fresh?fresh.workers.filter(w=>w.ref && (fresh.origins?.[w.ref] || w.ref)===origin):[worker]
            const current=candidates[0]
            if((fresh && fresh.number!==target.number) || candidates.length!==1 || !current?.ref)
              throw new ReadError('未核实同一派发来源，请重新打开详情。')
            const version=fresh?.version??q.version
            const h=unpack(await orca.plugin.request('executionHistory',{...q,...branch,version,ref:current.ref,
              ...(previousRef!==current.ref?{previousRef}:{}),...(before?{before}:{})},{signal,timeoutMs:25000}))
            if (signal.aborted) return
            worker=current
            q.version=version
            if(previousRef!==current.ref){
              footer.replaceChildren()
              const option=Array.from(modes.options).find(o=>o.value===mode)
              if(option&&mode!=='child')option.text='执行对话 '+(Number(mode.slice(5))+1)+' · '+current.title
            }
            scope=h.scope || (h.limited?'仅含可核实的执行记录':'')
            const messages=[...h.messages,...h.later]
            if (!poll) {
              if (!h.earlier) pin=messages[0]
              if (h.later.length) followup=h.later[0]
              if (!before && h.report) footer.append(disclosure('执行报告',h.report))
            } else if (!followup && h.later.length) followup=h.later[0]
            return {messages,earlier:h.earlier??0}
          }
          const h=unpack(await orca.plugin.request('history',{...chat,...(before?{before}:{}),...(poll && digest?{digest}:{})},{signal}))
          if (signal.aborted || h.unchanged) return
          if (!before) digest=h.digest
          if (!before && !poll) anchorIndex=h.anchor
          if (!poll && h.match>=0 && !pin) pin=h.turns[h.match]?.[0]
          scope=h.warning || (pin ? '' : '同一会话 · 未定位到唯一提问')+(h.limited?(pin?'仅有近期记录':' · 近期记录'):'')
          if (!poll && !before) {
            for (const f of h.files) footer.append(f.key?file('打开 '+f.name,f.key):el('small',f.name+' · 在原会话查看'))
            for (const r of h.reports) footer.append(disclosure('执行报告 · '+r.title,r.body))
            if (h.shortened) footer.append(el('small','部分报告或附件已省略'))
            const open=action(d.homeChat?'打开主聊 ↗':'打开所属聊天 ↗',async()=>{
              open.disabled=true
              try { unpack(await orca.plugin.request('openChat',chat,{signal})) }
              catch(e) { open.textContent=explanation(e) }
              finally {open.disabled=false}
            })
            footer.append(open)
          }
          return {messages:h.turns.flat(),earlier:h.earlier??0}
        }
        function controls() {
          earlier.hidden=!cursor && !from
          locate.hidden=!pin
          latest.hidden=!all.length
          hint.textContent=scope
        }
        async function prepend() {
          if (busy || signal.aborted || (!cursor && !from)) return
          busy=earlier.disabled=true
          try {
            if (!from && cursor) {
              const prior=await fetchPage(cursor)
              if (!prior || signal.aborted) return
              cursor=prior.earlier
              from=prior.messages.length
              all=prior.messages.concat(all)
            }
            const end=from
            from=Math.max(0,end-20)
            const height=body.scrollHeight
            stream.prepend(...all.slice(from,end).map(bubble))
            controls()
            body.scrollTop+=body.scrollHeight-height
          } catch(e) { if (!signal.aborted) hint.textContent=explanation(e) }
          finally { busy=earlier.disabled=false }
        }
        const first=await fetchPage()
        if (!first || signal.aborted) return
        all=first.messages
        cursor=first.earlier
        // Seek the verified question even if the bridge had to split the history.
        // Existing messages stay visible while older pages arrive.
        if(hit && mode===initial)anchorIndex=hit.position
        const targeted=seek?.pinAt!==undefined||seek?.segment!==undefined
        if(targeted){
          const found=seek?.pinAt!==undefined?all.some(m=>m.at===seek.pinAt):
            all.some(m=>(m.segment??0)===seek?.segment&&m.verifiedFinal)
          anchorIndex=found&&(seek?.pinAt||seek?.kind==='完成')?undefined:0
        }
        if (anchorIndex!==undefined && anchorIndex<cursor) {
          stream.append(...all.slice(-10).map(bubble))
          body.replaceChildren(article)
          while (cursor && anchorIndex<cursor) {
            const prior=await fetchPage(cursor)
            if (!prior || signal.aborted) return
            if (prior.earlier>=cursor) throw new ReadError('会话分页异常，请重试。')
            cursor=prior.earlier
            all=prior.messages.concat(all)
          }
          stream.replaceChildren()
        }
        if(targeted&&seek){
          const matching=all.filter(m=>seek.pinAt!==undefined?m.at===seek.pinAt&&m.role===(seek.kind==='收到请求'?'user':'final'):
            (m.segment??0)===seek.segment)
          if(!matching.length||seek.pinAt!==undefined&&matching.length!==1)throw new ReadError('未找到唯一原文，请返回时间线重新核实。')
          pin=seek.kind==='完成'?matching.find(m=>m.verifiedFinal):matching[0]
          if(!pin)scope='正式回复未核实 · '+(scope||'仅显示可核实记录')
        }
        if(hit&&mode===initial){
          pin=all[hit.position-cursor]
          if(!sameMessage(pin,hit,query))throw new ReadError('命中记录已变化，请重新搜索。')
        }
        // Mount recent context first, or the matched question and its replies.
        from=Math.max(0,(pin?all.indexOf(pin):all.length)-20)
        if (!all.length) stream.append(el('small','暂无可读公开消息，请查看事项活动。'))
        stream.append(...all.slice(from).map(bubble))
        controls()
        body.replaceChildren(article)
        if (pin) jump(stream.querySelector('.pin'))
        else {
          const index=all.map(m=>m.role).lastIndexOf('user')
          jump(stream.children[Math.max(0,Math.max(index,all.length-4)-from)])
        }
        body.onscroll=()=>{ if (body.scrollTop<36) void prepend() }
        updateReader=async version=>{
          if (busy || signal.aborted || document.hidden) return
          busy=true
          try {
            if (version && !worker) q.version=chat.version=version
            const next=await fetchPage(undefined,true)
            if (signal.aborted) return
            hint.textContent=scope
            if (!next) return
            const last=all.at(-1)
            const i=last ? next.messages.map(m=>(m.role==='user')===(last.role==='user') && m.at===last.at && m.text===last.text).lastIndexOf(true) : -1
            if (last && i<0) {
              latest.textContent='重新读取'
              latest.onclick=()=>void load()
              return
            }
            const added=next.messages.slice(i+1)
            if (!added.length) return
            if (!all.length) stream.replaceChildren()
            all.push(...added)
            stream.append(...added.map(bubble))
            latest.hidden=false
            latest.textContent='新消息 ↓'
            latest.classList.add('fresh')
          } catch(e) {
            if (!signal.aborted) hint.textContent=worker?'未核实更新 · 保留上次记录':'更新失败 · 当前内容已过期'
          } finally { busy=false }
        }
        return
      }
      if (signal.aborted) return
      body.replaceChildren(article)
      body.scrollTop=0
      article.querySelector('.event.pin')?.scrollIntoView({block:'start'})
    } catch(e) {
      if (signal.aborted) return
      error(e,()=>{
        known=undefined
        selected=mode
        void start()
      })
      const w=mode.startsWith('work-') && d.workers[Number(mode.slice(5))]
      if (w && w.report) body.append(disclosure('执行报告摘要',w.report))
    }
  }
  void start()
}
