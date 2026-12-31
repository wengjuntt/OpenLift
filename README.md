# OpenLift 升阅 v1.0.3

跨平台本地 Markdown 阅读与编辑工具。Windows 10 / 11 x64 需 .NET Framework 4.8 及 Microsoft Edge WebView2；macOS 13 及以上支持 Apple 芯片和 Intel。

## 启动与编辑

从 GitHub Releases 下载 Windows 单文件 EXE，或完整解压 ZIP 便携包并运行 `OpenLift.exe`。macOS 解压通用版 ZIP 后打开 `OpenLift.app`；该版本未进行 Apple Developer ID 签名或公证，请仅从项目官方 Releases 下载。程序不会自动修改默认打开方式。

- **欢迎页**　左侧可新建、打开文件或逐层浏览本地文件夹。右侧显示最近打开的文档。点击编辑窗口左上角的软件名称可以回到欢迎页，原有标签和未保存的编辑会保留。
- **新建**　按 Ctrl + N，默认打开分屏。按 Ctrl + O 可选择一个或多个本地文件，也可以拖进窗口。再次从资源管理器打开的文档会进入已有窗口。
- **编辑**　在顶部切换「预览」「编辑」「分屏」。双击正文会进入分屏并定位到附近的 Markdown 源码。左侧直接输入，右侧即时预览，拖动中线调整宽度，双击中线恢复等分。
- **格式**　选中文本后右键，第一行是正文和 H1 到 H6，第二行是引用、列表、代码块、公式、表格和分隔线，第三行是行内样式、链接和清除格式。鼠标放在图标上可看到名称。格式操作写入 Markdown 标记。纯文本和代码文件按原文显示。
- **保存**　Ctrl + S 保存，Ctrl + Shift + S 另存为。新文件与另存的副本使用 UTF-8。关闭有修改的文档前会询问是否保存。外部程序改动同一文件时会保留未保存内容，请另存后比较。未保存的内容仅保存在内存中。
- **查找**　Ctrl + F 查找，Ctrl + Shift + B 切换侧栏，Ctrl + / 切换预览与编辑。Ctrl + Tab 切换标签，Ctrl + W 关闭标签。
- **导出**　顶部「导出」可选择 PDF、Word 或 TXT。PDF 使用 A4 页面排版。Word 生成可编辑的 DOCX，支持标题、表格、列表及常用行内样式，公式以 TeX 文本保留，图表转为图片。TXT 导出正文。需要保留 Markdown 标记时用「另存为」。

## 设置与版本

- 「通用」可设置初始视图、阅读位置记忆、分屏同步滚动、行号和最近记录。
- 「外观」可切换白天或黑夜模式，Windows 正文默认使用微软雅黑，设置字体、行距和页面宽度。主窗口的月亮或太阳按钮也能直接切换模式。
- 「赞助」展示圆角支付宝二维码。「关于」包含版本记录。点击版本号旁的抖音、哔哩哔哩小图标可以打开作者主页。
- 自 v1.0.3 起，「检查更新」通过 GitHub Releases 获取签名更新清单并校验下载包 SHA-256。下载完成后提示重启，并在重启前处理未保存的文档。旧版 v1.0.2 需手动下载一次新版。

## 文件与本机数据

支持 Markdown、TXT、日志和常见代码文件，识别 UTF-8、含 BOM 的 UTF-16 和 GB18030。单份文档上限 10 MB。文档目录及子目录内支持 PNG、JPEG、WebP、GIF、BMP、AVIF 图片，每张最大 12 MB。不会自动加载网络图片。网页链接使用系统浏览器打开。

最近打开的 30 个路径、阅读位置和偏好保存在本机 `%LOCALAPPDATA%\OpenLift\Profile` 中。清空最近记录不会删除文件。

## 构建与测试

在 Windows x64 上使用 PowerShell 7、Node.js 及 .NET Framework 自带的 C# 编译器。首次构建从 npm 和 NuGet 获取依赖。退出发布版后在项目根目录执行以下命令。

```powershell
./build.ps1
./tests/run.ps1
```

`src/Viewer.cs` 负责窗口、文件和系统对话框。`src/app.js` 管理标签、视图、设置和保存流程。`src/editor.js` 实现 CodeMirror 编辑器和右键菜单。`src/markdown.js` 解析和渲染 Markdown。`src/export.js` 生成 Word 和 TXT。测试使用独立程序和配置，结果在 `build/lift-test/result.json`。


## macOS 构建

在 macOS（Xcode 命令行工具、Node.js）执行 `npm ci --ignore-scripts --no-audit --no-fund` 与 `bash mac/build.sh`，生成 arm64 / x86_64 通用版 ZIP。需要运行可选启动测试时设置 `OPENLIFT_SMOKE=1`。
