import { node, modal, emit, call } from './shared'
import { settings, apply, icon } from './ui'
type Choice = string | boolean | number
type Entry = [key: string, label: string, values: Choice[], tip?: string]
const bool = [false, true]
const groups: { name: string; icon: string; entries: Entry[] }[] = [
  {
    name: '通用',
    icon: 'settings',
    entries: [
      ['restore', '启动时打开上次的文档', bool, '关闭时，新窗口从空白页开始。'],
      [
        'autosave',
        '自动保存已命名文件',
        bool,
        '检测到外部修改时会停止自动保存。',
      ],
      [
        'history',
        '保留本地历史（最多 12 版）',
        bool,
        '保存前在本机备份文档，可从文件菜单恢复。',
      ],
      ['defaultEol', '新文档换行符', ['LF', 'CRLF']],
      [
        'keepEncoding',
        '非 UTF-8 文件按原编码保存',
        bool,
        '开启后，GBK、Big5、UTF-16 等文件保存时保留原编码与字节序标记；遇到该编码无法表示的字符会拒绝保存且不改动文件。关闭时统一写为 UTF-8。',
      ],
      [
        'autoUpdate',
        '启动时检查更新',
        bool,
        '启动后向 GitHub 查询最新发行版本，发现新版本时提示下载页。关闭后仅在「帮助 → 检查更新」时联网。',
      ],
      [
        'renderMode',
        '渲染模式',
        ['省内存', '硬件加速'],
        '重启应用后生效。省内存模式使用软件渲染，图片较多或高分辨率屏幕可试用硬件加速。',
      ],
    ],
  },
  {
    name: '外观',
    icon: 'light',
    entries: [
      ['zoom', '正文字号', Array.from({ length: 26 }, (_, i) => i + 11)],
      ['lineHeight', '正文行高', [1.5, 1.65, 1.75, 1.85, 2, 2.2]],
      ['articleWidth', '正文宽度', [640, 720, 800, 880, 960, 1080, 1280]],
      ['toolbar', '显示格式工具栏', bool],
      [
        'seamless',
        '无缝窗口',
        bool,
        '收起菜单和文件路径。点击左上角或按 F10 展开菜单。',
      ],
      ['status', '显示状态栏', bool],
      [
        'readingSpeed',
        '阅读速度（字 / 分钟）',
        [100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 800, 1000],
      ],
    ],
  },
  {
    name: '编辑器',
    icon: 'code',
    entries: [
      [
        'copyMarkdown',
        '复制时将 Markdown 源码作为纯文本',
        bool,
        '启用后，粘贴到文本编辑器会保留 Markdown 标记。',
      ],
      ['copyUnstyled', '复制富文本时去除主题样式', bool],
      ['brackets', '自动补全成对括号和引号', bool],
      [
        'smartQuotes',
        '智能引号',
        ['关闭', '仅排版', '输入时转换'],
        '仅排版保留源码，输入时转换可用撤销恢复原符号。',
      ],
      ['quotePattern', '双引号样式', ['“”', '「」', '«»']],
      [
        'smartDashes',
        '智能破折号和省略号',
        ['关闭', '仅排版', '输入时转换'],
        '将正文中的 --、--- 和 ... 转为 –、— 和 …。',
      ],
      [
        'markdownPairs',
        '自动配对 Markdown 符号',
        bool,
        '输入星号、下划线、反引号或美元符号时补全另一侧。选中文字后也可用 ~、=、^ 包裹。',
      ],
      ['tabSize', 'Tab 宽度（空格）', [2, 4, 8]],
      [
        'codeLanguage',
        '默认代码语言',
        [
          '',
          '上次使用',
          'javascript',
          'typescript',
          'python',
          'go',
          'java',
          'rust',
          'c',
          'cpp',
          'html',
          'css',
          'json',
          'sql',
          'bash',
          'yaml',
        ],
      ],
      [
        'codeApply',
        '应用默认代码语言',
        ['两种方式', '仅菜单和快捷键', '仅手动输入围栏'],
        '手动指定的语言始终优先。输入围栏后可用退格键移除自动补上的语言。',
      ],
      [
        'codeWrap',
        '代码块自动换行',
        bool,
        '关闭后，长行可以在代码块内横向滚动。',
      ],
      ['codeNumbers', '显示代码块行号', bool],
      [
        'codeIndentOnShiftTab',
        'Shift+Tab 自动缩进代码',
        bool,
        '选中多行时只调整选区。未选择时会处理整个代码块。',
      ],
      ['sourceOnStart', '启动时使用源代码模式', bool],
      [
        'alwaysCenter',
        '打字机模式始终居中光标',
        bool,
        '关闭后，鼠标点击和方向键移动不会强制居中，输入时再回到中央。',
      ],
    ],
  },
  {
    name: '公式与图表',
    icon: 'highlight',
    entries: [
      [
        'inlineMath',
        '识别行内公式',
        bool,
        '使用一对美元符号包裹 LaTeX 表达式。',
      ],
      [
        'legacyMath',
        '兼容旧版行内公式语法',
        bool,
        '允许美元符号内侧留空格，或在结束符后紧跟数字。',
      ],
      [
        'latexMath',
        '识别 \\(…\\)、\\[…\\] 和 ```math 公式',
        bool,
        'LaTeX 和 GitHub、GitLab 使用的定界符写法。关闭时按普通文本和代码块显示。',
      ],
      [
        'mathNumber',
        '公式块编号',
        ['关闭', 'LaTeX 规则', '全部'],
        'LaTeX 规则只给 equation、align 等环境编号。已写 \\tag{…} 的公式保持原样，\\label 与 \\ref 在任何模式下都可以引用。',
      ],
      ['mathPreview', '编辑时预览公式与 Mermaid 图表', bool],
    ],
  },
  {
    name: '图片',
    icon: 'chooseImage',
    entries: [
      [
        'copyImages',
        '插入本地图片时复制到图片目录',
        bool,
        '默认使用当前文档旁的同名 .assets 目录。',
      ],
      [
        'useImageFolder',
        '允许使用 YAML 指定的图片子目录',
        bool,
        '使用 typora-copy-images-to 字段指定文档目录下的相对路径。',
      ],
      [
        'remoteEmbeds',
        '加载远程嵌入内容',
        bool,
        '允许文档中的 iframe 和网络音视频直接加载，iframe 在沙箱中运行。关闭时只显示占位，不发起请求。关闭并重新打开窗口后生效。',
      ],
    ],
  },
  {
    name: '导出',
    icon: 'file',
    entries: [
      ['useExportTheme', '导出 HTML、PDF 和长图时使用当前主题', bool],
      [
        'htmlOutline',
        'HTML 侧栏目录',
        bool,
        '打开带样式的 HTML 时显示可折叠目录。',
      ],
      ['pdfPaper', 'PDF 纸张', ['A3', 'A4', 'A5', 'Letter', 'Legal']],
      ['pdfLandscape', 'PDF 横向排版', bool],
      ['pdfMargin', 'PDF 页边距（毫米）', [10, 15, 18, 20, 25, 30]],
      ['pdfHeader', 'PDF 页眉显示文件名', bool],
      ['pdfPages', 'PDF 页脚显示页码和总页数', bool],
      ['pdfOutline', 'PDF 标题书签', bool],
      ['imageWidth', '长图宽度（像素）', [640, 800, 960, 1080, 1280, 1600]],
      ['jpegQuality', 'JPEG 图像质量（%）', [75, 85, 92, 100]],
      [
        'exportBreaks',
        '导出时保留单换行',
        bool,
        '关闭时使用 Markdown 默认的段内换行规则。',
      ],
    ],
  },
]
export function preferences(onChange: (key: string) => void) {
  const dialog = modal('偏好设置')
  const layout = node('div', 'preferences'),
    nav = node('div', 'prefNav'),
    body = node('div', 'prefContent')
  layout.append(nav, body)
  dialog.append(layout)
  const allBtns: HTMLElement[] = [],
    allSections: HTMLElement[] = []
  const links: Record<string, [string, string][]> = {
    通用: [['自定义快捷键…', 'keys']],
    编辑器: [['拼写检查…', 'spellcheck']],
    外观: [
      ['导入 CSS 主题…', 'installTheme'],
      ['打开主题目录', 'themeDir'],
    ],
    图片: [['管理本地图片…', 'manageImages']],
    导出: [['Pandoc 格式转换…', 'pandoc']],
  }
  for (const { name, icon: ico, entries } of groups) {
    const section = node('section', 'prefSection'),
      btn = node('button', '', name)
    allBtns.push(btn)
    allSections.push(section)
    btn.prepend(icon(ico, 15))
    nav.append(btn)
    section.append(node('h3', '', name))
    btn.onclick = () => {
      body.scrollTop = section.offsetTop
      mark()
    }
    for (const [key, label, values, tip] of entries) {
      const row = node('label', 'pref')
      const title = node('span', '', label)
      if (tip) title.append(node('small', '', tip))
      const input = document.createElement('select')
      input.setAttribute('aria-label', label)
      for (const value of values) {
        input.add(
          new Option(
            typeof value === 'boolean'
              ? value
                ? '开启'
                : '关闭'
              : String(value) || '未指定',
            JSON.stringify(value),
          ),
        )
      }
      input.value = JSON.stringify(settings[key])
      input.onchange = () => {
        settings[key] = JSON.parse(input.value)
        apply()
        onChange(key)
      }
      row.append(title, input)
      section.append(row)
    }
    for (const [label, key] of links[name] || []) {
      const b = node('button', 'prefLink', label)
      b.onclick = () => {
        dialog.close()
        emit(key)
      }
      section.append(b)
    }
    body.append(section)
  }
  function mark() {
    const atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 2
    const selected = atBottom
      ? allSections.length - 1
      : allSections.findLastIndex((s) => s.offsetTop <= body.scrollTop + 8)
    allBtns.forEach((b, i) => b.classList.toggle('active', i === selected))
  }
  body.onscroll = mark
  mark()
  allBtns[0].focus()
}
