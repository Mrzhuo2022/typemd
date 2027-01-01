# TypeMD 0.11.0 与 Typora 功能对照

这次以 Typora 的官方说明、快捷键表、表格截图、代码块和拼写检查说明为参照。本机没有安装 Typora，未进行双应用同屏操作、像素比对或内存竞赛。下表的验证对象是 TypeMD。Windows 和 Linux 上用 Ctrl，个别组合见「帮助 → 快捷键一览」。

## 编辑动作

| 操作 | TypeMD 当前行为 | 验证与边界 |
| --- | --- | --- |
| [选择行或句子](https://support.typora.io/Shortcut-Keys/) | Ctrl+L 选中光标所在句，表格内选择整行，代码和源码中选择当前行 | [回归用例](../tests/ranges.test.cjs)覆盖中文句号、叹号和链接中的问号。软换行目前也是分句边界 |
| [删除范围](https://support.typora.io/Delete-Range/) | Ctrl+Alt+Shift+L 在正文中按句删除，在代码、公式中按行删除，在表格中删除数据行 | “删除段落或块”可以一次删除含软换行的段落或整个围栏代码块。已有选区时优先删除选区 |
| [删除样式范围](https://support.typora.io/Delete-Range/) | 在“编辑”菜单移除当前样式及其文字。Ctrl+E 可先选择最内层样式，再次按下扩大到上层样式 | 对嵌套强调和一步撤销使用实际保存文件核对。仅去掉标记可按 `Ctrl+\` |
| [选词与删词](https://support.typora.io/Shortcut-Keys/) | Ctrl+D 选择词，Ctrl+Shift+D 删除词。中文正文使用 ICU 分词 | “今天我们学习中文”可选中“学习”。专名和中外文混排可能与原版分词不同 |
| [段落、软换行](https://support.typora.io/Line-Break/) | Enter 新建段落，Shift+Enter 在段内换行。段首退格合并 | [写作用例](../tests/writing.test.cjs)覆盖普通段落、代码、表格和源代码模式 |
| [GitHub 风格提示块](https://support.typora.io/What's-New-1.8/) | 渲染 `> [!NOTE]` 等五种类型，「段落 → 提示块」在段落、引用块与提示块之间切换，对应原版 1.10 的菜单操作 | [格式用例](../tests/formatting.test.cjs)覆盖切换、光标保持和一步撤销 |
| [上移、下移一行或段落](https://support.typora.io/What's-New-1.11/) | Alt+↑、Alt+↓。正文移动整个段落、标题、列表项或代码块，连续编号的有序列表交换序号。代码块内按行移动且不越过围栏 | [移动用例](../tests/move.test.cjs)覆盖光标跟随、边界、序号交换和源码模式。原版自 1.11 提供；TypeMD 在引用块内移动整个引用块 |
| [复制为纯文本](https://support.typora.io/What's-New-1.13/) | 编辑菜单与右键菜单提供，复制渲染后的文字 | [剪贴板用例](../tests/clipboard.test.cjs)覆盖正文、代码内和源码模式 |
| [专注和打字机模式](https://support.typora.io/Focus-and-Typewriter-Mode/) | F8 聚焦段落，F9 居中光标，可选择是否在手动导航时保持居中 | [实际窗口](images/writing.png)与[测试](../tests/feel.test.cjs)覆盖多行段落、拖选、键盘移动和文末输入 |
| [智能标点](https://support.typora.io/SmartyPants/) | 支持引号、破折号和省略号，区分仅排版和录入时转换 | 代码、YAML、公式和源码有各自的保护规则。默认关闭 |
| [链接](https://support.typora.io/Links/) | Ctrl+单击可跳到章节、本地文档或网站。可处理重名标题和引用式链接。标题锚点按原版 1.9 的规则生成（小写、空白转连字符、破折号加倍、去掉其余标点），与 GitHub 一致 | [媒体用例](../tests/media.test.cjs)与[导航用例](../tests/navigation.test.cjs)覆盖链接修改、锚点规则和跳转。任意 HTML 锚点没有逐项等价验证 |

## 代码与拼写

可并排查看 Typora 的[代码语言入口](https://support.typora.io/media/code/react-code.png)与 TypeMD 的[代码块](images/code-tools.png)，以及 Typora 的[拼写面板](https://support.typora.io/media/spellcheck/Screen%20Shot%202018-10-21%20at%2023.21.28.png)与 TypeMD 的[拼写设置](images/spelling.png)。原版图片来自官方帮助文档，可能与当前安装版存在版本差异。

| 操作 | TypeMD 当前行为 | 验证与边界 |
| --- | --- | --- |
| [创建和离开代码块](https://support.typora.io/Code-Fences/) | 使用 Ctrl+Shift+K 或输入围栏并回车。块内按 Ctrl+A 先选择代码，Ctrl+Enter 跳出，右下角可复制 | [键盘测试](../tests/writing.test.cjs)核对退出后继续输入。「偏好设置 → 编辑器」的默认代码语言可选固定语言或上次使用，应用范围可限定菜单和快捷键或手动输入围栏；手动指定的语言始终优先，自动补上的语言可用退格移除 |
| [代码自动缩进](https://support.typora.io/Code-Fences/) | 右键或打开[代码工具菜单](images/code-tools.png)，可处理选中行或整块。可选择将 Shift+Tab 用于自动缩进 | 用 JavaScript 测试整块和选区、一步撤销、跨块保护与未知语言。代码解析运行在按需启动的线程，作业完成即结束。具体缩进取决于语言包 |
| 代码语言、注释和行号 | 右下角过滤语言候选，方向键选择，回车或 Tab 确认。Ctrl+Alt+/ 切换注释，右键可切换行号 | [代码测试](../tests/code-tools.test.cjs)和[交互样稿](samples/代码练习.md)。代码块默认自动折行；在代码块菜单或偏好设置关闭「代码块自动换行」后，长行在代码块内独立横向滚动，语言选择和工具栏保持可见 |
| [拼写检查](https://support.typora.io/Spellcheck/) | 在编辑菜单、偏好设置或状态栏打开[拼写面板](images/spelling.png)。默认关闭，启用后跳过源码、行内代码与围栏代码 | 使用 [Electron 拼写服务](https://www.electronjs.org/docs/latest/tutorial/spellchecker)。Windows 和 Linux 可选一种语言，可移除个人词条。[测试](../tests/spelling.test.cjs)使用模拟的右键建议，未验证在线词典下载、实际纠错覆盖率或原版的下载进度界面 |

## 表格

对照 [Typora 表格说明](https://support.typora.io/Table-Editing/) 和[原版工具栏截图](https://support.typora.io/media/table-editing/CleanShot%202023-12-30%20at%2018.24.09%402x.png)。在 TypeMD 中查看[表头工具栏](images/table.png)、[整行选择](images/table-selection.png)和[尺寸选择网格](images/table-size.png)。打开[交互练习](samples/表格与选区练习.md)即可按文中提示试用。

| 操作 | TypeMD 当前行为 | 验证与边界 |
| --- | --- | --- |
| 调整尺寸 | 工具栏左端进入尺寸设置，可用 6 列 × 10 数据行网格，也能输入数字 | 表头另算，最多 15,000 个数据格。缩小已有表格并移除非空内容前再次确认 |
| 对齐和删除表格 | 工具栏优先停在表头上方。左侧调整列对齐，右端删除整表 | 保留快捷插行、插列与更多操作。上方空间不足时自动避让正文 |
| 导航和编辑 | 单击纯文本单元格定位，Tab 和 Shift+Tab 移动，上下键换行，左右键在文字边缘换列 | Ctrl+E 全选格内文字，可直接加粗、斜体或加行内代码。富文本格编辑时会显示 Markdown |
| 行操作 | Ctrl+Enter 在下方添加，最后一格按 Tab 增行，Ctrl+Shift+Backspace 删除当前数据行 | Ctrl+L 选行，复制为制表符分隔的文本。表头保护，删除最后一行后保留空行 |
| 重排和批量输入 | 拖动行列手柄排序，粘贴带制表符的区域可自动扩展 | [表格回归](../tests/grid.test.cjs)覆盖列对齐、拖动、撤销、批量粘贴和调整大小。支持 Shift+单击、Shift+方向键的矩形多选（TSV 复制、清空数据格且表头受保护、一步撤销）。合并单元格不在 GFM 管道表格语法内，Typora 本体也不原生合并单元格（VLOOK 等第三方插件的 `==`、`:` 合并标记属于非标准扩展），因此未采用非标准语法 |

## 窗口、资源和文件

- [文件管理](https://support.typora.io/File-Management/)可使用文件树、列表、大纲和快速打开。测试了重命名、拖动、磁盘冲突和恢复。[文件树截图](images/files.png)。「文件夹选项」可显示隐藏文件和文件夹，对应原版 1.14 的侧边栏显示选项；也可以列出非 Markdown 文件，单击这类文件时在文件管理器中显示，不会当作文档打开。`node_modules` 始终不显示。[工作区用例](../tests/workspace.test.cjs)。
- [字数统计](https://support.typora.io/Word-Count/)可切换字数、字符、段落、行数及预计阅读时间。[统计界面](images/counts.png)。按接近渲染后的文本统计：忽略 Markdown 标记、链接目标、HTML 标签与属性、YAML 和注释，代码块内容计入字数，公式按可见符号近似，裸网址计为一个词。复杂嵌套标记仍可能与原版有细微差异，对照样例集的字数与非空白字符误差控制在 2% 以内（[统计用例](../tests/counting.test.cjs)）。
- [快捷键](https://support.typora.io/Shortcut-Keys/)支持菜单检索、冲突提示和重置。[快捷键设置](images/shortcuts.png)。窗口置顶只影响当前窗口，依赖系统窗口管理器。窗口大小、位置、最大化和全屏状态在重启后恢复，[窗口用例](../tests/window.test.cjs)覆盖重复启动不漂移和显示器不可见时的回退。
- 公式：`\(…\)`、`\[…\]` 定界符和 ```` ```math ```` 代码块在「偏好设置 → 公式与图表」开启，对应原版 1.11 与 1.9 的可选功能。「公式块编号」与原版一样提供关闭、LaTeX 规则和全部三档，`\label`、`\tag`、`\ref`、`\eqref` 可用。原版基于 MathJax 直接支持这些命令，TypeMD 在渲染前改写 TeX；Word 导出把编号作为文字放在公式后，多行环境保留 TeX 文本。[公式用例](../tests/math.test.cjs)、[编号用例](../tests/numbering.test.cjs)。
- 文件编码：非 UTF-8 文件打开时列出各编码的解码样例供选择，带字节序标记的 UTF-16 直接打开。默认保存为 UTF-8；开启「非 UTF-8 文件按原编码保存」后与原版一样保留原编码（含 UTF-16 字节序标记），无法表示的字符会拒绝保存。[编码用例](../tests/encoding.test.cjs)。
- 崩溃日志：启动信息、编辑进程异常退出、子进程崩溃、主进程异常和编辑器脚本错误写入用户数据目录下的 `logs`，按天保留最近 10 天，不含文档内容；崩溃提示框与「帮助」菜单可打开该文件夹。[日志用例](../tests/logs.test.cjs)。
- Windows 便携版：解压即用，设置、草稿、本地历史和日志保存在程序旁的 `data` 文件夹并随程序移动，位置无法写入时改用系统目录；「关于」对话框显示当前数据目录。原版没有便携版。[便携版用例](../tests/portable.test.cjs)。
- 图片预览复用可见图片的本地资源，HTML 导出仍可内嵌图片。远程图片默认不加载。单击图片在全窗口查看，Ctrl 或 Shift 单击进入源码，[查看器用例](../tests/viewer.test.cjs)。主题导入支持任意 `--` 自定义变量、常见复合与后代选择器和安全伪类（[主题样例与用例](../tests/theme.test.cjs)覆盖 5 套按常见第三方主题写法编写的样例），但第三方主题中为 Typora DOM 专门设计的复杂布局、伪元素装饰和 `@media` 规则仍会有差异；第三方格式转换保真度也有差异。
- [原始 HTML](https://support.typora.io/HTML/)：HTML 块、行内标签、实体和本地音视频在编辑器中渲染，注释显示为占位，脚本、样式表和表单控件保留为源码，类名、id 和布局 CSS 被过滤。容器标签之间的 Markdown 照常渲染。导出保留 HTML 并做同样的清理，Word 按子内容排布容器。[HTML 用例](../tests/html.test.cjs)。原版直接显示 `<iframe>` 和远程媒体；TypeMD 默认不加载，可在「偏好设置 → 图片」允许，开启后 iframe 仅接受 https 地址并在沙箱中运行，页面安全策略随该选择由响应头下发。

性能、平台覆盖和已知限制见[验证记录](verification.md)。
