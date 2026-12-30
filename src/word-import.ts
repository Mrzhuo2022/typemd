import JSZip from 'jszip'
import mammoth from 'mammoth/mammoth.browser.min.js'
import { toMarkdown } from './paste'

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const math = 'http://schemas.openxmlformats.org/officeDocument/2006/math'
const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml')
function latex(el?: Element, depth = 0): string {
  if (!el || depth > 80) return ''
  const name = el.localName
  const child = (key: string) =>
    latex(
      Array.from(el.children).find((c) => c.localName === key),
      depth + 1,
    )
  const base = () => child('e')
  if (name === 't') return (el.textContent || '').replace(/[%$&#_{}]/g, '\\$&')
  if (name.endsWith('Pr')) return ''
  if (name === 'f') return '\\frac{' + child('num') + '}{' + child('den') + '}'
  if (name === 'rad') {
    const degree = child('deg')
    return '\\sqrt' + (degree ? '[' + degree + ']' : '') + '{' + base() + '}'
  }
  if (['sSub', 'sSup', 'sSubSup', 'nary'].includes(name)) {
    const operator = el
      .getElementsByTagNameNS(math, 'chr')[0]
      ?.getAttributeNS(math, 'val')
    const op =
      operator === '∑' ? '\\sum' : operator === '∏' ? '\\prod' : '\\int'
    const sub = child('sub'),
      sup = child('sup')
    return (
      (name === 'nary' ? op : base()) +
      (sub ? '_{' + sub + '}' : '') +
      (sup ? '^{' + sup + '}' : '') +
      (name === 'nary' ? base() : '')
    )
  }
  if (name === 'm')
    return (
      '\\begin{matrix}' +
      Array.from(el.children)
        .filter((e) => e.localName === 'mr')
        .map((r) =>
          Array.from(r.children)
            .map((c) => latex(c, depth + 1))
            .join('&'),
        )
        .join('\\\\') +
      '\\end{matrix}'
    )
  if (name === 'd')
    return (
      (el
        .getElementsByTagNameNS(math, 'begChr')[0]
        ?.getAttributeNS(math, 'val') ?? '(') +
      base() +
      (el
        .getElementsByTagNameNS(math, 'endChr')[0]
        ?.getAttributeNS(math, 'val') ?? ')')
    )
  return Array.from(el.children)
    .map((n) => latex(n, depth + 1))
    .join('')
}

export async function wordImport(data: string) {
  const zip = await JSZip.loadAsync(data, { base64: true })
  const parts = Object.values(zip.files)
  const bytes = parts.reduce(
    (n, item) => n + ((item as any)._data?.uncompressedSize || 0),
    0,
  )
  if (bytes > 128 * 1024 * 1024 || parts.length > 6000)
    throw Error('Word 文档解压后过大，请分段导入')
  const file = zip.file('word/document.xml')
  if (!file) throw Error('文档缺少正文')
  const original = await file.async('string')
  const doc = xml(original)
  const unique = 'TypeMD' + crypto.randomUUID().replaceAll('-', '')
  const formulas: string[] = []
  const replacements = new Map<string, string>()
  function token(value: string) {
    const key = unique + 'F' + formulas.length + 'X'
    formulas.push(value)
    return key
  }
  function run(value: string) {
    const r = doc.createElementNS(word, 'w:r'),
      t = doc.createElementNS(word, 'w:t')
    t.textContent = value
    r.append(t)
    return r
  }
  const languages = new Map<string, string>()
  const stylesFile = zip.file('word/styles.xml')
  if (stylesFile) {
    const styles = xml(await stylesFile.async('string'))
    for (const style of styles.getElementsByTagNameNS(word, 'style')) {
      const id = style.getAttributeNS(word, 'styleId') || ''
      const value =
        style
          .getElementsByTagNameNS(word, 'name')[0]
          ?.getAttributeNS(word, 'val') || ''
      const match = /^TypeMD Code\s*([\w+#.-]{0,35})$/.exec(value)
      if (match && /^TypeMDCode\d+$/.test(id)) languages.set(id, match[1])
    }
  }
  function fenced(src: string, lang: string) {
    let count = 3
    for (const m of src.matchAll(/`+/g))
      count = Math.max(count, m[0].length + 1)
    const fence = '`'.repeat(count)
    return token('\n\n' + fence + lang + '\n' + src + '\n' + fence + '\n\n')
  }
  for (const p of Array.from(doc.getElementsByTagNameNS(word, 'p'))) {
    const id =
      p
        .getElementsByTagNameNS(word, 'pStyle')[0]
        ?.getAttributeNS(word, 'val') || ''
    if (!languages.has(id)) continue
    let raw = ''
    for (const n of p.getElementsByTagNameNS(word, '*')) {
      if (n.localName === 't') raw += n.textContent
      else if (n.localName === 'br' || n.localName === 'cr') raw += '\n'
      else if (n.localName === 'tab') raw += '\t'
    }
    p.replaceChildren(run(fenced(raw, languages.get(id)!)))
  }
  const alignments = Array.from(
    doc.getElementsByTagNameNS(word, 'tbl'),
    (table) =>
      Array.from(
        table
          .getElementsByTagNameNS(word, 'tr')[0]
          ?.getElementsByTagNameNS(word, 'tc') || [],
        (cell) =>
          cell
            .getElementsByTagNameNS(word, 'jc')[0]
            ?.getAttributeNS(word, 'val') || '',
      ),
  )
  // Mammoth ignores Office Math. Convert actual equations rather than a cached
  // text copy so a formula edited in Word survives a second import.
  for (const eq of Array.from(doc.getElementsByTagNameNS(math, 'oMath'))) {
    const target =
      eq.parentElement?.localName === 'oMathPara' ? eq.parentElement : eq
    if (!target.isConnected) continue
    const display =
      target !== eq ||
      !Array.from(target.parentElement!.children).some(
        (n) => n !== eq && n.localName !== 'pPr',
      )
    const tex = latex(target)
    target.replaceWith(
      run(token(display ? '\n\n$$\n' + tex + '\n$$\n\n' : '$' + tex + '$')),
    )
  }
  for (const br of Array.from(doc.getElementsByTagNameNS(word, 'br'))) {
    if (br.getAttributeNS(word, 'type') !== 'page') continue
    const label = doc.createElementNS(word, 'w:t')
    label.textContent = token('\n\n<!-- pagebreak -->\n\n')
    br.replaceWith(label)
  }
  const numbering = zip.file('word/numbering.xml')
  if (numbering) {
    const nums = xml(await numbering.async('string'))
    const starts = new Map<string, string>()
    for (const num of nums.getElementsByTagNameNS(word, 'num')) {
      for (const row of num.getElementsByTagNameNS(word, 'lvlOverride')) {
        const v = row
          .getElementsByTagNameNS(word, 'startOverride')[0]
          ?.getAttributeNS(word, 'val')
        if (v && /^\d+$/.test(v) && v !== '1')
          starts.set(
            num.getAttributeNS(word, 'numId') +
              '.' +
              row.getAttributeNS(word, 'ilvl'),
            v,
          )
      }
    }
    for (const num of doc.getElementsByTagNameNS(word, 'numPr')) {
      const prop = (k: string) =>
        num.getElementsByTagNameNS(word, k)[0]?.getAttributeNS(word, 'val')
      const key = prop('numId') + '.' + (prop('ilvl') || 0)
      if (!starts.has(key)) continue
      const marker = unique + 'L' + replacements.size + 'X'
      replacements.set(marker, starts.get(key)!)
      num.parentElement?.after(run(marker))
      starts.delete(key)
    }
  }
  // Restore editable Mermaid source only for diagrams tagged by this exporter.
  for (const drawing of Array.from(
    doc.getElementsByTagNameNS(word, 'drawing'),
  )) {
    const label = drawing.getElementsByTagNameNS('*', 'docPr')[0]
    const src = label?.getAttribute('descr')
    if (label?.getAttribute('title') !== 'Mermaid' || !src) continue
    drawing.parentElement?.replaceWith(run(fenced(src.trimEnd(), 'mermaid')))
  }
  const modified = formulas.length || replacements.size
  if (modified)
    zip.file('word/document.xml', new XMLSerializer().serializeToString(doc))
  const buffer = modified
    ? await zip.generateAsync({ type: 'arraybuffer' })
    : Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer
  let { value: html } = await mammoth.convertToHtml(
    { arrayBuffer: buffer },
    {
      styleMap: [
        'u => u',
        'strike => del',
        "r[style-name='TypeMD Inline'] => code",
      ],
    },
  )
  for (const [token, start] of replacements) {
    const at = html.indexOf(token)
    if (at < 0) continue
    const begin = html.lastIndexOf('<ol>', at)
    if (begin !== -1)
      html =
        html.slice(0, begin) +
        '<ol start="' +
        start +
        '">' +
        html.slice(begin + 4)
    html = html.replace(token, '')
  }
  return toMarkdown(html, true, alignments)
    .replace(
      new RegExp('(\\n*)' + unique + 'F(\\d+)X(\\n*)', 'g'),
      (_, left, i, right) => {
        const value = formulas[Number(i)]
        return value.startsWith('\n\n') ? value : left + value + right
      },
    )
    .trim()
}
