const { _electron } = require('playwright-core')
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path')
async function launch(t, file, content, existing, options = {}) {
  const root =
    existing || (await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-app-')))
  const doc = file && path.join(root, file)
  if (doc) await fs.writeFile(doc, content)
  const start = Date.now(),
    app = await _electron.launch({
      ...(process.env.TEST_EXECUTABLE
        ? { executablePath: process.env.TEST_EXECUTABLE }
        : {}),
      args: [
        '--user-data-dir=' + root,
        ...(options.autoUpdate ? [] : ['--typemd-no-auto-update']),
        ...(process.env.TEST_EXECUTABLE ? [] : ['.']),
        ...(doc ? [doc] : []),
      ],
      ...(options.updateDelay !== undefined
        ? {
            env: {
              ...process.env,
              TYPEMD_UPDATE_DELAY: String(options.updateDelay),
            },
          }
        : {}),
      timeout: 20000,
    })
  t.after(async () => {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    if (!existing)
      await fs
        .rm(root, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 250,
        })
        .catch(() => {})
  })
  // Run before waiting for the renderer so tests can stub main-process
  // modules before startup timers or first paint run.
  if (options.beforeReady) await options.beforeReady(app)
  const win = await app.firstWindow()
  // The hosted macOS runners start Electron and load KaTeX more slowly.
  win.setDefaultTimeout(process.platform === 'darwin' ? 20000 : 5000)
  const err = []
  win.on('pageerror', (e) => err.push(e.message))
  win.on('console', (m) => {
    if (m.type() === 'error') err.push(m.text().slice(0, 300))
  })
  await win.waitForSelector('.cm-content')
  await win.waitForFunction(
    () => document.getElementById('counts').textContent.length > 0,
  )
  const ms = Date.now() - start
  // macOS equivalents of the Windows keystrokes the tests press. The ⌘⌃
  // chords are spelled out because the generic rule below rewrites Control.
  const macKeys = {
    'Control+p': 'Meta+Shift+o',
    'Control+t': 'Meta+Alt+t',
    'Control+Shift+o': 'Meta+Alt+Shift+o',
    'Control+Shift+k': 'Meta+Alt+c',
    'Control+Shift+m': 'Meta+Alt+b',
    'Control+Shift+1': 'Meta+Control+1',
    'Control+Shift+2': 'Meta+Control+2',
    'Control+Shift+3': 'Meta+Control+3',
    'Control+End': 'Meta+ArrowDown',
    'Control+Home': 'Meta+ArrowUp',
    F3: 'Meta+g',
    'Shift+F3': 'Meta+Shift+g',
  }
  const press = async (k) => {
    let key = k
    if (process.platform === 'darwin') {
      const inEditor = () =>
        win.evaluate(() => !!document.activeElement?.closest('.cm-content'))
      // Inside the editor, Home and End only scroll on macOS: the caret
      // moves with ⌘ and the arrows there. Other widgets take the raw keys.
      if (/^(Shift\+)?(Home|End)$/.test(k) && (await inEditor()))
        key = k
          .replace(/Home$/, 'Meta+ArrowLeft')
          .replace(/End$/, 'Meta+ArrowRight')
      else key = macKeys[k] ?? k.replace('Control+', 'Meta+')
    }
    return win.keyboard.press(key)
  }
  const action = (name, data) =>
    win.evaluate(
      ([name, data]) =>
        window.dispatchEvent(
          new CustomEvent('action', { detail: { name, data } }),
        ),
      [name, data],
    )
  const saveTo = (target) =>
    app.evaluate(
      ({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ filePath })
      },
      path.join(root, target),
    )
  const read = (target) => fs.readFile(path.join(root, target), 'utf8')
  const until = async (target, part) => {
    // PDF export on the hosted macOS runners can take longer than the rest.
    const end = Date.now() + (process.platform === 'darwin' ? 30000 : 12000)
    while (Date.now() < end) {
      if ((await read(target).catch(() => '')).includes(part)) return
      await win.waitForTimeout(100)
    }
    throw Error(
      'Not written: ' +
        target +
        ' / ' +
        (await win.locator('#notice').textContent()) +
        ' ' +
        JSON.stringify(err),
    )
  }
  // Save and return to a settled editor: the clean marker in the title is
  // the editor's own signal that the file on disk is current, which a fixed
  // delay is not on a slow machine.
  const save = async () => {
    await press('Control+s')
    await win.waitForFunction(
      () => !document.getElementById('title').textContent.startsWith('●'),
    )
  }
  return {
    app,
    win,
    err,
    ms,
    press,
    action,
    saveTo,
    read,
    until,
    save,
    root,
    doc,
  }
}
module.exports = { launch }
