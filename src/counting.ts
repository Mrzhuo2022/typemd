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
const tokens =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}\p{M}]+(?:['’-][\p{L}\p{N}\p{M}]+)*/gu
// Keep CJK symbols separate when they immediately follow Latin text.
const CJK =
  /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/gu
const visible = (s: string) =>
  s
    .replace(/^ {0,3}(?:\d+[.)] |[-+*] \[[xX ]\]\s?|\\?\[\^[^[\]]+\]:\s*)/, '')
    .replace(/!?\[([^[\]\n]*)\]\((?:[^()\n\[]|\([^()\[]*\))*\)/g, '$1')
    .replace(/!?\[([^[\]\n]*)\]\[[^[\]\n]*\]/g, '$1')
    .replace(/\[\^[^[\]]+\]/g, '')
    .replace(/<\/?(?:u|kbd|br|mark|sup|sub|img)\b[^<>]*>/gi, ' ')
function lineCounts(s: string, code: boolean) {
  const key = s.length <= 200 ? (code ? 'c' : 'm') + s : ''
  if (key) {
    const hit = cache.get(key)
    if (hit) return hit
  }
  const plain = code ? s : visible(s)
  const words = (plain.replace(CJK, ' $1').match(tokens) || []).length
  const spaces =
    s.length - (s.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length || 0)
  const chars = spaces - (s.match(/\s/g)?.length || 0)
  const result = { words, chars, spaces }
  if (key) {
    if (cache.size >= 4096) cache.clear()
    cache.set(key, result)
  }
  return result
}
export function measure(doc: Text) {
  const counts = emptyCounts()
  let empty = true,
    fence = '',
    meta = false
  counts.lines = doc.lines
  for (const s of doc.iterLines()) {
    if (!s.trim()) {
      empty = true
      continue
    }
    if (
      s === '---' &&
      empty &&
      !counts.spaces &&
      doc.lines > 1 &&
      /^[\w-]+:/.test(doc.line(2).text)
    )
      meta = true
    const line = lineCounts(s, !!fence)
    counts.spaces += line.spaces
    counts.chars += line.chars
    if (meta) {
      if (counts.spaces > 3 && /^(---|\.\.\.)\s*$/.test(s)) meta = false
      continue
    }
    if (empty) counts.paras++
    empty = false
    const delimiter = /^ {0,3}(\x60{3,}|~{3,})/.exec(s)
    if (delimiter) {
      if (!fence) {
        fence = delimiter[1]
        continue
      }
      if (
        delimiter[1].startsWith(fence) &&
        !s.slice(delimiter[0].length).trim()
      ) {
        fence = ''
        continue
      }
    }
    if (!fence && /^(?:\[toc\]| {0,3}\[[^[\]^]+\]:\s*.+)$/i.test(s)) continue
    counts.words += line.words
  }
  return counts
}
