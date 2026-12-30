# BotActivityPanel · Bot 执行看板

在 Orca 侧栏查看本机 Bot 和项目的运行情况，按负责人处理待办，沿着事项、派发和项目会话阅读上下文。

[下载 v1.12.1](https://github.com/Qinhao06/BotActivityPanel/releases/tag/v1.12.1) · [MIT 许可](LICENSE)

| 总览与待办 | 选中的项目 |
| --- | --- |
| ![浅色看板显示待决定、主聊处理、已计划和独立项目](docs/board.png) | ![深色项目列表显示两个工作区及关联会话](docs/project.png) |

截图来自内置模拟样例。所有名称、图标和事项均为演示内容。

## 安装

需要 **Orca 1.4.319 或更高版本**，并能使用对应的本机 Orca CLI。主要在 macOS 验证。运行时由 Orca 加载 TypeScript，无需安装 npm 依赖。

示例命令使用 macOS 的终端。若已设置 `ORCA_CLI_COMMAND`，可用该变量指向的可执行文件代替 `orca`。Linux 通常使用 `orca-ide`。

### 从 GitHub 安装

```sh
orca plugin install Qinhao06/BotActivityPanel@v1.12.1 --json
```

也可以省略版本，让 Orca 选择最新的正式版本标签。安装需要 Git 能读取此公开仓库。Orca 从仓库所有者 Qinhao06 推导发布者。首次安装会要求确认代码执行权限。请先阅读下方说明，核对来源、版本、权限及代码，再自行决定是否执行本机返回的 `error.data.command`。不要复用其他机器或旧版本的批准指纹。

完成后在侧栏点击机器人图标。可用 `orca plugin list --json` 核对完整的 `pluginKey`。更新和卸载时，将下面的占位符换成列表中该 GitHub 来源的实际键。

```sh
orca plugin update '<pluginKey>' --json
orca plugin uninstall '<pluginKey>' --json
```

两个命令分别用于更新和卸载，请按需执行。标签安装可更新到新版本标签。增加权限时需重新确认。

### 从发行包安装

从 [Release](https://github.com/Qinhao06/BotActivityPanel/releases/tag/v1.12.1) 下载 `bot-activity-1.12.1.zip` 和同名的 `.zip.sha256` 文件，放进同一个空目录。执行校验后解压，选择包含 `orca-plugin.json` 的目录。

```sh
shasum -a 256 -c bot-activity-1.12.1.zip.sha256
unzip bot-activity-1.12.1.zip
orca plugin inspect ./bot-activity --json
orca plugin install ./bot-activity --json
```

文件夹安装的键是 `local.bot-activity`，与 GitHub 安装的身份和设置分开。若已有同键本地插件，请先保留旧包，确认要替换后再操作。通常只需选择一种来源。文件夹版更新时校验并安装新的解压目录。仅在需要移除文件夹版时执行 `orca plugin uninstall local.bot-activity --json`。

## 日常使用

- **找正在运行的任务**。顶部一直显示全局忙碌 Bot 和运行项目。点头像、项目条、数字或菜单切换，点「总览」返回。执行中的主聊、派发和独立项目分开展示。待核实的数据不会计为空闲，≥ 表示已知下限。
- **筛选和查历史**。搜索框左侧显示当前列表的筛选和数量。待办下搜文字会包含历史，选具体状态后只搜对应状态。输入编号或 #编号可临时跨状态查找，清空或按 Esc 恢复。菜单支持方向键、Enter 和 Esc。
- **读进展**。展开事项可查看最新进展、完成标准、附件和活动。点击会话标题可在面板阅读，返回时保留位置。「打开工作区」仅切到工作区，宿主未必选中指定聊天。「打开主聊」不会发送消息。
- **刷新**。进入或恢复可见时读取，状态事件合并后静默刷新，结束后再复查。没有执行事件的事项变动通常要等约 30 秒的定期校准，另加读取耗时。订阅不可用或发现漏报时约每 5 秒检查摘要。Shift 点击刷新可查看当前面板的诊断计数。

## 权限、本机访问和限制

这是独立开发的第三方插件。**trusted-worker 会以当前系统用户身份运行 Node.js 代码**，有该账户在主机上的访问能力。下面两项声明只描述 Orca API 授权范围。请像审查本机应用一样审查源码。

| 声明 | 用途 |
| --- | --- |
| `settings:own` | 读取并监听插件自身的默认 Bot 设置。留空时尝试匹配当前会话，没有匹配时保留目录顺序 |
| `agent:read` | 监听 `agent.status.changed`，触发本机数据复核 |

- Worker 通过参数数组调用本机 Orca CLI，读取 Bot、事项、评论、工作区、执行者和派发信息。只处理可核实的本机对象，不管理远程 Bot。项目和会话按身份匹配，遇到同名、权限不足、归档缺失时可能无法跳转或显示全部历史。
- 头像来自本机 Bot 目录的 `avatar.png`，缺失时用内置图形。按需阅读会话时会查询 CLI 公开消息和执行归档。若用户已开启本机历史索引，也会核对会话与工作区身份，按需从用户主目录内的 `.codex/sessions` 读取匹配的公开消息。插件不会开启索引。未开启索引、文件过大或记录不完整时，可读内容可能仅限近期消息。
- 点击附件后才会请求系统预览。支持 macOS 上 Orca 附件目录中来源和格式可核实的 PDF、PNG、JPEG。不会自动打开外部链接。插件不主动上传记录，不保存聊天日志，也不修改系统 Hook。截图、屏幕共享及自行导出的日志可能包含个人信息。
- 普通桌面环境以只读为主。用户点击后可打开所属聊天、切换工作区或已核实的终端。只有宿主能确认所属 Bot 会话且用户明确确认时，才允许把已计划改为进行中、把进行中改为已完成。提交前再次校验事项版本和归属。不会自动回答决策或启动新任务。

## 开发与验证

建议 Node.js 22、npm 10、Python 3.10+ 和支持插件命令的 Orca CLI。仓库根目录就是插件目录。首次安装开发依赖可能需要联网。

```sh
npm ci --ignore-scripts
orca plugin types . --json
npm run typecheck
npm test
npm run bundle
```

- `npm test` 运行 Orca 的清单校验、模拟测试和插件检查。测试不要求个人 Bot、真实事项或会话历史。HTML 视图仍需通过预览或宿主检查。
- `npm run preview` 会打印本机回环地址。打开该地址查看浅色样例，在末尾加 `?dark` 查看深色。预览使用模拟接口，不连接实际 Bot，不执行宿主跳转。按 Ctrl+C 结束。
- `npm run bundle` 使用 Python 标准库生成 `dist/` 下的安装 ZIP 与 SHA-256 文件。只包含清单、运行源码、说明、模拟截图和许可证。固定顺序和时间戳，便于复建校验。
- 代码按职责划分。面板入口在 `src/panel.ts`，界面和筛选在 `view.ts`、`board.ts`，刷新在 `lifecycle.ts`，本机接口从 `worker.ts` 进入。提交前检查 `.gitignore` 白名单，新增运行模块时还需更新打包清单。请勿提交本机配置、头像、记录或真实截图。

## 许可

项目采用 [MIT License](LICENSE)。TypeScript、Node.js 类型定义和 undici-types 仅供开发，分别遵循其自身许可，不随运行包分发。Orca 由其开发者提供，需单独安装。
