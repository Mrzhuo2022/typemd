const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
// Save and wait for the clean marker so the file always reflects the editor.
async function opened(t, name, source) {
  const env = await launch(t, name, source)
  // Alt+Up/Down decide what moves from the Markdown tree, which is parsed
  // after the document shows. Every document here has a block the live view
  // renders with a widget, so wait for that before sending a keystroke. The
  // buffer has no width, so only its presence can be awaited.
  await env.win
    .locator('.cm-content .cm-widgetBuffer')
    .first()
    .waitFor({ state: 'attached' })
  const saved = async () => {
    await env.press('Control+s')
    await env.win.waitForFunction(
      () => !document.getElementById('title').textContent.startsWith('●'),
    )
    return env.read(name)
  }
  return { ...env, saved }
}
test('Alt+Down and Alt+Up trade paragraphs, carry the caret and stop at the edges', async (t) => {
  const src = '# 标题\n\n第一段\n\n第二段\n\n第三段'
  const { win, action, press, saved, err } = await opened(t, '移动.md', src)
  await action('jump', src.indexOf('第二段') + 1)
  await press('Alt+ArrowDown')
  assert.equal(await saved(), '# 标题\n\n第一段\n\n第三段\n\n第二段')
  await win.keyboard.insertText('X')
  assert.equal(await saved(), '# 标题\n\n第一段\n\n第三段\n\n第X二段')
  await press('Control+z')
  await press('Alt+ArrowUp')
  assert.equal(await saved(), src)
  await press('Alt+ArrowUp')
  await win.keyboard.insertText('X')
  assert.equal(await saved(), '# 标题\n\n第X二段\n\n第一段\n\n第三段')
  await press('Control+z')
  await press('Alt+ArrowUp')
  assert.equal(await saved(), '第二段\n\n# 标题\n\n第一段\n\n第三段')
  await press('Alt+ArrowUp')
  assert.equal(await saved(), '第二段\n\n# 标题\n\n第一段\n\n第三段')
  await press('Control+End')
  await press('Alt+ArrowDown')
  assert.equal(await saved(), '第二段\n\n# 标题\n\n第一段\n\n第三段')
  assert.deepEqual(err, [])
})
test('list items move among siblings and a consecutive ordered list renumbers', async (t) => {
  const src = '1. 甲\n2. 乙\n3. 丙\n\n- 一\n- 二\n- 三'
  const { win, action, press, saved, err } = await opened(t, '列表.md', src)
  await action('jump', src.indexOf('乙'))
  await press('Alt+ArrowUp')
  assert.equal(await saved(), '1. 乙\n2. 甲\n3. 丙\n\n- 一\n- 二\n- 三')
  await press('Alt+ArrowDown')
  assert.equal(await saved(), src)
  await action('jump', src.indexOf('丙'))
  await press('Alt+ArrowUp')
  assert.equal(await saved(), '1. 甲\n2. 丙\n3. 乙\n\n- 一\n- 二\n- 三')
  await action('jump', src.indexOf('三'))
  await press('Alt+ArrowUp')
  await press('Alt+ArrowUp')
  // The caret stays before the character it was on.
  await win.keyboard.insertText('X')
  assert.equal(await saved(), '1. 甲\n2. 丙\n3. 乙\n\n- X三\n- 一\n- 二')
  assert.deepEqual(err, [])
})
test('code lines stay inside their fence and source mode moves raw lines', async (t) => {
  const src = '```js\na\nb\n```\n\n甲\n乙\n丙'
  const { action, press, saved, err } = await opened(t, '代码.md', src)
  await action('jump', src.indexOf('a'))
  await press('Alt+ArrowUp')
  assert.equal(await saved(), src)
  await press('Alt+ArrowDown')
  assert.equal(await saved(), '```js\nb\na\n```\n\n甲\n乙\n丙')
  // The closing fence is a wall for the last body line.
  await press('Alt+ArrowDown')
  assert.equal(await saved(), '```js\nb\na\n```\n\n甲\n乙\n丙')
  // Prose lines form one paragraph and travel together.
  await action('jump', src.indexOf('乙') + 1)
  await press('Alt+ArrowUp')
  assert.equal(await saved(), '甲\n乙\n丙\n\n```js\nb\na\n```')
  await press('Control+/')
  await action('jump', 4)
  await press('Alt+ArrowUp')
  assert.equal(await saved(), '甲\n丙\n乙\n\n```js\nb\na\n```')
  assert.deepEqual(err, [])
})
