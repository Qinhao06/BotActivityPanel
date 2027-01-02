# 安装 Bot 执行看板

<a href="https://orca.dev/plugins/qinhao06/botactivitypanel"><img src="install.png" alt="在 Orca 中查看并安装 Bot 执行看板" width="268"></a>

用电脑打开上方的 Orca 社区页面，选 **Open in Orca**。这会打开插件详情页。核对版本与发布者，再决定是否安装。社区插件由机器检查，未经 Orca 团队人工审核。

准备好 [Orca 桌面版](https://orca.dev/download) 1.4.319 或更高版本。看板会调用随应用提供的本机 Orca CLI。无需打开终端，也无需安装 Node.js。网络安装需要 Orca 能使用 Git 读取 GitHub，遇到困难可选文件夹方式。

> **只选一种安装方式。** 先打开设置 → 插件 → 已安装，看看是否已有看板。社区和 Git 版标识都是 `qinhao06.bot-activity`，文件夹版标识是 `local.bot-activity`。两种标识的设置相互独立，装两份可能看到两个入口。

## 1　选一个来源

**社区目录**　也可在 Orca 设置（Settings）→ 插件（Plugins）中搜索 **Bot 执行看板**。打开详情，核对发布者 **qinhao06**。如果社区更新稍慢，可等目录同步，或首次安装直接使用 Git 链接。

**从 Git 链接安装**

1. 复制下面一行地址。使用仓库地址会选择最新正式版本标签。

```text
https://github.com/Qinhao06/BotActivityPanel.git
```

2. 在设置 → 插件点 **添加插件（Add plugin）→ 从 Git 网址（From a Git URL…）**。
3. 粘贴地址，点 **继续（Continue）**。核对仓库所有者、版本和提交。若要指定版本，可直接粘贴 [v1.15.2 发布页](https://github.com/Qinhao06/BotActivityPanel/releases/tag/v1.15.2) 的网址。
4. 点 **安装（Install）**，阅读下面的授权说明。

![安装示意图，Git URL 页填入仓库网址后点继续](git.png)

**从 ZIP 文件夹安装**

1. 打开 [正式版下载页](https://github.com/Qinhao06/BotActivityPanel/releases/latest)，在 **Assets** 中选 `bot-activity-版本号.zip`。跳过 Source code 和 .sha256。后者是校验记录，单独打开它不能安装插件。
2. 用系统自带的解压功能解压到新目录。打开里面的 **bot-activity** 文件夹，确认能直接看到 **orca-plugin.json** 和 **src**。
3. 在设置 → 插件点 **添加插件 → 从文件夹（From a folder…）**。填入上一步的完整文件夹路径。在 Mac 访达选中文件夹按 ⌥⌘C 可复制路径。Windows 可右键选择“复制为路径”，粘贴时去掉两端引号。
4. 点 **安装**。保留原目录以备更新。下图中的省略号代表电脑上的实际路径。

![安装示意图，本地文件夹页选中直接包含清单的目录](folder.png)

## 2　核对权限，决定是否信任

![授权前核对示意，检查来源、插件标识和完全访问权限](access.png)

**这是能在本机运行代码的插件。** trusted-worker 以你的系统账户运行，可访问文件、使用网络和启动其他程序。请先查看[公开源码](https://github.com/Qinhao06/BotActivityPanel)和来源。不认识来源、权限与预期不符，或不愿授予这种访问能力时，请取消。

- Orca 的两项 API 授权为读写本插件设置（settings:own）和接收智能体状态变化（agent:read）。它们不限制系统账户本身的能力。
- 看板会按需读取本机 Bot、工作区、事项、会话记录和附件信息。不会主动上传聊天或开启历史索引。屏幕共享前请留意可见的消息和文件名。
- 确认信任后再批准，回到“已安装”检查开关。若宿主要求先启用插件系统，请自行判断是否开启。

## 3　打开侧栏，试试这三件事

下图是看板运行时的模拟数据。安装和权限图均为示意，按钮名称可能随语言和版本变化。

**找待办。** 展开右侧栏，点机器人图标或“Bot 执行看板”。默认动态页先列出需要你决定的事项。点头像只看该 Bot，点“全部 Bot”恢复范围。

![动态页中待确认的封面和开发助手的工作](board.png)

**看项目。** 点头像下的项目名切换范围。点工作区中的会话阅读，点“总览”返回。展开“项目历次事项”查看历史。

![项目切换和工作区会话](project.png)

**查来龙去脉。** 展开事项，沿时间线从上往下看主线和子任务，点可读节点查看对话。也可以输入编号、文件名或一段原话。要看报告或安装包，在筛选菜单选“交付与附件”。

![执行与校对子任务的时间线](timeline.png)

## 更新、回退和常见问题

- **更新**　先确认来源。社区版在设置 → 插件 → 更新（Updates）查看，自动更新可能沿用已批准的访问权，可在插件页的 ⋯ 菜单检查设置。Git 版可查看更新或从相同仓库重新选择目标标签。文件夹版请把新版解压到新目录，从新目录重新安装。出现新权限时请再次核对。
- **回退**　若已安装插件的 ⋯ 菜单提供 Roll back，可选上一版。否则从[发布历史](https://github.com/Qinhao06/BotActivityPanel/releases)选择原来源对应的版本。只想临时停用，可关闭开关。
- **网页没有唤起 Orca**　请在桌面端允许浏览器打开 Orca，或直接用上方 Git 方式。找不到社区目录时检查[目录来源设置](https://orca.dev/docs/plugins/catalogs)。
- **装完看不到按钮**　检查插件系统和已安装项是否启用、是否展开右侧栏、版本是否达标。若看到两份，核对标识后停用多余的一份。
- **看不到数据或只看到部分结果**　先确认 Orca 本机确有 Bot、项目或会话，再清空筛选，刷新或重试。归档、索引、权限或归属证据不足都会限制可读范围。附件预览和访达定位主要支持 macOS。

[Orca 插件使用说明](https://orca.dev/docs/plugins/overview) · [返回看板主页](https://github.com/Qinhao06/BotActivityPanel)
