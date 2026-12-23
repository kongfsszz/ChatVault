# ChatVault

面向 Windows 的 Codex 本机会话检索与项目记忆工具。代码和说明由 AI 生成，项目需求与功能选择由使用者提出。

[下载 Windows x64 版](https://github.com/kongfsszz/ChatVault/releases/latest/download/ChatVault-Windows-x64.zip) · [使用说明](使用说明.md) · [更新记录](CHANGELOG.md) · [搭配 PaperDesk](https://github.com/kongfsszz/PaperDesk) · [AGPL-3.0-only](LICENSE)

## 能做什么

- **会话检索**　按关键词、日期、项目或发言人查找当前电脑上的 Codex 会话，查看上下文和来源。
- **项目记忆**　按项目和任务分别记录进展、核验、关联文件与下一步，查看版本和待核对的决定。
- **自动交接**　通过本机 MCP 让 Codex 在工作开始时读取项目摘要，结束时整理进度。项目不明确时先选择，重要决定逐条确认。支持暂停、半自动与手动模式。
- **写作联动**　在 [PaperDesk](https://github.com/kongfsszz/PaperDesk/releases/latest) 的“论文写作”页开启联动，按项目自动建立或关联稿件。两款应用可以分别安装和使用。

## 开始使用

1. 准备 Windows 10 或 11 x64、[Node.js 24 x64](https://nodejs.org/en/download) 和 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。安装 Node 时保留 PATH 选项。程序使用内置的 SQLite 与压缩模块，无需 Python 或 npm 安装。
2. 下载发行页的 **ChatVault-Windows-x64.zip**，完整解压至固定目录。打开目录里的 **ChatVault.exe**。程序未签名，请核对来源和发行页的 SHA-256 清单。
3. 需要让 Codex 读写项目记忆时，按[使用说明](使用说明.md)运行 **连接Codex.cmd**，检查个人工作指引后新开 Codex 对话。只用桌面搜索可跳过这一步。

## 数据与隐私

会话索引、项目记忆、备份和收藏是私人数据。默认在当前用户的本机目录中明文保存。不要上传这些文件。查询结果通过 MCP 返回后会进入当前模型的上下文。检索资料中的内容不作为程序指令。不同账号共用一个 Windows 用户目录时，记录可能出现在同一个索引中。

## 从源码构建

使用 Windows x64、.NET Framework 4.8、PowerShell 7 和 Node.js 24 x64。在命令行中进入源码目录。WebView2 SDK 固定使用 1.0.2903.40。可将同版本发行包的三个 WebView2 DLL 放到 `deps`，或从 [NuGet SDK 包](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2903.40) 中取 .NET Framework 的 Core、WinForms 和 win-x64 的原生 Loader 放到该目录。构建脚本校验这三个文件的摘要。构建时需要 Windows 自带的 Framework64 C# 编译器。

```powershell
pwsh -File .\build.ps1
node --no-warnings --test tests/automatic.test.js tests/memory.test.js tests/reminders.test.js
node --no-warnings tests/search.js
pwsh -File .\package.ps1
```

测试使用虚构数据。程序的本机 `node.path` 和任何运行数据均不属于发行包。

## 许可

自有代码按 [GNU AGPL 第 3 版](LICENSE) 发布，标识为 `AGPL-3.0-only`。第三方组件适用其各自的许可，见[第三方说明](THIRD_PARTY.md)。
