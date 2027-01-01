import { analyze } from './analyze'
import { contentStart } from './structure'
import { toolbarState } from './formatting'
import { counter } from './counter'
import { clearTips, resetNotes, visit, mapReferences } from './footnotes'
import { resetFind } from './find'
import { setupOutline } from './outline'
import { trackEdits } from './navigation'
import { inspectLink } from './inspector'
import { documentHeadings, slugger, anchor } from './headings'
import { preferences } from './preferences'
import { quick } from './quick'
import { imageMeta, encodePath, manageImages } from './images'
import { pandoc } from './conversion'
import {
  askName,
  visited,
  showNew,
  relocate,
  remapPath,
  renderFiles,
  folderMenu,
} from './files'
import {
  $,
  ctx,
  call,
  emit,
  modal,
  node,
  notice,
  basename,
  stored,
} from './shared'
import { settings as prefs, reloadThemes, apply, showKeys, setup } from './ui'
import {
  view,
  applyTyping,
  setSpelling,
  reparse,
  state,
  repaint,
  insert,
  source,
  center,
  jump,
  format,
} from './editor'
import { searchLibrary, history } from './library'
import { guide } from './welcome'
import { chooseEncoding, type Sample } from './encoding'
import { numberMath, type MathBlock } from './numbering'
import { embeds } from './html'
import type { Text, ChangeSet } from '@codemirror/state'
import type { ViewUpdate } from '@codemirror/view'
declare const __APP_VERSION__: string
const blank = (text = '', name = '未命名') => ({
  file: '',
  name,
  version: null as string | null,
  dir: '',
  text,
  bom: false,
  eol: prefs.defaultEol,
  encoding: 'UTF-8',
})
type Doc = ReturnType<typeof blank> & { bytes?: Uint8Array }
let doc = blank(),
  root = '',
  last = '',
  dirty = false,
  lock = false,
  revision = 0,
  baseline: Text = view.state.doc
// The folder that keeps settings, drafts, history and logs, and whether it
// travels with the program.
const home = { dir: '', portable: false }
let savePending: Promise<boolean> | undefined,
  backupTimer: number,
  statTimer: number,
  mathList = '',
  mathBlocks: MathBlock[] = []
let delta: ChangeSet | undefined
// Small notes share the editor's immutable text. Only allocate a second
// JS isolate once analysis could compete with a frame.
const workerThreshold = 8192
let worker: Worker | undefined
const meter = counter(view, {
  postMessage: (message: unknown) => worker?.postMessage(message),
})
const recents = (): string[] => stored('recent', [])
const positions = () => stored<Record<string, number>>('positions', {})
const nameOf = () => (doc.file ? basename(doc.file) : doc.name)
function remember() {
  if (!doc.file) return
  const history = [doc.file, ...recents().filter((f) => f !== doc.file)].slice(
    0,
    20,
  )
  localStorage.recent = JSON.stringify(history)
}
function position() {
  if (!doc.file) return
  const m = positions()
  m[doc.file] = view.state.selection.main.head
  localStorage.positions = JSON.stringify(
    Object.fromEntries(recents().map((p) => [p, m[p] || 0])),
  )
}
function title() {
  const text = (dirty ? '●  ' : '') + nameOf() + '  —  TypeMD'
  $('#title').textContent = text
  $('#title').title = doc.file || nameOf()
  $('#path').textContent = doc.file
  $('#encoding').textContent = doc.encoding
  $('#encoding').title =
    doc.encoding === 'UTF-8'
      ? '文件编码'
      : prefs.keepEncoding
        ? '文件编码，保存时保持 ' + doc.encoding
        : '文件编码，保存时将转换为 UTF-8'
  $('#eol').textContent = doc.eol
  call('title', { title: text, file: doc.file })
  call('dirty', dirty)
}
// Open a file. When its bytes are not UTF-8, let the reader pick the encoding
// from samples rather than guessing; `guess` only picks the row that starts
// selected. Nothing opens if they cancel.
async function read(
  file: string,
  encoding?: string,
  guess = '',
): Promise<Doc | { folder: string } | undefined> {
  const d: any = await call('open', encoding ? { file, encoding } : file)
  if (!d?.needEncoding) return d
  const samples: Sample[] = await call('encodings', file)
  const chosen = await chooseEncoding(samples, guess, prefs.keepEncoding)
  return chosen ? read(file, chosen) : undefined
}
const {
  update: updateOutline,
  highlight: highlightHeading,
  reconcile,
} = setupOutline(view)
let scrollFrame = 0
view.scrollDOM.addEventListener(
  'scroll',
  () => {
    if (scrollFrame || !prefs.sidebar || prefs.side !== 'outline') return
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0
      const top = view.scrollDOM.scrollTop
      const y = top - view.documentPadding.top + 52
      const p = view.state.selection.main.head
      const cursorY = view.lineBlockAt(p).top + view.documentPadding.top
      highlightHeading(
        cursorY >= top && cursorY < top + view.scrollDOM.clientHeight
          ? p
          : view.lineBlockAtHeight(Math.max(0, y)).from,
      )
    })
  },
  { passive: true },
)
function cursor() {
  const sel = view.state.selection.main,
    p = sel.head
  highlightHeading(p)
  if (prefs.toolbar) toolbarState(view.state)
  meter.cursor(revision)
}
function receiveStats({ data }: MessageEvent) {
  if (data.revision !== revision) return
  meter.set(data, revision)
  if (data.selectionId) return
  const redraw =
    data.headings.length !== ctx.headings.length ||
    ctx.headings.some(
      (h, i) =>
        h.title !== data.headings[i].title ||
        h.depth !== data.headings[i].depth,
    )
  if (redraw) {
    reconcile(data.headings)
    ctx.headingRevision++
  }
  trackEdits()
  ctx.headings = data.headings
  if (redraw) updateOutline()
  cursor()
  const refsChanged = ctx.refs.size || data.refs.size
  ctx.refs = data.refs
  ctx.notes = data.notes
  // Keep the index object while nothing moved, so rendered formulas are
  // not rebuilt on every analysis pass.
  const list = JSON.stringify(data.math)
  const renumbered = list !== mathList
  mathList = list
  if (renumbered) {
    mathBlocks = data.math
    ctx.math = numberMath(mathBlocks, prefs.mathNumber)
  }
  if ((redraw && data.toc) || refsChanged || renumbered)
    view.dispatch({ effects: repaint() })
}
function count(reset = false, bytes?: Uint8Array) {
  clearTimeout(statTimer)
  const doc = view.state.doc
  const changes = delta
  delta = undefined
  if (!worker && doc.length <= workerThreshold) {
    const id = revision
    queueMicrotask(() => {
      if (id === revision)
        receiveStats(new MessageEvent('message', { data: analyze(doc, id) }))
    })
    return
  }
  if (!worker) {
    worker = new Worker('./stats.js', { type: 'module' })
    worker.onmessage = receiveStats
    reset = true
  }
  if (bytes) worker.postMessage({ bytes, revision }, [bytes.buffer])
  else if (!reset && changes)
    worker.postMessage({ changes: changes.toJSON(), revision })
  else worker.postMessage({ text: doc.toString(), revision })
}
function snapshot() {
  return { ...doc, text: view.state.doc.toString() }
}
// Hold CodeMirror's immutable snapshot across asynchronous writes. A save,
// document switch or newer backup invalidates the stream on the main side.
async function backup() {
  const text = view.state.doc
  if (text.length < 262144) return call('draft', snapshot())
  const id = await call('draft', { header: doc, length: text.length })
  for (let offset = 0; offset < text.length; offset += 65536) {
    const chunk = text.sliceString(
      offset,
      Math.min(offset + 65536, text.length),
    )
    if (!(await call('draft', { id, offset, chunk }))) break
  }
}
function schedule() {
  clearTimeout(backupTimer)
  backupTimer = window.setTimeout(
    async () => {
      try {
        if (dirty) {
          const target = doc
          await backup()
          if (doc === target && dirty && prefs.autosave && doc.file && !lock)
            await save(false, true)
        }
      } catch (e) {
        notice(e)
      }
    },
    view.state.doc.length > 1000000 ? 1800 : 750,
  )
}
function changed(u?: ViewUpdate) {
  revision++
  clearTips()
  if (u) {
    trackEdits(u.changes.desc)
    mapReferences(u.changes.desc)
  }
  if (u) delta = delta ? delta.compose(u.changes) : u.changes
  const was = dirty
  dirty = true
  if (!was) title()
  clearTimeout(statTimer)
  statTimer = window.setTimeout(
    () => {
      if (view.state.doc.eq(baseline) && doc.eol === savedEol && !recovered) {
        dirty = false
        title()
        call('draft', null).catch(notice)
      }
      count()
    },
    u && u.state.doc.length > 300000 ? 400 : 155,
  )
  schedule()
}
let savedEol = 'LF',
  recovered = false
async function mount(next: Doc, recovery = false, resetRoot = false) {
  const bytes = next.bytes
  if (bytes) {
    next.text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    delete next.bytes
  }
  // Drop the previous worker heap, its string slices and queued scans together.
  if (
    worker &&
    (view.state.doc.length >= 250000 || next.text.length <= workerThreshold)
  ) {
    worker.terminate()
    worker = undefined
  }
  resetFind()
  meter.reset()
  clearTimeout(backupTimer)
  // Drafts written before encodings existed carry no field.
  next.encoding ||= 'UTF-8'
  if (doc.file && next.file !== doc.file) last = doc.file
  position()
  doc = next
  ctx.dir = doc.dir
  trackEdits()
  ctx.headingRevision++
  ctx.headings = []
  ctx.refs = new Map()
  resetNotes()
  ctx.notes = new Map()
  mathList = ''
  mathBlocks = []
  ctx.math = numberMath([], prefs.mathNumber)
  if (
    resetRoot ||
    !root ||
    (doc.file &&
      !doc.file.startsWith(root + '/') &&
      !doc.file.startsWith(root + '\\'))
  )
    root = doc.dir
  if (root) visited(root)
  const previousPos = doc.file ? positions()[doc.file] : undefined
  const p =
    previousPos ??
    (ctx.source
      ? 0
      : contentStart(doc.text.slice(0, 4096).split(/\r?\n/, 1)[0]))
  const s = state(doc.text, p)
  doc.text = ''
  view.setState(s)
  view.scrollDOM.scrollTop = 0
  baseline = s.doc
  dirty = recovered = recovery
  savedEol = doc.eol
  revision++
  title()
  remember()
  clearTimeout(statTimer)
  delta = undefined
  count(true, bytes)
  updateOutline(true)
  cursor()
  view.focus()
  if (previousPos) center()
  if (prefs.side !== 'outline') tree()
  if (!recovery) await call('draft', null)
}
async function save(as = false, auto = false): Promise<boolean> {
  if (savePending) {
    await savePending
    // Edits made while the earlier save was finishing still need this one.
    if (!as && !dirty) return true
  }
  const task = async () => {
    const current = view.state.doc
    const data = {
      ...snapshot(),
      history: prefs.history,
      keepEncoding: prefs.keepEncoding,
    }
    const defaultName =
      nameOf() === '未命名'
        ? (data.text.match(/^# +(.+)/m)?.[1] || '未命名').replace(
            /[\\/:*?"<>|]/g,
            '-',
          ) + '.md'
        : nameOf()
    if (as || !data.file) {
      data.file = ''
      data.name = defaultName
    }
    let result = await call('save', data)
    if (result?.conflict) {
      if (auto) {
        prefs.autosave = false
        apply()
        notice('磁盘上的文件已变化，已暂停自动保存')
        return false
      }
      const version = await call('version', data.file)
      const choice = await ask(
        '文件已被其他程序修改或删除',
        ['另存为', '覆盖磁盘版本', '取消'],
        data.file,
      )
      if (choice === 2) return false
      if (choice === 0) data.file = ''
      else data.version = version
      result = await call('save', data)
      if (result?.conflict) throw Error('文件再次变化，请重新保存')
    }
    if (!result) return false
    const prev = doc.file
    Object.assign(doc, result)
    ctx.dir = doc.dir
    baseline = current
    savedEol = data.eol
    recovered = false
    dirty = view.state.doc !== current || doc.eol !== savedEol
    remember()
    title()
    if (prev !== doc.file) {
      root = doc.dir
      view.dispatch({ effects: repaint() })
      if (prefs.side !== 'outline') tree()
    }
    if (!dirty) {
      clearTimeout(backupTimer)
      await call('draft', null)
    } else schedule()
    if (!auto)
      notice(
        (result.encoding !== 'UTF-8'
          ? '已按 ' + result.encoding + ' 保存 '
          : data.encoding !== 'UTF-8'
            ? '已转换为 UTF-8 并保存 '
            : '已保存 ') + nameOf(),
      )
    return !dirty
  }
  savePending = task()
  try {
    return await savePending
  } finally {
    savePending = undefined
  }
}
const ask = (message: string, buttons: string[], detail = '') =>
  call('ask', { message, buttons, detail })
async function mayLeave() {
  if (savePending) await savePending
  if (!dirty) return true
  const result = await ask(
    '保存对“' + nameOf() + '”的更改？',
    ['保存', '不保存', '取消'],
    '不保存将丢失本次更改。',
  )
  return result === 1 || (result === 0 && (await save()))
}
async function switchTo(cmd: string, file?: string, guess?: string) {
  if (lock) return
  lock = true
  try {
    let next: Doc | undefined
    if (cmd === 'open') {
      const d = await read(file!, '', guess)
      if (!d) return
      if ('folder' in d) {
        openRoot(d.folder)
        return
      }
      if (d.file === doc.file) return
      next = d
    } else if (cmd === 'guide') next = blank(guide, '欢迎使用 TypeMD.md')
    else next = blank()
    if (!(await mayLeave())) return
    if (cmd === 'close') {
      position()
      clearTimeout(backupTimer)
      await call('draft', null)
      await call('quit')
      return
    }
    await mount(next!)
  } finally {
    lock = false
  }
}
function openRoot(dir: string) {
  if (dir) visited(dir)
  if (!dir) return
  root = dir
  prefs.side = 'files'
  prefs.sidebar = true
  apply()
  ;($('#filter') as HTMLInputElement).value = ''
  tree()
}
async function tree() {
  if (!prefs.sidebar || prefs.side === 'outline') return call('watchTree', [])
  return renderFiles(root, doc.file)
}
async function modify(data) {
  if (lock || !root) return
  const { kind, dir, file } = data
  let name = ''
  if (kind === 'rename' || kind === 'duplicate') {
    const value =
      kind === 'duplicate'
        ? data.name.replace(/(\.[^.]+)$/, ' 副本$1')
        : data.name
    name =
      (await askName(kind === 'rename' ? '重命名' : '创建副本', value, dir)) ||
      ''
    if (!name || name === data.name) return
  }
  lock = true
  try {
    if (savePending) await savePending
    if (kind === 'duplicate') {
      if (file === doc.file && dirty && !(await save())) return
      await call('duplicate', { root, file, name })
      await tree()
      return
    }
    const result = await call('fileAction', {
      root,
      file,
      dir: kind === 'move' ? dir : undefined,
      name,
      kind,
    })
    if (!result) return
    const old = result.file,
      target = result.target || ''
    relocate(old, target)
    last = remapPath(last, old, target)
    if (doc.file) {
      const next = remapPath(doc.file, old, target)
      if (!next) await mount(blank())
      else if (next !== doc.file) {
        doc.file = next
        ctx.dir = doc.dir = next.slice(
          0,
          Math.max(next.lastIndexOf('/'), next.lastIndexOf('\\')),
        )
        title()
        remember()
        if (dirty) {
          await backup()
          schedule()
        }
        view.dispatch({ effects: repaint() })
      }
    }
    if (kind === 'move') showNew(dir)
    await tree()
    notice(
      result.trashed
        ? '已移到回收站'
        : kind === 'undo'
          ? '已撤销文件操作'
          : '已更新 ' + basename(target),
    )
  } finally {
    lock = false
  }
}
async function checkDisk() {
  if (
    !doc.file ||
    dirty ||
    savePending ||
    lock ||
    $('dialog').hasAttribute('open')
  )
    return
  const path = doc.file
  const version = await call('version', path)
  if (
    path !== doc.file ||
    dirty ||
    savePending ||
    lock ||
    version === doc.version
  )
    return
  lock = true
  try {
    if (
      version &&
      (await ask(
        '磁盘上的文件已更新',
        ['重新载入', '保留编辑器中的版本'],
        path,
      )) === 0
    ) {
      const fresh = await read(path)
      if (fresh && !('folder' in fresh) && !dirty) await mount(fresh)
    } else {
      recovered = true
      changed()
      if (!version) notice('原文件已移走或删除，请另存为')
    }
  } finally {
    lock = false
  }
}
async function action(cmd: string, data?: any) {
  if (
    ![
      'changed',
      'cursor',
      'check',
      'refreshTree',
      'spellNotice',
      'spellingChanged',
    ].includes(cmd)
  )
    $('.cellEdit')?.blur()
  switch (cmd) {
    case 'changed':
      changed(data)
      return
    case 'cursor':
      cursor()
      return
    case 'check':
      await checkDisk()
      return
    case 'jump':
      jump(data)
      return
    case 'fullscreen':
      document.body.classList.toggle('fullscreen', data)
      return
    case 'alwaysOnTop':
      ctx.alwaysOnTop = await call('alwaysOnTop')
      return
    case 'full':
    case 'max':
    case 'min':
    case 'window':
    case 'switchWindow':
    case 'previousWindow':
      await call(cmd, data)
      return
    case 'save':
    case 'saveAs':
      await save(cmd === 'saveAs')
      return
    case 'new':
    case 'guide':
    case 'open':
    case 'close':
      await switchTo(cmd, data)
      return
    case 'reopen': {
      const p = last || recents().find((f) => f !== doc.file)
      if (p) await switchTo('open', p)
      else notice('没有可重新打开的文档')
      return
    }
    case 'clearRecent':
      localStorage.removeItem('recent')
      localStorage.removeItem('folders')
      await call('clearRecent')
      if (!root) tree()
      return
    case 'folder':
      openRoot(await call('folder'))
      return
    case 'refreshTree':
      await tree()
      return
    case 'sort':
    case 'more':
      folderMenu(cmd, root)
      return
    case 'closeFolder':
      root = ''
      await tree()
      return
    case 'newFile':
    case 'newFolder': {
      if (!root) {
        if (cmd === 'newFile') return switchTo('new')
        const folder = await call('folder')
        if (!folder) return
        openRoot(folder)
      }
      if (lock) return
      const dir = data || root,
        folder = cmd === 'newFolder'
      const name = await askName(
        folder ? '新建文件夹' : '新建文档',
        folder ? '新建文件夹' : '未命名.md',
        dir,
      )
      if (!name) return
      lock = true
      try {
        if (!folder && !(await mayLeave())) return
        const file = await call('createEntry', {
          root,
          dir,
          folder,
          name:
            folder || /\.(md|markdown|mdown|txt|mkd|mdx)$/i.test(name)
              ? name
              : name + '.md',
        })
        showNew(dir)
        if (!folder) await mount(await call('open', file))
        else await tree()
      } finally {
        lock = false
      }
      return
    }
    case 'renameCurrent':
      if (!doc.file) {
        await save(true)
        return
      }
      if (!root) root = doc.dir
      await modify({
        file: doc.file,
        name: nameOf(),
        dir: doc.dir,
        kind: 'rename',
      })
      return
    case 'modify':
      await modify(data)
      return
    case 'fileLink': {
      const file = typeof data === 'string' ? data : data.file
      const pos =
        typeof data === 'string'
          ? null
          : view.posAtCoords({ x: data.x, y: data.y })
      const path = await call('relative', { file, dir: doc.dir })
      const text =
        '[' +
        basename(file).replace(/[[\]]/g, '') +
        '](' +
        encodeURIComponent(path)
          .replace(/%2F/gi, '/')
          .replace(/%3A/gi, ':')
          .replaceAll('(', '%28')
          .replaceAll(')', '%29') +
        ')'
      if (pos == null) insert(text)
      else insert(text, pos, pos)
      return
    }
    case 'quick':
      await quick(root, recents())
      return
    case 'searchLibrary': {
      const before = revision
      await searchLibrary(
        root,
        async (file, pos, end, version, encoding) => {
          if (doc.file !== file) await switchTo('open', file, encoding || '')
          if (doc.file !== file) return
          // The offsets belong to the decoding the search guessed. Another
          // choice in the picker yields other text, so nothing is selected.
          if (encoding && doc.encoding !== encoding) return
          if (
            version === null
              ? before !== revision
              : dirty || version !== doc.version
          ) {
            notice('文档已更改，请重新搜索')
            return
          }
          jump(pos)
          view.dispatch({ selection: { anchor: pos, head: end } })
        },
        dirty && doc.file
          ? {
              file: doc.file,
              text: view.state.doc.toString(),
              encoding: doc.encoding,
            }
          : undefined,
      )
      return
    }
    case 'history':
      await history(doc.file, (text) =>
        insert(text, 0, view.state.doc.length, 0),
      )
      return
    case 'show':
      if (doc.file) await call('show', doc.file)
      else notice('请先保存文档')
      return
    case 'codeWrap':
      prefs.codeWrap = !prefs.codeWrap
      apply()
      view.dispatch({ effects: repaint() })
      view.focus()
      return
    case 'settings':
      preferences((key) => {
        if (key === 'renderMode')
          call('renderMode', prefs.renderMode).catch(notice)
        if (key === 'autoUpdate')
          call('autoUpdate', prefs.autoUpdate).catch(notice)
        if (key === 'remoteEmbeds')
          call('remoteEmbeds', prefs.remoteEmbeds).catch(notice)
        if (
          ['inlineMath', 'legacyMath', 'latexMath', 'mathPreview'].includes(key)
        )
          reparse()
        if (key === 'mathNumber') {
          ctx.math = numberMath(mathBlocks, prefs.mathNumber)
          view.dispatch({ effects: repaint() })
        }
        if (['brackets', 'tabSize'].includes(key)) applyTyping()
        if (
          ['smartQuotes', 'smartDashes', 'quotePattern', 'codeWrap'].includes(
            key,
          )
        )
          view.dispatch({ effects: repaint() })
        if (key === 'keepEncoding') title()
        if (key === 'toolbar') toolbarState(view.state)
        if (key === 'readingSpeed') meter.display()
        if (dirty) schedule()
      })
      return
    case 'eol':
      doc.eol = doc.eol === 'CRLF' ? 'LF' : 'CRLF'
      changed()
      title()
      return
    case 'encoding': {
      // Re-read the file with another encoding. Edits would be lost, so the
      // document must be clean first.
      if (!doc.file) return notice('请先保存文档')
      if (dirty) return notice('请先保存或撤销修改，再更换编码')
      const chosen = await chooseEncoding(
        await call('encodings', doc.file),
        doc.encoding,
        prefs.keepEncoding,
      )
      if (!chosen || chosen === doc.encoding) return
      const fresh = await read(doc.file, chosen)
      if (fresh && !('folder' in fresh)) await mount(fresh)
      return
    }
    case 'spellingChanged':
      setSpelling(data)
      return
    case 'spellcheck':
      await (await import('./spelling')).spelling()
      return
    case 'spellNotice':
      notice(data)
      return
    case 'stats':
      meter.show()
      return
    case 'keys':
      showKeys()
      return
    case 'about': {
      const dialog = modal('关于 TypeMD')
      const notices = node('button', '', '第三方许可')
      const bar = node('div', 'dialogBar')
      bar.append(notices)
      dialog.append(
        node('p', '', 'TypeMD ' + __APP_VERSION__ + ' · 本地 Markdown 编辑器'),
        node('p', '', 'Electron · CodeMirror 6 · KaTeX · Mermaid'),
        node(
          'p',
          '',
          '以 MIT 许可证开源。崩溃和错误记录保存在本机的日志文件夹，不包含文档内容。',
        ),
        // Where settings, drafts and logs live matters most for a portable
        // copy that fell back to the system folder.
        node(
          'p',
          'aboutData',
          '数据目录：' +
            home.dir +
            (home.portable ? '（便携模式，随程序文件夹移动）' : ''),
        ),
        bar,
      )
      // The notices ship beside the bundle; the bundled licenses ask to
      // travel with the binaries, so they stay one click away.
      notices.onclick = async () => {
        const text = await fetch('./THIRD-PARTY-NOTICES.md')
          .then((r) => (r.ok ? r.text() : ''))
          .catch(() => '')
        modal('第三方软件许可').append(
          node('pre', 'notices', text || '无法读取第三方许可文件。'),
        )
      }
      return
    }
    case 'openLogs':
      call('openLogs').catch(notice)
      return
    case 'update': {
      // Manual check; the optional startup check runs in the main process.
      notice('正在检查更新…')
      try {
        const result = await call('update')
        if (!result.newer) {
          await ask(
            'TypeMD 已是最新版本',
            ['确定'],
            '当前版本 ' + result.current,
          )
          return
        }
        const choice = await ask(
          '发现新版本 ' + result.latest,
          ['下载', '取消'],
          '当前版本 ' + result.current + '。下载页将在浏览器中打开。',
        )
        if (choice === 0) await call('link', result.url)
      } catch (error) {
        const reason = String((error as Error)?.message || error).replace(
          /^Error invoking remote method .*?: Error: /,
          '',
        )
        await ask('无法检查更新', ['确定'], reason)
      }
      return
    }
    case 'source':
      source()
      break
    case 'focus':
      ctx.focus = !ctx.focus
      $('#editor').classList.toggle('focus', ctx.focus)
      view.dispatch({ effects: repaint() })
      break
    case 'typewriter':
      ctx.typewriter = !ctx.typewriter
      $('#editor').classList.toggle('typewriter', ctx.typewriter)
      if (ctx.typewriter) center()
      break
    case 'sidebar':
    case 'seamless':
    case 'toolbar':
    case 'status':
    case 'autosave':
      prefs[cmd] = !prefs[cmd]
      if (cmd === 'autosave' && dirty) schedule()
      break
    case 'outline':
    case 'articles':
    case 'files':
      prefs.side = cmd
      prefs.sidebar = true
      break
    case 'installTheme': {
      const file = await call('installTheme')
      if (file) {
        prefs.theme = 'theme/' + file
        await reloadThemes()
      }
      break
    }
    case 'reloadThemes':
      await reloadThemes()
      notice('已刷新主题')
      return
    case 'themeDir':
      await call('themeDir')
      return
    case 'light':
    case 'dark':
    case 'paper':
    case 'news':
    case 'system':
      prefs.theme = cmd
      break
    case 'zoomIn':
    case 'zoomOut':
    case 'reset':
      prefs.zoom =
        cmd === 'reset'
          ? 16
          : Math.max(11, Math.min(36, prefs.zoom + (cmd === 'zoomIn' ? 1 : -1)))
      break
    case 'inspect':
      inspectLink(view, data)
      return
    case 'link':
    case 'image':
      if (ctx.source || !view.state.selection.main.empty || !inspectLink(view))
        await format(cmd)
      return
    case 'linkTo': {
      if (data.startsWith('#[^')) {
        const pos = view.state.doc
          .toString()
          .indexOf('\n' + data.slice(1) + ':')
        if (pos >= 0) jump(pos + 1)
      } else if (/^(https?:|mailto:)/i.test(data)) await call('link', data)
      else {
        const href = data
          .trim()
          .replace(/\s+"[^"]*"\s*$/, '')
          .replace(/^<|>$/g, '')
        const hash = href.indexOf('#')
        const url = hash < 0 ? href : href.slice(0, hash)
        if (url) {
          const result = await call('resolveLink', { url, dir: ctx.dir })
          if (!result) return
          if (result.folder) {
            openRoot(result.folder)
            return
          }
          await switchTo('open', result.file)
          if (doc.file !== result.file) return
        }
        if (hash >= 0) {
          const fragment = decodeURIComponent(href.slice(hash + 1))
          const slug = slugger()
          for (const heading of documentHeadings(view.state.doc)) {
            if (slug(heading.title) === anchor(fragment)) {
              jump(heading.pos)
              return
            }
          }
          notice('找不到标题 “' + fragment + '”')
        }
      }
      return
    }
    case 'manageImages':
      await manageImages(view, doc.file, data)
      return
    case 'chooseImage':
    case 'pasteImage': {
      if (cmd === 'pasteImage' && !doc.file && !(await save())) return
      const start = view.state.doc
      const folder = prefs.useImageFolder
        ? imageMeta(start.sliceString(0, 8192)).folder
        : ''
      const { from, to } = view.state.selection.main
      const path =
        cmd === 'pasteImage'
          ? await call('pasteImage', { file: doc.file, folder })
          : await call('image', {
              file: data,
              dir: doc.dir,
              doc: doc.file,
              folder,
              copy: prefs.copyImages,
            })
      if (path && start === view.state.doc) {
        const paths: string[] = Array.isArray(path) ? path : [path]
        const text = paths
          .map(
            (p) =>
              '![' +
              basename(p).replace(/[[\]]/g, '') +
              '](' +
              encodePath(p) +
              ')',
          )
          .join('\n\n')
        insert(text, from, to)
      } else if (path) notice('文档已改变，图片未插入')
      return
    }
    case 'import': {
      const data = await call('import')
      if (!data) return
      const text = await (
        await import('./import')
      ).convert(data.file.toLowerCase(), data.data)
      if (lock || !(await mayLeave())) return
      await mount({ ...blank(text, data.name), dir: data.dir }, true)
      schedule()
      return
    }
    case 'pandoc':
      await pandoc(
        view.state.doc.toString(),
        nameOf(),
        ctx.dir,
        async (data) => {
          if (lock || !(await mayLeave())) return
          await mount({ ...blank(data.text, data.name), dir: data.dir }, true)
          schedule()
        },
      )
      return
    case 'htmlPlain':
    case 'docx':
    case 'html':
    case 'pdf':
    case 'png':
    case 'jpg':
    case 'print':
    case 'copyHTML': {
      const { render } = await import('./export')
      const sel = view.state.selection.main
      await render(
        cmd,
        cmd === 'copyHTML' && !sel.empty
          ? view.state.sliceDoc(sel.from, sel.to)
          : view.state.doc.toString(),
        nameOf(),
      )
      return
    }
    default:
      if (cmd.startsWith('theme/')) {
        prefs.theme = cmd
        break
      }
      if (/^recent\d+$/.test(cmd))
        await switchTo('open', recents()[Number(cmd.slice(6))])
      else await format(cmd)
      return
  }
  apply()
  toolbarState(view.state)
  await tree()
  view.focus()
}
function run(name: string, data?: any) {
  action(name, data).catch(notice)
}
window.addEventListener('action', ((e: CustomEvent) =>
  run(e.detail.name, e.detail.data)) as EventListener)
window.desktop.listen(run)
// Script errors reach the local log so a crash report can be diagnosed.
const report = (kind: string, error: unknown) => {
  const e = error as Error | undefined
  call('report', {
    kind,
    message: String(e?.message ?? error ?? ''),
    stack: String(e?.stack ?? ''),
  }).catch(() => {})
}
window.addEventListener('error', (e) => report('error', e.error || e.message))
window.addEventListener('unhandledrejection', (e) => {
  notice(e.reason)
  report('rejection', e.reason)
})
document.addEventListener('dragover', (e) => e.preventDefault())
document.addEventListener(
  'drop',
  (e) => {
    const file = e.dataTransfer?.files[0]
    if (file) {
      e.preventDefault()
      e.stopPropagation()
      const images = Array.from(e.dataTransfer!.files).filter((f) =>
        f.type.startsWith('image/'),
      )
      if (file.type.startsWith('image/')) {
        const at = view.posAtCoords({ x: e.clientX, y: e.clientY })
        if (at !== null) view.dispatch({ selection: { anchor: at } })
        run(
          'chooseImage',
          images.map((f) => window.desktop.path(f)),
        )
      } else run('open', window.desktop.path(file))
    }
  },
  true,
)
let filterTimer: number
$('#filter').oninput = () => {
  clearTimeout(filterTimer)
  filterTimer = window.setTimeout(() => tree(), 180)
}
// Ctrl/Command+wheel needs cancellation to zoom the text alone. Keep the
// blocking listener off the normal scrolling path, including after Alt+Tab.
function zoomWheel(e: WheelEvent) {
  if ((!e.ctrlKey && !e.metaKey) || !e.deltaY) return
  e.preventDefault()
  run(e.deltaY < 0 ? 'zoomIn' : 'zoomOut')
}
function releaseZoom() {
  document.removeEventListener('wheel', zoomWheel)
}
window.addEventListener(
  'keydown',
  (e) => {
    if (e.ctrlKey || e.metaKey)
      document.addEventListener('wheel', zoomWheel, { passive: false })
  },
  true,
)
window.addEventListener(
  'keyup',
  (e) => {
    if (!e.ctrlKey && !e.metaKey) releaseZoom()
  },
  true,
)
window.addEventListener('blur', releaseZoom)
async function startup() {
  setup()
  if (prefs.sourceOnStart) {
    source()
    apply()
  }
  reloadThemes().catch(notice)
  const {
    file,
    draft,
    renderMode,
    remoteEmbeds,
    autoUpdate,
    spelling,
    dataDir,
    portable,
  } = await call('init')
  prefs.renderMode = renderMode
  prefs.remoteEmbeds = remoteEmbeds
  prefs.autoUpdate = autoUpdate
  embeds.remote = remoteEmbeds
  home.dir = dataDir
  home.portable = portable
  if (spelling) setSpelling(spelling)
  if (draft) {
    await mount(draft, true)
    notice('已恢复上次未保存的草稿')
    return
  }
  const open = file || (prefs.restore && recents()[0])
  if (open) {
    try {
      const d = await read(open)
      if (d && 'folder' in d) {
        await mount(blank())
        openRoot(d.folder)
        return
      }
      if (d) {
        await mount(d)
        return
      }
    } catch (e) {
      notice(e)
    }
  }
  await mount(
    localStorage.started ? blank() : blank(guide, '欢迎使用 TypeMD.md'),
  )
  localStorage.started = '1'
}
startup().catch(notice)
