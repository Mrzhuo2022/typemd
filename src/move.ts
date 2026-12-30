import { type EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import type { SyntaxNode } from '@lezer/common'
import type { EditorView } from '@codemirror/view'
import { isolateHistory, moveLineDown, moveLineUp } from '@codemirror/commands'
import { ctx } from './shared'
import { prefix } from './structure'

const code = ['FencedCode', 'CodeBlock', 'MathDisplay', 'FrontMatter']
type Span = { from: number; to: number }

function scope(s: EditorState, pos: number, names: string[]) {
  const tree = syntaxTree(s)
  for (const bias of [-1, 1] as const)
    for (
      let n: SyntaxNode | null = tree.resolveInner(pos, bias);
      n && n.name !== 'Document';
      n = n.parent
    )
      if (names.includes(n.name)) return n
  return null
}
// Lines a block occupies, without the trailing line break.
function span(s: EditorState, n: SyntaxNode): Span {
  const end = n.to > 0 && s.sliceDoc(n.to - 1, n.to) === '\n' ? n.to - 1 : n.to
  return { from: s.doc.lineAt(n.from).from, to: s.doc.lineAt(end).to }
}
// Source lines move one line at a time, but never across their block.
function codeLine(v: EditorView, down: boolean) {
  const s = v.state,
    { doc } = s,
    sel = s.selection.main
  const n = scope(s, sel.head, code)
  if (!n) return null
  const first = doc.lineAt(n.from).number,
    last = doc.lineAt(span(s, n).to).number
  let top = first,
    bottom = last
  if (n.name !== 'CodeBlock') {
    top++
    if (
      last > first &&
      /^\s*(?:`{3,}|~{3,}|\$\$|---|\.\.\.)\s*$/.test(doc.line(last).text)
    )
      bottom--
  }
  const from = doc.lineAt(sel.from).number,
    to = doc.lineAt(Math.max(sel.from, sel.to - 1)).number
  if (from < top || to > bottom) return true
  if (down ? to >= bottom : from <= top) return true
  return (down ? moveLineDown : moveLineUp)(v)
}
// The top-level block under the cursor, or null on a blank line.
function top(s: EditorState, pos: number) {
  const line = s.doc.lineAt(pos),
    tree = syntaxTree(s)
  for (const bias of [-1, 1] as const) {
    let n: SyntaxNode | null = tree.resolveInner(pos, bias)
    while (
      n &&
      n.name !== 'Document' &&
      n.parent &&
      n.parent.name !== 'Document'
    )
      n = n.parent
    if (!n || n.name === 'Document' || !n.parent) continue
    const r = span(s, n)
    if (
      s.doc.lineAt(r.from).number <= line.number &&
      line.number <= s.doc.lineAt(r.to).number
    )
      return n
  }
  return null
}
const renumber = (text: string, num: number) => {
  const p = prefix(text.split('\n')[0])
  return p.kind === 'ol'
    ? text.slice(0, p.start) +
        num +
        p.marker.slice(-1) +
        text.slice(p.start + p.marker.length)
    : text
}
// Swap the unit with its neighbour, keeping whatever separates them. The
// caret follows the unit; a selection reaching past it rests at its start.
function exchange(
  v: EditorView,
  unit: Span,
  peer: Span,
  down: boolean,
  numbers?: [number, number],
) {
  const s = v.state,
    sel = s.selection.main
  const upper = down ? unit : peer,
    lower = down ? peer : unit
  const between = s.sliceDoc(upper.to, lower.from)
  let text = s.sliceDoc(unit.from, unit.to),
    other = s.sliceDoc(peer.from, peer.to)
  let delta = 0
  if (numbers) {
    const before = text.length
    ;[text, other] = [renumber(text, numbers[0]), renumber(other, numbers[1])]
    delta = text.length - before
  }
  const moved = other.length + between.length,
    line = s.doc.lineAt(unit.from),
    body = unit.from + prefix(line.text).body
  const follow = (p: number) => {
    if (p < unit.from || p > unit.to)
      return down ? unit.from + moved : peer.from
    return p + (down ? moved : -moved) + (numbers && p >= body ? delta : 0)
  }
  v.dispatch({
    changes: {
      from: upper.from,
      to: lower.to,
      insert: down ? other + between + text : text + between + other,
    },
    // A move is its own undo step, even when typing follows at once.
    annotations: isolateHistory.of('full'),
    selection: { anchor: follow(sel.anchor), head: follow(sel.head) },
    userEvent: 'move.line',
    scrollIntoView: true,
  })
  return true
}
function list(
  v: EditorView,
  item: SyntaxNode,
  peer: SyntaxNode,
  down: boolean,
) {
  const s = v.state
  const siblings: SyntaxNode[] = []
  for (let c = item.parent!.firstChild; c; c = c.nextSibling)
    if (c.name === 'ListItem') siblings.push(c)
  const info = siblings.map((n) => prefix(s.doc.lineAt(n.from).text))
  // Only a plain 1, 2, 3 sequence swaps numbers. Repeated "1." and custom
  // sequences are the author's choice and stay as written.
  const ordered = info.every(
    (p, i) => p.kind === 'ol' && (i === 0 || p.num === info[i - 1].num + 1),
  )
  // Syntax nodes are recreated on access, so match siblings by position.
  const a = siblings.findIndex((n) => n.from === item.from),
    b = siblings.findIndex((n) => n.from === peer.from)
  return exchange(
    v,
    span(s, item),
    span(s, peer),
    down,
    ordered && a >= 0 && b >= 0 ? [info[b].num, info[a].num] : undefined,
  )
}
function block(v: EditorView, down: boolean) {
  const s = v.state,
    head = s.selection.main.head
  if (scope(s, head, ['Table'])) return false
  const item = scope(s, head, ['ListItem'])
  const peer = item && (down ? item.nextSibling : item.prevSibling)
  if (item && peer?.name === 'ListItem') return list(v, item, peer, down)
  const n = top(s, head)
  const other = n && (down ? n.nextSibling : n.prevSibling)
  // Front matter only makes sense at the very top.
  if (!n || !other || n.name === 'FrontMatter' || other.name === 'FrontMatter')
    return false
  return exchange(v, span(s, n), span(s, other), down)
}
// Alt+Up/Down. Inside code and in source mode lines move. In prose the
// current list item or block trades places with its neighbour.
export function moveLines(v: EditorView, down: boolean) {
  if (v.composing || v.state.selection.ranges.length !== 1) return false
  if (ctx.source) return (down ? moveLineDown : moveLineUp)(v)
  const inside = codeLine(v, down)
  return inside === null ? block(v, down) : inside
}
