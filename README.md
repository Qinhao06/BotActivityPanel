# BotActivityPanel · Bot 执行看板

<a href="https://orca.dev/plugins/qinhao06/botactivitypanel"><img src="docs/install.png" alt="在 Orca 中查看并安装 Bot 执行看板" width="268"></a>

[免终端图文安装](docs/INSTALL.md) · [从 ZIP 安装](https://github.com/Qinhao06/BotActivityPanel/releases/latest) · [Orca 社区目录](https://orca.dev/plugins/qinhao06/botactivitypanel)

点上方按钮，在目录页选择 **Open in Orca**，再核对插件、版本和权限。社区插件未经人工审核，安装需要你确认完全访问权限。若无法唤起应用，在 Orca 设置 → 插件 → 添加插件 → 从 Git 网址粘贴下面的地址。

```text
https://github.com/Qinhao06/BotActivityPanel.git
```

在 Orca 侧栏看哪些 Bot 等你决定、哪些工作正在进行、最近交付了什么。展开事项可沿时间线看派发与子任务，或用原话查找对话。

[下载 v1.15.2](https://github.com/Qinhao06/BotActivityPanel/releases/tag/v1.15.2) · [与 v1.12.1 对比](https://github.com/Qinhao06/BotActivityPanel/compare/v1.12.1...v1.15.2) · [MIT 许可](LICENSE)

| 动态与待办 | 项目会话 | 事项时间线 |
| --- | --- | --- |
| ![浅色动态页展示待决定的封面和进行中的图鉴](docs/board.png) | ![深色项目页展示两个工作区和关联事项](docs/project.png) | ![图鉴的主线与校对子任务按时间先后排列](docs/timeline.png) |

三张截图均来自仓库内的模拟预览，人物、项目和文件均为虚构示例。

## v1.15.2 更新

新增社区目录封面、预览、安装入口和[图文指南](docs/INSTALL.md)，补齐可复验的标签发布流程。原有执行逻辑与权限不变。目录同步可能晚于 GitHub，指定版本可用发布页链接。

### 从 v1.12.1 升级

与 v1.12.1 相比，本次更新保留原有权限，主要改进了以下操作。

- **看结果**。动态页优先显示待决定、等待和进行中的工作。没有待办时仍可回看最近完成的摘要与交付。「交付与附件」支持按类型筛选和回到原事项，区分当前交付、图片、相关材料和旧版，配套的 SHA-256 文件跟随同版 ZIP。
- **找原话**。跨页查找事项标题、摘要、附件名和可读的会话正文，支持连续中文及中英文混合短语。点消息片段定位，返回时继续原来的筛选和阅读位置。
- **看谁在做**。事项时间线自上而下从早到晚，交织主线、并行派发、子 Worker 和完成记录。点可读节点查看对应执行对话。续派记录按轮次区分，不计作新子任务。首页最近完成仍按结束时间倒序显示。
- **切换项目**。项目名与状态点相邻，窄栏按整个项目换行，长名称可悬停查看。项目页也能回看历次事项。

## 命令行安装与升级（可选）

需要 **Orca 1.4.319 或更高版本**，并能使用对应的本机 Orca CLI。主要在 macOS 验证。运行时由 Orca 加载 TypeScript，无需安装 npm 依赖。

示例命令使用 macOS 的终端。若已设置 `ORCA_CLI_COMMAND`，可用该变量指向的可执行文件代替 `orca`。Linux 通常使用 `orca-ide`。

### 从 GitHub 安装

```sh
orca plugin install Qinhao06/BotActivityPanel@v1.15.2 --json
```

也可以省略版本，让 Orca 选择最新的正式版本标签。安装需要 Git 能读取此公开仓库。Orca 从仓库所有者 Qinhao06 推导发布者。首次安装会要求确认代码执行权限。请先阅读下方说明，核对来源、版本、权限及代码，再自行决定是否执行本机返回的 `error.data.command`。不要复用其他机器或旧版本的批准指纹。

安装后在侧栏点击机器人图标。通过 `orca plugin list --json` 检查来源和版本。若已从这个 GitHub 仓库按版本标签安装 v1.12.1，可用以下命令更新到最新正式标签。

```sh
orca plugin update qinhao06.bot-activity --json
```

升级前保留旧包。需要固定版本时使用带版本号的安装命令，核对提示后再批准。仅需卸载 GitHub 版时执行 `orca plugin uninstall qinhao06.bot-activity --json`。

### 从发行包安装

从 [Release](https://github.com/Qinhao06/BotActivityPanel/releases/tag/v1.15.2) 下载 `bot-activity-1.15.2.zip` 和同名的 `.zip.sha256` 文件，放进同一个空目录。校验显示 OK 后再解压，选择包含 `orca-plugin.json` 的目录。

```sh
shasum -a 256 -c bot-activity-1.15.2.zip.sha256
unzip bot-activity-1.15.2.zip
orca plugin inspect ./bot-activity --json
orca plugin install ./bot-activity --json
```

文件夹安装的键是 `local.bot-activity`，与 GitHub 安装的身份和设置分开。若已有同键本地插件，请先保留旧包，确认要替换后再操作。通常只需选择一种来源。升级文件夹版时请将新包解压到新目录，核验后从该目录重新安装。直接更新原目录只会读取原来源。旧版可从 [v1.12.1](https://github.com/Qinhao06/BotActivityPanel/releases/tag/v1.12.1) 获取。仅在需要移除文件夹版时执行 `orca plugin uninstall local.bot-activity --json`。

## 日常使用

- **找正在运行的任务**。顶部一直显示全局忙碌 Bot 和运行项目。点头像、项目条、数字或菜单切换，点「总览」返回。执行中的主聊、派发和独立项目分开展示。待核实的数据不会计为空闲，≥ 表示已知下限。
- **筛选和查历史**。搜索框左侧显示当前列表的筛选和数量。动态或待办下搜文字会包含历史，选具体状态后只搜对应状态的事项及其执行记录。要同时查 Bot 主聊，请选全部状态。项目视图查当前范围的工作区和会话。输入编号或 #编号可临时跨状态查找，清空或按 Esc 恢复。菜单支持方向键、Enter 和 Esc。
- **读进展**。展开事项可查看最新进展、完成标准、附件和活动。点击会话标题可在面板阅读，返回时保留位置。「打开工作区」仅切到工作区，宿主未必选中指定聊天。「打开主聊」不会发送消息。
- **看搜索范围**。先显示已找到的内容，停下输入后再分批读取会话。按字面匹配，不做语义检索，不搜索文件正文，也不递归扫描所有子任务对话。每个来源最多 24 页，消息命中最多 500 条。显示「部分结果」时可能仍有未读内容，可查看原因并重试。
- **刷新**。进入或恢复可见时读取，状态事件合并后静默刷新，结束后再复查。没有执行事件的事项变动通常要等约 30 秒的定期校准，另加读取耗时。订阅不可用或发现漏报时约每 5 秒检查摘要。Shift 点击刷新可查看当前面板的诊断计数。

## 权限、本机访问和限制

这是独立开发的第三方插件。**trusted-worker 会以当前系统用户身份运行 Node.js 代码**，有该账户在主机上的访问能力。下面两项声明只描述 Orca API 授权范围。请像审查本机应用一样审查源码。

| 声明 | 用途 |
| --- | --- |
| `settings:own` | 读取并监听插件自身的默认 Bot 设置。留空时尝试匹配当前会话，没有匹配时保留目录顺序 |
| `agent:read` | 监听 `agent.status.changed`，触发本机数据复核 |

- Worker 通过参数数组调用本机 Orca CLI，读取 Bot、事项、评论、工作区、执行者和派发信息。只处理可核实的本机对象，不管理远程 Bot。项目和会话按身份匹配，遇到同名、权限不足、归档缺失时可能无法跳转或显示全部历史。
- 头像来自本机 Bot 目录的 `avatar.png`，缺失时用内置图形。按需阅读会话时会查询 CLI 公开消息和执行归档。查看时间线、补全历史或搜索时，若用户已开启本机历史索引，也会核对会话与工作区身份，按需从用户主目录内的 `.codex/sessions` 读取匹配的公开消息。插件不会开启索引。未开启索引、文件过大或记录不完整时，可读内容可能仅限近期消息。
- 面板会按需读取事项活动、附件元数据和文件头，检查来源与格式。macOS 上经核实的 Orca 本机附件中，PDF、PNG、JPEG 可点按预览，ZIP、Markdown、HTML、日志、文本及格式符合要求的 .sha256 仅在访达中定位。插件不代替用户核验 ZIP 校验值。符合条件的 HTTPS 外链需确认后才打开。
- 时间线依据结构化派发归属和可核实的会话记录。原生子智能体需要能与同一轮公开消息唯一关联，缺少独立正文时只展示可核实的信息。无法确认归属、归档不完整或超过读取上限时，时间线和对话可能不全。摘要和附件分类基于规则，请以原记录为准。
- 插件不会主动上传记录、持久化聊天正文索引或修改系统 Hook。面板刷新时会在内存中暂存读取结果，重新打开时可展示两分钟内的最多三条事项标题。截图、屏幕共享及自行导出的日志可能包含个人信息。
- 普通桌面环境以只读为主。用户点击后可打开所属聊天、切换工作区或已核实的终端。只有宿主能确认所属 Bot 会话且用户明确确认时，才允许把已计划改为进行中、把进行中改为已完成。提交前再次校验事项版本和归属。不会自动回答决策或启动新任务。

## 开发与验证

维护者请参阅[发布步骤与失败处理](https://github.com/Qinhao06/BotActivityPanel/blob/main/docs/RELEASING.md)。

建议 Node.js 22、npm 10、Python 3.10+ 和支持插件命令的 Orca CLI。仓库根目录就是插件目录。首次安装开发依赖可能需要联网。已有完整 npm 缓存时，首步可使用 `npm ci --offline --ignore-scripts --no-audit --no-fund`。

```sh
npm ci --ignore-scripts
orca plugin types . --json
npm run typecheck
npm test
npm run bundle
```

- `npm test` 运行 Orca 的清单校验、模拟测试和插件检查。测试不要求个人 Bot、真实事项或会话历史。HTML 视图仍需通过预览或宿主检查。
- `npm run preview` 会打印本机回环地址。打开该地址查看浅色样例，在末尾加 `?dark` 查看深色。预览使用模拟接口，不连接实际 Bot，不执行宿主跳转。按 Ctrl+C 结束。
- `npm run bundle` 使用 Python 标准库生成 `dist/` 下的安装 ZIP 与 SHA-256 文件。只包含清单、运行源码、安装说明、图标、模拟截图和许可证。固定顺序和时间戳，便于复建校验。
- 代码按职责划分。面板入口在 `src/panel.ts`，界面和筛选在 `view.ts`、`board.ts`，摘要和交付分类在 `digest.ts`，检索在 `explore.ts`，派发关系在 `lineage.ts`，刷新在 `lifecycle.ts`，本机接口从 `worker.ts` 进入。提交前检查 `.gitignore` 白名单，新增运行模块时还需更新打包清单。请勿提交本机配置、头像、记录或真实截图。

## 许可

项目采用 [MIT License](LICENSE)。TypeScript、Node.js 类型定义和 undici-types 仅供开发，分别遵循其自身许可，不随运行包分发。Orca 由其开发者提供，需单独安装。
