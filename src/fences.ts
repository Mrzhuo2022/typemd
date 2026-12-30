import { StateField, type Text } from '@codemirror/state'

export const windowThreshold = 250000
type Mark = { pos: number; token: string; bare: boolean }
type Fence = { from: number; to: number; closed: boolean }
function scan(doc: Text, start = 1, end = doc.lines) {
  let pos = doc.line(start).from
  const marks: Mark[] = []
  for (const text of doc.iterLines(start, end + 1)) {
    const match = /^ {0,3}(`{3,}|~{3,})/.exec(text)
    if (match) {
      const tail = text.slice(match[0].length)
      if (match[1][0] !== '`' || !tail.includes('`'))
        marks.push({ pos, token: match[1], bare: !tail.trim() })
    }
    pos += text.length + 1
  }
  return marks
}
function pair(marks: Mark[], length: number) {
  const blocks: Fence[] = []
  let open: Mark | undefined
  for (const m of marks) {
    if (!open) open = m
    else if (m.bare && m.token.startsWith(open.token)) {
      blocks.push({ from: open.pos, to: m.pos, closed: true })
      open = undefined
    }
  }
  if (open) blocks.push({ from: open.pos, to: length, closed: false })
  return { marks, blocks }
}
function full(doc: Text) {
  return pair(doc.length < windowThreshold ? [] : scan(doc), doc.length)
}

// Keep fence boundaries even outside the parsed area. Rescan only whole
// affected lines, mapping unchanged offsets through CodeMirror changes.
export const fenceIndex = StateField.define({
  create: (state) => full(state.doc),
  update(index, tr) {
    if (!tr.docChanged) return index
    const old = tr.startState.doc,
      doc = tr.newDoc
    if (old.length < windowThreshold || doc.length < windowThreshold)
      return full(doc)
    let a = doc.lines,
      b = 1
    tr.changes.iterChangedRanges((_a, _b, c, d) => {
      a = Math.min(a, doc.lineAt(c).number)
      b = Math.max(b, doc.lineAt(d).number)
    })
    const from = doc.line(a).from,
      to = doc.line(b).to
    const before: Mark[] = [],
      after: Mark[] = []
    for (const m of index.marks) {
      const pos = tr.changes.mapPos(m.pos, 1)
      if (pos < from) before.push({ ...m, pos })
      else if (pos > to) after.push({ ...m, pos })
    }
    return pair(before.concat(scan(doc, a, b), after), doc.length)
  },
})
export function containing(blocks: Fence[], pos: number) {
  let a = 0,
    b = blocks.length
  while (a < b) {
    const mid = (a + b) >>> 1
    if (blocks[mid].from <= pos) a = mid + 1
    else b = mid
  }
  const hit = blocks[a - 1]
  return hit && hit.to >= pos ? hit : null
}
