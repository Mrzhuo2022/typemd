// Temporary probe, not part of the suite: which font lets the macOS export
// print Chinese text? Latin text prints, Chinese text is dropped entirely.
const test = require('node:test')
const zlib = require('node:zlib')
const fs = require('node:fs/promises'),
  path = require('node:path')
const { launch } = require('./launch.cjs')

const app =
  "'Segoe UI','PingFang SC','Microsoft YaHei UI','Noto Sans CJK SC',sans-serif"
const page = (family, latin) =>
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
@page{size:A4;margin:18mm}
body{font-family:${family}}
h1{font-size:32px}h2{font-size:24px}h3{font-size:18.71px}
.pb{height:1px;background:#ddd;page-break-after:always}
</style></head><body>
<h1>${latin ? 'Alpha' : '甲页'}</h1><div class="pb"></div>
<h2>${latin ? 'Beta' : '乙页'}</h2><div class="pb"></div>
<h3>${latin ? 'Gamma' : '丙页'}</h3><p>${latin ? 'Body' : '正文'}</p>
</body></html>`

const variants = [
  { name: 'app-stack', family: app },
  { name: 'sans-serif', family: 'sans-serif' },
  { name: 'pingfang', family: '"PingFang SC"' },
  { name: 'heiti', family: '"Heiti SC"' },
  { name: 'stheiti', family: 'STHeiti' },
  { name: 'songti', family: '"Songti SC"' },
  { name: 'stsong', family: 'STSong' },
  { name: 'hiragino', family: '"Hiragino Sans GB"' },
  { name: 'arial-unicode', family: '"Arial Unicode MS"' },
  { name: 'noto', family: '"Noto Sans CJK SC"' },
  { name: 'latin-control', family: 'Helvetica,sans-serif', latin: true },
]

function report(bytes) {
  const raw = bytes.toString('latin1')
  const streams = []
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    const dict = raw.slice(raw.lastIndexOf('obj', m.index), m.index)
    if (/\/Length1|\/Subtype\s*\/Image/.test(dict)) continue
    const end = raw.indexOf('endstream', m.index)
    if (end < 0) continue
    const data = Buffer.from(raw.slice(m.index + m[0].length, end), 'latin1')
    try {
      streams.push(zlib.inflateSync(data).toString('latin1'))
    } catch {
      streams.push(data.toString('latin1'))
    }
  }
  const body = streams.join(' ')
  return [
    'bytes ' + bytes.length,
    'objects ' + (raw.match(/(?:^|\n)\d+ 0 obj\b/g) || []).length,
    'pages ' + (raw.match(/\/Type\s*\/Page\b/g) || []).length,
    'font ' + /\/Type\s*\/Font\b/.test(raw),
    'text ops ' + (body.match(/\bT[jJ]\b/g) || []).length,
    'tagged ' + raw.includes('/StructTreeRoot'),
  ].join(' | ')
}

test(
  'macOS printToPDF font probe',
  { skip: process.platform === 'darwin' ? false : 'macOS only' },
  async (t) => {
    const env = await launch(t, '探针.md', '# 甲页\n\n正文\n')
    for (const v of variants) {
      const printing = env.app.evaluate(
        async ({ BrowserWindow }, v) => {
          const view = new BrowserWindow({
            show: false,
            frame: false,
            skipTaskbar: true,
            width: 960,
            height: 600,
            useContentSize: true,
            enableLargerThanScreen: true,
            webPreferences: {
              offscreen: false,
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              backgroundThrottling: false,
              spellcheck: false,
            },
          })
          const protocol = view.webContents.debugger
          try {
            const wc = view.webContents
            await wc.loadURL(
              'data:text/html;charset=utf-8,' + encodeURIComponent(v.html),
            )
            await wc.executeJavaScript('document.fonts.ready.then(()=>true)')
            // The fonts Chromium actually resolved for the heading text.
            protocol.attach('1.3')
            await protocol.sendCommand('DOM.enable')
            await protocol.sendCommand('CSS.enable')
            const { root } = await protocol.sendCommand('DOM.getDocument')
            const fonts = []
            for (const selector of ['h1', 'p']) {
              const { nodeId } = await protocol.sendCommand(
                'DOM.querySelector',
                { nodeId: root.nodeId, selector },
              )
              const found = await protocol.sendCommand(
                'CSS.getPlatformFontsForNode',
                { nodeId },
              )
              for (const f of found.fonts)
                fonts.push(
                  selector + ':' + f.postScriptName + '/' + f.glyphCount,
                )
            }
            protocol.detach()
            const bytes = await wc.printToPDF({
              printBackground: true,
              pageSize: 'A4',
              landscape: false,
              generateDocumentOutline: false,
              generateTaggedPDF: true,
              margins: {
                top: 18 / 25.4,
                bottom: 18 / 25.4,
                left: 18 / 25.4,
                right: 18 / 25.4,
              },
              displayHeaderFooter: false,
              headerTemplate: '<span></span>',
              footerTemplate: '<span></span>',
            })
            return { pdf: bytes.toString('base64'), fonts }
          } finally {
            if (protocol.isAttached()) protocol.detach()
            if (!view.isDestroyed()) view.destroy()
          }
        },
        { ...v, html: page(v.family, v.latin) },
      )
      let line
      try {
        const result = await Promise.race([
          printing,
          new Promise((_, reject) =>
            setTimeout(() => reject(Error('timeout after 30s')), 30000),
          ),
        ])
        const bytes = Buffer.from(result.pdf, 'base64')
        line =
          report(bytes) +
          ' | platform fonts: ' +
          (result.fonts.join(', ') || 'none')
        if (process.env.TYPEMD_EXPORT_INSPECT)
          await fs.writeFile(
            path.join(
              process.env.TYPEMD_EXPORT_INSPECT,
              'probe-' + v.name + '.pdf',
            ),
            bytes,
          )
      } catch (e) {
        line = 'failed: ' + e.message
      }
      t.diagnostic(v.name + ' | ' + line)
    }
  },
)
