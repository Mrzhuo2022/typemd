const { BrowserWindow } = require('electron')
const { randomUUID } = require('node:crypto')
const outline = require('./outline.cjs')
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
async function pdf(wc, options) {
  const margin = [10, 15, 18, 20, 25, 30].includes(options.margin)
    ? options.margin / 25.4
    : 18 / 25.4
  const header =
    '<div style="margin:auto;font:11px sans-serif;color:#555;max-width:86%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span class="title"></span></div>'
  const footer =
    '<div style="margin:auto;font:11px sans-serif;color:#555"><span class="pageNumber"></span> / <span class="totalPages"></span></div>'
  const bytes = await wc.printToPDF({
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
  // Chromium prints a tagged PDF with no outline when it could not embed the
  // text. Add the bookmarks from the structure tree when it left them out.
  if (!options.outline || bytes.includes('/Outlines')) return bytes
  const titles = await wc.executeJavaScript(
    'Array.from(document.querySelectorAll("h1,h2,h3,h4,h5,h6"),h=>[Number(h.tagName[1]),h.textContent.trim()])',
  )
  return outline.add(bytes, titles) || bytes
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
    await wc.executeJavaScript(
      'Promise.all([document.fonts.ready,...Array.from(document.images,i=>i.decode().catch(()=>null))]).then(()=>true)',
    )
    return ext === 'pdf'
      ? await pdf(wc, options)
      : await capture(wc, width, ext, options.quality)
  } finally {
    jobs.delete(key)
    if (!view.isDestroyed()) view.destroy()
  }
}
module.exports = { page, publish }
