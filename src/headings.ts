import type { Text } from '@codemirror/state'

// Heading anchors follow the rules Typora adopted in 1.9, which match GitHub:
// lower case, whitespace becomes hyphens, en and em dashes double and triple,
// and every other punctuation mark or ASCII symbol disappears. Letters, digits,
// emoji and the marks of scripts are kept, so Chinese headings stay readable.
export function anchor(text: string) {
  return (
    text
      .trim()
      .toLowerCase()
      .replace(/–/g, '--')
      .replace(/—/g, '---')
      .replace(
        /[\u0021-\u002c\u002f\u003a-\u0040\u005b-\u005e\u0060\u007b-\u007e]/g,
        '',
      )
      .replace(/(?![-_])\p{P}/gu, '')
      .replace(/\s+/g, '-') || 'section'
  )
}
export function slugger() {
  const used = new Set<string>()
  const offsets = new Map<string, number>()
  return (text: string) => {
    const base = anchor(text)
    let id = base,
      n = offsets.get(base) ?? 1
    while (used.has(id)) id = base + '-' + n++
    used.add(id)
    offsets.set(base, n)
    return id
  }
}
function title(raw: string) {
  return raw
    .trim()
    .replace(/!?\[([^[\]]+)\]\([^)\[]+\)/g, '$1')
    .replace(/(\*\*|__|~~|`|\*|_)(.+?)\1/g, '$2')
}
export function* documentHeadings(doc: Text) {
  let pos = 0,
    previous = '',
    fence = '',
    meta = false
  for (const line of doc.iterLines()) {
    const start = pos
    pos += line.length + 1
    if (
      !start &&
      line === '---' &&
      doc.lines > 1 &&
      /^[\w-]+:/.test(doc.line(2).text)
    )
      meta = true
    if (meta) {
      if (start && /^(---|\.\.\.)\s*$/.test(line)) meta = false
      continue
    }
    const m = /^ {0,3}(```+|~~~+)/.exec(line)
    if (m) {
      const tail = line.slice(m[0].length)
      if (fence) {
        if (m[1].startsWith(fence) && !tail.trim()) fence = ''
        continue
      }
      if (m[1][0] !== '`' || !tail.includes('`')) {
        previous = ''
        fence = m[1]
        continue
      }
    }
    if (fence) continue
    const h = /^ {0,3}(#{1,6})\s+(.+?)\s*$/.exec(line)
    if (h)
      yield {
        title: title(h[2].replace(/\s+#+$/, '')),
        depth: h[1].length,
        pos: start,
      }
    else if (
      previous.trim() &&
      /^ {0,3}(=+|-+)\s*$/.test(line) &&
      !/^\s*(?:[#>]|[-+*]\s|\d+\.\s|\x60{3}|~{3})/.test(previous)
    ) {
      yield {
        title: title(previous),
        depth: line.trim().startsWith('=') ? 1 : 2,
        pos: start - previous.length - 1,
      }
    }
    previous = line
  }
}
