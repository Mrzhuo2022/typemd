const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
test('heading anchors drop punctuation like Typora and GitHub, in links and exports', async (t) => {
  const src = [
    '# 锚点',
    '',
    '[跳转](#hello-world-乙)',
    '',
    '## Hello, World! 乙',
    '',
    '## C++ 与 C#',
    '',
    '## 甲 — 乙',
    '',
    '## 甲 – 乙',
    '',
    '## 第一节、第二节：步骤',
    '',
    '## 第一节、第二节：步骤',
    '',
  ].join('\n')
  const { win, press, saveTo, action, until, read, err } = await launch(
    t,
    '锚点.md',
    src,
  )
  await saveTo('anchors.html')
  await action('html')
  await until('anchors.html', '</html>')
  const html = await read('anchors.html')
  for (const id of [
    'hello-world-乙',
    'c-与-c',
    // Each dash becomes two or three hyphens, and the spaces around it one each.
    '甲-----乙',
    '甲----乙',
    '第一节第二节步骤',
    '第一节第二节步骤-1',
  ])
    assert.ok(
      html.includes('id="' + id + '"'),
      id + '\n' + html.slice(html.indexOf('<article>')),
    )
  assert.doesNotMatch(html, /id="[^"]*[,.!：、#][^"]*"/)
  // A link written elsewhere with such an anchor lands on its heading.
  await win
    .locator('[data-href="#hello-world-乙"]')
    .click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] })
  await press('End')
  await win.keyboard.insertText('X')
  await press('Control+s')
  await until('锚点.md', '## Hello, World! 乙X')
  assert.deepEqual(err, [])
})
test('modified mouse click follows a rendered relative link to the intended paragraph', async (t) => {
  const { win, press, root, saveTo, action, until, err } = await launch(
    t,
    '目录.md',
    '# 目录\n\n[正文](文章.md#结束-1)\n',
  )
  await require('node:fs/promises').writeFile(
    require('node:path').join(root, '文章.md'),
    '# 开头\n\n~~~sh\n# 结束\n~~~\n\n结束\n----\n\n## 结束\n\n尾声',
  )
  await win
    .locator('[data-href]')
    .click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] })
  await win.waitForSelector('.h2:text("结束")')
  await saveTo('输出.html')
  await action('html')
  await until('输出.html', 'id="结束-1"')
  await press('End')
  await win.keyboard.insertText('段')
  await press('Control+s')
  await until('文章.md', '## 结束段')
  assert.deepEqual(err, [])
})
test('keyboard menu, preferences, quick jump to heading, edit after jumping', async (t) => {
  const { win, action, press, err, until } = await launch(
    t,
    '文章.md',
    '# 交互\n\n## 第一节\n\n文字\n\n## 第二节\n\n内容',
  )
  await press('F10')
  await win.waitForSelector('#popup .item:focus')
  await press('ArrowRight')
  assert.equal(
    (await win.locator('#popup .item:focus').textContent()).includes('撤销'),
    true,
  )
  await press('Escape')
  await press('Control+,')
  await win.waitForSelector('.preferences')
  await win.locator('.prefNav').getByText('图片').click()
  await press('Escape')
  await press('Control+p')
  await win.locator('dialog input').fill('# 节')
  await press('ArrowDown')
  await press('Enter')
  await press('End')
  await win.keyboard.insertText('续')
  await press('Control+s')
  await until('文章.md', '## 第二节续')
  assert.deepEqual(err, [])
})
