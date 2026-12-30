const { launch } = require('./launch.cjs')
const assert = require('node:assert/strict')
const test = require('node:test')
async function fixture(t, text = '') {
  const a = await launch(t, '写作.md', text)
  const { win, press, read, err } = a
  async function check(expected) {
    await press('Control+s')
    await win.waitForFunction(
      () => !document.querySelector('#title').textContent.includes('●'),
      undefined,
      { timeout: 2500 },
    )
    assert.equal(await read('写作.md'), expected)
    assert.deepEqual(err, [])
  }
  return { ...a, check, write: async (text) => win.keyboard.insertText(text) }
}
test('format while typing, close at caret, toolbar state, same command toggles selection and keeps focus', async (t) => {
  const { press, write, check, action, win } = await fixture(t)
  await action('toolbar')
  await press('Control+b')
  await write('重点')
  const button = win.locator('#tools [data-action=bold]')
  assert.equal(await button.getAttribute('aria-pressed'), 'true')
  await press('Control+b')
  await write('说明')
  await check('**重点**说明')
  assert.equal(await button.getAttribute('aria-pressed'), 'false')
  await press('Control+End')
  await press('Enter')
  await write('河流')
  await press('Shift+Home')
  await button.click()
  await check('**重点**说明\n\n**河流**')
  await button.click()
  await check('**重点**说明\n\n河流')
  await press('End')
  await press('Control+i')
  await press('Control+i')
  await write('。')
  await check('**重点**说明\n\n河流。')
})
test('nested mark, underline, triple emphasis and URL parentheses clear, preserving literal code and undo', async (t) => {
  const source =
    '# 标题\n\n==**高亮**== <u>*下划线*</u> ***重要*** [地址](https://a(b).io) `a_b_c`\n\n```text\n*不要改* a_b_c\n```'
  const { press, check, win, action } = await fixture(t, source)
  await win.waitForSelector('.highlight .bold')
  await win.waitForSelector('.under .italic')
  await action('selectAll')
  await action('clear')
  await check(
    '标题\n\n高亮 下划线 重要 地址 a_b_c\n\n```text\n*不要改* a_b_c\n```',
  )
  await press('Control+z')
  await check(source)
})
test('multiline formatting preserves paragraph gaps, indentation, direction and list prefixes', async (t) => {
  const { press, action, check } = await fixture(
    t,
    '# 标题\n\n- 第一段\n- 第二段\n',
  )
  await press('Control+a')
  await action('bold')
  await check('# **标题**\n\n- **第一段**\n- **第二段**\n')
  await action('bold')
  await check('# 标题\n\n- 第一段\n- 第二段\n')
})
test('home and backspace at a heading, toggle tasks, ordered lists keep empty paragraphs empty', async (t) => {
  const { press, action, check, write } = await fixture(t, '## 标题\n\n正文')
  await press('End')
  await press('Home')
  await write('新')
  await check('## 新标题\n\n正文')
  await press('Home')
  await press('Backspace')
  await check('新标题\n\n正文')
  await press('Control+a')
  await action('ol')
  await check('1. 新标题\n\n2. 正文')
  await action('task')
  await check('- [ ] 新标题\n\n- [ ] 正文')
  await press('Control+Enter')
  await check('- [x] 新标题\n\n- [x] 正文')
  await press('Control+End')
  await press('Control+Enter')
  await check('- [x] 新标题\n\n- [ ] 正文')
  await press('Home')
  await press('Backspace')
  await check('- [x] 新标题\n\n正文')
})
test('paragraphs become GitHub-style alerts and back, with the caret kept', async (t) => {
  const tail = '\n\n乙\n\n> 引用\n\n> [!TIP] 提示\n> 内容'
  const { press, action, check, write } = await fixture(t, '甲' + tail)
  await action('alert')
  await check('> [!NOTE]\n> 甲' + tail)
  // Typing goes on in the same paragraph, and the type word stays editable.
  await press('End')
  await write('X')
  await check('> [!NOTE]\n> 甲X' + tail)
  await action('alert')
  await check('甲X' + tail)
  // A quote gains the marker at its top wherever the caret sits inside it.
  await action('jump', '甲X\n\n乙\n\n> 引'.length)
  await action('alert')
  await check('甲X\n\n乙\n\n> [!NOTE]\n> 引用\n\n> [!TIP] 提示\n> 内容')
  // Any type toggles off the same way; text beside the marker survives.
  await action('jump', '甲X\n\n乙\n\n> [!NOTE]\n> 引用\n\n> [!TIP] 提'.length)
  await action('alert')
  await check('甲X\n\n乙\n\n> [!NOTE]\n> 引用\n\n提示\n内容')
  // Undo restores the alert in one step.
  await press('Control+z')
  await check('甲X\n\n乙\n\n> [!NOTE]\n> 引用\n\n> [!TIP] 提示\n> 内容')
})
test('Tab, Shift+Tab and Enter move an ordered subtree, renumber siblings and keep children attached', async (t) => {
  const orig = '1. 甲\n2. 乙\n   - 细节\n3. 丙'
  const { press, check, write } = await fixture(t, orig)
  await press('End')
  await press('ArrowRight')
  await press('End')
  await press('Tab')
  await check('1. 甲\n   1. 乙\n      - 细节\n2. 丙')
  await press('Shift+Tab')
  await check(orig)
  await press('Control+End')
  await press('Tab')
  await press('Enter')
  await write('丁')
  await check('1. 甲\n2. 乙\n   - 细节\n   1. 丙\n   2. 丁')
})
test('continue same nested numbered list, promote first item and keep remaining numbering', async (t) => {
  const { press, check, write } = await fixture(t, '1. 一\n2. 二\n3. 三')
  await press('Control+End')
  await press('Tab')
  await press('Enter')
  await write('四')
  await check('1. 一\n2. 二\n   1. 三\n   2. 四')
  await press('ArrowUp')
  await press('Shift+Tab')
  await check('1. 一\n2. 二\n3. 三\n   1. 四')
})
test('code with inner backticks can be wrapped without losing the literal backticks', async (t) => {
  const { press, check, action } = await fixture(t, 'a`b')
  await press('Control+a')
  await action('code')
  await check('``a`b``')
  await action('code')
  await check('a`b')
})
async function enablePairs(a) {
  await a.action('settings')
  await a.win.getByLabel('自动配对 Markdown 符号').selectOption('true')
  await a.press('Escape')
  await a.win.locator('.cm-content').focus()
}
test('opt-in Markdown auto pairing skips inserted closers, supports list starts, selection wrapping and backspace', async (t) => {
  const a = await fixture(t)
  const { win, check, press, write } = a
  await enablePairs(a)
  await win.keyboard.type('**hello** world _text_ `code` $x$')
  await check('**hello** world _text_ `code` $x$')
  await press('Enter')
  await win.keyboard.type('* item')
  await check('**hello** world _text_ `code` $x$\n\n* item')
  await press('Control+a')
  await write('选择')
  await press('Shift+Home')
  await win.keyboard.type('==')
  await check('==选择==')
  await press('Control+End')
  await press('Enter')
  await win.keyboard.type('**')
  await press('Backspace')
  await press('Backspace')
  await write('空')
  await check('==选择==\n\n空')
})
test('auto pairing stays out of source, fenced code, common identifiers and escaped characters', async (t) => {
  const a = await fixture(t)
  const { win, press, check } = a
  await enablePairs(a)
  await win.keyboard.type('the_name \\*')
  await press('Enter')
  await win.keyboard.type('```js')
  await press('Enter')
  await win.keyboard.type('n * x')
  await press('Control+Enter')
  await press('Control+/')
  await win.keyboard.type('*')
  await check('the_name \\*\n\n```js\nn * x\n```\n\n*')
})
test('wrapped lines align with the first word, nested lists move by level and checkboxes edit only their marker', async (t) => {
  const text =
    '1. ' + '长句'.repeat(40) + '\n   - 细节\n     - 嵌套\n\n- [ ] 可见任务'
  const { win, check, press } = await fixture(t, text)
  await press('Control+End')
  const positions = await win
    .locator('.list.hanging')
    .first()
    .evaluate((el) => {
      const range = document.createRange()
      const node = Array.from(el.childNodes).find(
        (n) => n.nodeType === 3 && n.nodeValue.includes('长句'),
      )
      range.selectNode(node)
      return [...range.getClientRects()].map((r) => r.left)
    })
  assert.ok(positions.length >= 2)
  assert.ok(Math.abs(positions[0] - positions[1]) < 1)
  assert.equal(await win.locator('.level3 .bullet').count(), 1)
  await win.locator('.check input').click()
  await check(text.replace('[ ]', '[x]'))
})
