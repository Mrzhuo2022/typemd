const test = require('node:test'),
  assert = require('node:assert/strict')
const { launch } = require('./launch.cjs')
const original =
  '# 清单\n\n| 项目 | 数量 |\n| --- | ---: |\n| **苹果** | 3 |\n| `梨` | 1 |\n\n结束'
test('inline cell formatting, toolbar alignment, context insertion and pasting a TSV region', async (t) => {
  const { win, press, read, until, err } = await launch(t, '清单.md', original)
  const cells = win.locator('td'),
    input = win.locator('.cellEdit')
  assert.equal(await cells.first().locator('strong').innerText(), '苹果')
  assert.equal(await cells.nth(2).locator('code').innerText(), '梨')
  await cells.first().click()
  await input.fill('**红苹果**')
  await win.locator('.gridBar [aria-label=居中]').click()
  await press('Control+s')
  await until('清单.md', '| :---: | ---: |')
  assert.match(await read('清单.md'), /\*\*红苹果\*\*/)
  await cells.nth(1).click({ button: 'right' })
  await win.locator('.fileMenu').getByText('在左侧插入列').click()
  await win.waitForFunction(() => document.querySelectorAll('th').length === 3)
  await cells.nth(1).click()
  await input.evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', '甜\t5\t甲|乙\r\n酸\t6\t丙\r\n')
    el.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    )
  })
  await press('Control+s')
  await until('清单.md', '甲\\|乙')
  assert.ok((await read('清单.md')).includes('| `梨` | 酸 | 6 | 丙 |'))
  assert.equal(await win.locator('th').count(), 4)
  await press('Control+z')
  await win.waitForFunction(() => document.querySelectorAll('th').length === 3)
  await cells.first().click()
  await press('End')
  await press('Shift+Enter')
  await win.keyboard.insertText('新鲜')
  await press('Control+s')
  await until('清单.md', '**红苹果**<br>新鲜')
  assert.equal(await cells.first().locator('br').count(), 1)
  assert.deepEqual(err, [])
})
test('drag row and column by their handles while preserving column alignment', async (t) => {
  const { win, press, read, until, err } = await launch(t, '清单.md', original)
  const tr = win.locator('.tableGrid tr'),
    th = win.locator('.tableGrid th')
  await tr.nth(1).hover()
  await tr.nth(1).locator('.moveRow').dragTo(tr.nth(2).locator('td').first())
  await win.waitForFunction(
    () => document.querySelector('td')?.textContent === '梨',
  )
  await th.first().hover()
  await th.first().locator('.moveCol').dragTo(th.last())
  await press('Control+s')
  await until('清单.md', '| 数量 | 项目 |')
  assert.ok(
    (await read('清单.md')).includes(
      '| ---: | --- |\n| 1 | `梨` |\n| 3 | **苹果** |',
    ),
  )
  await press('Control+z')
  await press('Control+z')
  await press('Control+s')
  await until('清单.md', '| 项目 | 数量 |')
  assert.equal(await read('清单.md'), original)
  assert.deepEqual(err, [])
})
test('resize protects non-empty cells and cancel keeps disk unchanged', async (t) => {
  const { win, press, until, read, err } = await launch(t, '调整.md', original)
  await win.locator('td').first().click()
  await win.locator('.gridBar [aria-label=调整表格]').click()
  await win.locator('input[aria-label=数据行]').fill('1')
  await win.locator('input[aria-label=列数]').fill('1')
  await win.locator('dialog .primary').click()
  await win.getByText('将移除 4 个非空单元格', { exact: false }).waitFor()
  await press('Escape')
  await press('Control+s')
  assert.equal(await read('调整.md'), original)
  await win
    .locator('td')
    .first()
    .click({ modifiers: ['Alt'] })
  await win.locator('input[aria-label=数据行]').fill('4')
  await win.locator('input[aria-label=列数]').fill('5')
  await win.locator('.dimensions button').click()
  assert.equal(await win.locator('.matrix input').count(), 25)
  await win.locator('.matrix input').last().fill('角落')
  await win.locator('dialog .primary').click()
  await press('Control+s')
  await until('调整.md', '角落')
  assert.equal(await win.locator('td').count(), 20)
  assert.deepEqual(err, [])
})
