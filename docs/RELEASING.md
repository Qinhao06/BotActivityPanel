# 维护者发布步骤

[验证与发布记录](https://github.com/Qinhao06/BotActivityPanel/actions/workflows/release.yml) · [Orca 目录规则](https://orca.dev/plugins/add) · [插件状态](https://orca.dev/plugins/qinhao06/botactivitypanel)

## 准备

1. 使用公开仓库的最新 main。检查工作区、远端提交、已有标签和发行版。新版本应高于所有正式标签，使用三段数字，如 1.2.3。旧标签、旧包和校验值保持不动。
2. 同步修改 orca-plugin.json、package.json、package-lock.json（含根包）、README 和安装教程。把本版中文说明写入 docs/CHANGES.md，第一行写 `# v版本号`。安装按钮、图文教程入口和实际 ZIP 摘要由脚本自动加入发行说明。
3. 保持 `orca-plugin` 主题、MIT 许可及仓库所有者身份。不要写入个人配置或显式 publisher。新增公开文件需在 .gitignore 中逐个列出，运行包仅含 scripts/bundle.py 指定的文件。仅使用虚构示例，检查 Git 暂存内容、作者邮箱、图片元数据和 ZIP 条目。不要提交凭证、真实路径、聊天、附件或运行日志。
4. 按 README 做本机验证，再运行 `python3 scripts/release.py test`。核对权限、版本和干净构建，检查预览、安装指南及链接。更新工作流中的 Orca CLI 时，请同时核验官方发行包的固定版本、平台及 SHA-256。GitHub Actions 使用完整提交固定依赖，更新时也要复核来源。

## 先推主分支，通过后再打标签

以下命令在已提交、已审核的公开仓库根目录运行。请先确认当前分支为 main。若远端发生变化，先检查并整合，不要强推。

```sh
git push origin main
gh run list --workflow release.yml --branch main
```

查看本次提交的 **verify** 结果，主分支推送只验证、不发行。确认通过后运行以下命令。若已有同名标签或发行版，停止并检查现状。

```sh
git fetch origin --tags
version=$(node -p "require('./orca-plugin.json').version")
tag="v$version"
git tag -a "$tag" -m "BotActivityPanel $tag" &&
python3 scripts/release.py source Qinhao06/BotActivityPanel "refs/tags/$tag" "$(git rev-parse HEAD)" &&
git push origin "refs/tags/$tag"
```

以上命令先创建本地标签，通过来源与版本检查后才推送。

## 核验结果

- 标签推送仅接受本仓库 main 当前提交上新建、版本一致且递增的正式标签。验证作业仅有读取权限，安装锁定的开发依赖，不执行依赖安装脚本。官方 CLI 校验压缩包摘要后在临时目录使用，无需启动服务。类型检查、模拟测试、插件校验、两份干净树逐字节重建和解压校验通过后才交接产物。
- 发布作业仅在验证通过后取得仓库内容写权限，不检出或运行项目代码。它会复核三个文件的摘要、主分支、标签和已有版本。两份资产先进入草稿，GitHub 返回的名称、状态和摘要均符合预期，且提交仍一致后才转正式版并设为 Latest。仅用作业自带令牌，无需个人令牌。
- 检查 Actions 结果、正式版页面、安装链接与两份下载。重新克隆、离线复建并比对下载摘要。Orca 社区目录独立抓取，索引可能滞后。核对版本、提交、源码内容哈希和预览。机器检查不代表人工审核。

## 失败处理

网络失败且没有草稿或正式版时，核对标签与主分支后可在 Actions 中重跑**全部作业**。产物按运行尝试编号隔离。若已有草稿，自动流程会拒绝覆盖。请核对失败日志、标签、草稿及两份资产，先人工处理未公开的失败草稿，再决定是否重跑。不得绕过验证直接公开。已发布的版本不要移动标签或替换资产，修正代码需使用新的补丁版本。
