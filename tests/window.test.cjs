const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path')
const bounds = (app) =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getBounds(),
  )
// Display scaling may round a rectangle by a pixel or two.
const near = (a, b) =>
  ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= 2)
test('window size, position and maximized state survive a restart', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-window-'))
  const first = await launch(t, '一篇.md', '正文', dir)
  const defaults = await bounds(first.app)
  // The window has to fit the work area: on the 1024×768 display of a hosted
  // macOS runner the system shifts one that would not, by its own measure.
  const work = await first.app.evaluate(
    ({ screen }) => screen.getPrimaryDisplay().workArea,
  )
  const wanted = {
    x: 160,
    y: 120,
    width: Math.min(900, work.width - 200),
    height: Math.min(620, work.height - 160),
  }
  await first.app.evaluate(
    ({ BrowserWindow }, rect) =>
      BrowserWindow.getAllWindows()[0].setBounds(rect),
    wanted,
  )
  await first.win.waitForTimeout(600)
  await first.app.close()
  const second = await launch(t, '另一篇.md', '二', dir)
  const rect = await bounds(second.app)
  assert.ok(near(rect, wanted), JSON.stringify(rect))
  // Restoring what was saved must not grow the window again. Each launch is
  // rounded by the system on its own (macOS reported 675 and then 677 for
  // one request), so compare within the same tolerance the state file uses:
  // a drift would show as a rectangle beyond it, and as one that grows.
  await second.app.close()
  const again = await launch(t, '再一篇.md', '二', dir)
  const onceMore = await bounds(again.app)
  assert.ok(near(onceMore, rect), JSON.stringify(onceMore))
  assert.ok(
    onceMore.width <= rect.width + 2 && onceMore.height <= rect.height + 2,
    JSON.stringify(onceMore),
  )
  await again.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].maximize(),
  )
  // The state file is written a moment after the last window event.
  await again.win.waitForTimeout(700)
  const maximized = await again.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].isMaximized(),
  )
  // Under xvfb there is no window manager, so a window cannot maximize.
  if (process.platform !== 'linux') assert.ok(maximized)
  else if (!maximized)
    t.diagnostic('no window manager: the maximized restart is not checked')
  await again.app.close()
  const third = await launch(t, '第三篇.md', '三', dir)
  if (maximized) {
    assert.ok(
      await third.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].isMaximized(),
      ),
    )
    // Leaving maximized returns to the remembered rectangle.
    await third.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].unmaximize(),
    )
    await third.win.waitForTimeout(300)
    assert.ok(
      near(await bounds(third.app), rect),
      JSON.stringify(await bounds(third.app)),
    )
  }
  assert.deepEqual(third.err, [])
  await third.app.close()
  // A display that is no longer attached must not strand the window.
  await fs.writeFile(
    path.join(dir, 'window-state.json'),
    JSON.stringify({ x: -5000, y: -5000, width: 1200, height: 700 }),
  )
  const fourth = await launch(t, '第四篇.md', '四', dir)
  const fallback = await bounds(fourth.app)
  assert.ok(near(fallback, defaults), JSON.stringify(fallback))
  assert.deepEqual(fourth.err, [])
  await fourth.app.close()
  await fs.rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 6,
    retryDelay: 200,
  })
})
