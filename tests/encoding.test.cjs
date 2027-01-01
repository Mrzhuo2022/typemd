const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path')
const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
const files = require('../app/files.cjs')
const sentence = '这是一个测试文件，用于检查编码是否正确。\n'
const gbk = Buffer.from(
  'D5E2CAC7D2BBB8F6B2E2CAD4CEC4BCFEA3ACD3C3D3DABCECB2E9B1E0C2EBCAC7B7F1D5FDC8B7A1A30A',
  'hex',
)
test('files that are not UTF-8 ask for an encoding instead of guessing', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-encoding-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, '旧稿.md')
  await fs.writeFile(file, gbk)
  assert.deepEqual(await files.read(file), { needEncoding: true, file })
  const list = await files.samples(file)
  assert.equal(list[0].name, 'GBK')
  assert.equal(list[0].sample, sentence.trim())
  const doc = await files.read(file, false, 'GBK')
  assert.equal(doc.text, sentence)
  assert.equal(doc.encoding, 'GBK')
  assert.equal(doc.bom, false)
  // A byte order mark settles UTF-16 without asking.
  const wide = path.join(dir, '宽字符.md')
  await fs.writeFile(
    wide,
    Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('宽字符\r\n', 'utf16le'),
    ]),
  )
  const decoded = await files.read(wide)
  assert.equal(decoded.encoding, 'UTF-16 LE')
  assert.equal(decoded.text, '宽字符\r\n')
  assert.equal(decoded.eol, 'CRLF')
  // A choice that does not fit, and real binary data, are still refused.
  await assert.rejects(files.read(file, false, 'UTF-8'), /无法按 UTF-8 解码/)
  await assert.rejects(
    files.read(file, false, 'Shift_JIS'),
    /无法按 Shift_JIS 解码/,
  )
  const binary = path.join(dir, '二进制.md')
  await fs.writeFile(binary, Buffer.from([0x23, 0x20, 0x01, 0x02, 0xff]))
  await assert.rejects(files.read(binary), /二进制/)
})
test('opening a GBK file asks for the encoding, shows samples and saves as UTF-8', async (t) => {
  const { win, action, press, until, root, err } = await launch(
    t,
    '当前.md',
    '现在的文档',
  )
  const file = path.join(root, '旧稿.md')
  await fs.writeFile(file, gbk)
  const rows = win.locator('.encodingRow')
  await action('open', file)
  await rows.first().waitFor()
  assert.equal(await rows.first().getAttribute('data-encoding'), 'GBK')
  assert.equal(
    await rows
      .filter({ hasText: 'GBK' })
      .locator('.encodingSample')
      .textContent(),
    sentence.trim(),
  )
  // Cancelling leaves the current document alone.
  await press('Escape')
  await win.locator('dialog').waitFor({ state: 'hidden' })
  assert.ok((await win.locator('#title').textContent()).includes('当前.md'))
  await action('open', file)
  await rows.filter({ hasText: 'GBK' }).click()
  await win.locator('.cm-content').getByText('这是一个测试文件').waitFor()
  assert.equal(await win.locator('#encoding').textContent(), 'GBK')
  assert.equal(
    await win.locator('#encoding').getAttribute('title'),
    '文件编码，保存时将转换为 UTF-8',
  )
  await press('Control+s')
  await until('旧稿.md', '检查编码')
  assert.deepEqual(await fs.readFile(file), Buffer.from(sentence, 'utf8'))
  assert.equal(await win.locator('#encoding').textContent(), 'UTF-8')
  // The status button offers the picker again for a clean document.
  await win.locator('#encoding').click()
  await rows.first().waitFor()
  assert.equal(
    await rows.filter({ hasText: 'UTF-8' }).getAttribute('aria-pressed'),
    'true',
  )
  await press('Escape')
  await win.locator('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual(err, [])
})
test('dismissing the encoding picker and opening again at once is not dropped', async (t) => {
  const { win, action, press, root, err } = await launch(
    t,
    '当前.md',
    '现在的文档',
  )
  const file = path.join(root, '旧稿.md')
  await fs.writeFile(file, gbk)
  await win.evaluate(() => {
    window.closes = 0
    document
      .querySelector('dialog')
      .addEventListener('close', () => window.closes++)
  })
  await action('open', file)
  await win.locator('.encodingRow').first().waitFor()
  // The browser dispatches the close event tens of milliseconds after the
  // dialog is gone. A request sent before then used to be dropped as if a
  // switch were still running, and the leftover event then ended the new
  // prompt before the reader could choose.
  await press('Escape')
  await win.locator('dialog').waitFor({ state: 'hidden' })
  await action('open', file)
  const row = win.locator('dialog[open] .encodingRow[data-encoding="GBK"]')
  await row.waitFor()
  // The leftover close event lands on the new prompt; wait for it as a
  // reader slower than the browser would.
  await win.waitForFunction(() => window.closes >= 1)
  await row.click()
  await win.locator('.cm-content').getByText('这是一个测试文件').waitFor()
  assert.equal(await win.locator('#encoding').textContent(), 'GBK')
  assert.deepEqual(err, [])
})
test('UTF-16 files with a byte order mark open without a picker', async (t) => {
  const { win, action, press, until, root, err } = await launch(t)
  const file = path.join(root, '宽字符.md')
  const text = '# 标题\r\n\r\n正文'
  await fs.writeFile(
    file,
    Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]),
  )
  await action('open', file)
  await win.waitForFunction(() =>
    document.getElementById('title').textContent.includes('宽字符.md'),
  )
  assert.equal(await win.locator('.encodingRow').count(), 0)
  assert.equal(await win.locator('#encoding').textContent(), 'UTF-16 LE')
  await press('Control+s')
  await until('宽字符.md', '正文')
  assert.deepEqual(await fs.readFile(file), Buffer.from(text, 'utf8'))
  assert.equal(await win.locator('#encoding').textContent(), 'UTF-8')
  assert.equal(await win.locator('#eol').textContent(), 'CRLF')
  assert.deepEqual(err, [])
})

// Reference bytes generated by Python's standard encoders (gbk, big5,
// shift_jis, euc-kr, cp1252, cp1251).
const fixtures = [
  {
    name: 'GBK',
    text: '中文标题：编码测试。**加粗**与「引号」，换行\r\n第二行 - 100%',
    hex: 'd6d0cec4b1eacce2a3bab1e0c2ebb2e2cad4a1a32a2abcd3b4d62a2ad3eba1b8d2fdbac5a1b9a3acbbbbd0d00d0ab5dab6fed0d0202d2031303025',
  },
  {
    name: 'Big5',
    text: '中文標題：編碼測試。**粗體**與「引號」，換行\r\n第二行 - 100%',
    hex: 'a4a4a4e5bcd0c344a147bd73bd58b4fab8d5a1432a2ab2cac5e92a2abb50a175a4deb8b9a176a141b4aba6e60d0ab2c4a447a6e6202d2031303025',
  },
  {
    name: 'Shift_JIS',
    text: '日本語のタイトル：テスト。**太字**と「引用」、改行\r\n二行目 ・ 100%',
    hex: '93fa967b8cea82cc835e83438367838b814683658358836781422a2a91be8e9a2a2a82c6817588f897708176814189fc8d730d0a93f18d7396da2081452031303025',
  },
  {
    name: 'EUC-KR',
    text: '한국어 제목: 인코딩 테스트. **굵게**와 「인용」, 줄바꿈\r\n둘째 줄 - 100%',
    hex: 'c7d1b1b9beee20c1a6b8f13a20c0cec4dab5f920c5d7bdbac6ae2e202a2ab1bdb0d42a2abfcd20a1b8c0cebfeba1b92c20c1d9b9d9b2de0d0ab5d1c2b020c1d9202d2031303025',
  },
  {
    name: 'Windows-1252',
    text: 'Café résumé — “quotes” and €100\r\nSecond line',
    hex: '436166e92072e973756de92097209371756f7465739420616e6420803130300d0a5365636f6e64206c696e65',
  },
  {
    name: 'Windows-1251',
    text: 'Привет, мир! Текст в **кавычках** «пример».\r\nВторая строка',
    hex: 'cff0e8e2e5f22c20ece8f02120d2e5eaf1f220e2202a2aeae0e2fbf7eae0f52a2a20abeff0e8ece5f0bb2e0d0ac2f2eef0e0ff20f1f2f0eeeae0',
  },
]

test('keeping the original encoding writes canonical bytes for the fixtures and protects unmappable characters', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-keep-enc-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  for (const { name, text, hex } of fixtures) {
    const file = path.join(dir, name + '.md')
    await fs.writeFile(file, Buffer.from(hex, 'hex'))
    const doc = await files.read(file, false, name)
    assert.equal(doc.text, text, name + ' decoded text')
    const saved = await files.save({
      ...doc,
      text,
      keepEncoding: true,
      version: doc.version,
    })
    assert.equal(saved.encoding, name)
    assert.equal(
      (await fs.readFile(file)).toString('hex'),
      hex,
      name + ' round-trip bytes',
    )
  }
  // UTF-16 keeps or drops its mark according to what the file had, while
  // UTF-8 mode still converts without adding a mark.
  for (const [name, bytesOf, mark] of [
    ['UTF-16 LE', (s) => Buffer.from(s, 'utf16le'), Buffer.from([0xff, 0xfe])],
    [
      'UTF-16 BE',
      (s) => {
        const b = Buffer.from(s, 'utf16le')
        b.swap16()
        return b
      },
      Buffer.from([0xfe, 0xff]),
    ],
  ]) {
    for (const withBom of [true, false]) {
      const file = path.join(dir, name + '-' + withBom + '.md')
      const body = '宽字符\n第二行'
      const original = Buffer.concat([
        withBom ? mark : Buffer.alloc(0),
        bytesOf(body),
      ])
      await fs.writeFile(file, original)
      const doc = await files.read(file, false, name)
      await files.save({
        ...doc,
        text: body,
        keepEncoding: true,
        version: doc.version,
      })
      assert.deepEqual(
        await fs.readFile(file),
        original,
        name + ' BOM ' + withBom,
      )
      const again = await files.read(file, false, name)
      await files.save({
        ...again,
        text: body + '\n第三行',
        keepEncoding: false,
        version: again.version,
      })
      assert.deepEqual(
        await fs.readFile(file),
        Buffer.from(body + '\n第三行', 'utf8'),
      )
    }
  }
  // Unencodable characters fail before any write touches the file.
  const file = path.join(dir, '保护.md')
  await fs.writeFile(file, gbk)
  const before = await fs.readFile(file)
  const doc = await files.read(file, false, 'GBK')
  await assert.rejects(
    files.save({
      ...doc,
      text: doc.text + '🙂 ✓',
      keepEncoding: true,
      version: doc.version,
    }),
    /无法用 GBK 表示/,
  )
  assert.deepEqual(await fs.readFile(file), before)
})

test('a GBK file saves in GBK when the preference is on and refuses unencodable edits', async (t) => {
  const { win, action, press, root, err } = await launch(
    t,
    '当前.md',
    '现在的文档',
  )
  const file = path.join(root, '旧稿.md')
  await fs.writeFile(file, gbk)
  await action('settings')
  await win
    .getByLabel('非 UTF-8 文件按原编码保存', { exact: true })
    .selectOption(JSON.stringify(true))
  await press('Escape')
  await action('open', file)
  const row = win.locator('.encodingRow[data-encoding="GBK"]')
  await row.waitFor()
  assert.match(await win.locator('.encodingHint').textContent(), /保留该编码/)
  await row.click()
  await win.locator('.cm-content').getByText('这是一个测试文件').waitFor()
  assert.equal(
    await win.locator('#encoding').getAttribute('title'),
    '文件编码，保存时保持 GBK',
  )
  await press('Control+End')
  await win.keyboard.insertText('追加一行。\n')
  await press('Control+s')
  const expected = Buffer.from(
    'd5e2cac7d2bbb8f6b2e2cad4cec4bcfea3acd3c3d3dabcecb2e9b1e0c2ebcac7b7f1d5fdc8b7a1a30ad7b7bcd3d2bbd0d0a1a30a',
    'hex',
  )
  for (let i = 0; i < 50; i++) {
    if ((await fs.readFile(file)).equals(expected)) break
    await win.waitForTimeout(100)
  }
  assert.deepEqual(await fs.readFile(file), expected)
  assert.equal(await win.locator('#encoding').textContent(), 'GBK')
  assert.ok(!(await win.locator('#title').textContent()).startsWith('●'))

  await win.keyboard.insertText('🙂')
  await press('Control+s')
  await win.waitForFunction(() =>
    document.getElementById('notice').textContent.includes('无法用 GBK 表示'),
  )
  assert.ok((await win.locator('#title').textContent()).startsWith('●'))
  assert.deepEqual(await fs.readFile(file), expected)
  assert.deepEqual(err, [])
})

// Folder search decodes non-UTF-8 files with the best guess, and the picker
// starts on it, so the guess has to tell writing from a wrong decoding.
test('the encoding guess favours the real encoding over plausible-looking wrong ones', async (t) => {
  const { encode } = require('../app/encode.cjs')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-guess-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  // Umlauts inside words read as valid GBK pairs; Cyrillic reads as
  // Windows-1252 letters; Korean and short Chinese text read as a stream of
  // Windows-1251 letters.
  const cases = [
    [
      'de.md',
      'Windows-1252',
      '# Überschrift\n\n' +
        'Für größere Änderungen müßt ihr natürlich überlegen. '.repeat(6),
    ],
    [
      'fr.md',
      'Windows-1252',
      '# Titre\n\n' +
        'Café été français père règle décisive à côté là-bas année. '.repeat(6),
    ],
    [
      'ru.md',
      'Windows-1251',
      '# Привет\n\n' +
        'Привет, мир! Текст в кавычках пример вторая строка. '.repeat(4),
    ],
    [
      'ja.md',
      'Shift_JIS',
      '# 見出し\n\n' +
        '今日はいい天気ですね。日本語のテキストを書いています。東京都渋谷区で会議があります。'.repeat(
          8,
        ),
    ],
    [
      'ko.md',
      'EUC-KR',
      '# 제목\n\n' +
        '오늘은 날씨가 좋습니다. 한국어 텍스트를 작성하고 있습니다. 서울에서 회의가 있습니다. '.repeat(
          2,
        ),
    ],
    [
      'big5.md',
      'Big5',
      '# 標題\n\n' +
        '今天我們學習中文，閱讀設計模式與 GitHub 主頁。這是一個測試檔案，用於檢查編碼是否正確。'.repeat(
          8,
        ),
    ],
    // Short Chinese text reads as one long Cyrillic word under Windows-1251.
    ['短稿.md', 'GBK', '# 磁盘旧稿\n\n磁盘上的独特词「松柏长青」在这里。\n'],
    ['一行.md', 'GBK', '你好世界\n'],
  ]
  for (const [name, encoding, text] of cases) {
    const file = path.join(dir, name)
    await fs.writeFile(file, encode(text, encoding))
    assert.equal((await files.samples(file))[0].name, encoding, name)
    const found = await files.searchText(file)
    assert.equal(found.encoding, encoding, name)
    assert.equal(found.text, text, name)
  }
  // UTF-16 without a mark is found by its words rather than skipped.
  const wide = path.join(dir, 'wide.md')
  await fs.writeFile(
    wide,
    Buffer.from(
      '# Title\n\nPlain english text without any mark. '.repeat(20),
      'utf16le',
    ),
  )
  const found = await files.searchText(wide)
  assert.equal(found.encoding, 'UTF-16 LE')
  assert.match(found.text, /^# Title/)
})
