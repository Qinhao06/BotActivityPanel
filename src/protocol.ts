export type Bot = { id: string; name: string; paused: boolean; chatCount?: number; hasHome?: boolean }
export type Directory = { bots: Bot[]; selected: string; source: string; unreachable: number; incomplete?: boolean }
export type Home = { bot: string; states: string[]; working?: string[]; verified?: boolean }
export type SpaceTarget = { host:'local'; space:string; selector:string }
export type SessionTarget = SpaceTarget & { session:string; kind:'chat'|'terminal'; before?:number; digest?:string }
export type ProjectHistory = {messages:ChatMessage[]; earlier:number; digest:string; limited:boolean; unchanged?:boolean}
export type Task = { session?:string; kind?:'chat'|'terminal'; title: string; agent: string; state: string }
export type Workspace = { route?:SpaceTarget; id: string; name: string; branch: string; bot: string; tasks: Task[]; uncertain: boolean }
export type Project = { id: string; name: string; spaces: Workspace[] }
export type Evidence = {space:string; pane:string; session:string; state:string; bot?:string}
export type Inventory = { evidence?:Evidence[]; pulse?:string; projects: Project[]; homes: Home[]; warnings: string[]; incomplete: boolean }
export type DispatchInfo = {session?:string; stale?:boolean; space:string; state:'working'|'waiting'|'unknown'; progress:string; at:number}
export type Brief = {
  number: number; title: string; status: string; updated: number; version: number
  origins?:Record<string,string>; preview: string; workerCount: number; active: number; refs?: string[]
  chatId?: string; homeChat?: boolean
  readableWorker?:number|false; settled?:boolean; executors?:{ref:string;agent:string;index:number}[]
}
export type Page = { items: Brief[]; next: string; counts: Record<string, number> }
export type Detail = Brief & {
  description: string; doneMeans: string; closeNote: string; wait: string
  context: string; decisions: {question: string; choices: string[]}[]
  workers: { ref?:string; title: string; agent: string; state: string; latest: string; report: string; at: number }[]
  files?: {name:string; key:string; image:boolean}[]
  events: { at: number; kind: string; text: string }[]
  chat: boolean; writable: boolean; limited: boolean
}
export type Target = { bot: string; number: number }
export type HistoryTarget = Target & { chatId:string; version:number; before?:number; digest?:string }
export type DispatchTarget = Target & {version:number;ref:string; before?:number}
export type ActivityPage = {parts:{at:number;kind:string;text:string;continued:boolean}[];next:number;total:number}
export type ChatMessage = { role:'user'|'progress'|'reply'|'final'; text:string; at?:number; images?:string[] }
export type ExecutionHistory = {
  earlier?:number; source:'archive'|'index'; messages:ChatMessage[]; later:ChatMessage[]; limited:boolean
  started:number; settled:number; report:string
}
export type History = {
  turns: ChatMessage[][]
  anchor?:number; digest?:string; earlier?:number; warning?:string; unchanged?:boolean
  match: number
  evidence: string
  limited: boolean
  shortened: boolean
  files: {name:string; key:string}[]
  reports: {title:string; body:string}[]
}
export type Change = Target & { version: number; status: string; confirmed: boolean }
export type Result<T> = { ok: true; data: T } | { ok: false; message: string }
declare module 'orca' {
  interface PluginRequests {
    focusTerminal: { input: SessionTarget; output: Result<boolean> }
    openWorkspace: { input: SpaceTarget; output: Result<boolean> }
    projectHistory: { input: SessionTarget; output: Result<ProjectHistory> }
    itemFile: { input: Target & { version:number; key:string }; output: Result<boolean> }
    inventory: { output: Result<Inventory> }
    avatar: { input: {name: string}; output: Result<string> }
    pulse: { output: Result<string> }
    dispatch: { input: {ref: string; origin?:string}; output: Result<DispatchInfo> }
    resolveChats: { input: {bot:string}; output: Result<Home> }
    directory: { output: Result<Directory> }
    list: { input: { bot: string; cursor: string; filter: string }; output: Result<Page> }
    detail: { input: Target; output: Result<Detail> }
    history: { input: HistoryTarget; output: Result<History> }
    activity: {input:Target & {version:number;offset:number};output:Result<ActivityPage>}
    executionHistory: {input:DispatchTarget; output:Result<ExecutionHistory>}
    executionImage: { input: DispatchTarget & {key:string}; output: Result<boolean> }
    image: { input: HistoryTarget & {key:string}; output: Result<boolean> }
    pdf: { input: HistoryTarget & {key:string}; output: Result<boolean> }
    openChat: { input: Target & {chatId?:string}; output: Result<boolean> }
    change: { input: Change; output: Result<boolean> }
  }
}
