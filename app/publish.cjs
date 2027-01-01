const { app, BrowserWindow } = require('electron')
const { randomUUID } = require('node:crypto')
const jobs = new Map()

// The export document is ephemeral, offline, and has no editor preload.
function page(path) {
  const html = jobs.get(path)
  if (!html) return new Response('', { status: 404 })
  jobs.delete(path)
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'",
    },
  })
}
function pdf(wc, options) {
  const margin = [10, 15, 18, 20, 25, 30].includes(options.margin)
    ? options.margin / 25.4
    : 18 / 25.4
  const header =
    '<div style="margin:auto;font:11px sans-serif;color:#555;max-width:86%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span class="title"></span></div>'
  const footer =
    '<div style="margin:auto;font:11px sans-serif;color:#555"><span class="pageNumber"></span> / <span class="totalPages"></span></div>'
  return wc.printToPDF({
    printBackground: true,
    pageSize: ['A3', 'A4', 'A5', 'Letter', 'Legal'].includes(options.paper)
      ? options.paper
      : 'A4',
    landscape: !!options.landscape,
    generateDocumentOutline: !!options.outline,
    generateTaggedPDF: true,
    margins: { top: margin, bottom: margin, left: margin, right: margin },
    displayHeaderFooter: !!(options.header || options.pages),
    headerTemplate: options.header ? header : '<span></span>',
    footerTemplate: options.pages ? footer : '<span></span>',
  })
}
async function capture(wc, width, ext, quality) {
  // Use CSS pixels for deterministic output across desktop scale factors.
  const protocol = wc.debugger
  protocol.attach('1.3')
  let timer
  try {
    await protocol.sendCommand('Emulation.setDeviceMetricsOverride', {
      width,
      height: 600,
      deviceScaleFactor: 1,
      mobile: false,
    })
    const height = await wc.executeJavaScript(
      'Math.ceil(document.body.getBoundingClientRect().height)',
    )
    if (!Number.isFinite(height) || height > 32000 || height * width > 40000000)
      throw Error('长图尺寸过大，请减小宽度、分段导出或改用 PDF')
    const capture = protocol.sendCommand('Page.captureScreenshot', {
      captureBeyondViewport: true,
      fromSurface: true,
      ...(ext === 'jpg'
        ? {
            format: 'jpeg',
            quality: [75, 85, 92, 100].includes(quality) ? quality : 92,
          }
        : { format: 'png' }),
      clip: { x: 0, y: 0, width, height, scale: 1 },
    })
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(Error('长图渲染超时，请减小图片宽度或分段导出')),
        30000,
      )
    })
    const { data } = await Promise.race([capture, timeout])
    return Buffer.from(data, 'base64')
  } finally {
    clearTimeout(timer)
    if (!wc.isDestroyed() && protocol.isAttached()) protocol.detach()
  }
}
async function publish({ html, ext, options = {} }) {
  const width = [640, 800, 960, 1080, 1280, 1600].includes(options.width)
    ? options.width
    : 960
  // The PDF outline is taken from an accessibility tree snapshot of the page,
  // and nothing asks for that tree on a hidden macOS window: two CI runs
  // produced no outline there. Borrow accessibility support for the export
  // and put the previous state back afterwards.
  const a11y =
    ext === 'pdf' && !!options.outline && !app.isAccessibilitySupportEnabled()
  if (a11y) app.setAccessibilitySupportEnabled(true)
  try {
    const view = new BrowserWindow({
      show: false,
      frame: false,
      skipTaskbar: true,
      width,
      height: 600,
      useContentSize: true,
      enableLargerThanScreen: true,
      webPreferences: {
        // A hidden native window can stop submitting frames when occluded.
        offscreen: ext !== 'pdf',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        spellcheck: false,
      },
    })
    const key = '/' + randomUUID()
    jobs.set(key, html)
    try {
      const wc = view.webContents
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      wc.on('will-navigate', (event) => event.preventDefault())
      await wc.loadURL('typemd://publish' + key)
      // The snapshot reads the laid-out page, so lay it out and give the
      // window two frames to submit before printing. A window that submits
      // none still prints after the short wait.
      await wc.executeJavaScript(
        'Promise.all([document.fonts.ready,...Array.from(document.images,i=>i.decode().catch(()=>null))]).then(()=>{void document.documentElement.offsetHeight;return new Promise(r=>{const done=()=>r(true);requestAnimationFrame(()=>requestAnimationFrame(done));setTimeout(done,500)})})',
      )
      return ext === 'pdf'
        ? await pdf(wc, options)
        : await capture(wc, width, ext, options.quality)
    } finally {
      jobs.delete(key)
      if (!view.isDestroyed()) view.destroy()
    }
  } finally {
    if (a11y) app.setAccessibilitySupportEnabled(false)
  }
}
module.exports = { page, publish }
