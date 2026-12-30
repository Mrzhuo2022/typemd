const test = require('node:test')
const assert = require('node:assert/strict')
const { launch } = require('./launch.cjs')

const raw =
  '# 示例\n\n```javascript\nfunction greet(ok) {\nif (ok) {\nreturn 1\n}\nreturn 0\n}\n```\n\n后文'
const aligned = raw.replace(
  'if (ok) {\nreturn 1\n}\nreturn 0',
  '  if (ok) {\n    return 1\n  }\n  return 0',
)
async function waitForCode(win, fragment) {
  await win.waitForFunction(
    (part) =>
      document.querySelector('.cm-content').textContent.includes(part) ||
      !document.querySelector('#notice').hidden,
    fragment,
  )
  const message = await win.locator('#notice').innerText()
  assert.ok(
    (await win.locator('.cm-content').textContent()).includes(fragment),
    message,
  )
}
test('code tools indent only the fence, undo as one step, change line-number display and use language suggestions', async (t) => {
  const { win, press, action, read, until, err } = await launch(
    t,
    '代码.md',
    raw,
  )
  await action('jump', raw.indexOf('if (ok)'))
  await win.getByLabel('代码工具', { exact: true }).click()
  await win.getByRole('menuitem', { name: '自动缩进整个代码块' }).click()
  await waitForCode(win, '    return 1')
  await press('Control+s')
  await until('代码.md', '    return 1')
  assert.equal(await read('代码.md'), aligned)
  await press('Control+z')
  await press('Control+s')
  await until('代码.md', '\nreturn 1')
  assert.equal(await read('代码.md'), raw)
  await win.getByLabel('代码工具', { exact: true }).click()
  await win.getByRole('menuitem', { name: '显示代码块行号' }).click()
  await win.waitForSelector('body.codeNumbers')
  await win.locator('.codeLanguage').click()
  await win.getByLabel('代码块语言', { exact: true }).fill('pyth')
  await press('ArrowDown')
  await press('Enter')
  await press('Control+s')
  await until('代码.md', '```python')
  assert.equal(await read('代码.md'), raw.replace('javascript', 'python'))
  assert.deepEqual(err, [])
})
test('indent selected code via Shift+Tab and toggle a line comment with keyboard', async (t) => {
  const { win, press, action, read, until, err } = await launch(
    t,
    '片段.md',
    raw,
  )
  await action('settings')
  await win.getByLabel('Shift+Tab 自动缩进代码').selectOption('true')
  await press('Escape')
  await action('jump', raw.indexOf('return 1'))
  await press('Shift+End')
  await press('Shift+Tab')
  await waitForCode(win, '  return 1')
  await press('Control+s')
  await until('片段.md', '  return 1')
  const edited = await read('片段.md')
  assert.equal(edited.replace(/ +return 1/, 'return 1'), raw)
  await action('jump', edited.indexOf('return 1') + 2)
  await press('Control+Alt+/')
  await win.waitForFunction(() =>
    document.querySelector('.cm-content').textContent.includes('// return 1'),
  )
  await press('Control+s')
  await until('片段.md', '// return 1')
  assert.equal(await read('片段.md'), edited.replace('return 1', '// return 1'))
  await press('Control+Alt+/')
  await win.waitForFunction(
    () =>
      !document
        .querySelector('.cm-content')
        .textContent.includes('// return 1'),
  )
  await press('Control+s')
  await until('片段.md', '  return 1')
  assert.equal(await read('片段.md'), edited)
  assert.deepEqual(err, [])
})
test('right click opens code tools, unsupported languages and cross-block selections do not change the document', async (t) => {
  const note = raw.replace('javascript', 'nosuchlang')
  const { win, action, press, err, read } = await launch(t, '纯文本.md', note)
  await win
    .locator('.fenced')
    .filter({ hasText: 'return 1' })
    .click({ button: 'right' })
  await win.getByRole('menuitem', { name: '自动缩进整个代码块' }).click()
  await win.getByText('未找到该语言的代码工具', { exact: false }).waitFor()
  await press('Control+Home')
  await press('Control+a')
  await action('indentCode')
  await press('Control+s')
  assert.equal(await read('纯文本.md'), note)
  assert.deepEqual(err, [])
})
