const { launch } = require('../tests/launch.cjs')
const test = require('node:test')
const fs = require('node:fs/promises')
const path = require('node:path')
test('file browsing and writing', async (t) => {
  const { win, action, root } = await launch(t)
  const base = path.join(root, '山行笔记')
  await fs.mkdir(base)
  for (const folder of ['手绘地图', '照片', '资料摘录'])
    await fs.mkdir(path.join(base, folder))
  const notes = {
    '01 出发前': '# 出发前\n\n带上地图和雨衣。',
    '02 溪边的早晨':
      '# 溪边的早晨\n\n六点出门，雨已经停了。石桥下，溪水绕过一块青灰色的岩石，在桥的另一侧汇成一股。\n\n> 站在桥上听了许久，才分清水声里夹着鸟叫。\n\n## 沿着旧路往北\n\n旧路贴着溪谷延伸。从 **青石桥** 到林场，一共走了四十分钟。路边的木牌上还留着去年的积雪刻度。\n\n| 路段 | 距离 | 用时 |\n| :--- | ---: | ---: |\n| 青石桥 → 林场 | 2.1 km | 40 分钟 |\n| 林场 → 山口 | 1.4 km | 35 分钟 |\n\n## 回去以后\n\n- [x] 整理沿途的录音\n- [ ] 在地图上标出老渡口的位置',
    '03 林场夜宿': '# 林场夜宿',
    '04 翻过山口': '# 翻过山口',
    '05 归途': '# 归途',
    装备清单: '# 装备清单',
  }
  for (const [title, md] of Object.entries(notes))
    await fs.writeFile(path.join(base, title + '.md'), md)
  await action('open', base)
  await win.locator('.entry').filter({ hasText: '溪边的早晨' }).click()
  await win.waitForSelector('.tableGrid')
  await win.mouse.move(3, 3)
  await win.waitForTimeout(400)
  await win.screenshot({ path: 'docs/images/files.png', scale: 'css' })
  await win.locator('.tableGrid td').nth(1).click()
  await win.mouse.move(3, 3)
  await win.screenshot({ path: 'docs/images/table.png', scale: 'css' })
})
test('desktop screenshots', async (t) => {
  const { win, action } = await launch(t)
  await fs.mkdir('docs/images', { recursive: true })
  await win.waitForSelector('.h1')
  await win.waitForTimeout(300)
  await win.screenshot({ path: 'docs/images/editor.png', scale: 'css' })
  await win.locator('.cm-scroller').evaluate((n) => (n.scrollTop = 730))
  await win.waitForSelector('.diagram svg')
  await win.waitForTimeout(300)
  await win.screenshot({ path: 'docs/images/blocks.png', scale: 'css' })
  await action('settings')
  await win.waitForSelector('.preferences')
  await win.screenshot({ path: 'docs/images/preferences.png', scale: 'css' })
  await win.keyboard.press('Escape')
  await action('dark')
  await action('source')
  await win.locator('.cm-scroller').evaluate((n) => (n.scrollTop = 0))
  await win.waitForTimeout(300)
  await win.screenshot({ path: 'docs/images/source.png', scale: 'css' })
})
test('image inspector', async (t) => {
  const { win, root, action } = await launch(
    t,
    '图片排版.md',
    '# 图片排版\n\n右键单击图片可以缩放、设置尺寸和修改说明。\n\n![应用图标](icon.png "TypeMD")\n\n## 更多选项\n\n在工具栏里选择图片。',
  )
  await fs.copyFile('build/icon.png', path.join(root, 'icon.png'))
  await action('source')
  await action('source')
  await win.locator('.image img').click({ button: 'right' })
  await win.locator('.imagePreview img').waitFor()
  await win.getByText('50%', { exact: true }).click()
  await win.mouse.move(3, 3)
  await win.screenshot({ path: 'docs/images/image.png', scale: 'css' })
})
test('search and reference interactions', async (t) => {
  const { win, press } = await launch(
    t,
    '书房笔记.md',
    '# 雨天的书房\n\n窗外在下雨。推开门，桌上还放着昨天翻过的那本书。纸页间夹着一张细长的车票，背面写着一行小字。[^1]\n\n## 三月的来信\n\n> 最初的几页写在早春，最后几页已经到了夏天。\n\n从三月到六月，她一共寄来了六封信。每一封都提到了这间书房，以及窗边那株长得太快的薄荷。\n\n## 四月的车票\n\n四月末，车票上的字迹已经有些模糊，依稀能辨认出终点站的名字。\n\n## 五月的手记\n\n回家的那一天，书房门口多了一盆新移栽的花。\n\n[^1]: 这张车票来自 **四月末的旅行**，是信里唯一提到的纪念物。',
  )
  await win.locator('.noteRef').hover()
  await win.waitForSelector('.notePreview')
  await win.screenshot({ path: 'docs/images/footnotes.png', scale: 'css' })
  await win.mouse.move(1, 1)
  await press('Control+h')
  await win.locator('input[name=search]').fill('车票')
  await win.locator('input[name=replace]').fill('旧车票')
  await win.waitForSelector('.activeHit')
  await win.waitForTimeout(260)
  await win.screenshot({ path: 'docs/images/search.png', scale: 'css' })
  await press('Escape')
  await press('Control+a')
  await win.locator('#counts').click()
  await win.screenshot({ path: 'docs/images/counts.png', scale: 'css' })
})
test('nested lists, task lists and wrapping', async (t) => {
  const { win, err, action, press } = await launch(
    t,
    '读书笔记.md',
    '# 一本书的诞生\n\n## 第一轮审稿\n\n1. 收集作者、编辑和校对的意见，对照手稿逐页核实，尤其注意多次修订后可能出现的章节编号、图表位置、引文出处等不一致的地方。\n   - 保留作者原有的语气。\n   - 核对地名和人名。\n     - 统一译名。\n2. 将 **批注** 汇总成表，按章节分类。\n3. 向作者确认最后的修订日期。\n\n## 交稿前\n\n- [x] 准备 ==印刷样张== 和电子版。\n- [ ] 整理手绘地图与摄影作品的授权资料。\n- [ ] 发出最终确认邮件。\n\n> 写完最后一句，再从第一页读一遍。',
  )
  await action('toolbar')
  await press('End')
  await win.mouse.move(2, 3)
  await win.waitForTimeout(340)
  if (err.length) throw Error(err.join(' '))
  await win.screenshot({ path: 'docs/images/structure.png', scale: 'css' })
})
test('live preview while writing math and shortcut search', async (t) => {
  const { win, action } = await launch(
    t,
    '曲线笔记.md',
    '# 曲线下的面积\n\n把区间分成许多小段。每一段上，用一个窄矩形去近似曲线下的面积。\n\n## 从矩形到积分\n\n把 $[0,1]$ 等分为 $n$ 份，每一份的宽度都是 $1/n$。以抛物线 $y=x^2$ 为例，取各小段的右端点作为矩形的高所对应的横坐标。\n\n$$\n\\int_0^1 x^2\\,dx = \\lim_{n\\to\\infty}\\sum_{k=1}^{n}\\left(\\frac{k}{n}\\right)^2\\frac{1}{n} = \\frac{1}{3}\n$$\n\n## 换一个角度\n\n如果改取左端点，矩形面积之和会怎样变化？',
  )
  await win.locator('.math .katex').first().click()
  await win.locator('.mathPreview .katex').waitFor()
  await win.mouse.move(2, 2)
  await win.waitForTimeout(350)
  await win.screenshot({ path: 'docs/images/math.png', scale: 'css' })
  await action('keys')
  await win.getByPlaceholder('搜索命令或快捷键').fill('格式')
  await win.screenshot({ path: 'docs/images/shortcuts.png', scale: 'css' })
})
test('export settings and manual page break', async (t) => {
  const { win, action, err } = await launch(
    t,
    '山径测绘手记.md',
    require('../tests/export-fixture.cjs').replace(
      '## 计算坡度',
      '<!-- pagebreak -->\n\n## 计算坡度',
    ),
  )
  await win.waitForSelector('.widget.pageBreak')
  await win.waitForTimeout(400)
  await win.mouse.move(5, 2)
  await win.screenshot({ path: 'docs/images/pagebreak.png', scale: 'css' })
  await action('settings')
  await win.locator('.prefNav').getByText('导出', { exact: true }).click()
  await win.waitForSelector('.prefNav button.active:text("导出")')
  await win.mouse.move(5, 2)
  await win.screenshot({ path: 'docs/images/export.png', scale: 'css' })
  if (err.length) throw Error(err.join(' '))
})
test('seamless writing, paragraph focus and typewriter', async (t) => {
  const note = [
    '# 海边的清晨',
    '天刚亮，港口的灯一盏接一盏熄灭。码头上有人把缆绳收进船舱，水面渐渐泛白。',
    '## 沿着防波堤',
    '屋檐上的雨水还在往下滴。走过鱼市，脚下的路从柏油变成了青石板。',
    '转过弯，**灯塔** 就在眼前。\n昨夜还亮着灯的窗子，此刻映着一小块浅蓝色的天空。海鸟从堤岸上飞起，在远处的渔船上方绕了两圈，又落回原来的地方。',
    '> 潮水退去以后，岩石间会留下一汪汪清亮的水。',
    '## 返程',
    '回到码头时，卖早点的小铺已经开门。我在窗边坐下，摊开笔记本，记下今天走过的路。',
    '- 把录音整理到海岸笔记里\n- 标注灯塔的位置\n- 查下次满潮的时间',
  ].join('\n\n')
  const { win, action, err } = await launch(t, '海边的清晨.md', note)
  await action('seamless')
  await action('sidebar')
  await action('focus')
  await action('typewriter')
  await action('jump', note.indexOf('海鸟'))
  await win.mouse.move(1, 1)
  await win.waitForTimeout(320)
  await win.screenshot({ path: 'docs/images/writing.png', scale: 'css' })
  if (err.length) throw Error(err.join(' '))
})
test('selection practice, window pin and keyboard resize grid', async (t) => {
  const assert = require('node:assert/strict')
  const doc = await fs.readFile('docs/samples/表格与选区练习.md', 'utf8')
  const { win, action, app, press, err } = await launch(
    t,
    '表格与选区练习.md',
    doc,
  )
  if (process.platform === 'win32') {
    const pin = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].isAlwaysOnTop(),
      )
    await action('alwaysOnTop')
    assert.equal(await pin(), true)
    await action('alwaysOnTop')
    assert.equal(await pin(), false)
  }
  await action('jump', doc.indexOf('咖啡馆') + 1)
  await press('Control+e')
  assert.match(
    await win.evaluate(() => window.getSelection().toString()),
    /那间咖啡馆/,
  )
  await press('Control+e')
  assert.match(
    await win.evaluate(() => window.getSelection().toString()),
    /旧车站旁/,
  )
  await press('Control+Home')
  await win.locator('td').nth(4).click()
  await press('Control+l')
  await win.locator('tr.rowSelected').waitFor()
  await win.mouse.move(2, 2)
  await win.screenshot({
    path: 'docs/images/table-selection.png',
    scale: 'css',
  })
  await win.getByRole('button', { name: '调整表格', exact: true }).click()
  await win.getByLabel('从网格选择表格尺寸').click()
  await win.waitForFunction(() =>
    document.activeElement?.matches('.sizePicker button'),
  )
  await press('ArrowRight')
  await press('ArrowDown')
  await win.mouse.move(2, 2)
  await win.screenshot({ path: 'docs/images/table-size.png', scale: 'css' })
  await press('Enter')
  assert.equal(await win.locator('.matrix input').count(), 20)
  await press('Escape')
  assert.deepEqual(err, [])
})
test('code actions and spelling preferences', async (t) => {
  const doc = await fs.readFile('docs/samples/代码练习.md', 'utf8')
  const { win, action, press, err } = await launch(t, '代码练习.md', doc)
  await action('jump', doc.indexOf('time.setMinutes'))
  await win.waitForFunction(() =>
    Array.from(document.querySelectorAll('.fenced span')).some(
      (el) => el.textContent === 'return',
    ),
  )
  await win.locator('.cm-scroller').evaluate((el) => (el.scrollTop = 0))
  await win.getByLabel('代码工具', { exact: true }).click()
  await win.getByRole('menuitem', { name: '自动缩进整个代码块' }).waitFor()
  await win.mouse.move(1, 1)
  await win.screenshot({ path: 'docs/images/code-tools.png', scale: 'css' })
  await press('Escape')
  await win.waitForFunction(() =>
    document.activeElement?.matches('.cm-content'),
  )
  await action('spellcheck')
  await win.getByLabel('检查语言').waitFor()
  await win.screenshot({ path: 'docs/images/spelling.png', scale: 'css' })
  if (err.length) throw Error(err.join(' '))
})
