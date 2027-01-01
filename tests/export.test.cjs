const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  path = require('node:path')
const zlib = require('node:zlib')
const JSZip = require('jszip')
const text = require('./export-fixture.cjs')
const { add } = require('../app/outline.cjs')
// Object bodies by number, to check an outline without a PDF parser.
function objects(raw) {
  const found = new Map()
  for (const m of raw.matchAll(/(?:^|\n)(\d+) 0 obj\b/g))
    found.set(Number(m[1]), raw.slice(m.index, raw.indexOf('endobj', m.index)))
  return found
}
const titleHex = (title) =>
  Buffer.from('\ufeff' + title, 'utf16le')
    .swap16()
    .toString('hex')
    .toUpperCase()
const byTitle = (found, title) =>
  [...found.values()].find((body) =>
    body.includes('/Title <' + titleHex(title) + '>'),
  )
const pageOf = (found, n) =>
  [...found].find(
    ([, body]) =>
      /\/Type \/Page\b/.test(body) &&
      body.includes('/StructParents ' + n + '\n'),
  )?.[0]
const first = (body) => Number(/\/First (\d+) 0 R/.exec(body)[1])
// Chromium aims its own bookmarks at a point on the page; the ones the export
// adds fit the page.
const dest = (found, n) =>
  new RegExp('/Dest \\[' + pageOf(found, n) + ' 0 R /(?:Fit|XYZ)')
// What a tagged PDF carries, one line per object worth reading. A heading the
// outline builder never reaches can sit in an element without /Type, behind an
// indirect /K array or in an object stream, so nothing here assumes the walk.
function structure(raw) {
  const found = objects(raw)
  const lines = [
    'objects ' +
      found.size +
      ', pages ' +
      (raw.match(/\/Type\s*\/Page\b/g)?.length ?? 0) +
      ', xref table ' +
      /(?:^|\n)xref\b/.test(raw) +
      ', xref stream ' +
      /\/Type\s*\/XRef\b/.test(raw) +
      ', object streams ' +
      (raw.match(/\/Type\s*\/ObjStm\b/g)?.length ?? 0),
  ]
  for (const [n, body] of found) {
    if (/stream\r?\n/.test(body)) continue
    const text = body.replace(/\s+/g, ' ').trim()
    if (
      /\/Type\s*\/(?:Catalog|StructElem|StructTreeRoot|Page\b)/.test(text) ||
      /\/S\s*\/(?:H[1-6]?|P|Art|Document|Span|L|Link)\b/.test(text) ||
      /\/StructParents|\/Pg\s+\d/.test(text) ||
      text.startsWith('[')
    )
      lines.push(n + ' ' + text.slice(0, 300))
  }
  return lines
}
// Text-showing operators in the page content streams, so a PDF that printed
// no text at all cannot pass: fonts and glyphs can be missing while the page
// geometry, the tags and the bookmarks all look right.
function textOperators(raw) {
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
function assertText(raw) {
  assert.ok(/\/Type\s*\/Font\b/.test(raw), 'PDF has no font resource')
  assert.ok(textOperators(raw) > 0, 'PDF has no text operator')
}
async function settings({ win, action }, values) {
  await action('settings')
  for (const [name, value] of Object.entries(values))
    await win
      .getByLabel(name, { exact: true })
      .selectOption(JSON.stringify(value))
  await win.keyboard.press('Escape')
}
async function output(env, type, marker) {
  const file = 'sample.' + type
  await env.saveTo(file)
  await env.action(type)
  await env.until(file, marker)
  const dest = path.join(env.root, file)
  if (process.env.TYPEMD_EXPORT_INSPECT)
    await fs.copyFile(
      dest,
      path.join(process.env.TYPEMD_EXPORT_INSPECT, 'inspect.' + type),
    )
  return fs.readFile(dest)
}
for (const type of ['docx', 'html'])
  test(
    type + ' exports structured content and imports editable Markdown',
    async (t) => {
      const env = await launch(
        t,
        '山径.md',
        text +
          '\n\n<!-- pagebreak -->\n\n## 附录\n\n另一处引用。[^a]\n\n`test`\n\n```js\nlet x = 2\n\n\n  console.log(x)\n```',
      )
      const { win, app, action, saveTo, until, read, err, root } = env
      if (type === 'html') await settings(env, { 'HTML 侧栏目录': true })
      const data = await output(
        env,
        type,
        type === 'docx' ? 'word/document.xml' : '</html>',
      )
      if (type === 'docx') {
        const zip = await JSZip.loadAsync(data)
        const body = await zip.file('word/document.xml').async('string')
        for (const element of [
          '<m:f>',
          '<m:rad>',
          '<w:footnoteReference',
          'w:anchor="Section_',
          'w:ilvl w:val="1"',
          'w:type="page"',
        ])
          assert.ok(body.includes(element), element)
        assert.match(
          await zip.file('word/numbering.xml').async('string'),
          /startOverride w:val="3"/,
        )
        assert.match(
          await zip.file('word/footnotes.xml').async('string'),
          /示例数据/,
        )
        for (const ext of ['png', 'svg'])
          assert.ok(zip.file(new RegExp('word/media/.*\\.' + ext + '$')).length)
      } else {
        const html = data.toString()
        assert.match(html, /<details class="typemd-outline" open/)
        assert.match(html, /<mfrac>/)
        assert.equal(html.split('\\frac{24}').length, 2)
        assert.doesNotMatch(html, /<script\b|<annotation\b/)
      }
      await app.evaluate(
        ({ dialog }, file) => {
          dialog.showOpenDialog = async () => ({ filePaths: [file] })
        },
        path.join(root, 'sample.' + type),
      )
      await action('import')
      await win.waitForFunction(() =>
        document.querySelector('#title').textContent.includes('sample.md'),
      )
      await saveTo('again.md')
      await action('save')
      await until('again.md', '山径')
      const md = await read('again.md')
      for (const piece of [
        '<!-- pagebreak -->',
        '\\sqrt{',
        '\\frac{24}{300}',
        '```mermaid\nflowchart LR',
        '[^1]:',
        '[测量步骤](#测量步骤)',
        '| 石桥至林场 |',
      ])
        assert.ok(md.includes(piece), piece + '\n' + md.slice(0, 1000))
      assert.ok(
        md.includes('`test`') &&
          md.includes('```js\nlet x = 2\n\n\n  console.log(x)\n```'),
        md.slice(-500),
      )
      assert.match(md, /\| :-- \| --: \| --: \|/)
      assert.match(md, /3\.\s+在石桥处记录起点。\n +-\s+核对时间/)
      assert.equal(md.match(/\[\^1\]/g)?.length, 3)
      assert.equal(md.match(/测量步骤/g)?.length, 3)
      assert.doesNotMatch(md, /目录/)
      assert.deepEqual(err, [])
    },
  )
test('manual page breaks, landscape paper, PDF bookmarks and isolated output window', async (t) => {
  const env = await launch(
    t,
    '分页测试.md',
    '# 甲页\n\n第一段\n\n## 乙页\n\n第二段',
  )
  const { win, action, press, err, app } = env
  await action('jump', '# 甲页\n\n第一段\n\n'.length)
  await action('pageBreak')
  await press('Control+Home')
  await win.waitForSelector('.widget.pageBreak')
  await action('save')
  await env.until(
    '分页测试.md',
    '第一段\n\n<!-- pagebreak -->\n\n## 乙页\n\n第二段',
  )
  await settings(env, {
    'PDF 纸张': 'Letter',
    'PDF 横向排版': true,
    'PDF 页眉显示文件名': true,
    'PDF 页脚显示页码和总页数': true,
    'PDF 页边距（毫米）': 20,
  })
  const bytes = await output(env, 'pdf', '%PDF')
  const raw = bytes.toString('latin1')
  assertText(raw)
  assert.match(raw, /\/MediaBox\s*\[0 0 792 612\]/)
  assert.equal(raw.match(/\/Type\s*\/Page\b/g)?.length, 2)
  assert.ok(raw.includes('/Outlines'))
  // The bookmarks are Chromium's own whenever it could embed the text, and the
  // export's when it could not.
  if (process.platform === 'darwin') {
    const found = objects(raw)
    const h1 = byTitle(found, '甲页'),
      h2 = byTitle(found, '乙页')
    assert.ok(h1 && h2)
    assert.match(h1, dest(found, 0))
    assert.match(h2, dest(found, 1))
    assert.equal(found.get(first(h1)), h2)
  }
  // Nothing is added when the PDF already has an outline.
  assert.equal(
    add(bytes, [
      [1, '甲页'],
      [2, '乙页'],
    ]),
    null,
  )
  assert.equal(
    await app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
    ),
    1,
  )
  await action('undo')
  await win.waitForSelector('.widget.pageBreak', { state: 'detached' })
  assert.deepEqual(err, [])
})
test('bookmarks are added to a tagged PDF that Chromium left without an outline', async (t) => {
  const env = await launch(
    t,
    '书签.md',
    '# 甲页\n\n<!-- pagebreak -->\n\n## 乙页\n\n<!-- pagebreak -->\n\n### 丙页\n\n正文',
  )
  await settings(env, { 'PDF 标题书签': false })
  const bytes = await output(env, 'pdf', '%PDF')
  const raw = bytes.toString('latin1')
  assert.ok(!raw.includes('/Outlines'))
  assert.ok(raw.includes('/StructTreeRoot'))
  const added = add(bytes, [
    [1, '甲页'],
    [2, '乙页'],
    [3, '丙页'],
  ])
  if (!added) t.diagnostic('no outline added; the PDF structure follows')
  if (!added || process.env.TYPEMD_EXPORT_INSPECT)
    for (const line of structure(raw)) t.diagnostic(line)
  assert.ok(added)
  if (process.env.TYPEMD_EXPORT_INSPECT)
    await fs.writeFile(
      path.join(process.env.TYPEMD_EXPORT_INSPECT, 'inspect.outline.pdf'),
      added,
    )
  const out = added.toString('latin1')
  const found = objects(out)
  const h1 = byTitle(found, '甲页'),
    h2 = byTitle(found, '乙页'),
    h3 = byTitle(found, '丙页')
  assert.ok(h1 && h2 && h3)
  assert.match(h1, dest(found, 0))
  assert.match(h2, dest(found, 1))
  assert.match(h3, dest(found, 2))
  // Each heading opens the next deeper one, and the root opens the first.
  assert.equal(found.get(first(h1)), h2)
  assert.equal(found.get(first(h2)), h3)
  assert.doesNotMatch(h3, /\/First/)
  const root = [...found.values()].find((body) =>
    body.includes('/Type /Outlines'),
  )
  assert.equal(found.get(first(root)), h1)
  assert.match(root, /\/Count 3/)
  assert.equal(out.match(/\/Type\s*\/Page\b/g)?.length, 3)
  // Nothing is added when the titles do not match the document.
  assert.equal(add(bytes, [[1, '甲页']]), null)
  assert.equal(add(bytes, []), null)
  assertText(raw)
  assert.deepEqual(env.err, [])
})
test('PNG and JPEG fit full document at requested width beyond screen height', async (t) => {
  const env = await launch(
    t,
    '长图.md',
    text +
      '\n\n' +
      Array.from(
        { length: 45 },
        (_, i) => '第 ' + i + ' 行 · 春风吹过田野',
      ).join('\n\n') +
      '\n\n## 最后一行',
  )
  const { app, err } = env
  await settings(env, { '长图宽度（像素）': 800, 'JPEG 图像质量（%）': 85 })
  let height = 0
  for (const type of ['png', 'jpg']) {
    const bytes = await output(env, type, type === 'png' ? 'PNG' : 'JFIF')
    if (type === 'png') assert.equal(bytes.readUInt32BE(), 0x89504e47)
    else assert.equal(bytes.readUInt16BE(), 0xffd8)
    const size = await app.evaluate(
      ({ nativeImage }, file) => nativeImage.createFromPath(file).getSize(),
      path.join(env.root, 'sample.' + type),
    )
    assert.equal(size.width, 800)
    assert.ok(size.height > 2300)
    if (height) assert.equal(size.height, height)
    height = size.height
  }
  assert.deepEqual(err, [])
})
test('oversized image export keeps the previous output intact and releases its window', async (t) => {
  const env = await launch(t, '手稿.md', '很长的段落\n\n'.repeat(1100))
  const { app, win, action, saveTo, read, root } = env
  await fs.writeFile(path.join(root, 'long.png'), 'original')
  await saveTo('long.png')
  await action('png')
  await win.waitForFunction(() =>
    document.querySelector('#notice').textContent.includes('长图尺寸过大'),
  )
  assert.equal(await read('long.png'), 'original')
  assert.equal(
    await app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
    ),
    1,
  )
  await action('selectAll')
  await win.keyboard.insertText('短文')
  const bytes = await output(env, 'png', 'PNG')
  assert.equal(bytes.readUInt32BE(16), 960)
  assert.ok(bytes.readUInt32BE(20) < 600)
})
