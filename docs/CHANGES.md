# v1.15.2

这次补丁让安装、升级和核对来源更直观。已在使用 v1.15.1 的用户无需更改设置或另装一份。

- 新增 Orca 社区目录入口、图标、封面和项目预览。社区插件由机器检查，未经人工审核。
- 新增免终端中文图文指南，介绍 Git 和 ZIP 安装、来源识别、本机权限、侧栏操作与回退。
- 正式版本由 GitHub Actions 在测试、插件校验和两次干净构建一致后发布。运行代码与授权范围沿用 v1.15.1。

## 安装与更新

需要 Orca 1.4.319 或更高版本。社区目录可能稍晚同步，请核对版本。使用 Git 时可在设置 → 插件 → 添加插件 → 从 Git 网址粘贴本发布页地址指定版本。文件夹安装请下载下方安装 ZIP，解压后选择直接包含 orca-plugin.json 的 bot-activity 文件夹。

Git 与社区版共用 qinhao06.bot-activity，文件夹版为 local.bot-activity。只选一种来源。插件以 trusted-worker 运行，有当前系统用户的本机访问能力，另有 settings:own 和 agent:read 两项 Orca API 权限。请审查来源后自行决定是否批准。

[与 v1.15.1 比较](https://github.com/Qinhao06/BotActivityPanel/compare/v1.15.1...v1.15.2)
