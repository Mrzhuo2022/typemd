const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  shell,
  clipboard,
  session,
  protocol,
  net,
} = require('electron')
const fs = require('node:fs/promises')
const { openAsBlob } = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { randomUUID } = require('node:crypto')
const files = require('./files.cjs')
const images = require('./images.cjs')
const library = require('./library.cjs')
const themes = require('./themes.cjs')
const conversion = require('./conversion.cjs')
const publishing = require('./publish.cjs')
const updater = require('./update.cjs')
// Must run before anything asks for the user data directory.
const home = require('./portable.cjs').userData(app)
app.setPath('userData', home.dir)
app.setPath('sessionData', home.dir)
const themeDir = () => path.join(app.getPath('userData'), 'themes')
const workspace = require('./workspace.cjs')
const placement = require('./window-state.cjs')
const logs = require('./logs.cjs')
const mac = process.platform === 'darwin'
const renderPref = path.join(app.getPath('userData'), 'render-mode.txt')
const defaultMode = process.platform === 'win32' ? '省内存' : '硬件加速'
let renderMode = defaultMode
try {
  const saved = require('node:fs').readFileSync(renderPref, 'utf8')
  if (['省内存', '硬件加速'].includes(saved)) renderMode = saved
} catch {}
// Remote embeds (iframes, network audio and video) stay off until the reader
// allows them. The choice is read before any window opens because it shapes
// the editor's content security policy.
const remotePref = path.join(app.getPath('userData'), 'remote-embeds.txt')
let remoteEmbeds = false
try {
  remoteEmbeds = require('node:fs').readFileSync(remotePref, 'utf8') === '允许'
} catch {}
// The startup update check asks GitHub once per session. The choice lives
// beside the other preferences the main process reads before windows open.
const updatePref = path.join(app.getPath('userData'), 'auto-update.txt')
let autoUpdate = true
try {
  autoUpdate = require('node:fs').readFileSync(updatePref, 'utf8') !== '关闭'
} catch {}
// A header can follow the remote-embed choice; a <meta> policy is fixed for
// the life of the page. Keep this in step with the assets the editor loads.
const csp = () =>
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' typemd://media data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; " +
  (remoteEmbeds
    ? "frame-src https:; media-src 'self' typemd://media blob: https:"
    : "frame-src 'none'; media-src 'self' typemd://media blob:")
// Crashes and errors leave a trace before any dialog appears. Main-process
// exceptions keep Electron's behaviour of reporting and carrying on.
logs.init(app.getPath('userData'))
logs.write(
  'info',
  `TypeMD ${app.getVersion()} 启动`,
  JSON.stringify({
    system: `${process.platform} ${os.release()} ${process.arch}`,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    renderMode,
    remoteEmbeds,
    portable: home.portable,
  }),
)
process.on('uncaughtException', (error) => {
  logs.write('crash', '主进程未捕获的异常', error?.stack || String(error), true)
  dialog.showErrorBox(
    'TypeMD',
    '程序遇到内部错误，可能无法继续正常工作。\n日志已写入 ' +
      logs.file() +
      '\n\n' +
      (error?.message || error),
  )
})
process.on('unhandledRejection', (reason) =>
  logs.write(
    'error',
    '主进程未处理的 Promise 拒绝',
    reason?.stack || String(reason),
  ),
)
app.on('will-quit', logs.flush)
// Workers and the GPU process report why they left; a clean exit is routine.
app.on('child-process-gone', (_, details) => {
  if (details.reason === 'clean-exit') return
  logs.write(
    'warn',
    `子进程退出：${details.type}${details.name ? ' · ' + details.name : ''}（${details.reason}，代码 ${details.exitCode}）`,
  )
})
// In accelerated mode leave normal JIT policies intact for high refresh
// scrolling. Limit young generation growth, never the full document heap.
if (!app.commandLine.hasSwitch('js-flags'))
  app.commandLine.appendSwitch(
    'js-flags',
    renderMode === '省内存' ? '--optimize-for-size' : '--max-semi-space-size=4',
  )
if (renderMode === '省内存') app.disableHardwareAcceleration()
const base = path.join(__dirname, '../dist')
const origin = 'typemd://editor'
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'typemd',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
])
const filters = [
  {
    name: 'Markdown',
    extensions: ['md', 'markdown', 'txt', 'mdown', 'mdx', 'mkd'],
  },
]
const send = (win, ...args) =>
  !win.isDestroyed() && win.webContents.send('action', ...args)
const { writer } = require('./drafts.cjs')
const drafts = () => path.join(app.getPath('userData'), 'drafts')
const states = new Map()
let lastReport = '',
  lastReportAt = 0,
  reports = 0
const spelling = require('./spelling.cjs')
function broadcast(...args) {
  for (const win of states.keys()) send(win, ...args)
}
let pending = []
function windowFor(file = '', draft = '') {
  const { maximized, fullscreen } = placement.saved(),
    others = states.size
  const win = new BrowserWindow({
    width: 1150,
    height: 830,
    minWidth: 560,
    minHeight: 390,
    show: false,
    title: 'TypeMD',
    backgroundColor: '#ffffff',
    icon: path.join(base, 'icon.png'),
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 13, y: 12 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  })
  const state = {
    file,
    draft: draft || path.join(drafts(), randomUUID() + '.json'),
    recover: !!draft,
    dirty: false,
    previews: new Map(),
    observers: workspace.observers(() => send(win, 'refreshTree')),
  }
  state.writeDraft = writer(state.draft)
  states.set(win, state)
  win.on('closed', () => {
    state.writeDraft({ cancel: true }).catch(() => {})
    state.observers.close()
    state.search?.abort()
    states.delete(win)
  })
  win.on('close', (e) => {
    if (state.dirty || state.cell) {
      e.preventDefault()
      send(win, 'close')
    }
  })
  win.on('enter-full-screen', () => send(win, 'fullscreen', true))
  win.on('leave-full-screen', () => send(win, 'fullscreen', false))
  win.on('focus', () => send(win, 'check'))
  const rect = placement.restore(win, others ? 24 : 0)
  placement.track(win, rect || win.getBounds())
  if (maximized) win.maximize()
  win.once('ready-to-show', () => {
    win.show()
    if (fullscreen) win.setFullScreen(true)
  })
  const wc = win.webContents
  wc.on('will-navigate', (e) => e.preventDefault())
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('render-process-gone', (_, details) => {
    state.dirty = false
    logs.write(
      'crash',
      `编辑进程退出：${details.reason}（代码 ${details.exitCode}）`,
      `文档：${state.file || '未命名'}`,
      true,
    )
    // Synchronous on purpose: destroying the last window starts the quit
    // sequence, and the dialog must be up before that happens.
    const choice = dialog.showMessageBoxSync({
      type: 'error',
      message: 'TypeMD',
      detail:
        '编辑进程异常退出。重新启动后可恢复已备份的草稿。\n日志已写入 ' +
        logs.file(),
      buttons: ['打开日志文件夹', '确定'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    })
    win.destroy()
    if (choice === 0) shell.openPath(logs.dir())
  })
  wc.on('context-menu', (_, params) => {
    if (!params.isEditable) return
    const items = [
      ...spelling.items(wc, params, (...args) => send(win, ...args)),
      { role: 'undo', label: '撤销' },
      { role: 'redo', label: '重做' },
      { type: 'separator' },
      ...['cut', 'copy', 'paste', 'selectAll'].map((role, i) => ({
        role,
        label: ['剪切', '复制', '粘贴', '全选'][i],
      })),
    ]
    if (params.selectionText)
      items.push(
        { type: 'separator' },
        ...[
          '加粗',
          '斜体',
          '行内代码',
          '超链接',
          '复制为 HTML',
          '复制为纯文本',
        ].map((label, i) => ({
          label,
          click: () =>
            send(
              win,
              ['bold', 'italic', 'code', 'link', 'copyHTML', 'copyPlain'][i],
            ),
        })),
      )
    Menu.buildFromTemplate(items).popup({ window: win })
  })
  win.loadURL(origin + '/index.html')
  return win
}
async function pick(win, opts) {
  let { filePaths } = await dialog.showOpenDialog(win, opts)
  return filePaths[0]
}
async function target(win, defaultPath, filters) {
  return (await dialog.showSaveDialog(win, { defaultPath, filters })).filePath
}
async function ask(win, message, buttons, detail = '') {
  return (
    await dialog.showMessageBox(win, {
      message,
      detail,
      type: 'question',
      buttons,
      defaultId: 0,
      cancelId: buttons.length - 1,
      noLink: true,
    })
  ).response
}
let updateTimer,
  updatePrompted = false,
  updateCheckedManually = false,
  updateChecked = false
// The startup check asks GitHub once per session, whatever it finds: a
// window opened later does not ask again. A failed check stays quiet; only a
// newer release opens a dialog.
function scheduleUpdate(win) {
  if (
    !autoUpdate ||
    updateTimer ||
    updatePrompted ||
    updateChecked ||
    updateCheckedManually ||
    process.argv.includes('--typemd-no-auto-update')
  )
    return
  const delay = Number(process.env.TYPEMD_UPDATE_DELAY)
  updateTimer = setTimeout(
    async () => {
      updateTimer = undefined
      updateChecked = true
      if (!autoUpdate || updatePrompted || updateCheckedManually) return
      let result
      try {
        result = await updater.check()
      } catch {
        return
      }
      const target = win.isDestroyed()
        ? [...states.keys()].find((w) => !w.isDestroyed())
        : win
      if (
        !autoUpdate ||
        !result.newer ||
        !target ||
        updatePrompted ||
        updateCheckedManually
      )
        return
      updatePrompted = true
      const choice = await ask(
        target,
        '发现新版本 ' + result.latest,
        ['下载', '取消'],
        '当前版本 ' + result.current + '。下载页将在浏览器中打开。',
      )
      if (choice === 0) shell.openExternal(result.url)
    },
    Number.isFinite(delay) && delay >= 0 ? delay : 3000,
  )
}
async function fileOrFolder(file, encoding = '') {
  if ((await fs.stat(file)).isDirectory()) return { folder: file }
  const doc = await files.read(file, true, encoding)
  if (!doc.needEncoding) app.addRecentDocument(file)
  return doc
}
ipcMain.handle('command', async (event, cmd, d) => {
  if (
    event.senderFrame !== event.sender.mainFrame ||
    !event.senderFrame.url.startsWith(origin + '/')
  )
    throw Error('非法请求')
  const win = BrowserWindow.fromWebContents(event.sender),
    state = states.get(win)
  switch (cmd) {
    case 'init': {
      // A recovery file that cannot be read is dropped. Keeping it would
      // open an empty window at every launch with no way to clear it.
      let draft
      if (state.recover)
        try {
          draft = JSON.parse(await fs.readFile(state.draft, 'utf8'))
          if (typeof draft?.text !== 'string') throw Error('草稿缺少正文')
        } catch (error) {
          logs.write(
            'error',
            '草稿无法读取，已丢弃',
            error?.stack || String(error),
          )
          await fs.rm(state.draft, { force: true }).catch(() => {})
          draft = undefined
        }
      const info = {
        dataDir: home.dir,
        portable: home.portable,
        renderMode,
        remoteEmbeds,
        autoUpdate,
        spelling: spelling.current(),
        ...(draft ? { draft } : { file: state.file }),
      }
      scheduleUpdate(win)
      return info
    }
    case 'spellingInfo':
      return spelling.info()
    case 'setSpelling':
      return spelling.change(d, broadcast)
    case 'removeSpelling':
      return spelling.remove(d)
    case 'renderMode':
      if (!['硬件加速', '省内存'].includes(d)) throw Error('未知的渲染模式')
      await files.atomic(renderPref, d)
      renderMode = d
      return
    case 'report': {
      // Errors from the editor's own scripts. A burst of identical messages
      // counts once, and a session logs at most a hundred of them.
      const message = String(d?.message ?? '').slice(0, 600),
        key = d?.kind + message
      if (key === lastReport && Date.now() - lastReportAt < 10000) return
      lastReport = key
      lastReportAt = Date.now()
      if (reports++ < 100)
        logs.write(
          'renderer',
          `[${String(d?.kind ?? '').slice(0, 20)}] ${message}`,
          String(d?.stack ?? ''),
        )
      return
    }
    case 'logDir':
      return logs.dir()
    case 'openLogs':
      await fs.mkdir(logs.dir(), { recursive: true })
      return shell.openPath(logs.dir())
    case 'update':
      updateCheckedManually = true
      if (updateTimer) {
        clearTimeout(updateTimer)
        updateTimer = undefined
      }
      return updater.check()
    case 'autoUpdate':
      await files.atomic(updatePref, d ? '开启' : '关闭')
      autoUpdate = !!d
      if (!autoUpdate && updateTimer) {
        clearTimeout(updateTimer)
        updateTimer = undefined
      }
      if (autoUpdate) scheduleUpdate(win)
      return
    case 'remoteEmbeds':
      await files.atomic(remotePref, d ? '允许' : '')
      remoteEmbeds = !!d
      return
    case 'cell':
      state.cell = d
      return
    case 'dirty':
      state.dirty = d
      win.setDocumentEdited(d)
      return
    case 'draft':
      return state.writeDraft(d)
    case 'ask':
      return ask(win, d.message, d.buttons, d.detail)
    case 'title':
      state.current = d.file
      win.setTitle(d.title)
      return
    case 'switchWindow':
    case 'previousWindow': {
      const open = [...states.keys()].filter((w) => !w.isDestroyed())
      const step = cmd === 'switchWindow' ? 1 : -1
      const next = open[(open.indexOf(win) + step + open.length) % open.length]
      if (next && next !== win) {
        if (next.isMinimized()) next.restore()
        next.show()
        next.focus()
      }
      return
    }
    case 'window':
      windowFor(d || '')
      return
    case 'min':
      win.minimize()
      return
    case 'max':
      win.isMaximized() ? win.unmaximize() : win.maximize()
      return
    case 'alwaysOnTop':
      win.setAlwaysOnTop(!win.isAlwaysOnTop())
      return win.isAlwaysOnTop()
    case 'full':
      win.setFullScreen(!win.isFullScreen())
      return
    case 'quit':
      state.cell = false
      state.dirty = false
      win.close()
      return
    case 'edit':
      if (
        ['cut', 'copy', 'paste', 'selectAll', 'pasteAndMatchStyle'].includes(d)
      )
        event.sender[d]()
      return
    case 'clipboard':
      clipboard.writeText(d)
      return
    case 'open': {
      const chosen = typeof d === 'object' && d ? d.encoding : ''
      const file =
        (typeof d === 'string' ? d : d?.file) ||
        (await pick(win, { properties: ['openFile'], filters }))
      return file ? fileOrFolder(file, chosen) : null
    }
    case 'encodings':
      return files.samples(d)
    case 'folder':
      return pick(win, { properties: ['openDirectory'] })
    case 'list':
      return workspace.list(d.dir, d)
    case 'watchTree':
      state.observers.sync(d)
      return
    case 'relative':
      return (d.dir ? path.relative(d.dir, d.file) : d.file)
        .split(path.sep)
        .join('/')
    case 'resolveLink': {
      const raw = decodeURIComponent(d.url)
      if (/^[/\\]{2}/.test(raw) || (!path.isAbsolute(raw) && !d.dir))
        throw Error('请先保存当前文件，再打开相对路径')
      const file = path.resolve(d.dir || '.', raw)
      const info = await fs.stat(file).catch((e) => {
        if (e.code !== 'ENOENT') throw e
      })
      if (info?.isDirectory()) return { folder: file }
      if (!files.md.test(file))
        throw Error('仅支持打开本地 Markdown 文件和文件夹')
      if (!info) {
        if (
          (await ask(
            win,
            '未找到链接的文档，是否新建？',
            ['新建', '取消'],
            file,
          )) !== 0
        )
          return null
        await fs.writeFile(file, '', { flag: 'wx', mode: 0o600 })
      }
      return { file }
    }
    case 'createEntry':
      return workspace.create(d.root, d.dir, d.name, d.folder)
    case 'duplicate': {
      const stat = await workspace.checked(d.root, d.file)
      if (!stat.isFile()) throw Error('请选择文件')
      return workspace.duplicate(d.root, d.file, d.name)
    }
    case 'fileAction': {
      const undo = d.kind === 'undo'
      if (undo && (!state.lastMove || state.lastMove.root !== d.root))
        throw Error('没有可以撤销的移动或重命名')
      const file = undo ? state.lastMove.target : d.file
      const stat = await workspace.checked(d.root, file)
      for (const [w, s] of states)
        if (w !== win && s.current && workspace.inside(file, s.current))
          throw Error('请先关闭其他窗口里打开的相关文档。')
      if (d.kind === 'trash') {
        if (
          state.current &&
          workspace.inside(file, state.current) &&
          state.dirty
        )
          throw Error('请先保存正在编辑的文档')
        const choice = await ask(
          win,
          stat.isDirectory()
            ? '将文件夹及全部内容移到回收站？'
            : '将文件移到回收站？',
          ['移到回收站', '取消'],
          file,
        )
        if (choice !== 0) return null
        const current = await workspace.checked(d.root, file)
        if (stat.ino !== current.ino || stat.dev !== current.dev)
          throw Error('文件已被替换，操作已取消')
        await shell.trashItem(file)
        return { file, trashed: true }
      }
      const dir = undo
        ? path.dirname(state.lastMove.file)
        : d.dir || path.dirname(file)
      const name = undo
        ? path.basename(state.lastMove.file)
        : d.name || path.basename(file)
      const result = await workspace.rename(
        d.root,
        file,
        dir,
        name,
        undo ? state.lastMove : null,
      )
      if (result) state.lastMove = undo ? null : { ...result, root: d.root }
      return result
    }
    case 'clearRecent':
      app.clearRecentDocuments()
      return
    case 'search': {
      state.search?.abort()
      state.search = new AbortController()
      return library.searchInWorker(d, state.search.signal)
    }
    case 'cancelSearch':
      state.search?.abort()
      return
    case 'versions':
      return library.versions(app.getPath('userData'), d)
    case 'restore':
      return library.restore(app.getPath('userData'), d.file, d.name)
    case 'version':
      return files.version(d)
    case 'show':
      shell.showItemInFolder(d)
      return
    case 'save': {
      if (d.file && !files.md.test(d.file)) throw Error('无效的文件类型')
      if (!d.file) {
        d.file = await target(win, d.name, filters)
        if (!d.file) return
        if (!files.md.test(d.file)) throw Error('请使用 .md 或 .txt 文件扩展名')
        d.version = await files.version(d.file)
      }
      if (d.history) await library.record(app.getPath('userData'), d)
      const result = await files.save(d)
      if (result.file) app.addRecentDocument(result.file)
      return result
    }
    case 'image': {
      const paths = d.file
        ? [d.file].flat()
        : (
            await dialog.showOpenDialog(win, {
              properties: d.one
                ? ['openFile']
                : ['openFile', 'multiSelections'],
              filters: [
                {
                  name: '图片',
                  extensions: [
                    'png',
                    'jpg',
                    'jpeg',
                    'gif',
                    'webp',
                    'svg',
                    'avif',
                    'bmp',
                  ],
                },
              ],
            })
          ).filePaths
      if (!paths.length) return
      if (paths.some((file) => !files.image.test(file)))
        throw Error('请选择图片文件')
      const result = []
      for (const file of paths)
        result.push(
          d.copy && d.doc
            ? await images.add(d.doc, d.folder, file)
            : images.relative(d.dir, file),
        )
      return d.one ? result[0] : result
    }
    case 'pasteImage': {
      const img = clipboard.readImage()
      if (img.isEmpty()) throw Error('剪贴板中没有图片')
      return images.add(d.file, d.folder, null, img.toPNG())
    }
    case 'manageImages': {
      const paths = await Promise.all(
        d.urls.map((url) => images.resolve({ ...d, url })),
      )
      if (d.method === 'copy') {
        const results = []
        for (const file of paths)
          results.push(await images.add(d.file, d.folder, file))
        return results
      }
      if (d.method !== 'upload') throw Error('不支持的操作')
      const ok = await ask(
        win,
        '将选中的 ' + paths.length + ' 张图片交给 PicGo 上传？',
        ['上传', '取消'],
        '图片将发送到你在 PicGo 中配置的图床。\n\n' + paths.join('\n'),
      )
      if (ok !== 0) return
      return images.picgo(paths)
    }
    case 'previewImage': {
      // Only resolved local images get a URL. Neither the file path nor a
      // large base64 string crosses back into the editor.
      const file = await images.resolve(d)
      const url = 'typemd://media/' + randomUUID()
      state.previews.set(url, file)
      return url
    }
    case 'releaseImage':
      state.previews.delete(d)
      return
    case 'loadImage':
      return images.load(d)
    case 'link': {
      const url = new URL(d)
      if (['http:', 'https:', 'mailto:'].includes(url.protocol))
        await shell.openExternal(url.href)
      return
    }
    case 'print':
      return new Promise((resolve, reject) =>
        event.sender.print({ printBackground: true }, (ok, error) => {
          if (!ok && error && !/cancel/i.test(error)) reject(Error(error))
          else resolve(ok)
        }),
      )

    case 'themeList':
      return themes.list(themeDir())
    case 'loadTheme':
      return themes.load(themeDir(), d)
    case 'themeDir': {
      await themes.list(themeDir())
      const error = await shell.openPath(themeDir())
      if (error) throw Error(error)
      return
    }
    case 'installTheme': {
      const file = await pick(win, {
        properties: ['openFile'],
        filters: [{ name: 'CSS 主题', extensions: ['css'] }],
      })
      if (file) return themes.install(themeDir(), file)
      return
    }
    case 'pandocInfo':
      return {
        formats: Object.fromEntries(
          Object.entries(conversion.formats).map(([ext, [title]]) => [
            ext,
            title,
          ]),
        ),
        installed: await conversion.find(app.getPath('userData')),
      }
    case 'pandocChoose': {
      const file = await pick(win, {
        title: '选择已安装的 Pandoc 程序',
        properties: ['openFile'],
      })
      if (!file) return conversion.find(app.getPath('userData'))
      return conversion.choose(app.getPath('userData'), file)
    }
    case 'pandocImport':
    case 'pandocExport': {
      const extra = conversion.args(d?.args)
      const info = await conversion.find(app.getPath('userData'))
      if (!info) throw Error('请选择 Pandoc 程序')
      if (cmd === 'pandocImport') {
        // A command can name its own reader, so any file may be picked.
        const file = await pick(win, {
          properties: ['openFile'],
          ...(extra.length
            ? {}
            : {
                filters: [
                  {
                    name: 'Pandoc',
                    extensions: Object.keys(conversion.formats).filter(
                      (ext) => conversion.formats[ext][2],
                    ),
                  },
                ],
              }),
        })
        if (!file) return
        return conversion.consume(info.exe, file, extra)
      }
      if (!Object.hasOwn(conversion.formats, d.ext)) throw Error('不支持此格式')
      const title = path.parse(d.name).name
      const out = await target(win, title + '.' + d.ext, [
        { name: conversion.formats[d.ext][0], extensions: [d.ext] },
      ])
      if (!out) return
      if (!out.toLowerCase().endsWith('.' + d.ext)) throw Error('扩展名不匹配')
      const expected = await files.version(out)
      const result = await conversion.produce(
        info.exe,
        d.ext,
        d.text,
        title,
        extra,
        typeof d.dir === 'string' && path.isAbsolute(d.dir) ? d.dir : undefined,
      )
      if (!(await files.atomic(out, result.data, expected)))
        throw Error('目标文件已被其他程序修改，请重新导出')
      return { file: out, warning: result.warning }
    }
    case 'import': {
      const file = await pick(win, {
        properties: ['openFile'],
        filters: [{ name: 'Word / HTML', extensions: ['docx', 'html', 'htm'] }],
      })
      if (!file) return
      if (!/\.(docx|html?)$/i.test(file))
        throw Error('请选择 DOCX 或 HTML 文件')
      if ((await fs.stat(file)).size > 32 * 1024 * 1024)
        throw Error('导入文件不能超过 32 MB')
      return {
        file,
        name: path.parse(file).name + '.md',
        dir: path.dirname(file),
        data: await fs.readFile(
          file,
          /\.docx$/i.test(file) ? 'base64' : 'utf8',
        ),
      }
    }
    case 'export': {
      const ext = d.ext
      if (!['html', 'pdf', 'docx', 'png', 'jpg'].includes(ext))
        throw Error('文件类型无效')
      const out = await target(win, d.name + '.' + ext, [
        { name: ext.toUpperCase(), extensions: [ext] },
      ])
      if (!out) return
      if (!out.toLowerCase().endsWith('.' + ext)) throw Error('扩展名不匹配')
      const bytes =
        ext === 'docx'
          ? Buffer.from(d.data, 'base64')
          : ext === 'html'
            ? d.html
            : await publishing.publish(d)
      await files.atomic(out, bytes)
      return out
    }
  }
})
function args(argv) {
  return argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((a) => !a.startsWith('-') && a !== '.')
    .map((a) => path.resolve(a))
}
app.on('open-file', (e, file) => {
  e.preventDefault()
  if (app.isReady()) windowFor(file)
  else pending.push(file)
})
app.on('window-all-closed', () => {
  if (!mac) app.quit()
})
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_, argv) => {
    const paths = args(argv)
    if (paths.length) paths.forEach((p) => windowFor(p))
    else windowFor()
  })
  app.whenReady().then(async () => {
    placement.init(app.getPath('userData'))
    protocol.handle('typemd', async (req) => {
      const u = new URL(req.url)
      if (u.host === 'media') {
        for (const state of states.values()) {
          const file = state.previews.get(req.url)
          if (!file) continue
          return openAsBlob(file)
            .then((blob) => {
              const headers = {
                'Content-Type': images.contentType(file),
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy':
                  "default-src 'none'; style-src 'unsafe-inline'; sandbox",
                'Cache-Control': 'no-store',
                'Accept-Ranges': 'bytes',
              }
              // Players seek by asking for byte ranges.
              const range = /^bytes=(\d*)-(\d*)$/.exec(
                req.headers.get('range') || '',
              )
              if (!range)
                return new Response(blob, {
                  headers: { ...headers, 'Content-Length': String(blob.size) },
                })
              const start = range[1]
                ? Number(range[1])
                : Math.max(0, blob.size - Number(range[2]))
              const end =
                range[1] && range[2]
                  ? Math.min(Number(range[2]), blob.size - 1)
                  : blob.size - 1
              if (!(start <= end))
                return new Response('', {
                  status: 416,
                  headers: {
                    ...headers,
                    'Content-Range': 'bytes */' + blob.size,
                  },
                })
              const part = blob.slice(start, end + 1)
              return new Response(part, {
                status: 206,
                headers: {
                  ...headers,
                  'Content-Length': String(part.size),
                  'Content-Range': `bytes ${start}-${end}/${blob.size}`,
                },
              })
            })
            .catch(() => new Response('', { status: 404 }))
        }
        return new Response('', { status: 404 })
      }
      if (u.host === 'publish') return publishing.page(u.pathname)
      const file = path.resolve(base, '.' + decodeURIComponent(u.pathname))
      if (u.host !== 'editor' || !file.startsWith(base + path.sep))
        return new Response('', { status: 403 })
      const response = await net
        .fetch(pathToFileURL(file).href)
        .catch(() => null)
      if (!response) return new Response('', { status: 404 })
      if (path.extname(file) !== '.html') return response
      const headers = new Headers(response.headers)
      headers.set('Content-Security-Policy', csp())
      return new Response(response.body, { status: response.status, headers })
    })
    spelling.init(broadcast)
    session.defaultSession.setPermissionRequestHandler((_, permission, cb) =>
      cb(false),
    )
    Menu.setApplicationMenu(
      mac
        ? Menu.buildFromTemplate([
            { role: 'appMenu' },
            { role: 'editMenu' },
            { role: 'windowMenu' },
          ])
        : null,
    )
    const paths = [...new Set([...args(process.argv), ...pending])]
    paths.forEach((p) => windowFor(p))
    const lost = await fs.readdir(drafts()).catch(() => [])
    for (const f of lost)
      if (f.endsWith('.json')) windowFor('', path.join(drafts(), f))
      else if (/^\.typemd-[a-f0-9-]{36}\.tmp$/.test(f))
        fs.rm(path.join(drafts(), f), { force: true }).catch(() => {})
    if (!states.size) windowFor()
    app.on('activate', () => {
      if (!states.size) windowFor()
    })
  })
}
