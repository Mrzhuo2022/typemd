import { keymapFor, hot, chord } from './shortcuts'
import { useTheme } from './theme'
import {
  createElement,
  Menu,
  Minus,
  Square,
  X,
  PanelLeft,
  CodeXml,
  Focus,
  Settings,
  Plus,
  FolderPlus,
  ArrowDownAZ,
  Pin,
  Search,
  FolderOpen,
  FileText,
  ChevronRight,
  ChevronDown,
  Bold,
  Italic,
  Strikethrough,
  Highlighter,
  Link2,
  Image,
  Table,
  SquareCheck,
  Quote,
  List,
  ListOrdered,
  Heading1,
  Heading2,
  Undo2,
  Redo2,
  Code,
  Columns2,
  TextCursor,
  Sun,
  Moon,
  Check,
  Ellipsis,
  SpellCheck,
  type IconNode,
} from 'lucide'
import { $, ctx, emit, mac, node, basename, call, stored } from './shared'
const icons = {
  menu: Menu,
  spellcheck: SpellCheck,
  min: Minus,
  max: Square,
  close: X,
  sidebar: PanelLeft,
  source: CodeXml,
  focus: Focus,
  settings: Settings,
  new: Plus,
  newFile: Plus,
  newFolder: FolderPlus,
  sort: ArrowDownAZ,
  pin: Pin,
  quick: Search,
  folder: FolderOpen,
  file: FileText,
  right: ChevronRight,
  down: ChevronDown,
  bold: Bold,
  italic: Italic,
  strike: Strikethrough,
  highlight: Highlighter,
  link: Link2,
  chooseImage: Image,
  table: Table,
  task: SquareCheck,
  quote: Quote,
  ul: List,
  ol: ListOrdered,
  h1: Heading1,
  h2: Heading2,
  undo: Undo2,
  redo: Redo2,
  code: Code,
  articles: Columns2,
  typewriter: TextCursor,
  light: Sun,
  dark: Moon,
  yes: Check,
  more: Ellipsis,
}
export function icon(key: string, size = 16) {
  return createElement(icons[key] as IconNode, {
    width: size,
    height: size,
    'stroke-width': 1.7,
  })
}
type Item = string[]
const menus: Record<string, Item[]> = {
  文件: [
    ['new', '新建', 'Ctrl+N'],
    ['window', '新建窗口', 'Ctrl+Shift+N'],
    ['open', '打开…', 'Ctrl+O'],
    ['folder', '打开文件夹…', 'Ctrl+Shift+O'],
    ['renameCurrent', '重命名…', 'F2'],
    ['quick', '快速打开', 'Ctrl+P'],
    ['recent', '最近使用'],
    ['reopen', '重新打开', 'Ctrl+Shift+T'],
    [],
    ['save', '保存', 'Ctrl+S'],
    ['saveAs', '另存为…', 'Ctrl+Shift+S'],
    ['autosave', '自动保存'],
    ['history', '本地版本历史…'],
    ['show', '在文件夹中显示'],
    [],
    ['import', '导入 Word / HTML…'],
    ['docx', '导出 Word…'],
    ['pdf', '导出 PDF…'],
    ['png', '导出 PNG 长图…'],
    ['jpg', '导出 JPEG 长图…'],
    ['html', '导出 HTML…'],
    ['htmlPlain', '导出无样式 HTML…'],
    ['pandoc', '使用 Pandoc 转换…'],
    ['print', '打印…', 'Ctrl+Shift+P'],
    [],
    ['settings', '偏好设置…', 'Ctrl+,'],
    ['close', '关闭窗口', 'Ctrl+W'],
  ],
  编辑: [
    ['undo', '撤销', 'Ctrl+Z'],
    ['redo', '重做', 'Ctrl+Shift+Z'],
    [],
    ['cut', '剪切', 'Ctrl+X'],
    ['copy', '复制', 'Ctrl+C'],
    ['paste', '粘贴', 'Ctrl+V'],
    ['pasteAndMatchStyle', '粘贴为纯文本', 'Ctrl+Shift+V'],
    ['copyMD', '复制为 Markdown', 'Ctrl+Shift+C'],
    ['copyHTML', '复制为 HTML'],
    ['copyPlain', '复制为纯文本'],
    [],
    ['selectAll', '全选', 'Ctrl+A'],
    ['selectLine', '选择行或句子', 'Ctrl+L'],
    ['selectWord', '选择单词', 'Ctrl+D'],
    ['selectStyle', '选择样式范围', 'Ctrl+E'],
    ['deleteWord', '删除单词', 'Ctrl+Shift+D'],
    ['deleteStyle', '删除样式范围'],
    ['deleteLine', '删除行或句子', 'Ctrl+Alt+Shift+L'],
    ['deleteBlock', '删除段落或块'],
    ['moveLineUp', '上移一行或段落', 'Alt+ArrowUp'],
    ['moveLineDown', '下移一行或段落', 'Alt+ArrowDown'],
    ['center', '跳转到光标', 'Ctrl+J'],
    [],
    ['spellcheck', '拼写检查…'],
    ['find', '查找', 'Ctrl+F'],
    ['replace', '替换', 'Ctrl+H'],
    ['searchLibrary', '在文件夹中查找…', 'Ctrl+Shift+F'],
    ['next', '查找下一个', 'F3'],
    ['prev', '查找上一个', 'Shift+F3'],
    ['goto', '跳转到行', 'Ctrl+G'],
  ],
  段落: [
    ...Array.from({ length: 6 }, (_, i) => [
      'h' + (i + 1),
      '标题 ' + (i + 1),
      'Ctrl+' + (i + 1),
    ]),
    ['h0', '正文', 'Ctrl+0'],
    ['up', '增加标题级别', 'Ctrl+='],
    ['down', '降低标题级别', 'Ctrl+-'],
    [],
    ['table', '表格…', 'Ctrl+T'],
    ['fence', '代码块', 'Ctrl+Shift+K'],
    ['copyCode', '复制代码内容'],
    ['indentCode', '自动缩进代码'],
    ['commentCode', '切换代码注释', 'Ctrl+Alt+/'],
    ['formula', '公式块', 'Ctrl+Shift+M'],
    ['diagram', 'Mermaid 图表'],
    ['quote', '引用', 'Ctrl+Shift+Q'],
    ['alert', '提示块'],
    ['ol', '有序列表', 'Ctrl+Shift+['],
    ['ul', '无序列表', 'Ctrl+Shift+]'],
    ['task', '任务列表', 'Ctrl+Shift+X'],
    ['toggleTask', '切换任务完成状态'],
    ['indent', '缩进', 'Ctrl+['],
    ['outdent', '取消缩进', 'Ctrl+]'],
    [],
    ['rule', '水平分割线'],
    ['pageBreak', '插入分页符'],
    ['toc', '目录'],
    ['frontmatter', 'YAML 元数据'],
    ['footnote', '脚注'],
  ],
  格式: [
    ['bold', '加粗', 'Ctrl+B'],
    ['italic', '斜体', 'Ctrl+I'],
    ['underline', '下划线', 'Ctrl+U'],
    ['code', '行内代码', 'Ctrl+Shift+`'],
    ['strike', '删除线', 'Alt+Shift+5'],
    ['highlight', '高亮'],
    ['math', '行内公式'],
    ['sup', '上标'],
    ['sub', '下标'],
    [],
    ['link', '超链接', 'Ctrl+K'],
    ['image', '图像', 'Ctrl+Shift+I'],
    ['chooseImage', '插入本地图片…'],
    ['manageImages', '管理本地图片…'],
    [],
    ['clear', '清除样式', 'Ctrl+\\'],
  ],
  视图: [
    ['sidebar', '侧边栏', 'Ctrl+Shift+L'],
    ['outline', '大纲', 'Ctrl+Shift+1'],
    ['articles', '文件列表', 'Ctrl+Shift+2'],
    ['files', '文件树', 'Ctrl+Shift+3'],
    ['toolbar', '工具栏'],
    ['status', '状态栏'],
    ['seamless', '无缝窗口'],
    [],
    ['source', '源代码模式', 'Ctrl+/'],
    ['focus', '专注模式', 'F8'],
    ['typewriter', '打字机模式', 'F9'],
    ['full', '全屏', 'F11'],
    ['alwaysOnTop', '窗口置顶'],
    [],
    ['zoomIn', '放大', 'Ctrl+Shift+='],
    ['zoomOut', '缩小', 'Ctrl+Shift+-'],
    ['reset', '实际大小', 'Ctrl+Shift+0'],
    ['stats', '字数统计'],
    [],
    ['switchWindow', '下一个文档窗口', 'Ctrl+Tab'],
    ['previousWindow', '上一个文档窗口', 'Ctrl+Shift+Tab'],
  ],
  主题: [
    ['light', '白纸'],
    ['paper', '书页'],
    ['news', '报刊'],
    ['dark', '夜色'],
    ['system', '跟随系统'],
    [],
    ['installTheme', '导入 CSS 主题…'],
    ['themeDir', '打开主题文件夹'],
    ['reloadThemes', '刷新主题'],
  ],
  帮助: [
    ['guide', 'Markdown 写作指南'],
    ['keys', '快捷键一览'],
    ['openLogs', '打开日志文件夹'],
    ['update', '检查更新…'],
    ['about', '关于 TypeMD'],
  ],
}
export async function reloadThemes() {
  const names: string[] = await call('themeList')
  const list = menus.主题
  const count = list.length - 9
  list.splice(
    5,
    count,
    ...names.map((name) => ['theme/' + name, name.replace(/\.css$/i, '')]),
  )
  await useTheme(settings.theme, true)
}
export const { shortcuts, labels, oldKeys, showKeys } = keymapFor(menus)
export function button(k: string, label = '', size = 16) {
  const b = node('button') as HTMLButtonElement
  b.dataset.action = k
  if (!label) b.dataset.keylabel = 'true'
  b.title = label || labels.get(k) || k
  b.setAttribute('aria-label', b.title)
  if (icons[k]) b.append(icon(k, size))
  return b
}
let active: HTMLElement | null = null
let hovered: HTMLElement | null = null
export function hide() {
  hovered = null
  $('#popup').hidden = true
  active?.classList.remove('active')
  active = null
}
export const settings = Object.assign(
  {
    copyMarkdown: false,
    copyUnstyled: false,
    brackets: true,
    markdownPairs: false,
    smartQuotes: '关闭',
    smartDashes: '关闭',
    quotePattern: '“”',
    alwaysCenter: true,
    inlineMath: true,
    legacyMath: false,
    latexMath: false,
    mathNumber: '关闭',
    mathPreview: true,
    tabSize: 2,
    defaultEol: 'LF',
    sourceOnStart: false,
    copyImages: false,
    useImageFolder: false,
    remoteEmbeds: false,
    showOther: false,
    useExportTheme: false,
    htmlOutline: false,
    pdfPaper: 'A4',
    pdfLandscape: false,
    pdfMargin: 18,
    pdfHeader: false,
    pdfPages: false,
    pdfOutline: true,
    imageWidth: 960,
    jpegQuality: 92,
    theme: 'light',
    order: 'natural',
    descending: false,
    group: true,
    showHidden: false,
    side: 'outline',
    sidebar: true,
    width: 244,
    zoom: 16,
    toolbar: false,
    seamless: false,
    status: true,
    unit: 'words',
    readingSpeed: 350,
    autosave: false,
    history: false,
    codeLanguage: '',
    codeWrap: true,
    codeApply: '两种方式',
    codeNumbers: false,
    codeIndentOnShiftTab: false,
    exportBreaks: false,
    articleWidth: 800,
    lineHeight: 1.85,
    restore: false,
    autoUpdate: true,
    keepEncoding: false,
  },
  stored<any>('prefs', {}),
)
export function apply() {
  const p = settings,
    body = document.body
  body.dataset.theme =
    p.theme === 'system'
      ? matchMedia('(prefers-color-scheme:dark)').matches
        ? 'dark'
        : 'light'
      : p.theme
  useTheme(p.theme)
  body.classList.toggle('mac', mac)
  body.classList.toggle('seamless', p.seamless)
  body.classList.toggle('codeNumbers', p.codeNumbers)
  body.style.setProperty('--side', p.width + 'px')
  body.style.setProperty('--size', p.zoom + 'px')
  body.style.setProperty('--article', p.articleWidth + 'px')
  body.style.setProperty('--line', p.lineHeight)
  $('aside').hidden = !p.sidebar
  $('#outline').hidden = p.side !== 'outline'
  $('#files').hidden = p.side === 'outline'
  $('#tools').hidden = !p.toolbar
  $('footer').hidden = !p.status
  $('#mode').classList.toggle('active', ctx.source)
  for (const b of document.querySelectorAll<HTMLElement>('[data-action]')) {
    const k = b.dataset.action!
    if (['files', 'outline', 'sidebar', 'typewriter', 'focus'].includes(k))
      b.classList.toggle(
        'active',
        !!p[k] ||
          !!ctx[k] ||
          p.side === k ||
          (k === 'files' && p.side === 'articles'),
      )
  }
  localStorage.prefs = JSON.stringify(settings)
}
function show(anchor: HTMLElement, entries: Item[]) {
  hide()
  const pop = $('#popup')
  active = anchor
  active.classList.add('active')
  pop.replaceChildren()
  for (const [key, label, s] of entries) {
    if (!key) {
      pop.append(node('hr'))
      continue
    }
    const entry = node('button', 'item')
    const check =
      settings[key] === true ||
      settings.theme === key ||
      settings.side === key ||
      ctx[key] === true ||
      (key === 'full' && document.body.classList.contains('fullscreen'))
    entry.append(
      check ? icon('yes', 14) : node('span'),
      node('span', '', label),
      node('small', '', s ? hot(s) : key === 'recent' ? '›' : ''),
    )
    entry.onclick = () => {
      if (key === 'recent') {
        const recent: string[] = stored('recent', [])
        show(
          anchor,
          recent.length
            ? [
                ...recent.map((f, i) => ['recent' + i, basename(f)]),
                [],
                ['clearRecent', '清除历史记录'],
              ]
            : [['none', '暂无最近文件']],
        )
      } else {
        hide()
        emit(key)
      }
    }
    pop.append(entry)
  }
  pop.scrollTop = 0
  pop.hidden = false
  pop.style.left =
    Math.min(
      anchor.getBoundingClientRect().left,
      innerWidth - pop.offsetWidth - 6,
    ) + 'px'
}
export function setup() {
  const menu = $('nav')
  const toggle = document.createElement('button')
  toggle.id = 'menuToggle'
  toggle.title = '主菜单 (F10)'
  toggle.setAttribute('aria-label', '主菜单')
  toggle.append(icon('menu', 17))
  toggle.onclick = () =>
    active ? hide() : menu.querySelector('button')?.click()
  menu.before(toggle)
  for (const [name, entries] of Object.entries(menus)) {
    const btn = node('button', '', name)
    btn.onclick = () => {
      if (active === btn && hovered !== btn) hide()
      else show(btn, entries)
      hovered = null
    }
    btn.onmouseenter = () => {
      if (active && btn !== active) {
        show(btn, entries)
        hovered = btn
      }
    }
    menu.append(btn)
  }
  for (const k of ['min', 'max', 'close'])
    $('#controls').append(
      button(k, { min: '最小化', max: '最大化 / 还原', close: '关闭' }[k], 14),
    )
  for (const k of ['sidebar', 'source', 'focus', 'typewriter', 'spellcheck'])
    $('#statusLeft').append(button(k))
  $('#mode').textContent = 'Markdown'
  $('#mode').title = '切换源代码模式'
  for (const [key, label] of Object.entries({
    newFile: '新建文档',
    newFolder: '新建文件夹',
    sort: '排序与分组',
    more: '文件夹选项',
  }))
    $('#folderbar').append(button(key, label, 15))
  for (const k of [
    'undo',
    'redo',
    '|',
    'h1',
    'h2',
    'bold',
    'italic',
    'strike',
    'highlight',
    'code',
    '|',
    'ul',
    'ol',
    'task',
    'quote',
    '|',
    'link',
    'chooseImage',
    'table',
  ])
    $('#tools').append(k === '|' ? node('i') : button(k))
  document.addEventListener('pointerdown', (e) => {
    const el = e.target as HTMLElement
    if (!el.closest('nav,#popup,#menuToggle')) hide()
  })
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')
    if (b) emit(b.dataset.action!)
  })
  window.addEventListener('blur', hide)
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing) return
      if (
        !document.querySelector('dialog[open]') &&
        (e.key === 'F10' || active)
      ) {
        const buttons = Array.from(menu.querySelectorAll('button'))
        const parent = buttons.indexOf(active as HTMLButtonElement)
        const options = Array.from($('#popup').querySelectorAll('button'))
        const index = options.indexOf(
          document.activeElement as HTMLButtonElement,
        )
        if (e.key === 'Escape' || (e.key === 'F10' && active)) {
          hide()
          $('.cm-content').focus()
          e.preventDefault()
          e.stopPropagation()
          return
        }
        if (['F10', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
          const n =
            e.key === 'F10'
              ? 0
              : (parent + (e.key === 'ArrowLeft' ? -1 : 1) + buttons.length) %
                buttons.length
          buttons[n]?.click()
          $('#popup').querySelector('button')?.focus()
          e.preventDefault()
          e.stopPropagation()
          return
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          const n =
            index < 0
              ? e.key === 'ArrowUp'
                ? options.length - 1
                : 0
              : (index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) %
                options.length
          options[n]?.focus()
          e.preventDefault()
          e.stopPropagation()
          return
        }
      }
      if (e.key === 'Escape') {
        hide()
        return
      }
      if (document.querySelector('dialog[open]')) return
      if (e.getModifierState('AltGraph') || (!mac && e.metaKey)) return
      const key = chord(e).toLowerCase()
      const cmd = shortcuts.get(key)
      if (
        !cmd &&
        oldKeys.has(key) &&
        (e.target as HTMLElement).closest('.cm-content')
      ) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (e.key === 'F2' && (e.target as HTMLElement).closest('.entry')) return
      if (
        !cmd ||
        ['copy', 'paste', 'cut', 'pasteAndMatchStyle', 'selectAll'].includes(
          cmd,
        )
      )
        return
      if (
        (e.target as HTMLElement).matches('input,textarea') &&
        ![
          'find',
          'replace',
          'save',
          'open',
          'close',
          'new',
          'next',
          'prev',
        ].includes(cmd)
      )
        return
      e.preventDefault()
      e.stopPropagation()
      hide()
      emit(cmd)
    },
    true,
  )
  const r = $('#resize')
  r.onpointerdown = (e) => r.setPointerCapture(e.pointerId)
  r.onpointermove = (e) => {
    if (r.hasPointerCapture(e.pointerId)) {
      settings.width = Math.max(
        170,
        Math.min(440, innerWidth * 0.45, e.clientX),
      )
      apply()
    }
  }
  matchMedia('(prefers-color-scheme:dark)').onchange = apply
  apply()
}
