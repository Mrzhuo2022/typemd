const { launch } = require('./launch.cjs')
const assert = require('node:assert/strict')
const test = require('node:test')
function transfer(win, kind, values = {}) {
  return win.evaluate(
    ([kind, values]) => {
      const data = new DataTransfer()
      for (const [mime, value] of Object.entries(values))
        data.setData(mime, value)
      const event = new ClipboardEvent(kind, {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      })
      document.querySelector('.cm-content').dispatchEvent(event)
      if (!event.defaultPrevented) throw Error('editor did not handle ' + kind)
      return Object.fromEntries(
        data.types.map((mime) => [mime, data.getData(mime)]),
      )
    },
    [kind, values],
  )
}
test('copy rich, plain, Markdown and cut, paste exact source and undo', async (t) => {
  const source = '这里有 **加粗** 和 [链接](https://example.org) 以及 `代码`。'
  const { win, press, action, until, read, err } = await launch(
    t,
    '笔记.md',
    source,
  )
  await press('Control+a')
  const copy = await transfer(win, 'copy')
  assert.equal(copy['text/plain'], '这里有 加粗 和 链接 以及 代码。')
  assert.equal(copy['text/x-typemd-markdown'], source)
  assert.match(copy['text/html'], /<strong>加粗<\/strong>/)
  assert.match(copy['text/html'], /<a href="https:\/\/example.org".*?style=/)
  const cut = await transfer(win, 'cut')
  assert.equal(cut['text/plain'], copy['text/plain'])
  await win.keyboard.insertText('A')
  await transfer(win, 'paste', copy)
  await press('Control+s')
  await until('笔记.md', 'A' + source)
  await press('Control+z')
  await press('Control+s')
  await win.waitForTimeout(270)
  assert.equal(await read('笔记.md'), 'A')
  await press('Control+z')
  await press('Control+z')
  await press('Control+a')
  assert.equal((await transfer(win, 'copy'))['text/x-typemd-markdown'], source)
  await action('settings')
  for (const label of ['复制时将', '复制富文本时'])
    await win
      .locator('dialog label')
      .filter({ hasText: label })
      .locator('select')
      .selectOption('true')
  await press('Escape')
  await win.locator('.cm-content').focus()
  await press('Control+a')
  const raw = await transfer(win, 'copy')
  assert.equal(raw['text/plain'], source)
  assert.doesNotMatch(raw['text/html'], /style=/)
  assert.deepEqual(err, [])
})
test('paste office HTML, table, URLs, escaped markup, undo without splitting or reading files', async (t) => {
  const { win, press, until, read, err } = await launch(t, '摘录.md', '原来')
  await press('Control+a')
  await transfer(win, 'paste', {
    'text/plain': '无格式',
    'text/html':
      '<h2>小节</h2><p><span style="font-weight:700">加粗</span> <u>下划线</u> <mark>重点</mark> <a href="https://example.com/a (b)">地址</a></p><table><tr><td>日期</td><td>内容</td></tr><tr><td>今天</td><td>甲|乙</td></tr></table><pre><code class="language-python">print(42)</code></pre><script>document.body.remove()</script><p><a href="javascript:void(0)">安全</a></p>',
  })
  await win.keyboard.insertText('后续')
  await press('Control+s')
  await until('摘录.md', '后续')
  const text = await read('摘录.md')
  assert.match(text, /^## 小节/)
  assert.match(text, /\*\*加粗\*\* <u>下划线<\/u> ==重点==/)
  assert.match(text, /https:\/\/example.com\/a%20%28b%29/)
  assert.match(text, /\| 日期 \| 内容 \|/)
  assert.ok(text.includes('甲\\|乙'))
  assert.match(text, /```python\nprint\(42\)\n```/)
  assert.doesNotMatch(text, /无格式|javascript:|document\.body/)
  await press('Control+z')
  await press('Control+z')
  await press('Control+s')
  await until('摘录.md', '原来')
  assert.deepEqual(err, [])
})
test('source and fenced code use plain clipboard flavor', async (t) => {
  const { win, press, until, read, err, action } = await launch(
    t,
    '代码.md',
    '```js\nabc\n```\n',
  )
  const values = { 'text/plain': 'x < y', 'text/html': '<b>其他文本</b>' }
  await action('jump', 7)
  await transfer(win, 'paste', values)
  await press('Control+s')
  await until('代码.md', 'ax < ybc')
  await press('Control+/')
  await press('Control+a')
  await transfer(win, 'paste', values)
  await press('Control+s')
  await win.waitForTimeout(300)
  assert.equal(await read('代码.md'), 'x < y')
  assert.deepEqual(err, [])
})
test('copy as plain text strips Markdown outside code and keeps source mode literal', async (t) => {
  const src =
    '# 标题\n\n这里有 **加粗** 和 [链接](https://example.org)。\n\n```md\n**原文**\n```'
  const { win, press, action, app, err } = await launch(t, '纯文本.md', src)
  const clip = async () => {
    await app.evaluate(({ clipboard }) => clipboard.clear())
    await action('copyPlain')
    await win.waitForTimeout(150)
    return app.evaluate(({ clipboard }) => clipboard.readText())
  }
  await press('Control+a')
  assert.equal(await clip(), '标题\n\n这里有 加粗 和 链接。\n\n**原文**')
  await action('jump', src.indexOf('**原文**'))
  await press('Shift+End')
  assert.equal(await clip(), '**原文**')
  await press('Control+/')
  await press('Control+a')
  assert.equal(await clip(), src)
  assert.deepEqual(err, [])
})
