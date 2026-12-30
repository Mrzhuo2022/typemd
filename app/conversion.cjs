const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { spawn } = require('node:child_process')
const { atomic } = require('./files.cjs')

// Only formats are selectable. Documents and filenames never become shell commands.
const formats = {
  docx: ['Word', 'docx', 'docx'],
  odt: ['OpenDocument', 'odt', 'odt'],
  epub: ['EPUB 3', 'epub3', 'epub'],
  pptx: ['PowerPoint', 'pptx', 'pptx'],
  rtf: ['RTF', 'rtf', 'rtf'],
  tex: ['LaTeX', 'latex', 'latex'],
  rst: ['reStructuredText', 'rst', 'rst'],
  org: ['Org mode', 'org', 'org'],
  textile: ['Textile', 'textile', 'textile'],
  ipynb: ['Jupyter Notebook', 'ipynb', 'ipynb'],
  wiki: ['MediaWiki', 'mediawiki', 'mediawiki'],
  opml: ['OPML', 'opml', 'opml'],
  html: ['HTML5', 'html5', 'html'],
  adoc: ['AsciiDoc', 'asciidoc'],
  typ: ['Typst', 'typst', 'typst'],
  txt: ['纯文本', 'plain'],
  json: ['Pandoc AST', 'json', 'json'],
}
const native = process.platform === 'win32' ? 'pandoc.exe' : 'pandoc'
// A saved command contributes the arguments its author typed; the document
// itself only ever travels over standard input. Quotes group words as in a
// shell, and nothing is run through one. The output stays ours to manage.
function args(text) {
  if (
    typeof text !== 'string' ||
    text.length > 2000 ||
    /[\x00-\x1f]/.test(text)
  )
    throw Error('附加参数过长或含有控制字符')
  const out = []
  let word = '',
    quote = ''
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = ''
      else word += ch
    } else if (ch === '"' || ch === "'") quote = ch
    else if (/\s/.test(ch)) {
      if (word) out.push(word)
      word = ''
    } else word += ch
  }
  if (quote) throw Error('附加参数中的引号没有成对')
  if (word) out.push(word)
  for (const value of out)
    if (/^(?:-o$|--output(?:=|$))/.test(value))
      throw Error('输出文件由 TypeMD 管理，请去掉 --output 或 -o')
  return out
}
function run(exe, args, data = '', cwd = os.tmpdir(), timeout = 90000) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, {
      shell: false,
      windowsHide: true,
      cwd,
      timeout,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const chunks = []
    let count = 0,
      stderr = ''
    child.on('error', reject)
    child.stderr.on('data', (d) => {
      if (stderr.length < 2048) stderr += String(d)
    })
    child.stdout.on('data', (d) => {
      count += d.length
      if (count > 128 * 1024 * 1024) {
        child.kill()
        reject(Error('转换结果超过 128 MB'))
        return
      }
      chunks.push(d)
    })
    child.stdin.on('error', (e) => {
      if (e.code !== 'EPIPE') reject(e)
    })
    child.once('close', (code) => {
      if (code === 0)
        resolve({ data: Buffer.concat(chunks), warning: stderr.trim() })
      else reject(Error(stderr.trim() || 'Pandoc 转换失败或超时'))
    })
    child.stdin.end(data)
  })
}
async function inspect(exe) {
  if (!path.isAbsolute(exe) || path.basename(exe).toLowerCase() !== native)
    throw Error('请选择 ' + native)
  const output = await run(exe, ['--version'])
  const version = output.data.toString().split(/\r?\n/)[0]
  if (!/^pandoc (?:[3-9]|\d{2,})\./.test(version))
    throw Error('请使用 Pandoc 3 或更高版本')
  return { exe, version }
}
async function find(root) {
  const custom = await fs
    .readFile(path.join(root, 'pandoc-path.txt'), 'utf8')
    .catch(() => '')
  const candidates = [
    custom,
    process.env.TYPEMD_PANDOC,
    ...(process.env.PATH || '')
      .split(path.delimiter)
      .filter((p) => path.isAbsolute(p))
      .map((p) => path.join(p, native)),
    ...(process.platform === 'win32'
      ? [process.env.LOCALAPPDATA, process.env.ProgramFiles]
          .filter(Boolean)
          .map((p) => path.join(p, 'Pandoc', native))
      : [
          '/opt/homebrew/bin/pandoc',
          '/usr/local/bin/pandoc',
          '/usr/bin/pandoc',
        ]),
  ]
  for (const exe of candidates)
    if (exe) {
      try {
        await fs.access(exe)
        return await inspect(exe)
      } catch {}
    }
  return null
}
async function choose(root, exe) {
  const info = await inspect(exe)
  await atomic(path.join(root, 'pandoc-path.txt'), exe)
  return info
}
// With a saved command the conversion runs in the document's folder and
// outside the sandbox, so templates, filters and images beside it resolve.
// Without one nothing changes from the plain format list.
async function produce(exe, ext, text, title, extra = [], dir) {
  if (!Object.hasOwn(formats, ext)) throw Error('不支持的导出格式')
  const base = [
    '--from=markdown+emoji+task_lists+tex_math_dollars',
    '--to=' + formats[ext][1],
    '--standalone',
    '--wrap=none',
    '--output=-',
    ...(ext === 'epub' ? ['--metadata=title:' + title] : []),
  ]
  const output = extra.length
    ? await run(exe, [...base, ...extra], text, dir, 180000)
    : await run(exe, ['--sandbox', ...base], text)
  if (!output.data.length) throw Error('转换结果为空，已保留原文件。')
  return output
}
async function consume(exe, file, extra = []) {
  if ((await fs.stat(file)).size > 64 * 1024 * 1024)
    throw Error('文件超过 64 MB')
  const base = [
    '--to=gfm+tex_math_dollars-raw_html',
    '--wrap=none',
    '--output=-',
  ]
  let from = formats[path.extname(file).slice(1).toLowerCase()]?.[2]
  // A command may name its own reader; otherwise the extension decides.
  if (extra.some((a) => /^(-f|--from)(=|$)/.test(a))) from = undefined
  if (!extra.length && !from) throw Error('不支持的导入格式')
  const output = extra.length
    ? await run(
        exe,
        [...(from ? ['--from=' + from] : []), ...base, ...extra, file],
        '',
        path.dirname(file),
        180000,
      )
    : await run(exe, ['--sandbox', '--from=' + from, ...base, file])
  return {
    text: output.data.toString('utf8'),
    name: path.parse(file).name + '.md',
    dir: path.dirname(file),
    warning: output.warning,
  }
}
module.exports = { find, choose, produce, consume, formats, args }
