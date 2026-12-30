const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path')
const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
const files = require('../app/files.cjs')
const sentence = '这是一个测试文件，用于检查编码是否正确。\n'
const gbk = Buffer.from(
  'D5E2CAC7D2BBB8F6B2E2CAD4CEC4BCFEA3ACD3C3D3DABCECB2E9B1E0C2EBCAC7B7F1D5FDC8B7A1A30A',
  'hex',
)
test('files that are not UTF-8 ask for an encoding instead of guessing', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-encoding-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, '旧稿.md')
  await fs.writeFile(file, gbk)
  assert.deepEqual(await files.read(file), { needEncoding: true, file })
  const list = await files.samples(file)
  assert.equal(list[0].name, 'GBK')
  assert.equal(list[0].sample, sentence.trim())
  const doc = await files.read(file, false, 'GBK')
  assert.equal(doc.text, sentence)
  assert.equal(doc.encoding, 'GBK')
  assert.equal(doc.bom, false)
  // A byte order mark settles UTF-16 without asking.
  const wide = path.join(dir, '宽字符.md')
  await fs.writeFile(
    wide,
    Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('宽字符\r\n', 'utf16le'),
    ]),
  )
  const decoded = await files.read(wide)
  assert.equal(decoded.encoding, 'UTF-16 LE')
  assert.equal(decoded.text, '宽字符\r\n')
  assert.equal(decoded.eol, 'CRLF')
  // A choice that does not fit, and real binary data, are still refused.
  await assert.rejects(files.read(file, false, 'UTF-8'), /无法按 UTF-8 解码/)
  await assert.rejects(
    files.read(file, false, 'Shift_JIS'),
    /无法按 Shift_JIS 解码/,
  )
  const binary = path.join(dir, '二进制.md')
  await fs.writeFile(binary, Buffer.from([0x23, 0x20, 0x01, 0x02, 0xff]))
  await assert.rejects(files.read(binary), /二进制/)
})
test('opening a GBK file asks for the encoding, shows samples and saves as UTF-8', async (t) => {
  const { win, action, press, until, root, err } = await launch(
    t,
    '当前.md',
    '现在的文档',
  )
  const file = path.join(root, '旧稿.md')
  await fs.writeFile(file, gbk)
  const rows = win.locator('.encodingRow')
  await action('open', file)
  await rows.first().waitFor()
  assert.equal(await rows.first().getAttribute('data-encoding'), 'GBK')
  assert.equal(
    await rows
      .filter({ hasText: 'GBK' })
      .locator('.encodingSample')
      .textContent(),
    sentence.trim(),
  )
  // Cancelling leaves the current document alone.
  await press('Escape')
  await win.locator('dialog').waitFor({ state: 'hidden' })
  assert.ok((await win.locator('#title').textContent()).includes('当前.md'))
  await action('open', file)
  await rows.filter({ hasText: 'GBK' }).click()
  await win.locator('.cm-content').getByText('这是一个测试文件').waitFor()
  assert.equal(await win.locator('#encoding').textContent(), 'GBK')
  assert.equal(
    await win.locator('#encoding').getAttribute('title'),
    '文件编码，保存时将转换为 UTF-8',
  )
  await press('Control+s')
  await until('旧稿.md', '检查编码')
  assert.deepEqual(await fs.readFile(file), Buffer.from(sentence, 'utf8'))
  assert.equal(await win.locator('#encoding').textContent(), 'UTF-8')
  // The status button offers the picker again for a clean document.
  await win.locator('#encoding').click()
  await rows.first().waitFor()
  assert.equal(
    await rows.filter({ hasText: 'UTF-8' }).getAttribute('aria-pressed'),
    'true',
  )
  await press('Escape')
  await win.locator('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual(err, [])
})
test('dismissing the encoding picker and opening again at once is not dropped', async (t) => {
  const { win, action, press, root, err } = await launch(
    t,
    '当前.md',
    '现在的文档',
  )
  const file = path.join(root, '旧稿.md')
  await fs.writeFile(file, gbk)
  await win.evaluate(() => {
    window.closes = 0
    document
      .querySelector('dialog')
      .addEventListener('close', () => window.closes++)
  })
  await action('open', file)
  await win.locator('.encodingRow').first().waitFor()
  // The browser dispatches the close event tens of milliseconds after the
  // dialog is gone. A request sent before then used to be dropped as if a
  // switch were still running, and the leftover event then ended the new
  // prompt before the reader could choose.
  await press('Escape')
  await win.locator('dialog').waitFor({ state: 'hidden' })
  await action('open', file)
  const row = win.locator('dialog[open] .encodingRow[data-encoding="GBK"]')
  await row.waitFor()
  // The leftover close event lands on the new prompt; wait for it as a
  // reader slower than the browser would.
  await win.waitForFunction(() => window.closes >= 1)
  await row.click()
  await win.locator('.cm-content').getByText('这是一个测试文件').waitFor()
  assert.equal(await win.locator('#encoding').textContent(), 'GBK')
  assert.deepEqual(err, [])
})
test('UTF-16 files with a byte order mark open without a picker', async (t) => {
  const { win, action, press, until, root, err } = await launch(t)
  const file = path.join(root, '宽字符.md')
  const text = '# 标题\r\n\r\n正文'
  await fs.writeFile(
    file,
    Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]),
  )
  await action('open', file)
  await win.waitForFunction(() =>
    document.getElementById('title').textContent.includes('宽字符.md'),
  )
  assert.equal(await win.locator('.encodingRow').count(), 0)
  assert.equal(await win.locator('#encoding').textContent(), 'UTF-16 LE')
  await press('Control+s')
  await until('宽字符.md', '正文')
  assert.deepEqual(await fs.readFile(file), Buffer.from(text, 'utf8'))
  assert.equal(await win.locator('#encoding').textContent(), 'UTF-8')
  assert.equal(await win.locator('#eol').textContent(), 'CRLF')
  assert.deepEqual(err, [])
})
