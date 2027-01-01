// Bookmarks for a tagged PDF that Chromium printed without an outline, which
// it does whenever it could not embed the text. The page of each heading comes
// from the structure tree the tagged PDF already carries; the caller supplies
// the heading text in document order. Page content is never read.

const ref = /(\d+)\s+\d+\s+R/g

// Object offsets from the cross-reference table, newest revision first. A
// file that indexes its objects any other way, such as an object stream, is
// left alone.
function index(raw, start) {
  const objects = new Map()
  const seen = new Set()
  let at = start
  while (at > 0 && !seen.has(at) && raw.startsWith('xref', at)) {
    seen.add(at)
    const end = raw.indexOf('trailer', at)
    if (end < 0) break
    let first = 0,
      count = 0,
      next = 0
    for (const line of raw.slice(at + 4, end).split('\n')) {
      const head = /^(\d+) (\d+)\s*$/.exec(line)
      if (head) {
        first = Number(head[1])
        count = Number(head[2])
        next = 0
        continue
      }
      const entry = /^(\d{10}) (\d{5}) ([nf])/.exec(line)
      if (!entry || next >= count) continue
      if (entry[3] === 'n' && !objects.has(first + next))
        objects.set(first + next, Number(entry[1]))
      next++
    }
    const prev = /\/Prev\s+(\d+)/.exec(
      raw.slice(end, raw.indexOf('startxref', end)),
    )
    at = prev ? Number(prev[1]) : 0
  }
  return objects
}

function object(raw, objects, n) {
  const at = objects.get(n)
  if (at === undefined || !/^\d+ \d+ obj\b/.test(raw.slice(at, at + 24)))
    return ''
  const end = raw.indexOf('endobj', at)
  return end < 0 ? '' : raw.slice(at, end)
}

// A dictionary's own entries, without the dictionaries nested inside it.
function entries(text) {
  const open = text.indexOf('<<')
  if (open < 0) return ''
  const stream = /stream\r?\n/.exec(text.slice(open))
  const close = text.lastIndexOf(
    '>>',
    stream ? open + stream.index : text.length,
  )
  if (close < open) return ''
  return text.slice(open + 2, close).replace(/<<[\s\S]*?>>/g, ' ')
}

function pages(raw, objects, n, list = [], seen = new Set()) {
  if (seen.has(n)) return list
  seen.add(n)
  const text = entries(object(raw, objects, n))
  if (/\/Type\s*\/Page\b/.test(text)) list.push(n)
  else {
    const kids = /\/Kids\s*\[([^\]]*)\]/.exec(text)
    if (kids)
      for (const m of kids[1].matchAll(ref))
        pages(raw, objects, Number(m[1]), list, seen)
  }
  return list
}

// Structure elements in document order. /Pg is read from the whole object,
// so a marked-content reference inside /K counts as the element's page.
function walk(raw, objects, n, list = [], seen = new Set()) {
  if (seen.has(n)) return list
  seen.add(n)
  const body = object(raw, objects, n)
  const text = entries(body)
  if (!/\/Type\s*\/Struct(?:Elem|TreeRoot)\b/.test(text)) return list
  const pg = /\/Pg\s+(\d+)\s+\d+\s+R/.exec(body)
  const type = /\/S\s*\/H([1-6])?\b/.exec(text)
  list.push({
    n,
    level: type ? (type[1] ? Number(type[1]) : 1) : 0,
    pg: pg ? Number(pg[1]) : 0,
  })
  const kids = /\/K\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(text)
  if (kids)
    for (const m of kids[1].matchAll(ref))
      walk(raw, objects, Number(m[1]), list, seen)
  return list
}

// The first page named below an element.
function below(raw, objects, n, seen = new Set()) {
  if (seen.has(n)) return 0
  seen.add(n)
  const body = object(raw, objects, n)
  const kids = /\/K\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(entries(body))
  if (kids)
    for (const m of kids[1].matchAll(ref)) {
      const child = Number(m[1])
      const pg = /\/Pg\s+(\d+)\s+\d+\s+R/.exec(object(raw, objects, child))
      if (pg) return Number(pg[1])
      const found = below(raw, objects, child, seen)
      if (found) return found
    }
  return 0
}

function utf16(text) {
  return Buffer.from('\ufeff' + text, 'utf16le')
    .swap16()
    .toString('hex')
    .toUpperCase()
}

// Returns the PDF with an outline added, or null when nothing was added:
// the file already has one, is not a plain tagged PDF, or its headings do
// not line up with the titles.
function add(bytes, titles) {
  if (!Array.isArray(titles) || !titles.length) return null
  const raw = bytes.toString('latin1')
  const at = raw.lastIndexOf('trailer')
  if (at < 0) return null
  const tail = raw.slice(at)
  const root = /\/Root\s+(\d+)\s+\d+\s+R/.exec(tail)
  const size = /\/Size\s+(\d+)/.exec(tail)
  const prev = /startxref\s+(\d+)/.exec(tail)
  if (!root || !size || !prev) return null
  const objects = index(raw, Number(prev[1]))
  const catalog = entries(object(raw, objects, Number(root[1])))
  if (!/\/Type\s*\/Catalog\b/.test(catalog) || /\/Outlines\b/.test(catalog))
    return null
  const tree = /\/StructTreeRoot\s+(\d+)\s+\d+\s+R/.exec(catalog)
  const pageTree = /\/Pages\s+(\d+)\s+\d+\s+R/.exec(catalog)
  if (!tree || !pageTree) return null
  const order = pages(raw, objects, Number(pageTree[1]))
  const all = walk(raw, objects, Number(tree[1]))
  const found = all.filter((el) => el.level)
  if (found.length !== titles.length) return null
  // A heading's page: its own /Pg, else the first page named below it, else
  // the page of the next element that names one. Content flows forward and
  // headings stay with what follows them, so that element is the nearer one.
  const pageFor = (el) => {
    if (el.pg) return el.pg
    const deep = below(raw, objects, el.n)
    if (deep) return deep
    const next = all.slice(all.indexOf(el) + 1).find((other) => other.pg)
    return next ? next.pg : 0
  }
  const nodes = found.map((el, i) => ({
    level: Number(titles[i][0]) || el.level,
    title: String(titles[i][1] ?? ''),
    page: order.indexOf(pageFor(el)),
    se: el.n,
    kids: [],
  }))
  if (nodes.some((node) => node.page < 0)) return null
  // A deeper heading opens the one before it; an equal or higher one is a
  // sibling.
  const top = []
  const stack = [{ level: 0, kids: top }]
  for (const node of nodes) {
    while (stack.length > 1 && stack[stack.length - 1].level >= node.level)
      stack.pop()
    stack[stack.length - 1].kids.push(node)
    stack.push(node)
  }
  let next = Number(size[1])
  const rootNum = next++
  const flat = []
  const number = (list) => {
    for (const node of list) {
      node.num = next++
      flat.push(node)
      number(node.kids)
    }
  }
  number(top)
  const link = (list, parent) => {
    list.forEach((node, i) => {
      node.parent = parent
      node.prev = list[i - 1]
      node.next = list[i + 1]
      link(node.kids, node)
    })
  }
  link(top, null)
  const count = (node) =>
    node.kids.reduce((sum, kid) => sum + 1 + count(kid), 0)

  // The update is appended; offsets are counted from the end of the file.
  const chunks = []
  const written = []
  const pad = bytes.length && bytes[bytes.length - 1] !== 10 ? 1 : 0
  let offset = bytes.length + pad
  const write = (num, dict) => {
    const text = `${num} 0 obj\n${dict}\nendobj\n`
    written.push([num, offset])
    chunks.push(text)
    offset += text.length
  }
  const refOf = (node) => (node ? `${node.num} 0 R` : '')
  write(
    rootNum,
    `<</Type /Outlines\n/First ${refOf(top[0])}\n/Last ${refOf(top[top.length - 1])}\n/Count ${top.reduce((sum, node) => sum + 1 + count(node), 0)}>>`,
  )
  for (const node of flat) {
    const lines = [
      `/Title <${utf16(node.title)}>`,
      `/Dest [${order[node.page]} 0 R /Fit]`,
      `/Parent ${node.parent ? refOf(node.parent) : rootNum + ' 0 R'}`,
      `/SE ${node.se} 0 R`,
    ]
    if (node.prev) lines.push(`/Prev ${refOf(node.prev)}`)
    if (node.next) lines.push(`/Next ${refOf(node.next)}`)
    if (node.kids.length)
      lines.push(
        `/First ${refOf(node.kids[0])}`,
        `/Last ${refOf(node.kids[node.kids.length - 1])}`,
        `/Count ${count(node)}`,
      )
    write(node.num, '<<' + lines.join('\n') + '>>')
  }
  // The catalog is rewritten so that it points at the new outline.
  const start = objects.get(Number(root[1]))
  const dict = raw.slice(raw.indexOf('<<', start), raw.indexOf('endobj', start))
  write(
    Number(root[1]),
    dict.trim().replace('<<', `<</Outlines ${rootNum} 0 R\n`),
  )

  const xref = offset
  written.sort((a, b) => a[0] - b[0])
  let table = 'xref\n0 1\n0000000000 65535 f \n'
  for (let i = 0; i < written.length;) {
    let j = i
    while (j + 1 < written.length && written[j + 1][0] === written[j][0] + 1)
      j++
    table += `${written[i][0]} ${j - i + 1}\n`
    for (; i <= j; i++)
      table += `${String(written[i][1]).padStart(10, '0')} 00000 n \n`
  }
  const end = `trailer\n<</Size ${next}\n/Root ${root[1]} 0 R\n/Prev ${prev[1]}>>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.concat([
    bytes,
    pad ? Buffer.from('\n') : Buffer.alloc(0),
    Buffer.from(chunks.join('') + table + end, 'latin1'),
  ])
}
module.exports = { add }
