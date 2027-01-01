import type { Text } from '@codemirror/state'
export type Counts = {
  words: number
  chars: number
  spaces: number
  paras: number
  lines: number
}
export const emptyCounts = (): Counts => ({
  words: 0,
  chars: 0,
  spaces: 0,
  paras: 0,
  lines: 0,
})
type LineCounts = Pick<Counts, 'words' | 'chars' | 'spaces'>
const cache = new Map<string, LineCounts>()
const url = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/g
const tokens =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}\p{M}]+(?:['’-][\p{L}\p{N}\p{M}]+)*/gu
// Keep CJK symbols separate when they immediately follow Latin text.
const CJK =
  /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/gu
const greek: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Pi: 'Π',
  Sigma: 'Σ',
  Phi: 'Φ',
  Omega: 'Ω',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  times: '×',
  sqrt: '√',
  sum: '∑',
  int: '∫',
}
const named: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  mdash: '—',
  ndash: '–',
  hellip: '…',
}
const mathText = (tex: string) =>
  tex
    .replace(/\\([a-zA-Z]+)/g, (_, name) => ' ' + (greek[name] || '') + ' ')
    .replace(/[{}$]/g, ' ')
    .replace(/[\^_]/g, '')
    .replace(/\\([%&#$_{}])/g, '$1')
const segments =
  /(`+)([^\n]*?)\1|\$\$([^$\n]+)\$\$|\$([^$\n]+)\$|\\\(([^\n]*?)\\\)/g
// Strip line-start container and list markers, including nested quotes.
function linePrefix(line: string) {
  let s = line
  for (;;) {
    const next = s
      .replace(/^ {0,3}>[ \t]?/, '')
      .replace(/^ {0,3}#{1,6}[ \t]+/, '')
      .replace(/^ {0,3}[-+*][ \t]+\[[xX ]*\][ \t]*/, '')
      .replace(
        /^ {0,3}(?:[-+*][ \t]+|\d{1,9}[.)][ \t]+|\[\^[^[\]]+\]:[ \t]*)/,
        '',
      )
    if (next === s) break
    s = next
  }
  return s
}
function textMarkup(part: string) {
  // Protect backslash-escaped punctuation so it is not stripped as markup.
  const escaped: string[] = []
  const source = part.replace(
    /\\([!-/:-@[-`{-~])|[\uE000-\uE3FF]/g,
    (m, ch) => {
      // Literal PUA glyphs in the placeholder range are parked in `escaped`
      // too, so restoring placeholders never eats an original icon.
      escaped.push(ch ?? m)
      return String.fromCharCode(0xe000 + escaped.length - 1)
    },
  )
  return (
    source
      .replace(/<!--[\s\S]*?-->/g, ' ')
      // Images and links keep their visible label, never the target URL.
      .replace(/!?\[([^[\]\n]*)\]\((?:[^()\n[\]]|\([^()\n[\]]*\))*\)/g, '$1')
      .replace(/!?\[([^[\]\n]*)\]\[[^[\]\n]*\]/g, '$1')
      .replace(/\[\^[^[\]]+\]/g, '')
      .replace(/<(https?:\/\/[^<>\s]+)>/gi, ' $1 ')
      .replace(/<([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+)>/g, ' $1 ')
      .replace(
        /<\/?(?:div|p|br|hr|h[1-6]|ul|ol|li|blockquote|pre|section|article|table|thead|tbody|tr|td|th|details|summary|figure|figcaption)\b[^<>]*>/gi,
        ' ',
      )
      .replace(/<\/?[A-Za-z][A-Za-z0-9-]*(?:\s+[^<>]*)?\/?>/g, '')
      .replace(/\*\*|__|~~|==/g, '')
      .replace(/\*/g, '')
      .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '')
      // Restore placeholders before decoding entities so literal entities
      // such as &#42; or &#xe000; are never stripped as markup or placeholders.
      .replace(
        /[\uE000-\uE3FF]/g,
        (c) => escaped[c.charCodeAt(0) - 0xe000] ?? c,
      )
      .replace(/&#(x[\da-f]+|\d+);|&([a-z]+);/gi, (m, num, name) => {
        if (num) {
          const code =
            num[0].toLowerCase() === 'x'
              ? parseInt(num.slice(1), 16)
              : Number(num)
          try {
            return String.fromCodePoint(code)
          } catch {
            return ' '
          }
        }
        return named[name.toLowerCase()] ?? ' '
      })
  )
}
// Approximate the text a reader sees: markup, URLs behind labels, HTML tags
// and LaTeX command names do not count as document words.
export function visibleLine(line: string): string {
  // Unescaped pipes separate table cells; an escaped pipe is literal text.
  const source = line.replace(/(?<!\\)\|/g, ' ')
  let plain = ''
  let last = 0
  for (const m of source.matchAll(segments)) {
    plain += textMarkup(source.slice(last, m.index))
    if (m[1]) {
      // Inline code shows its contents literally.
      plain += m[2].replace(/^ (.*) $/, '$1')
    } else plain += mathText(m[3] ?? m[4] ?? m[5] ?? '')
    last = m.index + m[0].length
  }
  plain += textMarkup(source.slice(last))
  return plain.trim()
}
function countText(plain: string, code = false): LineCounts {
  const codePoints = plain.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, 'x')
  const spaces = codePoints.length
  const chars = spaces - (codePoints.match(/\s/g)?.length || 0)
  // URLs render as one link token rather than separate scheme/host words.
  const forWords = code ? plain : plain.replace(url, ' zzurltoken ')
  const words = (forWords.replace(CJK, ' $1').match(tokens) || []).length
  return { words, chars, spaces }
}
function lineCounts(s: string, code: boolean) {
  const key = s.length <= 200 ? (code ? 'c' : 'm') + s : ''
  if (key) {
    const hit = cache.get(key)
    if (hit) return hit
  }
  const result = countText(code ? s : visibleLine(s), code)
  if (key) {
    if (cache.size >= 4096) cache.clear()
    cache.set(key, result)
  }
  return result
}
function blankMarkup(s: string) {
  return (
    /^(?: {0,3}\*[ \t]*){3,}$/.test(s) ||
    /^(?: {0,3}-[ \t]*){3,}$/.test(s) ||
    /^(?: {0,3}_[ \t]*){3,}$/.test(s)
  )
}
// Remove HTML comments from a line, carrying the state across lines. A
// marker inside a code span, as in `<!--`, is literal text and starts nothing.
function stripComment(line: string, comment: boolean) {
  let text = ''
  for (let rest = line; ;) {
    if (!rest) return { text, comment }
    if (comment) {
      const end = rest.indexOf('-->')
      if (end < 0) return { text, comment: true }
      comment = false
      rest = rest.slice(end + 3)
      continue
    }
    const start = rest.indexOf('<!--')
    if (start < 0) return { text: text + rest, comment }
    // The first span that reaches past the marker either holds it or
    // opens after it; only the former makes the marker literal.
    let holderEnd = -1
    for (const m of rest.matchAll(/(`+)[^\n]*?\1/g)) {
      if (m.index + m[0].length <= start) continue
      if (m.index < start) holderEnd = m.index + m[0].length
      break
    }
    if (holderEnd >= 0) {
      text += rest.slice(0, holderEnd)
      rest = rest.slice(holderEnd)
      continue
    }
    text += rest.slice(0, start) + ' '
    rest = rest.slice(start + 4)
    comment = true
  }
}
export function measure(doc: Text) {
  const counts = emptyCounts()
  let empty = true,
    fence = '',
    meta = false,
    comment = false
  counts.lines = doc.lines
  for (const raw of doc.iterLines()) {
    if (!raw.trim()) {
      empty = true
      continue
    }
    if (
      !meta &&
      !fence &&
      raw === '---' &&
      empty &&
      counts.paras === 0 &&
      doc.lines > 1 &&
      /^[\w-]+:/.test(doc.line(2).text)
    ) {
      meta = true
      continue
    }
    if (meta) {
      if (/^(?:---|\.\.\.)\s*$/.test(raw)) meta = false
      continue
    }
    if (empty) counts.paras++
    empty = false
    const delimiter = /^ {0,3}(`{3,}|~{3,})/.exec(raw)
    if (delimiter && !comment) {
      if (!fence) {
        fence = delimiter[1]
        continue
      }
      if (
        delimiter[1].startsWith(fence) &&
        !raw.slice(delimiter[0].length).trim()
      ) {
        fence = ''
        continue
      }
    }
    if (fence) {
      const line = lineCounts(raw, true)
      counts.words += line.words
      counts.spaces += line.spaces
      counts.chars += line.chars
      continue
    }
    // Strip HTML comments spanning several lines before other rules.
    const stripped = stripComment(raw, comment)
    comment = stripped.comment
    const prefixed = linePrefix(stripped.text)
    if (
      !stripped.text.trim() ||
      blankMarkup(prefixed) ||
      /^\[toc\]$/i.test(prefixed.trim()) ||
      /^ {0,3}\[[^[\]^]+\]:\s*.+$/.test(prefixed)
    )
      continue
    // Table delimiter rows carry alignment syntax only.
    if (
      prefixed.includes('|') &&
      /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(prefixed) &&
      /-/.test(prefixed)
    )
      continue
    const line = lineCounts(prefixed, false)
    counts.words += line.words
    counts.spaces += line.spaces
    counts.chars += line.chars
  }
  return counts
}
