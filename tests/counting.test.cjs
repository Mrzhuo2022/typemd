const { buildSync } = require('esbuild')
const test = require('node:test')
const assert = require('node:assert/strict')
const { Text } = require('@codemirror/state')

function loadModule(entry) {
  const out = buildSync({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
  })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(
    mod,
    mod.exports,
    require,
  )
  return mod.exports
}
const { measure, visibleLine } = loadModule('src/counting.ts')

// Independent reference tokenizer applied to the rendered text a reader sees.
function reference(plain) {
  const urls =
    plain.match(/https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/g) || []
  const stripped = plain.replace(
    /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/g,
    ' ',
  )
  const han =
    stripped.match(
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu,
    ) || []
  const wordsLatin = (
    stripped
      .replace(
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu,
        ' ',
      )
      .match(/[\p{L}\p{N}\p{M}]+(?:['’-][\p{L}\p{N}\p{M}]+)*/gu) || []
  ).length
  const codePoints = [...plain]
  return {
    words: han.length + wordsLatin + urls.length,
    chars: codePoints.filter((c) => !/\s/.test(c)).length,
    spaces: codePoints.length,
  }
}

// Each pair gives Markdown source and the text a reader actually sees. The
// acceptance criterion from the iteration plan is a 2% error ceiling on
// complex markup for both words and non-space characters.
const samples = [
  {
    name: 'front matter, headings, emphasis, links, lists, rules and tables',
    markdown: [
      '---',
      'title: 测试文档',
      'author: 张三',
      '---',
      '',
      '# 第一章 **粗体标题**',
      '',
      '今天我们**学习**中文，阅读《[设计模式](https://example.com/book?a=1&b=2 "书名")》与 [GitHub 主页][gh]。',
      '',
      '> 引用里的话，带 **加粗** 和 `code*`。',
      '',
      '- [x] 已完成 **任务甲**',
      '- [ ] 待办事项乙',
      '',
      '---',
      '',
      '| 名称 | 数量 |',
      '| :--- | ---: |',
      '| 苹果 **大** | 12 |',
      '| 香蕉 | 8 |',
      '',
      '![封面图](pic.png)',
      '',
      '<https://example.com/autolink>',
      '',
      '[gh]: https://github.com "GitHub"',
      '',
    ].join('\n'),
    plain: [
      '第一章 粗体标题',
      '',
      '今天我们学习中文，阅读《设计模式》与 GitHub 主页。',
      '',
      '引用里的话，带 加粗 和 code*。',
      '',
      '已完成 任务甲',
      '待办事项乙',
      '',
      '名称 数量',
      '苹果 大 12',
      '香蕉 8',
      '',
      '封面图',
      '',
      'https://example.com/autolink',
    ].join('\n'),
  },
  {
    name: 'raw HTML attributes, entities, comments and footnotes',
    markdown: [
      '<div class="note" style="color: red">提示 <b>重点</b> &amp; 更多</div>',
      '',
      '<!-- 这是隐藏注释 secret words -->',
      '',
      '上标 H<sub>2</sub>O 与 E=mc<sup>2</sup>，按 <kbd>Ctrl</kbd> 键。',
      '',
      '正文引用[^1]，再引一次[^long]。',
      '',
      '[^1]: 脚注内容在这里。',
      '[^long]: 另一条 footnote body 内容。',
      '',
    ].join('\n'),
    plain: [
      '提示 重点 & 更多',
      '',
      '上标 H2O 与 E=mc2，按 Ctrl 键。',
      '',
      '正文引用，再引一次。',
      '',
      '脚注内容在这里。',
      '另一条 footnote body 内容。',
    ].join('\n'),
  },
  {
    name: 'math commands, fenced code and literal inline code',
    markdown: [
      '质能方程 $E = mc^2$ 与行内 $\\alpha + \\beta = \\gamma$。',
      '',
      '$$\\frac{a+b}{2} \\le \\sqrt{x}$$',
      '',
      '行内公式 \\(\\pi r^2\\) 也计入。',
      '',
      '```js',
      'function hello(name) {',
      '  return "你好" + name // comment',
      '}',
      '```',
      '',
      '代码 `a*b_c` 保持原样。',
      '',
    ].join('\n'),
    // Math is approximated by its visible symbols and operands.
    plain: [
      '质能方程 E = mc2 与行内 α + β = γ。',
      '',
      'a+b 2 ≤ √x',
      '',
      '行内公式 π r2 也计入。',
      '',
      'function hello(name) {',
      '  return "你好" + name // comment',
      '}',
      '',
      '代码 a*b_c 保持原样。',
    ].join('\n'),
  },
  {
    name: 'English prose, code identifiers and bare URLs',
    markdown: [
      '## Getting Started',
      '',
      "Run `npm install` and read the [documentation](https://docs.example.com/start). It is **very** important — don't skip _this_ step.",
      '',
      '1. First item with `snake_case_name`',
      '2. Second item',
      '',
      '> A quoted paragraph with [a reference][ref] and https://bare.example.org/path.',
      '',
      '[ref]: https://example.com/ref "Reference"',
      '',
    ].join('\n'),
    plain: [
      'Getting Started',
      '',
      "Run npm install and read the documentation. It is very important — don't skip this step.",
      '',
      'First item with snake_case_name',
      'Second item',
      '',
      'A quoted paragraph with a reference and https://bare.example.org/path.',
    ].join('\n'),
  },
]

test('complex markup word and character counts stay within 2% of rendered text', (t) => {
  for (const { name, markdown, plain } of samples) {
    const got = measure(Text.of(markdown.split('\n')))
    const expected = reference(plain)
    const wordError = Math.abs(got.words - expected.words) / expected.words
    const charError = Math.abs(got.chars - expected.chars) / expected.chars
    t.diagnostic(
      `${name}: 字数 ${got.words} vs 渲染基准 ${expected.words}（误差 ${(wordError * 100).toFixed(2)}%），非空白字符 ${got.chars} vs ${expected.chars}（误差 ${(charError * 100).toFixed(2)}%）`,
    )
    assert.ok(
      wordError < 0.02,
      `${name} 字数误差 ${(wordError * 100).toFixed(2)}% 超过 2%（${got.words} vs ${expected.words}）`,
    )
    assert.ok(
      charError < 0.02,
      `${name} 字符误差 ${(charError * 100).toFixed(2)}% 超过 2%（${got.chars} vs ${expected.chars}）`,
    )
  }
})

test('markup syntax never leaks into words, characters or skipped lines', () => {
  const doc = Text.of([
    '---',
    'title: secretmeta',
    '---',
    '',
    '# **标题** [链接](https://hidden.example.com)',
    '',
    '[TOC]',
    '',
    '[ref]: https://another.example.com "标题"',
    '',
    '<!-- 多行注释 hiddenwords',
    'morehidden --> 正文结尾',
  ])
  const got = measure(doc)
  const plain = measure(Text.of(['标题 链接', '正文结尾']))
  assert.equal(got.words, plain.words)
  assert.equal(got.chars, plain.chars)
  assert.equal(got.spaces, plain.spaces)
})

test('selection slices measure the visible words and characters of the slice', () => {
  const doc = Text.of([
    '前 **加粗** 后',
    '',
    '`x * y` 与 [标签](https://example.com) 末',
  ])
  const sel = doc.slice(doc.line(3).from, doc.line(3).to - 2)
  const got = measure(sel)
  const expected = reference('x * y 与 标签')
  assert.equal(got.words, expected.words)
  assert.equal(got.chars, expected.chars)
})

test('literal PUA glyphs and character entities survive placeholder restore in counts', () => {
  const doc = Text.of(['前缀 \uE0A0 后缀', '', '&#xe000;', '', '\\* \uE000'])
  const got = measure(doc)
  // Non-whitespace characters: 前,缀,图标,后,缀 (5) + entity PUA (1) + '*'+PUA (2).
  assert.equal(got.chars, 8)
  assert.equal(got.words, 4) // 前 缀 后 缀
  assert.equal(visibleLine('&#42;'), '*')
})

test('comment markers inside inline code start no comment', () => {
  const doc = Text.of([
    '用 `<!--` 开始，用 `-->` 结束',
    '这一行仍然计数',
    '结束符 --> 单独出现也是文字',
  ])
  const got = measure(doc)
  const expected = reference(
    '用 <!-- 开始，用 --> 结束\n这一行仍然计数\n结束符 --> 单独出现也是文字',
  )
  assert.equal(got.words, expected.words)
  assert.equal(got.chars, expected.chars)
  // A real comment still hides the lines it spans.
  const hidden = measure(
    Text.of(['<!-- 注释开始', '被隐藏的一行', '注释结束 --> 可见正文']),
  )
  const visible = measure(Text.of(['可见正文']))
  assert.equal(hidden.words, visible.words)
  assert.equal(hidden.chars, visible.chars)
})
