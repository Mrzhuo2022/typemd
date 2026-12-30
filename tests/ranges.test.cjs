const test = require('node:test')
const assert = require('node:assert/strict')
const { launch } = require('./launch.cjs')

test('sentence selection and deletion preserve task prefix, links and surrounding sentences', async (t) => {
  const raw =
    '- [ ] 天晴了。请看[这里](https://example.org/?a=1)！再出门。\n\n别处'
  const { win, action, press, until, read, err } = await launch(
    t,
    '句子.md',
    raw,
  )
  await action('jump', raw.indexOf('看'))
  await press('Control+l')
  await win.keyboard.insertText('走！')
  await press('Control+s')
  await until('句子.md', '走！')
  assert.equal(await read('句子.md'), '- [ ] 天晴了。走！再出门。\n\n别处')
  await press('Control+z')
  await action('jump', raw.indexOf('里'))
  await press('Control+Alt+Shift+l')
  await press('Control+s')
  await until('句子.md', '了。再')
  assert.equal(await read('句子.md'), '- [ ] 天晴了。再出门。\n\n别处')
  await press('Control+z')
  await press('Control+s')
  await until('句子.md', 'example.org')
  assert.equal(await read('句子.md'), raw)
  assert.deepEqual(err, [])
})

test('delete innermost style, paragraph across soft breaks, code line and fenced block', async (t) => {
  const raw =
    '前文 **保留 *去掉* 加粗**\n\n一次\n两次\n\n```js\nlet a=1\nlet b=2\n```\n\n后文'
  const { action, press, read, until, err } = await launch(t, '块.md', raw)
  async function check(pos, cmd, expected, fragment) {
    await action('jump', raw.indexOf(pos) + 1)
    await action(cmd)
    await press('Control+s')
    await until('块.md', fragment)
    assert.equal(await read('块.md'), expected)
    await press('Control+z')
  }
  await check('去掉', 'deleteStyle', raw.replace('*去掉*', ''), '保留  加粗')
  await check(
    '一次',
    'deleteBlock',
    raw.replace('一次\n两次\n\n', ''),
    '**\n\n```',
  )
  await check('let a', 'deleteLine', raw.replace('let a=1\n', ''), 'js\nlet b')
  await check(
    'let b',
    'deleteBlock',
    raw.replace(/```js[^]*```\n\n/, ''),
    '两次\n\n后文',
  )
  await press('Control+s')
  await until('块.md', 'let b')
  assert.equal(await read('块.md'), raw)
  assert.deepEqual(err, [])
})

test('table cursor, row and cell selections, copy, delete, header guard, undo and trash button', async (t) => {
  const raw =
    '点单\n\n| 名称 | 价格 |\n| --- | ---: |\n| 水 | 2 |\n| 茶 | 10 |\n\n结尾'
  const { win, press, read, until, err } = await launch(t, '表.md', raw)
  const input = win.locator('.cellEdit')
  await win.locator('td').first().click()
  await press('End')
  await press('ArrowRight')
  assert.equal(await input.inputValue(), '2')
  await press('ArrowDown')
  assert.equal(await input.inputValue(), '10')
  await press('Control+l')
  assert.equal(await win.locator('tr.rowSelected').count(), 1)
  assert.equal(
    await input.evaluate((el) => {
      const data = new DataTransfer()
      el.dispatchEvent(
        new ClipboardEvent('copy', { clipboardData: data, cancelable: true }),
      )
      return data.getData('text/plain')
    }),
    '茶\t10',
  )
  await press('Control+e')
  assert.equal(await win.locator('tr.rowSelected').count(), 0)
  assert.deepEqual(
    await input.evaluate((el) => [el.selectionStart, el.selectionEnd]),
    [0, 2],
  )
  await press('Control+Alt+Shift+l')
  assert.equal(await input.inputValue(), '2')
  await press('ArrowUp')
  await press('Control+Shift+Backspace')
  assert.equal(await input.inputValue(), '价格')
  await press('Escape')
  await press('Control+s')
  await until('表.md', '2 |\n\n结尾')
  assert.equal(await read('表.md'), raw.replace('| 茶 | 10 |\n', ''))
  await press('Control+z')
  await win.locator('td').first().click()
  await win.getByRole('button', { name: '删除表格', exact: true }).click()
  assert.equal(await win.locator('.tableGrid').count(), 0)
  await press('Control+z')
  await press('Control+s')
  await until('表.md', '茶')
  assert.equal(await read('表.md'), raw)
  assert.deepEqual(err, [])
})
test('resize by grid, then toggle emphasis with the keyboard in a live table', async (t) => {
  const { win, press, read, until, err } = await launch(t, '尺寸.md', '')
  await press('Control+t')
  await win.getByLabel('从网格选择表格尺寸').click()
  await win.getByLabel('4 列 3 数据行', { exact: true }).click()
  assert.equal(await win.locator('.matrix input').count(), 16)
  await win.locator('dialog .primary').click()
  await win.locator('td').first().click()
  await win.locator('.cellEdit').fill('批注')
  await press('Control+e')
  await press('Control+b')
  await press('Control+s')
  await until('尺寸.md', '**批注**')
  assert.equal(await win.locator('td strong').first().innerText(), '批注')
  assert.equal((await read('尺寸.md')).split('\n').length, 5)
  assert.deepEqual(err, [])
})
test('Chinese word commands respect ICU word boundaries and undo', async (t) => {
  const text = '今天我们学习中文。'
  const { press, action, win, read, until, err } = await launch(
    t,
    '中文.md',
    text,
  )
  await action('jump', text.indexOf('习'))
  await press('Control+d')
  await win.keyboard.insertText('练习')
  await press('Control+s')
  await until('中文.md', '练习')
  assert.equal(await read('中文.md'), '今天我们练习中文。')
  await press('Control+z')
  await action('jump', text.indexOf('习'))
  await press('Control+Shift+d')
  await press('Control+s')
  await until('中文.md', '我们中文')
  assert.equal(await read('中文.md'), '今天我们中文。')
  assert.deepEqual(err, [])
})

test('plain edits preserve live formatting after scrolling and adding new markup', async (t) => {
  const raw =
    '**高亮** 和 [示例](https://example.org)\n\n普通正文内容\n\n'.repeat(7800) +
    '结尾'
  const { press, win, action, read, until, err } = await launch(
    t,
    '滚动.md',
    raw,
  )
  await press('Control+End')
  await win.waitForSelector('.bold')
  await win.keyboard.insertText('写作')
  await win.keyboard.insertText(' **继续**')
  await press('Control+Home')
  await win.locator('.bold').filter({ hasText: '高亮' }).first().waitFor()
  await win.evaluate(async () => {
    const sc = document.querySelector('.cm-scroller')
    for (let i = 0; i < 65; i++) {
      sc.scrollTop += 85
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
  })
  await win.waitForFunction(() => {
    const b = document.querySelector('.cm-scroller').getBoundingClientRect()
    const lines = Array.from(document.querySelectorAll('.cm-line')).filter(
      (l) => {
        const r = l.getBoundingClientRect()
        return (
          r.top > b.top && r.bottom < b.bottom && l.textContent.includes('高亮')
        )
      },
    )
    return (
      lines.length >= 2 &&
      lines.every((l) => l.querySelector('.bold') && l.querySelector('.link'))
    )
  })
  await press('Control+End')
  await press('Control+s')
  await until('滚动.md', '写作')
  assert.equal(await read('滚动.md'), raw + '写作 **继续**')
  assert.deepEqual(err, [])
})
