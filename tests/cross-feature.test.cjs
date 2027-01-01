const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os'),
  zlib = require('node:zlib')
const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
const JSZip = require('jszip')
const { encode } = require('../app/encode.cjs')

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

test('HTML and numbered formulas export cleanly to PDF and Word together', async (t) => {
  const md = [
    '# 交叉导出',
    '',
    '<div class="box" style="color: #123456"><p>原始 <b>HTML</b> 块</p></div>',
    '',
    '<script>alert("xss")</script>',
    '',
    '行内 <u>下划线</u> 与实体 &copy;。',
    '',
    '$$',
    'E = mc^2 \\label{eq:e}',
    '$$',
    '',
    '见 $\\ref{eq:e}$ 与 $\\eqref{eq:e}$。',
    '',
  ].join('\n')
  const env = await launch(t, '交叉.md', md)
  const { win, action, saveTo, until, err } = env
  await action('settings')
  await win
    .getByLabel('公式块编号', { exact: true })
    .selectOption(JSON.stringify('全部'))
  await env.press('Escape')
  await win.waitForFunction(
    () =>
      document
        .querySelector('.math .katex-tag')
        ?.textContent?.replace(/​/g, '')
        .trim() === '(1)',
  )

  await saveTo('交叉.pdf')
  await action('pdf')
  await until('交叉.pdf', '%PDF')
  const pdf = await fs.readFile(path.join(env.root, '交叉.pdf'))
  assert.ok(
    /\/Type\s*\/Font\b/.test(pdf.toString('latin1')),
    'PDF 缺少字体资源',
  )
  assert.ok(textOperators(pdf) > 0, 'PDF 缺少文字绘制操作符')
  assert.ok(/\/Outlines\b|\/StructTreeRoot\b/.test(pdf.toString('latin1')))

  await saveTo('交叉.docx')
  await action('docx')
  await until('交叉.docx', 'word/document.xml')
  const zip = await JSZip.loadAsync(
    await fs.readFile(path.join(env.root, '交叉.docx')),
  )
  const body = await zip.file('word/document.xml').async('string')
  assert.ok(body.includes('<m:oMath>'), 'Word 缺少可编辑公式')
  assert.ok(
    body.includes('<w:t xml:space="preserve">    (1)</w:t>'),
    'Word 缺少公式编号文本',
  )
  assert.ok(body.includes('HTML') && body.includes('原始'))
  assert.ok(!body.includes('alert(') && !body.includes('<script'), '脚本未清除')
  assert.ok(body.includes('©') || body.includes('&amp;copy;'))
  assert.deepEqual(err, [])
})

test('folder search finds both disk GBK files and unsaved GBK buffer edits', async (t) => {
  const gbkDisk = '# 磁盘旧稿\n\n磁盘上的独特词「松柏长青」在这里。\n'
  const gbkUnsaved = '# 编辑中旧稿\n\n原始行。\n'
  const diskFileName = '磁盘稿.md'
  const editFileName = '编辑稿.md'
  const { app, action, win, press, root, err } = await launch(
    t,
    '入口.md',
    '入口文档',
  )
  // Replace opened UTF-8 doc with real GBK files on disk and open one of them.
  const diskPath = path.join(root, diskFileName)
  const editPath = path.join(root, editFileName)
  await fs.writeFile(diskPath, encode(gbkDisk, 'GBK'))
  await fs.writeFile(editPath, encode(gbkUnsaved, 'GBK'))

  await action('open', editPath)
  await win.locator('.encodingRow[data-encoding="GBK"]').click()
  await win.locator('.cm-content').getByText('原始行').waitFor()
  assert.equal(await win.locator('#encoding').textContent(), 'GBK')
  await press('Control+End')
  await win.keyboard.insertText('\n\n未保存记忆「松风」二字\n')
  await win.waitForTimeout(200)

  // Search a term present only in unsaved edits of the GBK file.
  await press('Control+Shift+f')
  await win.locator('dialog input').fill('松风')
  await win.locator('.results mark').first().waitFor({ timeout: 8000 })
  assert.match(
    (await win.locator('dialog .empty').textContent()) || '',
    /1 处匹配/,
  )
  assert.ok(
    (await win.locator('.results button').innerText()).includes('编辑中'),
  )
  await press('Escape')

  // Search a term on disk in an unopened GBK file; opening selects exact text.
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1 }) // 不保存当前修改
  })
  await press('Control+Shift+f')
  await win.locator('dialog input').fill('松柏长青')
  await win.locator('.results mark').first().waitFor({ timeout: 8000 })
  await press('Enter')
  // The guess only preselects a row: a non-UTF-8 hit still opens through the
  // picker, and one Enter confirms the pressed GBK row.
  const row = win.locator('.encodingRow[data-encoding="GBK"]')
  await row.waitFor()
  assert.equal(await row.getAttribute('aria-pressed'), 'true')
  await press('Enter')
  // The file opens with the encoding the search decoded with, so the range
  // the search reported is selected exactly.
  await win.waitForFunction(
    () =>
      document.querySelector('.cm-content')?.textContent.includes('松柏长青') &&
      document.getElementById('encoding')?.textContent === 'GBK' &&
      !document.querySelector('dialog[open]'),
  )
  await win.waitForTimeout(200)
  const selected = await win.evaluate(() => window.getSelection().toString())
  assert.equal(selected, '松柏长青')
  assert.equal(await win.locator('#encoding').textContent(), 'GBK')
  assert.deepEqual(err, [])
})

test('folder search decodes Western legacy files with their own encoding and asks before opening', async (t) => {
  const { win, press, root, err } = await launch(t, '入口.md', '入口文档')
  const text =
    '# Überschrift\n\nFür größere Änderungen müßt ihr natürlich überlegen.\n'
  const confirm = path.join(root, '确认稿.md')
  const other = path.join(root, '改选稿.md')
  await fs.writeFile(confirm, encode(text, 'Windows-1252'))
  await fs.writeFile(other, encode(text, 'Windows-1252'))

  // Umlauts inside words read as valid GBK pairs under a wrong guess; the
  // word is found only when the file is decoded as Windows-1252.
  await press('Control+Shift+f')
  await win.locator('dialog input').fill('größere')
  await win.locator('.results mark').first().waitFor({ timeout: 8000 })
  assert.equal(
    await win.locator('.results mark').first().textContent(),
    'größere',
  )
  await win
    .locator('.results button')
    .filter({ hasText: '确认稿' })
    .first()
    .click()
  const guess = win.locator('.encodingRow[data-encoding="Windows-1252"]')
  await guess.waitFor()
  assert.equal(await guess.getAttribute('aria-pressed'), 'true')
  await press('Enter')
  await win.waitForFunction(
    () =>
      document.getElementById('encoding')?.textContent === 'Windows-1252' &&
      !document.querySelector('dialog[open]'),
  )
  await win.waitForTimeout(200)
  assert.equal(
    await win.evaluate(() => window.getSelection().toString()),
    'größere',
  )

  // Another choice than the guess opens the file but selects nothing: the
  // offsets belong to a different decoding.
  await press('Control+Shift+f')
  await win.locator('dialog input').fill('Änderungen')
  await win.locator('.results mark').first().waitFor({ timeout: 8000 })
  await win
    .locator('.results button')
    .filter({ hasText: '改选稿' })
    .first()
    .click()
  const alternate = win.locator('.encodingRow[data-encoding="Windows-1251"]')
  await alternate.waitFor()
  assert.equal(await alternate.getAttribute('aria-pressed'), 'false')
  await alternate.click()
  await win.waitForFunction(
    () =>
      document.getElementById('encoding')?.textContent === 'Windows-1251' &&
      !document.querySelector('dialog[open]'),
  )
  await win.waitForTimeout(200)
  assert.equal(await win.evaluate(() => window.getSelection().toString()), '')
  assert.deepEqual(err, [])
})

test('crash recovery preserves GBK encoding and draft text then saves original encoding', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-gbk-recovery-'))
  let first, second
  t.after(async () => {
    for (const inst of [first, second]) {
      if (inst)
        await inst.app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    }
    await new Promise((r) => setTimeout(r, 300))
    await fs
      .rm(dir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 200,
      })
      .catch(() => {})
  })
  const gbkPath = path.join(dir, '重要旧稿.md')
  const base = '标题：季度结算 100%\n\n第一行内容。\n'
  await fs.writeFile(gbkPath, encode(base, 'GBK'))

  first = await launch(t, '入口.md', '临时入口', dir)
  await first.action('settings')
  await first.win
    .getByLabel('非 UTF-8 文件按原编码保存', { exact: true })
    .selectOption(JSON.stringify(true))
  await first.press('Escape')
  await first.action('open', gbkPath)
  await first.win.locator('.encodingRow[data-encoding="GBK"]').click()
  await first.win.locator('.cm-content').getByText('季度结算 100%').waitFor()

  await first.press('Control+End')
  await first.win.keyboard.insertText('崩溃前最后一笔修改')
  const drafts = path.join(dir, 'drafts')
  const backedUp = async () => {
    for (const f of await fs.readdir(drafts).catch(() => []))
      if (
        f.endsWith('.json') &&
        (await fs.readFile(path.join(drafts, f), 'utf8')).includes(
          '崩溃前最后一笔修改',
        )
      )
        return true
    return false
  }
  for (let i = 0; i < 80 && !(await backedUp()); i++)
    await first.win.waitForTimeout(100)
  assert.ok(await backedUp(), '草稿已写入磁盘')

  await first.app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await new Promise((r) => setTimeout(r, 400))

  second = await launch(t, null, null, dir)
  await second.win.waitForFunction(() =>
    document
      .querySelector('.cm-content')
      ?.textContent.includes('崩溃前最后一笔修改'),
  )
  assert.equal(await second.win.locator('#encoding').textContent(), 'GBK')
  await second.press('Control+s')
  for (let i = 0; i < 60; i++) {
    const raw = await fs.readFile(gbkPath)
    const decoded = new TextDecoder('gb18030', { fatal: true }).decode(raw)
    if (
      decoded.includes('崩溃前最后一笔修改') &&
      !(await second.win.locator('#title').textContent()).startsWith('●')
    )
      break
    await second.win.waitForTimeout(100)
  }
  const savedRaw = await fs.readFile(gbkPath)
  const decoded = new TextDecoder('gb18030', { fatal: true }).decode(savedRaw)
  assert.ok(decoded.includes('第一行内容。'))
  assert.ok(decoded.includes('崩溃前最后一笔修改'))
  assert.ok(decoded.includes('100%'))
  // Still non-UTF-8 bytes (strict UTF-8 decode must fail on GBK Chinese).
  assert.throws(() =>
    new TextDecoder('utf-8', { fatal: true }).decode(savedRaw),
  )
  assert.deepEqual(second.err, [])
})
