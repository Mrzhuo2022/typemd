# TypeMD

[![CI](https://github.com/Mrzhuo2022/typemd/actions/workflows/ci.yml/badge.svg)](https://github.com/Mrzhuo2022/typemd/actions/workflows/ci.yml)
[![版本](https://img.shields.io/github/v/release/Mrzhuo2022/typemd)](https://github.com/Mrzhuo2022/typemd/releases)
[![许可证](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

TypeMD 是一款使用 Electron 和 CodeMirror 6 编写的本地 Markdown 桌面编辑器。文件以 UTF-8 纯文本保存在原位置，默认不加载网络内容，界面为中文。它以 Typora 的功能为参照，但属于独立实现，二者没有关联。

![TypeMD 主界面](docs/images/editor.png)

## 功能一览

- 所见即所得的编辑，随时用 Ctrl+/ 切换到源码模式检查和修改原始 Markdown。
- 表格、KaTeX 公式与自动编号、Mermaid 图表、脚注、任务列表、GitHub 风格提示块，以及带缩进、注释和行号工具的代码块。
- 原始 HTML 直接渲染，文档目录内的音视频可以播放；网络内容默认不加载，可按偏好开启。
- 图片单击放大、调整尺寸、批量整理到资源目录，支持 PicGo 上传。
- 导出 PDF、HTML、Word 和长图，导入 Word 与 HTML；可选安装 Pandoc 后转换为更多格式，并支持自定义命令。
- 文件保护：原子写入、磁盘冲突检测、崩溃后草稿恢复、本地版本历史和崩溃日志。
- 非 UTF-8 文件可选择编码打开，保存时默认写为 UTF-8，也可选择保留原编码。
- 文件树、大纲、快速打开、文件夹正文搜索和拼写检查。
- 四套主题与跟随系统模式、专注和打字机模式、可自定义的快捷键、可导入 CSS 主题。
- 支持 Windows 和 Linux，Windows 另有解压即用的便携版。

## 下载与安装

前往 [Releases](https://github.com/Mrzhuo2022/typemd/releases) 下载对应平台的安装包。

| 平台 | 产物 | 说明 |
| --- | --- | --- |
| Windows x64 | `TypeMD.Setup.x.y.z.exe` | NSIS 安装程序，可选择安装目录。构建未使用代码签名证书，首次运行可能出现系统提示 |
| Windows x64 便携版 | `TypeMD-x.y.z-win-x64-portable.zip` | 解压即用，不需要安装和管理员权限。设置、草稿和日志保存在程序旁的 `data` 文件夹，整个文件夹可以移动；所在位置无法写入时改用用户数据目录。不注册文件关联 |
| Linux x64 | `TypeMD-x.y.z.AppImage` | 需要桌面环境与 Electron 运行库（GTK、NSS、NSPR） |

Linux 产物主要在无界面和虚拟环境中验证，真机上的字体渲染和输入法表现可能不同，详见[验证记录](docs/verification.md)。

## 从源码运行

需要 Node.js 24 和 npm。首次安装需要联网下载依赖与 Electron。

```sh
git clone https://github.com/Mrzhuo2022/typemd.git
cd typemd
npm ci
npm start
```

`npm start` 会先打包渲染层再启动应用。打包与类型检查：

```sh
npm run build        # 打包渲染层到 dist/
npm run check        # TypeScript 类型检查
npm run format       # 用 Prettier 统一格式
```

## 测试

桌面测试通过 Playwright 驱动真实的 Electron 窗口，使用临时的用户目录和文档，不会改动你的文件。完整测试约需几分钟。

```sh
npm test
```

Linux 无界面环境可用 `xvfb-run -a npm test`。设置 `TYPEMD_PANDOC` 为 Pandoc 3 或更高版本可执行文件的路径，才会运行 Pandoc 相关用例；设置 `TEST_EXECUTABLE` 为已打包程序的绝对路径，可以用同一套测试复测发行包。更多说明见[贡献指南](CONTRIBUTING.md)。

## 构建发行包

```sh
npm run pack                        # 当前系统的解包目录
npm run dist -- --publish never     # 当前平台的安装包
npm run dist:linux                  # 在 Windows 上交叉生成 Linux x64 压缩包，需要 Python 3
npm run dist:portable               # 生成 Windows 便携版压缩包，需要 Python 3
npm run notices                     # 重新生成第三方许可清单
```

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) 在每次推送和合并请求时运行类型、格式与第三方许可检查（Ubuntu），在 Windows 与 Ubuntu 上运行桌面测试，并在 Ubuntu 上用 LibreOffice headless 打开导出的 DOCX 校验转换结果；[`.github/workflows/desktop.yml`](.github/workflows/desktop.yml) 在推送 `v*` 标签时构建两个平台的产物。

## 详细功能

[打开代码练习](docs/samples/代码练习.md) · [打开表格与选区练习](docs/samples/表格与选区练习.md) · [打开写作练习](docs/samples/写作练习.md) · [逐项对照 Typora 官方说明](docs/typora-comparison.md) · [查看实测数据和限制](docs/verification.md)

### 编辑与导航

- 一般段落中 Enter 开始新段，Shift+Enter 插入单个换行。源码模式下 Enter 只插入一个换行。
- 在正文中移动光标可以查看局部 Markdown 标记。Ctrl 或 Command 加单击可打开链接。右键可以修改链接、移除链接或选择本篇标题。支持常用单行引用式链接和裸网址。
- 标题锚点与 Typora 1.9 和 GitHub 一致：转为小写，空白变成连字符，en 破折号变成两个、em 破折号变成三个连字符，其余标点和 ASCII 符号去掉，重名标题依次加 `-1`、`-2`。因此 `[见下](#hello-world)` 可以跳到标题 `Hello, World!`，导出的 HTML 也使用同样的 id。
- Ctrl+P 可按文件名模糊搜索。输入 `#` 加标题片段，在当前文档内跳转。按方向键选中结果，Enter 打开。
- 在大纲里单击箭头折叠章节，右键可选择整个章节、复制标题链接、全部展开或折叠。输入 `[TOC]` 单独成行生成目录。超过 120 项时可在目录内滚动，用 Home、End、方向键和翻页键跳转。
- 查找和替换支持区分大小写、全词和正则表达式。按 Enter 或 Shift+Enter 前后跳转，Esc 关闭查找栏，F3 或 Shift+F3 继续查找。正则替换支持 `$0`、`$1`、`$<name>` 和 `\n`。全部替换可以一步撤销。
- 正文中按 Ctrl+D 选择光标所在词，Ctrl+Shift+D 删除词。中文使用系统分词。Ctrl+L 选择当前句，Ctrl+Alt+Shift+L 删除当前句。在代码块、公式块和源码模式中按行操作。
- 在「编辑」菜单可删除整个段落或块，也可删除光标所在的样式范围。后者会连同文字一起移除。要保留文字并清除格式，请按 `Ctrl+\`。
- Alt+↑ 和 Alt+↓ 上移或下移当前内容。正文中移动的是整个段落、标题、列表项或代码块，相邻的列表项互换位置，连续编号的有序列表会自动交换序号。光标跟随移动的内容。代码块和公式块内按行移动，不会越过围栏标记。源码模式下按行移动。
- 列表中的 Tab 和 Shift+Tab 会连同子项一起调整层级，按顺序编号的同级项目会重新编号。Ctrl+Enter 可以切换当前任务或一组选中任务的完成状态。
- 「段落 → 提示块」把光标所在的段落变成 GitHub 风格的提示块（`> [!NOTE]`），再次执行恢复为普通段落；光标在引用块里时，整段引用变成提示块。类型词可以直接改成 TIP、IMPORTANT、WARNING 或 CAUTION。
- 勾选任务会直接修改原文。将鼠标停在脚注标号上可预览正文，也能补充缺失的定义。按 Ctrl 或 Command 并单击标号跳到脚注，单击脚注旁的回转箭头返回对应引用。
- 点击左下角拼写按钮或使用「编辑 → 拼写检查」。默认关闭。Windows 和 Linux 首次选择语言可能需要联网下载词典。右键单击有拼写提示的词可选择建议或加入词典。个人词典的移除操作即时生效。[查看设置](docs/images/spelling.png)。
- 点击右下角字数，即可在当前位置查看选区与全文统计。单击面板外关闭。点击其中任一行切换显示，阅读速度可在偏好设置中调整。
- 文件树支持新建、复制、重命名、拖动到其他文件夹、撤销最近一次移动或重命名。右键菜单可以置顶常用文件夹或将文件移到回收站。「文件夹选项」菜单可以显示隐藏文件和文件夹，也可以列出图片等非 Markdown 文件；这些文件单击时在文件管理器中显示，不会被当作文档打开。`node_modules` 始终不显示。
- 在「偏好设置 → 编辑器」提供智能引号、破折号和省略号。默认关闭。「仅排版」会保留文档里的原始符号，阅读和带样式导出时显示排版符号。「输入时转换」会修改新输入的文字，可按 Ctrl+Z 退回刚才键入的符号。可选 “”、「」 和 «»。代码、公式、YAML 以及源代码模式不做输入转换。
- 在「偏好设置 → 编辑器」可开启 Markdown 符号配对。输入星号、下划线、反引号或美元符号会补齐另一侧。也可选中文字后按两次等号添加高亮。源码视图、代码块不启用这项配对。
- 再次按 Ctrl+B 可在加粗范围末尾退出加粗。选中多个段落后加粗，会保留标题、列表前缀和段落之间的空行。Ctrl+\\ 可清除选区或当前行的常见样式。

### 表格

- 单击表格单元格编辑，Tab 移动到下一格，Enter 移动到下一行，Esc 取消。在单元格内按 Ctrl+Enter 插入下一行，Ctrl+Shift+Backspace 删除当前数据行。按住 Alt 单击单元格可编辑行列和对齐。
- 在表格里按 Ctrl+E 全选单元格文字，Ctrl+L 选中一行。按 Ctrl+C 复制该行，可直接粘贴到电子表格。上下方向键切换行，光标在单元格文字边缘时可用左右键切换列。
- 点击表格左上方的网格图标，再用「选择尺寸」选择最多 6 列、10 个数据行。更大的表格可以输入行列数。表格工具栏最右侧的按钮删除整张表，Ctrl+Z 可以撤销。
- 表格左边缘与上边缘的拖动手柄可以移动数据行和列。在单元格粘贴带制表符的多列文本可展开为矩形区域。工具栏可调整对齐和行列数，右键可以复制行列或将表格复制为制表符分隔文本。
- 先单击一个单元格，再 Shift+单击另一个单元格（或用 Shift+方向键扩展）可选择矩形区域。Ctrl+C 复制为制表符分隔文本，Delete 或 Backspace 清空选中数据格（表头不受影响），一次 Ctrl+Z 全部撤销；Esc 或单击其他单元格退出选择。Markdown 管道表格不支持合并单元格。

[表头工具栏](docs/images/table.png) · [整行选择](docs/images/table-selection.png) · [尺寸选择网格](docs/images/table-size.png)

### 代码块

- 用三个反引号加语言名开始代码块。块内 Ctrl+A 先选代码，再按一次选全文。Ctrl+Enter 离开代码块。
- 在代码块内右键，或点击右下角「⋯」，可自动缩进整块、切换行注释、选择代码和显示行号。选中部分代码再缩进，只修改选中行。按 Ctrl+Alt+/ 可切换注释。需要先选择有缩进或注释规则的语言。[查看代码菜单](docs/images/code-tools.png)。
- 代码块默认自动折行。在代码块菜单或「偏好设置 → 编辑器」关闭「代码块自动换行」后，长行在代码块内单独横向滚动，语言选择和工具栏留在原位。光标移出可视范围时会自动滚动跟随，Home、End 定位到整行首尾。
- 「偏好设置 → 编辑器」的「默认代码语言」可固定一种语言或沿用上次使用，「应用默认代码语言」可选择仅菜单和快捷键或仅手动输入围栏。手动指定的语言始终优先，自动补上的语言可按退格移除。
- 在「偏好设置 → 编辑器」可启用 Shift+Tab 自动缩进。代码块右下角的语言选择器支持输入过滤、方向键选择、回车或 Tab 确认和 Esc 取消。

### 公式与图表

- 单击公式或 Mermaid 图表可编辑源码，实时预览在下方显示。单击「完成」返回排版视图。光标进入行内公式时上方显示预览。可在「偏好设置 → 公式与图表」关闭预览、禁用行内公式，或启用宽松的美元符号识别。同一处还可开启 LaTeX 和 GitHub、GitLab 的定界符写法：行内 `\(…\)`、单独成行的 `\[…\]` 和 ```` ```math ```` 代码块，输入 `\[` 后回车会自动补上 `\]`。默认关闭，关闭时按普通文本和代码块显示。
- 「偏好设置 → 公式与图表」的「公式块编号」可选关闭、LaTeX 规则或全部编号。LaTeX 规则只给 equation、align 等环境编号，已写 `\tag{…}` 的公式保持原样。公式里的 `\label{名字}` 不会显示，正文的 `\ref{名字}` 和 `\eqref{名字}` 在任何模式下都会解析成对应编号，找不到时显示问号。编号在停止输入后随文档分析更新。Word 导出会把编号作为文字放在公式后面，align 等多行环境在 Word 中仍保留 TeX 文本。

[公式预览](docs/images/math.png) · [表格、公式与图表](docs/images/blocks.png)

### 图片与原始 HTML

- 可拖入或一次选择多张图片。粘贴剪贴板图片时，先保存文档，图片随后写入文档旁的 `文件名.assets` 目录。编辑区不联网加载远程图片。
- 单击正文中的图片可在整个窗口查看，再点图片或右下角按钮在适应窗口和实际大小之间切换，按 Esc 或点击图片以外的区域返回。按住 Ctrl 或 Shift 单击进入图片源码，右键仍可修改路径、标题和尺寸。无法读取的图片单击后直接进入源码。
- 右键单击图片可编辑路径、标题、替代文字和尺寸。指定尺寸会写入带宽度、高度或缩放比例的 HTML 图片标签。恢复原始大小会转回 Markdown 语法。进入「管理图片」可批量复制到资源目录并统一改写链接。支持 YAML 中的 `typora-root-url`，在偏好设置里可允许 `typora-copy-images-to` 指定文档下的子目录。上传需要单独运行 PicGo，确认上传后将所选图片路径交给本机 PicGo 服务。
- 原始 HTML 直接渲染：`<details>` 可折叠，`<b>`、`<u>`、`<mark>`、`<span style="…">` 等行内标签按样式显示，`&copy;` 之类的实体显示为字符，文档目录内的 `<video>`、`<audio>` 可以播放。脚本、样式表和表单控件保留为源码，注释只显示为「注释」占位，类名、id 和与排版无关的 CSS 不会进入编辑器。`<div>`、`<details>` 等容器若把 Markdown 包在中间，首尾标签会隐藏，其中的列表和公式照常渲染。单击已渲染的 HTML 进入源码，Ctrl 单击其中的链接打开地址。
- 网络音视频和 `<iframe>` 默认只显示占位或不加载，不会发起请求。在「偏好设置 → 图片」开启「加载远程嵌入内容」后，新打开的窗口会直接加载它们：`<iframe>` 只接受 https 地址，在沙箱中运行，不能跳出页面；网络音视频按需读取。

[调整图片](docs/images/image.png) · [文件树](docs/images/files.png)

### 剪贴板与粘贴

- 普通复制同时准备可读文本和 HTML。选区不超过 100 万个 UTF-16 代码单元时，TypeMD 还会写入专用剪贴板格式，便于应用内粘贴时还原 Markdown。代码、源码模式和超大选区默认复制原文。偏好设置中可以选择将 Markdown 源码用作纯文本，或去除富文本的主题样式。「编辑 → 复制为纯文本」和右键菜单只复制渲染后的文字，表格转为制表符分隔，图片用替代文字表示。
- 粘贴网页和办公软件中的标题、强调、表格和代码，可以生成 Markdown。源码模式、代码块中默认粘贴纯文本。剪贴板兼容性取决于来源软件和操作系统，复杂富文本的布局可能简化。

### 视图与窗口

- 按 F8 进入专注模式。使用 Shift+Enter 换行时，整个段落仍会高亮。拖选多行时，选区所在行一起高亮。
- 按 F9 进入打字机模式。想用鼠标在本页自由定位，可在「偏好设置 → 编辑器」关闭「打字机模式始终居中光标」。此时输入文字会重新居中，鼠标点击和方向键只做必要的滚动。
- 从「视图」选择「无缝窗口」，收起菜单和路径。用左上角的菜单按钮或 F10 展开命令。同一个菜单可以切回标准窗口。Ctrl+Shift+L 单独控制侧边栏。
- 在「视图」菜单可将当前窗口置顶。另开的文档窗口各自控制。窗口的大小、位置、最大化和全屏状态会自动记住，下次启动时恢复。显示器断开导致位置不可见时回到默认大小。
- 在「视图」菜单可放大、缩小或恢复实际大小，也可按住 Ctrl 滚动鼠标滚轮调整正文字号；松开后滚轮恢复文档滚动。
- 在「主题」菜单可导入 CSS，支持常见颜色、字体、`#write` 下的复合、后代与子代选择器（子代 `>` 在导出 CSS 中精确保留，编辑器内按平铺行结构近似为后代匹配）、安全伪类（`:hover`、`:nth-child`、`::marker` 导出、`::selection`）和任意 `--` 自定义属性；含 `var()` 的简写属性与 `@import` 前置的主题也可正常加载。属性值里只允许颜色、计算与渐变函数，外部资源、`url(...)`、`image-set(...)`、`position` 布局、`opacity` 与隐藏文档的规则会被过滤。偏好设置可让 HTML、PDF 和长图导出沿用当前主题。
- Windows 默认使用省内存模式，Linux 默认使用硬件加速。前者减少 JavaScript 堆的空余空间，后者保留常规编译优化并限制新生代增长。可在「偏好设置 → 通用 → 渲染模式」切换，退出全部窗口并重新启动应用后生效。软件渲染会把部分负载转给 CPU，若高分辨率屏幕或图片密集文档滚动不流畅，可改用硬件加速。

![开启无缝窗口、专注模式和打字机模式](docs/images/writing.png)

### 导入和导出

打开[导出练习](docs/samples/导出练习.md)，在「文件」菜单选择导出格式。默认 A4 排版下，原始记录在第一页，计算过程在第二页。「偏好设置 → 导出」会记住纸张、目录和图片等设置。公式、Mermaid、Word 和 HTML 转换模块按需加载。

- 选择「段落 → 插入分页符」，可在 PDF、打印稿和 Word 中另起一页。也能单独写一行 `<!-- pagebreak -->` 或 `<div style="page-break-after: always;"></div>`。在正文里点击分页线可修改源码。
- PDF 可选择 A3、A4、A5、Letter、Legal 纸张、横向排版和 10 至 30 毫米的页边距。标题书签默认开启，页眉文件名和页码默认关闭。直接打印走系统打印对话框。
- PNG 和 JPEG 均可将整篇文档保存为一张长图。宽度可选 640 至 1600 像素，默认 960 像素。JPEG 质量默认 92%。长图超过 32000 像素高或 4000 万像素时会提示改用 PDF 或分段导出。
- 带样式的 HTML 可开启折叠式侧栏目录，窄屏会把目录放在正文上方。无样式 HTML 省略主题和侧栏。HTML 会保留文档中的原始 HTML、远程图片和音视频地址，请留意在外部浏览器打开时可能发出的请求。
- HTML、PDF、打印和 Word 导出都保留原始 HTML，但移除脚本、样式表和注释，内联样式只保留颜色、字体、对齐、边框、尺寸等安全属性。Word 把 `<div>`、`<details>` 等容器按子内容排布，颜色、粗细、下划线和字号会转换，音视频显示为占位文字。PDF 和长图中的音视频同样是占位文字。开启「加载远程嵌入内容」的窗口导出 HTML 时会保留沙箱化的 `<iframe>`，其余情况移除。
- Word 可导出可编辑的分数、根式和上下标，保留常见编号列表、标题跳转、脚注和表格。无法转换的公式会保留 TeX 文本。Mermaid 图表嵌入 SVG 并包含 PNG 兼容图像。
- 选择「文件 → 导入 Word / HTML」，打开后另存为 Markdown。由 TypeMD 导出的图表可以还原为 Mermaid 源码。跨格式转换可能改变空白、脚注编号或强调样式，复杂公式、合并单元格和第三方文档的排版可能简化。请保留原文件。
- 可选装 Pandoc 3 或更高版本。在「文件」菜单进入 Pandoc 格式转换，可以手动选择已安装的程序，或使用 PATH 和 TYPEMD_PANDOC 环境变量。提供 17 种导出选项和 15 种导入选项，包括 EPUB、ODT 和 PPTX。沙盒转换可能跳过外部资源。常用 PDF、HTML、Word 导出无需 Pandoc。
- Pandoc 对话框里的「附加参数」会原样交给 Pandoc，例如 `--toc`、`--reference-doc=模板.docx` 或 `--from=docx+styles`，引号可以括住带空格的路径。填了附加参数的转换在文档所在目录运行，可以引用其中的图片、模板和过滤器；导入时可以自选文件而不限扩展名。「自定义命令」能把当前的格式和参数按名称保存（最多 30 个），下次直接选用。输出文件始终由 TypeMD 管理，`-o` 和 `--output` 会被拒绝，文档内容只通过标准输入传给 Pandoc。

[分页符](docs/images/pagebreak.png) · [导出设置](docs/images/export.png) · [深色源码视图](docs/images/source.png) · [多级列表](docs/images/structure.png) · [查找和替换](docs/images/search.png) · [脚注预览](docs/images/footnotes.png) · [字数统计](docs/images/counts.png) · [偏好设置](docs/images/preferences.png) · [快捷键设置](docs/images/shortcuts.png) · [Linux 窗口](docs/images/linux.png)

## 快捷键

| 操作 | Windows 和 Linux |
| --- | --- |
| 新建、打开、保存、另存为 | Ctrl+N、Ctrl+O、Ctrl+S、Ctrl+Shift+S |
| 快速打开、打开文件夹、查找文件夹正文 | Ctrl+P、Ctrl+Shift+O、Ctrl+Shift+F |
| 大纲、文件列表、文件树 | Ctrl+Shift+1、2、3 |
| 选择样式范围、单词、当前句或行 | Ctrl+E、Ctrl+D、Ctrl+L |
| 复制为 Markdown、粘贴为纯文本 | Ctrl+Shift+C、Ctrl+Shift+V |
| 加粗、斜体、下划线、链接 | Ctrl+B、Ctrl+I、Ctrl+U、Ctrl+K |
| 标题、恢复正文 | Ctrl+1 到 Ctrl+6、Ctrl+0 |
| 表格、代码块、公式块 | Ctrl+T、Ctrl+Shift+K、Ctrl+Shift+M |
| 查找、替换、跳转行 | Ctrl+F、Ctrl+H、Ctrl+G |
| 任务勾选、列表缩进与取消缩进 | Ctrl+Enter、Tab、Shift+Tab |
| 上移、下移一行或段落 | Alt+↑、Alt+↓ |
| 下一个文档窗口、上一个文档窗口 | Ctrl+Tab、Ctrl+Shift+Tab |
| 源码模式、侧边栏 | Ctrl+/、Ctrl+Shift+L |
| 专注、打字机、全屏 | F8、F9、F11 |
| 放大、缩小、实际大小 | Ctrl+Shift+=、Ctrl+Shift+-、Ctrl+Shift+0 |

进入「帮助 → 快捷键一览」，可按名称、分组或按键过滤命令。点击快捷键录入新组合，按 Delete 取消绑定，按 Esc 取消录入。「恢复」可单独还原该项。常用的系统剪贴板与撤销操作沿用默认快捷键。

## 与 Typora 的对比

TypeMD 以 Typora 的官方说明为参照逐项核对了编辑动作、代码与拼写、表格、窗口、资源和文件，结果见[功能对照](docs/typora-comparison.md)。两者仍有差异，例如复杂文档转换、远程图片预览（默认不加载）、第三方主题的完整布局；`<iframe>` 和网络音视频也需要在偏好设置中允许。Typora 是 Abner Lee 的产品，本项目与 Typora 没有关联。性能实测与已知限制见[验证记录](docs/verification.md)。

## 项目结构

| 路径 | 内容 |
| --- | --- |
| `app/` | Electron 主进程：窗口、对话框、磁盘 I/O、Pandoc 调用、日志 |
| `src/` | 渲染层源码、样式和页面模板 |
| `tests/` | 桌面回归测试与辅助脚本，`tests/bench/` 为性能基准 |
| `scripts/` | 打包辅助脚本、文档截图、第三方许可生成 |
| `build/` | 应用图标 |
| `docs/` | 功能对照与验证记录；`images/` 截图，`samples/` 练习文档，`benchmarks/` 性能数据 |

`src/editor.ts` 管理编辑命令和快捷键，`src/live.ts` 处理可视化装饰，`src/windowed.ts` 限定大文件同步解析范围，`src/fences.ts` 增量维护代码块位置，短文档在原有文本上统计，超过 8,192 个 UTF-16 代码单元后由 `src/stats.ts` 在 Worker 中处理。`src/preview.ts` 在正文和图片设置间共用本地预览。首次启动会打开一份可以修改和另存的写作指南，之后可通过「帮助 → Markdown 写作指南」重新打开。

## 文件保护、隐私与安全

- 写入时使用同目录临时文件、刷盘和重命名。普通保存会核对打开时的文件摘要。同一应用内对同一路径的保存会排队。发生磁盘冲突时，可选另存为、覆盖或取消。没有跨进程排他锁。
- 自动保存默认关闭。未保存修改在停止输入后约 0.75 秒写入本地草稿，大文档约 1.8 秒。达到 262,144 个 UTF-16 代码单元的文档会分块写入，完整落盘后才替换旧草稿。异常退出后下次启动可恢复最近一次备份，仍可能丢失最后一次备份之后的输入。
- 「偏好设置 → 保留本地历史」默认关闭。开启后保存前备份磁盘版本，每个文件最多保留 12 版。可在「文件 → 本地版本历史」预览和恢复。
- 草稿和历史使用 Electron 用户数据目录中的 `drafts` 与 `versions` 子目录，存储为本地明文。关闭历史功能不会清除已有历史。最近文件路径和偏好保存在本地浏览器存储中。「帮助 → 关于 TypeMD」显示当前的数据目录；Windows 便携版以程序旁的 `data` 文件夹作为数据目录，设置、草稿、历史和日志都随程序文件夹移动，所在位置无法写入时自动改用系统目录。
- 崩溃和错误记录保存在用户数据目录的 `logs` 子目录，按天分文件，只保留最近 10 天。启动时记录版本、系统和渲染模式；编辑进程异常退出、子进程崩溃、主进程未捕获的异常和编辑器脚本的错误会连同堆栈写入，连续相同的错误只记一次。日志不包含文档内容，只记录当时打开的文件路径。崩溃提示框可以直接打开日志文件夹，「帮助 → 打开日志文件夹」也能到达。
- 编辑器保留 UTF-8 BOM 和常见 LF、CRLF 换行方式。混合换行会统一。非 UTF-8 文件不会自动猜测编码：打开时列出 GBK、Big5、Shift_JIS、EUC-KR、Windows-1252、Windows-1251 和 UTF-16 的解码样例，由你选择显示正确的一项；带字节序标记的 UTF-16 直接打开。保存时默认写为 UTF-8；开启「偏好设置 → 通用 → 非 UTF-8 文件按原编码保存」后保留原编码与 UTF-16 字节序标记，遇到原编码无法表示的字符会拒绝保存且不改动文件。状态栏会标出当前编码，点击可重新选择。文件夹正文搜索包含当前已打开文件的未保存修改，其他文件使用磁盘版本。显示结果后文件版本变化会阻止按旧位置选中文字。搜索会跳过隐藏路径、符号链接、`node_modules` 与大于 16 MiB 的文件，默认先返回 200 处匹配，超过时可点击「加载更多结果」继续获取；搜索接近时间上限时保留已找到的部分结果，并可从读到的位置继续加载。磁盘上的非 UTF-8 文件在能以候选编码严格解码时也参与搜索，编码猜测按常见字符与常见字母对打分；点击结果时仍弹出编码选择并预选搜索所用的编码，确认后定位到匹配处，换选其他编码则只打开、不按旧偏移选中。
- TypeMD 默认不加载网络内容：远程图片不加载，`<iframe>` 与网络音视频需要你明确开启，拼写检查词典下载和 PicGo 上传也都是在你操作时才发生。启动后会在后台向 GitHub 查询一次最新发行版本，发现新版本时提示并可打开下载页，可在「偏好设置 → 通用」关闭「启动时检查更新」；「帮助 → 检查更新」可随时手动查询。两种方式都不会自动下载或安装。文档中的 HTML 经 DOMPurify 净化后才进入编辑器，页面内容安全策略由主进程下发。安全问题请按[安全策略](SECURITY.md)私下报告。

## 参与贡献

报告问题、改进文档和提交代码都欢迎，流程见[贡献指南](CONTRIBUTING.md)，并请遵守[行为准则](CODE_OF_CONDUCT.md)。版本变化见[更新日志](CHANGELOG.md)。

## 许可证

TypeMD 以 [MIT 许可证](LICENSE)发布。随安装包分发的第三方组件及其许可证见[第三方许可](THIRD-PARTY-NOTICES.md)，也可以在应用内的「帮助 → 关于 TypeMD → 第三方许可」中查看。

## English

TypeMD is a local-first Markdown desktop editor built with Electron and CodeMirror 6. Files stay as plain UTF-8 text where they are, nothing is uploaded, and the UI is in Chinese. It offers live rendering with tables, KaTeX math with numbering, Mermaid diagrams, fenced-code tools, GitHub-style alerts, raw HTML and local audio/video, image management, export to PDF, HTML, Word and long images, import from Word and HTML, optional Pandoc conversion with custom commands, crash-safe file writing, crash logs, and Windows and Linux builds, plus a portable Windows zip that keeps its data beside the program. A startup check asks GitHub for the latest release and can be turned off in Preferences; the Help menu can also check on demand. Updates are never downloaded or installed automatically. Its feature set is modelled on Typora, but it is an independent implementation with no affiliation. See [CONTRIBUTING.md](CONTRIBUTING.md) for development and testing, and [docs/typora-comparison.md](docs/typora-comparison.md) for the feature comparison. Released under the MIT license.
