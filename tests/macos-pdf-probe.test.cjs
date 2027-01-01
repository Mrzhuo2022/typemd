// Temporary probe, not part of the suite: which printToPDF setting leaves the
// macOS export without any text?
const test = require('node:test')
const zlib = require('node:zlib')
const fs = require('node:fs/promises'),
  path = require('node:path')
const { launch } = require('./launch.cjs')

const page = (latin) =>
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
@page{size:A4;margin:18mm}
body{font-family:${latin ? 'Helvetica,sans-serif' : '"PingFang SC","Microsoft YaHei UI",sans-serif'}}
h1{font-size:32px}h2{font-size:24px}h3{font-size:18.71px}
.pb{height:1px;background:#ddd;page-break-after:always}
</style></head><body>
<h1>${latin ? 'Alpha' : '甲页'}</h1><div class="pb"></div>
<h2>${latin ? 'Beta' : '乙页'}</h2><div class="pb"></div>
<h3>${latin ? 'Gamma' : '丙页'}</h3><p>${latin ? 'Body' : '正文'}</p>
</body></html>`

const variants = [
  { name: 'hidden-tagged', show: false, offscreen: false, tagged: true },
  { name: 'hidden-untagged', show: false, offscreen: false, tagged: false },
  {
    name: 'hidden-tagged-outline',
    show: false,
    offscreen: false,
    tagged: true,
    outline: true,
  },
  { name: 'shown-tagged', show: true, offscreen: false, tagged: true },
  { name: 'offscreen-tagged', show: false, offscreen: true, tagged: true },
  {
    name: 'hidden-tagged-latin',
    show: false,
    offscreen: false,
    tagged: true,
    latin: true,
  },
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
    'first stream: ' +
      (streams[0] || '').replace(/\s+/g, ' ').trim().slice(0, 200),
  ].join(' | ')
}

test(
  'macOS printToPDF probe',
  { skip: process.platform === 'darwin' ? false : 'macOS only' },
  async (t) => {
    const env = await launch(t, '探针.md', '# 甲页\n\n正文\n')
    for (const v of variants) {
      const printing = env.app.evaluate(
        async ({ BrowserWindow }, v) => {
          const view = new BrowserWindow({
            show: v.show,
            frame: false,
            skipTaskbar: true,
            width: 960,
            height: 600,
            useContentSize: true,
            enableLargerThanScreen: true,
            webPreferences: {
              offscreen: v.offscreen,
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              backgroundThrottling: false,
              spellcheck: false,
            },
          })
          try {
            const wc = view.webContents
            await wc.loadURL(
              'data:text/html;charset=utf-8,' + encodeURIComponent(v.html),
            )
            await wc.executeJavaScript('document.fonts.ready.then(()=>true)')
            const bytes = await wc.printToPDF({
              printBackground: true,
              pageSize: 'A4',
              landscape: false,
              generateDocumentOutline: !!v.outline,
              generateTaggedPDF: !!v.tagged,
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
            return bytes.toString('base64')
          } finally {
            if (!view.isDestroyed()) view.destroy()
          }
        },
        { ...v, html: page(v.latin) },
      )
      let line
      try {
        const bytes = Buffer.from(
          await Promise.race([
            printing,
            new Promise((_, reject) =>
              setTimeout(() => reject(Error('timeout after 30s')), 30000),
            ),
          ]),
          'base64',
        )
        line = report(bytes)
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
