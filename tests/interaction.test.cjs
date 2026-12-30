const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
test('editing adjacent cells, heading navigation, theme and source', async (t) => {
  const { win, press, until, err, action } = await launch(
    t,
    '相邻.md',
    '# 计划\n\n## 第一节\n\n| 第一列 | 第二列 |\n| --- | --- |\n| 衣 | 食 |\n\n末尾',
  )
  await win.locator('.outlineToggle').first().click()
  assert.equal(await win.locator('.heading').nth(1).isVisible(), false)
  await win.locator('.outlineToggle').first().click()
  await win.locator('.heading').nth(1).click()
  const cells = win.locator('.tableGrid td')
  await cells.first().click()
  await win.locator('.cellEdit').fill('衣物')
  await cells.nth(1).click()
  await win.locator('.cellEdit').fill('食物')
  await press('Control+s')
  await until('相邻.md', '| 衣物 | 食物 |')
  await press('Control+/')
  await action('dark')
  await win.waitForSelector('.source .cm-lineNumbers')
  await press('Control+End')
  await press('Enter')
  await win.keyboard.type('## ')
  await win.keyboard.insertText('第二节')
  await press('Control+/')
  await win.waitForFunction(
    () => document.querySelectorAll('.heading').length === 3,
  )
  assert.equal(await win.locator('.h2').last().innerText(), '第二节')
  assert.deepEqual(err, [])
})
