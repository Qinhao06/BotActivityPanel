// Local demo only. No worker, local Bot discovery, real files or credentials.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

function demo() {
  document.documentElement.className = location.search === '?dark' ? 'dark' : ''
  const bots = ['文稿编辑', '开发助手', '音乐笔记', '运动计划'].map((name, i) =>
    ({ id: 'demo' + i, name, chatCount: 1, hasHome: true, paused: false }))
  const homes = bots.map(({ name }, i) =>
    ({ bot: name, states: [i === 1 ? 'working' : 'done'], working: i === 1 ? ['chat-demo1'] : [] }))
  const makeSpace = (id, name, branch, title, state) => ({
    id, name, branch, bot: '', uncertain: false,
    route: { host: 'local', space: id, selector: 'id:' + id },
    tasks: [{ title, agent: 'Codex', state, kind: 'chat', session: 'demo-' + id }]
  })
  const projects = [
    { id: 'atlas', name: '纸上花园', spaces: [
      makeSpace('calendar', '花期日历', 'feature/calendar', '核对春季花期数据', 'working'),
      makeSpace('layout', '图鉴排版', 'feature/guide', '调整图鉴卡片的行距', 'done')
    ] },
    { id: 'samples', name: '练习册', spaces: [
      makeSpace('draft', '练习题', 'main', '整理第五章练习', 'done')
    ] },
    { id: 'notes', name: '示例手册', spaces: [] }
  ]
  const time = new Date().setHours(10, 25, 0, 0)
  const items = [
    ['demo0', 'needs_you', '确定本期专栏封面', '封面用植物线稿，还是手绘水彩？'],
    ['demo1', 'in_progress', '完善图鉴中的季节筛选', '已补充月份标签，正在核对跨季植物。'],
    ['demo2', 'planned', '整理周末合奏曲目', ''],
    ['demo0', 'done', '完成三月专栏初稿', '文字校对完成。'],
    ['demo3', 'canceled', '安排周末室外练习', '']
  ].map(([bot, status, title, preview], i) => ({
    bot, number: 101 + i, version: 1, status, title, preview, updated: i===1?time:time - i * 240000,
    chatId: 'demo-chat', homeChat: true, workerCount: 0, active: 0
  }))
  const minutes = n => time - n * 60000
  const worker = { ref:'ctx_garden', title:'整理花期数据', state:'working', agent:'codex', latest:'核对花期标签', report:'', at:time }
  const branch = { mode:'work-0', segment:0, depth:2, name:'子线 1.1 · 校对', parent:'执行 1 · 图鉴', lane:2, branch:'ctx_review' }
  const root = { mode:'work-0', segment:0, depth:1, name:branch.parent, parent:'主线', lane:1 }
  const points = [
    { at:minutes(14), kind:'创建事项', text:'整理四季花期索引。', event:'e1', mode:'activity' },
    { ...root, at:minutes(12), kind:'派发 · 执行中', text:'合并季节筛选和月份标签。' },
    { ...branch, at:minutes(9), kind:'派发', text:'检查早春和晚春分界。' },
    { ...branch, at:minutes(4), kind:'完成', text:'已校对十二种花的记录。' },
    { ...root, at:time, kind:'进展', text:'正在检查跨季植物。' }
  ]
  const chat = [
    { at:minutes(15), role:'user', text:'图鉴可以按季节筛选吗？' },
    { at:time, role:'progress', text:'已补充月份标签，正在核对跨季植物。' }
  ]
  for(const item of items){
    const assigned=item.number===102, done=item.status==='done'
    item.chatId='chat-'+item.bot
    item.revision='sample-'+item.number
    item.digest={summary:item.preview,caption:done?'结果':'进展',timeline:[],at:item.updated,assets:done?
      [{name:'spring.pdf',label:'查看 PDF',key:'sample',group:'交付物'}]:[]}
    if(assigned)Object.assign(item,{workerCount:1,active:1,refs:[worker.ref],direct:[worker.ref],searchWorkers:[{ref:worker.ref,index:0}]})
  }
  const ok = data => ({ ok: true, data })
  window.orca = {
    host: { has: () => false, call:async()=>({opened:false}) },
    on: () => ({ dispose() {} }),
    settings: { onDidChange: () => ({ dispose() {} }) },
    plugin: { async request(name, q) {
      switch (name) {
        case 'previous': return ok({rows:[],at:0})
        case 'threads': return ok(q.bot==='demo1'?[{bot:q.bot,chatId:'chat-demo1',home:true,title:'图鉴'}]:[])
        case 'thread': return ok({messages:chat,earlier:0,digest:'garden',limited:false})
        case 'traces': return ok(q.refs.map(ref=>({ref,space:'calendar',session:'demo-calendar',started:minutes(12)})))
        case 'dispatch': return ok({space:'calendar',session:'demo-calendar',state:'working',progress:worker.latest,at:time})
        case 'summaries': return ok(q.items.map(s=>items.find(i=>i.bot===s.bot&&i.number===s.number)?.digest||null))
        case 'lines': {
          const assigned=q.number===102
          return ok({workers:+assigned,children:+assigned,rounds:0,active:+assigned,finished:+assigned,native:0,partial:false,
            points:q.summary?[]:assigned?points:[{kind:'创建事项',text:'',at:minutes(20)}]})
        }
        case 'executionHistory': return ok({source:'archive',started:minutes(12),settled:q.branch?minutes(4):0,limited:false,
          report:'',earlier:0,later:[],messages:points.filter(p=>p.mode==='work-0'&&p.branch===q.branch)
            .map(p=>({at:p.at,text:p.text,role:p.kind==='完成'?'final':'progress',verifiedFinal:p.kind==='完成'}))})
        case 'directory': return ok({ bots, selected: '', source: '演示', unreachable: 0 })
        case 'inventory': return ok({ projects, homes, warnings: [], incomplete: false, pulse: 'demo' })
        case 'avatar': return ok('')
        case 'pulse': return ok('demo')
        case 'list': return ok({ items: items.filter(i => i.bot === q.bot), next: '', counts: {} })
        case 'detail': {
          const item = items.find(i => i.number === q.number && i.bot === q.bot)
          return ok({ ...item, description: '', doneMeans: q.number===102?'确认植物的月份标签与季节一致。':'确认并记录最终方案。', closeNote: '',
            wait: '', context: '', decisions: [], workers: item.number===102?[worker]:[], events: [], chat: true, writable: false })
        }
        case 'activity': return ok({ parts: [{ kind: '创建事项', text: q.number===102?points[0].text:'已记录示例进度。', at: points[0].at }], anchor:0, total: 1, next: 0 })
        case 'history': return ok({ match: 0, evidence: '模拟对话', turns: q.number===102?[chat]:[[
          { role: 'user', text: '请整理当前进度。' }, { role: 'final', text: '已整理演示内容。' }
        ]], files: [], reports: [], limited: false, shortened: false })
        case 'projectHistory': return ok({ digest: 'sample', unchanged: !!q.digest, earlier: 0, limited: false,
          messages: [{ role: 'user', text: '核对一下示例数据。' }, { role: 'reply', text: '已检查月份标签。' }] })
        default: return { ok: false, message: '演示模式不连接宿主。' }
      }
    } }
  }
}

const modules = new Map()
for (const name of ['panel', 'picker', 'board', 'view', 'model', 'styles', 'lifecycle', 'reader', 'diagnostics', 'stream', 'explore']) {
  const file = new URL('../src/' + name + '.ts', import.meta.url)
  modules.set('/' + name, ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
  }).outputText)
}
const server = createServer((req, res) => {
  const path = req.url.split('?')[0]
  if (req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(403).end()
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  if (path === '/') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res.end('<!doctype html><meta charset="utf-8"><title>看板演示 · 模拟数据</title><body><script>(' +
      demo + ')()</script><script type="module" src="/panel"></script>')
  }
  if (!modules.has(path)) return res.writeHead(404).end()
  res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
  res.end(modules.get(path))
})
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'))
