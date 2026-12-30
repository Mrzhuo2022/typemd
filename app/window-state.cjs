const fs = require('node:fs')
const path = require('node:path')

// The last window's geometry is restored on the next launch. A rectangle left
// behind by a display that is no longer attached falls back to the defaults.
let file = '',
  saved = {}
function init(dir) {
  file = path.join(dir, 'window-state.json')
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    // Anything but an object falls back to the default placement.
    if (parsed && typeof parsed === 'object') saved = parsed
  } catch {}
}
function visible(x, y) {
  const { screen } = require('electron')
  return screen
    .getAllDisplays()
    .some(
      ({ bounds }) =>
        x >= bounds.x &&
        x < bounds.x + bounds.width &&
        y >= bounds.y &&
        y < bounds.y + bounds.height,
    )
}
// Apply the saved rectangle with setBounds rather than constructor options:
// those describe the content area, which grows the window on every launch.
// `cascade` offsets additional windows so they do not stack exactly.
// Returns the rectangle that is now in effect, if there was one to restore.
function restore(win, cascade = 0) {
  const box = [saved.x, saved.y, saved.width, saved.height]
  if (!box.every(Number.isInteger)) return
  const { screen } = require('electron')
  const [minWidth, minHeight] = win.getMinimumSize()
  const { workArea } = screen.getDisplayMatching(saved)
  const size = {
    width: Math.max(minWidth, Math.min(saved.width, workArea.width)),
    height: Math.max(minHeight, Math.min(saved.height, workArea.height)),
  }
  for (const shift of [cascade, 0]) {
    const at = { x: saved.x + shift, y: saved.y + shift }
    if (visible(at.x, at.y)) {
      const rect = { ...at, ...size }
      win.setBounds(rect)
      return rect
    }
  }
}
// Window managers report a rectangle a pixel or two away from the one that
// was requested. Feeding that back would grow the window on every launch,
// so only user-driven changes replace the remembered rectangle.
function track(win, applied) {
  let timer
  const near = (a, b) =>
    !!a &&
    !!b &&
    ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= 2)
  const request = (_, bounds) => {
    if (bounds) applied = bounds
  }
  const observe = () => {
    // Maximized, full screen and minimized windows report a temporary shape.
    if (win.isMaximized() || win.isFullScreen() || win.isMinimized()) return
    const bounds = win.getBounds()
    if (!near(bounds, applied)) applied = bounds
  }
  const update = () => {
    if (win.isDestroyed() || win.isMinimized()) return
    const full = win.isFullScreen()
    saved.maximized = win.isMaximized() && !full
    saved.fullscreen = full
    if (applied) Object.assign(saved, applied)
    if (!file) return
    const tmp = file + '.tmp'
    try {
      fs.writeFileSync(tmp, JSON.stringify(saved), { mode: 0o600 })
      fs.renameSync(tmp, file)
    } catch {}
  }
  for (const event of [
    'resize',
    'move',
    'maximize',
    'unmaximize',
    'enter-full-screen',
    'leave-full-screen',
  ])
    win.on(event, () => {
      observe()
      clearTimeout(timer)
      timer = setTimeout(update, 400)
    })
  // Windows and macOS report the rectangle the user asked for.
  win.on('will-resize', request)
  win.on('will-move', request)
  // The app may quit right after the last window closes, so finish now.
  win.on('close', () => {
    clearTimeout(timer)
    observe()
    update()
  })
  win.on('closed', () => clearTimeout(timer))
}
module.exports = { init, restore, track, saved: () => saved }
