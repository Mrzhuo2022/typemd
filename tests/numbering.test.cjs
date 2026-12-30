const fs = require('node:fs/promises'),
  path = require('node:path')
const JSZip = require('jszip')
const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
async function option(a, key, value) {
  await a.action('settings')
  await a.win
    .getByLabel(key, { exact: true })
    .selectOption(JSON.stringify(value))
  await a.press('Escape')
  await a.win.locator('.cm-content').focus()
}
const source = [
  '$$',
  '\\label{a} x',
  '$$',
  '',
  '见 $\\ref{a}$ 和 $\\eqref{a}$。',
  '',
  '$$',
  'y \\tag{7}',
  '$$',
  '',
  '$$',
  'z',
  '$$',
  '',
  '$$',
  '\\begin{align} a &= b \\end{align}',
  '$$',
].join('\n')
// KaTeX keeps an empty tag cell for environments such as align. Count only
// cells that actually show a number.
const visible = (text) => text.replace(/\u200b/g, '').trim()
const tags = async (win) =>
  (await win.locator('.math .katex-tag').allTextContents()).filter((t) =>
    visible(t),
  )
const refs = (win) => win.locator('.formula .katex-html').allTextContents()
test('equation numbers follow the preference and references resolve', async (t) => {
  const a = await launch(t, '编号.md', source)
  const { win, press, action, saveTo, read, until, err, root } = a
  const count = (n) =>
    win.waitForFunction(
      (n) =>
        Array.from(document.querySelectorAll('.math .katex-tag')).filter((e) =>
          e.textContent.replace(/\u200b/g, '').trim(),
        ).length === n,
      n,
    )
  await win.locator('.math .katex').first().waitFor()
  // Off: \label is hidden, nothing is numbered and unknown references show ?.
  assert.deepEqual(await tags(win), ['(7)'])
  assert.deepEqual(await refs(win), ['?', '(?)'])
  await option(a, '公式块编号', '全部')
  await count(4)
  assert.deepEqual(await tags(win), ['(1)', '(7)', '(2)', '(3)'])
  assert.deepEqual(await refs(win), ['1', '(1)'])
  await option(a, '公式块编号', 'LaTeX 规则')
  await count(2)
  assert.deepEqual(await tags(win), ['(7)', '(1)'])
  assert.deepEqual(await refs(win), ['?', '(?)'])
  await option(a, '公式块编号', '全部')
  await count(4)
  await saveTo('编号.html')
  await action('html')
  await until('编号.html', '<math')
  const html = await read('编号.html')
  for (const n of ['(1)', '(7)', '(2)', '(3)'])
    assert.ok(html.includes('>' + n + '<'), n)
  assert.ok(!html.includes('\\label'))
  // Word keeps the equations editable and puts each number after them. The
  // multi-row align environment is not convertible and stays as TeX text.
  await saveTo('编号.docx')
  await action('docx')
  await until('编号.docx', 'word/')
  const zip = await JSZip.loadAsync(
    await fs.readFile(path.join(root, '编号.docx')),
  )
  const body = await zip.file('word/document.xml').async('string')
  assert.equal(body.split('<m:oMath>').length - 1, 5)
  assert.match(body, /<w:t xml:space="preserve">    \(1\)<\/w:t>/)
  assert.ok(body.includes('\\begin{align}'))
  // A block added later is numbered once the document analysis catches up,
  // and its preview shows the number while it is still being edited.
  await press('Control+End')
  await press('Enter')
  await win.keyboard.insertText('$$')
  await press('Enter')
  await win.keyboard.insertText('\\label{b} w')
  await win.waitForFunction(
    () =>
      document.querySelector('.mathPreview .katex-tag')?.textContent === '(4)',
  )
  await press('Control+Enter')
  await win.keyboard.insertText('见 $\\ref{b}$。')
  await win.waitForFunction(
    () =>
      document.querySelectorAll('.formula .katex-html')[2]?.textContent === '4',
  )
  assert.deepEqual(await tags(win), ['(1)', '(7)', '(2)', '(3)', '(4)'])
  await press('Control+s')
  await until('编号.md', '\\label{b} w')
  assert.deepEqual(err, [])
})
