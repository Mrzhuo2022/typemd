// Verify that a real office suite (LibreOffice) can open a TypeMD-generated
// DOCX and lay it out to a PDF containing fonts and text.
//
// Usage:
//   npm run build
//   node scripts/verify-docx-office.cjs [--require]
// On Linux without a display, run it under xvfb-run: Electron exports the
// sample through the real window.
// Environment: SOFFICE=/path/to/soffice (optional; auto-detected otherwise).
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { _electron } = require('playwright-core')
const zlib = require('node:zlib')

function findSoffice() {
  if (process.env.SOFFICE && fs.existsSync(process.env.SOFFICE))
    return process.env.SOFFICE
  for (const cmd of ['soffice', 'libreoffice']) {
    const r = spawnSync(
      process.platform === 'win32' ? 'where' : 'which',
      [cmd],
      {
        encoding: 'utf8',
      },
    )
    if (r.status === 0 && r.stdout.trim())
      return r.stdout.trim().split(/\r?\n/)[0]
  }
  for (const p of [
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
    'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    '/usr/bin/soffice',
    '/usr/local/bin/soffice',
  ])
    if (fs.existsSync(p)) return p
  return null
}

function textOperators(buffer) {
  const raw = buffer.toString('latin1')
  let count = 0
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    const dict = raw.slice(raw.lastIndexOf('obj', m.index), m.index)
    if (/\/Length1|\/Subtype\s*\/Image/.test(dict)) continue
    const end = raw.indexOf('endstream', m.index)
    if (end < 0) continue
    const data = Buffer.from(raw.slice(m.index + m[0].length, end), 'latin1')
    let body
    try {
      body = zlib.inflateSync(data).toString('latin1')
    } catch {
      body = data.toString('latin1')
    }
    count += body.match(/\bT[jJ]\b/g)?.length ?? 0
  }
  return count
}

const sample = [
  '# LibreOffice 校验文档',
  '',
  '正文包含 **加粗**、*斜体*、链接 [站点](https://example.com) 与 `代码`。',
  '',
  '## 二级标题',
  '',
  '- [x] 已完成任务',
  '- [ ] 待办事项',
  '',
  '1. 第一项',
  '2. 第二项',
  '',
  '| 名称 | 数值 |',
  '| --- | ---: |',
  '| 苹果 | 12 |',
  '| 香蕉 | 8 |',
  '',
  '> 引用内容，含脚注[^1]。',
  '',
  '$$',
  'E = mc^2',
  '$$',
  '',
  '<div><b>原始 HTML 加粗</b> 保留</div>',
  '',
  '[^1]: 脚注文本。',
  '',
].join('\n')

async function main() {
  const requireIt =
    process.argv.includes('--require') || process.env.REQUIRE_SOFFICE === '1'
  const soffice = findSoffice()
  if (!soffice) {
    if (requireIt) throw Error('未找到 LibreOffice soffice 可执行文件')
    console.log(
      'soffice 未安装，跳过 LibreOffice 校验（可用 SOFFICE 指定路径）',
    )
    return
  }
  if (!fs.existsSync(path.join(__dirname, '..', 'dist', 'index.html')))
    execFileSync(process.execPath, ['build.mjs'], {
      cwd: path.join(__dirname, '..'),
      stdio: 'inherit',
    })

  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'typemd-office-'))
  let app
  try {
    const docFile = path.join(tmp, 'office-check.md')
    const outDocx = path.join(tmp, 'office-check.docx')
    await fsp.writeFile(docFile, sample, 'utf8')
    app = await _electron.launch({
      ...(process.env.TEST_EXECUTABLE
        ? { executablePath: process.env.TEST_EXECUTABLE }
        : {}),
      args: [
        '--user-data-dir=' + tmp,
        '--typemd-no-auto-update',
        ...(process.env.TEST_EXECUTABLE ? [] : ['.']),
        docFile,
      ],
      timeout: 30000,
    })
    const win = await app.firstWindow()
    await win.waitForSelector('.cm-content', { timeout: 15000 })
    await app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({ filePath: target })
    }, outDocx)
    await win.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('action', { detail: { name: 'docx' } }),
      ),
    )
    for (let i = 0; i < 120 && !fs.existsSync(outDocx); i++)
      await win.waitForTimeout(100)
    await win.waitForTimeout(500)
    const docx = await fsp.readFile(outDocx)
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    app = null

    const profile = path.join(tmp, 'lo-profile')
    const stdout = execFileSync(
      soffice,
      [
        '--headless',
        '--norestore',
        '-env:UserInstallation=' + pathToFileURL(profile).href,
        '--convert-to',
        'pdf',
        '--outdir',
        tmp,
        outDocx,
      ],
      { encoding: 'utf8', timeout: 90000, windowsHide: true },
    )
    const pdfPath = path.join(tmp, 'office-check.pdf')
    const pdf = await fsp.readFile(pdfPath)
    const raw = pdf.toString('latin1')
    const textOps = textOperators(pdf)
    const pages = raw.match(/\/Type\s*\/Page\b/g)?.length || 0
    if (
      !raw.startsWith('%PDF') ||
      !/\/Type\s*\/Font\b/.test(raw) ||
      textOps <= 0
    )
      throw Error('LibreOffice 生成的 PDF 缺少字体或文字')
    const result = {
      skipped: false,
      soffice,
      docxBytes: docx.length,
      pdfBytes: pdf.length,
      pages,
      textOperators: textOps,
    }
    console.log(JSON.stringify(result, null, 2))
  } finally {
    if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await fsp
      .rm(tmp, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 300,
      })
      .catch(() => {})
  }
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
