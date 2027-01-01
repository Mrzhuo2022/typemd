const fs = require('node:fs/promises'),
  path = require('node:path')
const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
test('startup, renderer errors and a renderer crash reach the local log', async (t) => {
  const { win, app, action, until, read, err, root } = await launch(
    t,
    '日志.md',
    '# 日志\n\n正文',
  )
  const { version } = require('../package.json')
  const day = new Date().toISOString().slice(0, 10),
    log = path.join('logs', day + '.log')
  // The day's file opens with a startup line that names the version and
  // system, and nothing else lives beside the last few days.
  await until(log, `TypeMD ${version} 启动`)
  const lines = (await read(log)).split('\n')
  const startup = lines[lines.findIndex((l) => l.includes('启动')) + 1]
  assert.match(startup, new RegExp('"system":"' + process.platform))
  assert.match(startup, /"renderMode":"(省内存|硬件加速)"/)
  // A script error is logged once even when it repeats, with its stack.
  await win.evaluate(() => {
    for (let i = 0; i < 3; i++)
      setTimeout(() => {
        throw new TypeError('typemd-log-probe')
      }, 0)
  })
  await until(log, '[error] typemd-log-probe')
  await win.waitForTimeout(1200)
  const text = await read(log)
  assert.equal(text.split('typemd-log-probe').length - 1, 2)
  assert.match(
    text,
    /\[renderer\] \[error\] typemd-log-probe\nTypeError: typemd-log-probe\n\s+at /,
  )
  assert.ok(!text.includes('# 日志'), 'documents never enter the log')
  // The Help entry opens that same folder (a CI runner may report the 8.3
  // short name of the temp folder).
  assert.equal(
    await fs.realpath(
      await win.evaluate(() => window.desktop.invoke('logDir')),
    ),
    await fs.realpath(path.join(root, 'logs')),
  )
  // Crashing the editor records the reason before the dialog appears. The
  // page is gone by then, so the log is polled from Node, and the quit that
  // follows the last window is held back so the stub can be read.
  // Under xvfb the harness starts Electron without the Chromium sandbox, and
  // there forcefullyCrashRenderer() leaves the renderer running: no event,
  // no dialog, nothing to check. The crash path is covered on the other two
  // systems, where it runs.
  const noSandbox = process.platform === 'linux'
  if (noSandbox) {
    t.diagnostic(
      'renderer crash not driven: Electron runs without the sandbox here',
    )
    return
  }
  await app.evaluate(({ dialog, app }) => {
    globalThis.shown = []
    dialog.showMessageBoxSync = (options) => {
      globalThis.shown.push(options)
      return 1
    }
    app.quit = () => {}
    // Evidence for a crash that never reaches the log: which processes
    // reported leaving, and what the process list looks like afterwards.
    globalThis.gone = []
    app.on('child-process-gone', (_, d) =>
      globalThis.gone.push(
        'child:' + d.type + ':' + d.reason + ':' + d.exitCode,
      ),
    )
  })
  await app.evaluate(({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents
    globalThis.gone.push('listener:' + wc.listenerCount('render-process-gone'))
    wc.on('render-process-gone', (_, d) =>
      globalThis.gone.push('render:' + d.reason + ':' + d.exitCode),
    )
    wc.forcefullyCrashRenderer()
  })
  let crash = '',
    shown = []
  for (const end = Date.now() + 8000; Date.now() < end && !shown.length;) {
    await new Promise((ok) => setTimeout(ok, 100))
    crash = await read(log).catch(() => '')
    shown = await app.evaluate(() => globalThis.shown).catch(() => [])
  }
  const diagnose = async () => {
    const info = await app.evaluate(({ app }) => ({
      gone: globalThis.gone,
      metrics: app
        .getAppMetrics()
        .map((m) => m.type + ':' + m.name + ':' + (m.status ?? '')),
    }))
    return JSON.stringify(info)
  }
  if (!/\[crash\] 编辑进程退出/.test(crash))
    t.diagnostic('crash never logged: ' + (await diagnose()))
  assert.match(
    crash,
    /\[crash\] 编辑进程退出：[a-z-]+（代码 -?\d+）\n文档：.*日志\.md/,
  )
  assert.deepEqual(
    err.filter((e) => !e.includes('typemd-log-probe')),
    [],
  )
  assert.equal(shown.length, 1)
  assert.match(shown[0].detail, /日志已写入 .*logs[\\/]\d{4}-\d\d-\d\d\.log/)
  assert.deepEqual(shown[0].buttons, ['打开日志文件夹', '确定'])
})
