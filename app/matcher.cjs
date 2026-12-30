// This module runs in a worker for both document and folder searches.
function pattern(
  query,
  { regex = false, caseSensitive = false, whole = false } = {},
) {
  let source = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (whole)
    source = '(?<![\\p{L}\\p{N}_])(?:' + source + ')(?![\\p{L}\\p{N}_])'
  try {
    return new RegExp(source, caseSensitive ? 'gmu' : 'gimu')
  } catch {
    throw Error('正则表达式无效，请检查括号和转义符')
  }
}
function expand(template, m, budget) {
  const take = (value) => {
    budget -= value.length
    if (budget < 0) throw Error('替换内容过大，未更改原文')
    return value
  }
  return template.replace(
    /\$(\$|&|\d{1,2}|<[^>]+>)|\\([nrt\\])/g,
    (token, key, escaped) => {
      if (escaped) return { n: '\n', t: '\t', r: '\r', '\\': '\\' }[escaped]
      if (key === '$') return '$'
      if (key === '&') return take(m[0])
      if (key.startsWith('<'))
        return m.groups ? take(m.groups[key.slice(1, -1)] ?? '') : token
      const index = Number(key)
      if (index < m.length) return take(m[index] ?? '')
      if (key.length === 2 && Number(key[0]) < m.length)
        return take(m[key[0]] ?? '') + key[1]
      return token
    },
  )
}
function execute({
  source,
  query,
  options,
  operation,
  selection,
  replacement,
}) {
  const re = pattern(query, options)
  const ranges = [],
    out = []
  let end = 0,
    first = -1,
    added = 0,
    count = 0
  for (const match of source.matchAll(re)) {
    const a = match.index,
      b = a + match[0].length
    if (ranges.length >= 2000000 || count >= 1000000)
      throw Error('匹配超过 100 万处，请缩小搜索范围')
    if (operation === 'find') {
      ranges.push(a, b)
      continue
    }
    if (operation === 'one' && (a !== selection.from || b !== selection.to))
      continue
    const insert = options.regex
      ? expand(replacement, match, 64000000 - added)
      : replacement
    if (first === -1) first = a
    added += insert.length
    if (added > 64000000) throw Error('替换内容过大，未更改原文')
    out.push(source.slice(end, a), insert)
    end = b
    count++
    if (operation === 'one') return { from: a, to: b, insert, count }
  }
  if (operation === 'find') return { ranges: Uint32Array.from(ranges) }
  if (!count) return { count: 0 }
  out.push(source.slice(end))
  return { from: 0, to: source.length, insert: out.join(''), count, first }
}
module.exports = { pattern, execute }
