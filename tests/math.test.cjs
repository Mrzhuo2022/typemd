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
test('inline math skips currency and escaped delimiters, matches HTML, toggles preferences live', async (t) => {
  const source =
    '价格 $3 到 $5，另有 $ a $ 和 $x$2。\n\n计算 $E=mc^2$，代入 $a+\\$1$。'
  const a = await launch(t, '价格.md', source)
  const { win, press, action, saveTo, read, until, err } = a
  await win.waitForSelector('.formula .katex')
  assert.equal(await win.locator('.formula').count(), 2)
  await saveTo('价格.html')
  await action('html')
  await until('价格.html', '<math')
  const html = await read('价格.html')
  assert.equal(html.split('<math').length - 1, 2)
  assert.match(html, /\$3 到 \$5/)
  await option(a, '兼容旧版行内公式语法', true)
  assert.ok((await win.locator('.formula').count()) > 2)
  await option(a, '识别行内公式', false)
  assert.equal(await win.locator('.formula').count(), 0)
  await option(a, '兼容旧版行内公式语法', false)
  await option(a, '识别行内公式', true)
  await win.locator('.formula').first().click()
  await win.locator('.inlinePreview .katex').waitFor()
  await win.keyboard.insertText('2')
  await win.waitForFunction(
    () =>
      document.querySelector('.inlinePreview annotation')?.textContent ===
      '2E=mc^2',
  )
  await press('Control+End')
  await win.locator('.inlinePreview').waitFor({ state: 'detached' })
  await press('Control+s')
  await until('价格.md', '2E=mc^2')
  assert.deepEqual(err, [])
})
test('edit display math with preview and error recovery, finish, press Ctrl+Enter and save source', async (t) => {
  const { win, press, read, until, err } = await launch(
    t,
    '公式.md',
    '# 面积\n\n',
  )
  await press('Control+End')
  await win.keyboard.type('$$')
  await press('Enter')
  await win.keyboard.insertText('\\frac{')
  await win.locator('.mathPreview .invalid').waitFor()
  await win.keyboard.insertText('1}{2}')
  await win.locator('.mathPreview .katex').waitFor()
  await win.locator('.finishBlock').click()
  await win.locator('.math .katex').waitFor()
  await win.keyboard.insertText('正文')
  await win.locator('.math').click()
  await win.locator('.mathPreview .katex').waitFor()
  await press('End')
  await win.keyboard.insertText('a')
  await press('Control+Enter')
  await win.locator('.math .katex').waitFor()
  await press('Control+s')
  await until('公式.md', '{2}a')
  assert.equal(await read('公式.md'), '# 面积\n\n$$\n\\frac{1}{2}a\n$$\n\n正文')
  assert.deepEqual(err, [])
})
test('Mermaid rerenders the latest text, toggling source removes preview and leaves contents intact', async (t) => {
  const source =
    '# 流程\n\n```mermaid\nflowchart LR\nA[写作] --> B[审稿]\n```\n\n完成'
  const { win, press, read, until, err } = await launch(t, '图.md', source)
  await win.locator('.diagram svg').click()
  await win.locator('.diagramPreview svg').waitFor()
  await press('ArrowDown')
  await press('End')
  await win.keyboard.insertText(' --> C[出版]')
  await win.waitForFunction(() =>
    document.querySelector('.diagramPreview svg')?.textContent.includes('出版'),
  )
  await press('Control+/')
  assert.equal(await win.locator('.livePreview').count(), 0)
  await press('Control+/')
  await win.locator('.diagramPreview svg').waitFor()
  await win.locator('.finishBlock').click()
  await win.locator('.diagram svg').waitFor()
  await press('Control+s')
  await until('图.md', '出版')
  assert.equal(
    await read('图.md'),
    source.replace('B[审稿]', 'B[审稿] --> C[出版]'),
  )
  assert.deepEqual(err, [])
})
test('inspecting a sole formula and returning to preview does not dirty the document', async (t) => {
  const source = '$$\nx^2 + y^2\n$$'
  const { win, press, read, err } = await launch(t, '单块.md', source)
  await win.locator('.math .katex').first().click()
  await win.locator('.finishBlock').click()
  await win.locator('.math .katex').waitFor()
  assert.ok(!(await win.locator('#title').innerText()).includes('●'))
  await press('Control+s')
  await win.waitForTimeout(250)
  assert.equal(await read('单块.md'), source)
  assert.deepEqual(err, [])
})
test('LaTeX delimiters and math fences render once enabled and close while typing', async (t) => {
  const source = [
    '# 公式',
    '',
    '行内 \\(a^2\\) 与文本。',
    '',
    '\\[',
    '\\frac{1}{2}',
    '\\]',
    '',
    '\\[ x \\]',
    '',
    '```math',
    'y = x',
    '```',
    '',
    '结束',
  ].join('\n')
  const a = await launch(t, '定界符.md', source)
  const { win, press, action, saveTo, read, until, err } = a
  // Off by default: literal text and an ordinary code block.
  assert.equal(await win.locator('.math').count(), 0)
  assert.equal(await win.locator('.formula').count(), 0)
  assert.ok(
    (await win.locator('.cm-content').textContent()).includes('\\(a^2\\)'),
  )
  await option(a, '识别 \\(…\\)、\\[…\\] 和 ```math 公式', true)
  await win.locator('.math .katex').first().waitFor()
  assert.equal(await win.locator('.math').count(), 3)
  assert.equal(await win.locator('.formula').count(), 1)
  await saveTo('定界符.html')
  await action('html')
  await until('定界符.html', '<math')
  const html = await read('定界符.html')
  assert.equal(html.split('<math').length - 1, 4)
  assert.doesNotMatch(html, /language-math"/)
  // Typing \[ and Enter starts a block that closes like $$ does.
  await press('Control+End')
  await press('Enter')
  await win.keyboard.insertText('\\[')
  await press('Enter')
  await win.locator('.mathPreview').waitFor()
  await win.keyboard.insertText('z')
  await win.locator('.mathPreview .katex').waitFor()
  await press('Control+Enter')
  await win.locator('.math').nth(3).waitFor()
  await press('Control+s')
  await until('定界符.md', '\\[\nz\n\\]')
  assert.ok((await read('定界符.md')).includes('结束\n\n\\[\nz\n\\]'))
  assert.deepEqual(err, [])
})
test('closing a preview enters task text after the checkbox and stops the marker from being overwritten', async (t) => {
  const source = '$$\nx^2\n$$\n\n- [ ] 任务'
  const { win, press, read, until, err } = await launch(t, '任务.md', source)
  await win.locator('.math .katex').first().click()
  await win.locator('.finishBlock').click()
  await win.locator('.check input').waitFor()
  await win.keyboard.insertText('新')
  await press('Control+s')
  await until('任务.md', '新任务')
  assert.equal(await read('任务.md'), source.replace('任务', '新任务'))
  assert.deepEqual(err, [])
})
