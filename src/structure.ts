import { type EditorState, type ChangeSpec, type Line } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import type { SyntaxNode } from '@lezer/common'
import type { EditorView } from '@codemirror/view'
import { commit } from './formatting'
import { ctx } from './shared'

const list = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)(?:\[([ xX])\]([ \t]+|$))?/
const quoted = /^((?:[ \t]*>[ \t]?)+)/
export function prefix(text: string) {
  const quote = quoted.exec(text)?.[0] || ''
  const raw = text.slice(quote.length)
  const m = list.exec(raw)
  const marker = m?.[2] || ''
  const indent = m?.[1] ?? raw.match(/^[ \t]*/)![0]
  const kind = !m
    ? ''
    : m[4] != null
      ? 'task'
      : marker.length === 1
        ? 'ul'
        : 'ol'
  const body = quote.length + (m?.[0].length ?? indent.length)
  return {
    quote,
    indent,
    marker,
    kind,
    body,
    start: quote.length + indent.length,
    check: m?.[4],
    width: marker.length + (m?.[3].length || 0),
    num: parseInt(marker, 10),
  }
}
// Enter the editable text, keeping a list marker or checkbox intact.
export function contentStart(line: string) {
  const p = prefix(line)
  const heading = line.slice(p.body).match(/^#{1,6}[ \t]+/)?.[0]
  return p.kind || p.quote || heading ? p.body + (heading?.length || 0) : 0
}
function ancestor(s: EditorState, pos: number, types: string[]) {
  for (
    let n: SyntaxNode | null = syntaxTree(s).resolve(pos, 1);
    n;
    n = n.parent
  )
    if (types.includes(n.name)) return n
  return null
}
const literal = [
  'CodeBlock',
  'FencedCode',
  'MathDisplay',
  'FrontMatter',
  'Table',
]
function selected(s: EditorState) {
  const { from, to } = s.selection.main
  const first = s.doc.lineAt(from).number,
    last = s.doc.lineAt(Math.max(from, to - 1)).number
  return { first, last }
}
export function paragraphStyle(v: EditorView, cmd: string) {
  if (
    !['ul', 'ol', 'task', 'quote', 'alert', 'up', 'down'].includes(cmd) &&
    !/^h[0-6]$/.test(cmd)
  )
    return false
  if (cmd === 'alert') return alertToggle(v)
  const s = v.state,
    sel = s.selection.main,
    { first, last } = selected(s)
  const rows: { l: Line; p: ReturnType<typeof prefix> }[] = []
  for (let i = first; i <= last; i++) {
    const l = s.doc.line(i)
    if (first !== last && !l.text.trim() && cmd !== 'quote') continue
    if (!ctx.source && ancestor(s, l.from, literal)) continue
    rows.push({ l, p: prefix(l.text) })
  }
  const remove = rows.every(({ p }) =>
    cmd === 'quote' ? p.quote : p.kind === cmd,
  )
  const edits: ChangeSpec[] = []
  const counts = new Map<number, number>()
  for (const { l, p } of rows) {
    let from = l.from + p.start,
      to = from,
      insert = ''
    if (cmd === 'quote') {
      from = to = l.from
      if (remove) to += l.text.match(/^[ \t]*> ?/)![0].length
      else insert = '> '
    } else if (cmd === 'up' || cmd === 'down' || cmd[0] === 'h') {
      from = to = l.from + p.body
      const old = l.text.slice(p.body).match(/^#{1,6}(?:[ \t]+|$)/)?.[0] || ''
      const depth =
        cmd[0] === 'h'
          ? Number(cmd[1])
          : Math.max(
              0,
              Math.min(6, old.trim().length + (cmd === 'up' ? 1 : -1)),
            )
      to += old.length
      insert = depth ? '#'.repeat(depth) + ' ' : ''
    } else {
      to = l.from + p.body
      if (!remove) {
        if (cmd === 'ol') {
          const depth = p.start
          for (const key of counts.keys()) if (key > depth) counts.delete(key)
          let n = counts.get(depth)
          if (n == null && l.number > 1) {
            const prev = prefix(s.doc.line(l.number - 1).text)
            if (prev.kind === 'ol' && prev.start === depth) n = prev.num
          }
          const num = (n || 0) + 1
          counts.set(depth, num)
          insert = num + '. '
        } else if (cmd === 'task') insert = '- [' + (p.check || ' ') + '] '
        else insert = '- '
      }
    }
    if (insert !== s.sliceDoc(from, to)) edits.push({ from, to, insert })
  }
  if (edits.length) {
    const changes = s.changes(edits)
    if (sel.empty) {
      const p = changes.mapPos(sel.head, 1)
      commit(v, edits, { from: p, to: p })
    } else
      commit(v, edits, {
        from: s.doc.line(first).from,
        to: changes.mapPos(s.doc.line(last).to, 1),
      })
  } else v.focus()
  return true
}
function listItem(s: EditorState, l: Line) {
  const p = prefix(l.text)
  if (!p.kind) return null
  const n = ancestor(s, l.from + p.start, ['ListItem'])
  return n?.from === l.from + p.start ? n : null
}
const alertLine =
  /^[ \t]*>[ \t]?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]?/i
// A GitHub-style alert is a blockquote whose first line names a type. Like
// the quote toggle, this works on the block around the selection: plain
// paragraphs become an alert, an existing quote gains the marker, and an
// alert goes back to plain paragraphs. The type word stays editable.
function alertToggle(v: EditorView) {
  const s = v.state,
    sel = s.selection.main,
    { first, last } = selected(s)
  const quotedLine = (n: number) => /^[ \t]*>/.test(s.doc.line(n).text)
  let top = first,
    bottom = last
  while (top > 1 && quotedLine(top - 1)) top--
  while (bottom < s.doc.lines && quotedLine(bottom + 1)) bottom++
  const head = s.doc.line(top),
    mark = alertLine.exec(head.text),
    plain = !quotedLine(top),
    edits: ChangeSpec[] = []
  if (mark) {
    // Back to plain paragraphs. Text sharing the marker line survives.
    const rest = head.text.slice(mark[0].length).trim()
    edits.push(
      rest
        ? { from: head.from, to: head.from + mark[0].length, insert: '' }
        : { from: head.from, to: head.to + 1, insert: '' },
    )
    for (let i = top + 1; i <= bottom; i++) {
      const l = s.doc.line(i),
        m = /^[ \t]*>[ \t]?/.exec(l.text)
      if (m) edits.push({ from: l.from, to: l.from + m[0].length, insert: '' })
    }
  } else {
    edits.push({
      from: head.from,
      insert: plain ? '> [!NOTE]\n> ' : '> [!NOTE]\n',
    })
    if (plain)
      for (let i = first + 1; i <= last; i++) {
        const l = s.doc.line(i)
        if (first !== last && !l.text.trim()) continue
        if (!ctx.source && ancestor(s, l.from, literal)) continue
        edits.push({ from: l.from, insert: '> ' })
      }
  }
  const changes = s.changes(edits)
  commit(
    v,
    edits,
    sel.empty
      ? { from: changes.mapPos(sel.head, 1), to: changes.mapPos(sel.head, 1) }
      : {
          from: changes.mapPos(s.doc.line(first).from, 1),
          to: changes.mapPos(s.doc.line(last).to, 1),
        },
  )
  return true
}
export function taskToggle(v: EditorView) {
  if (ctx.source || v.composing) return false
  const s = v.state,
    { first, last } = selected(s)
  const tasks: { at: number; done: boolean }[] = []
  for (let i = first; i <= last; i++) {
    const l = s.doc.line(i),
      p = prefix(l.text)
    if (p.kind === 'task' && listItem(s, l))
      tasks.push({ at: l.from + p.start + p.width + 1, done: p.check !== ' ' })
  }
  if (!tasks.length) return false
  const insert = tasks.every((t) => t.done) ? ' ' : 'x'
  commit(
    v,
    tasks.map(({ at }) => ({ from: at, to: at + 1, insert })),
  )
  return true
}

export function indentItems(v: EditorView, out = false) {
  if (v.composing || ctx.source) return false
  const s = v.state,
    { doc } = s,
    { first, last } = selected(s)
  const root = listItem(s, doc.line(first))
  if (!root) return false
  const listNode = root.parent!
  const parent = listNode.parent?.name === 'ListItem' ? listNode.parent : null
  const prev = root.prevSibling
  if (!out && !prev) return true
  const info = (n: SyntaxNode) => prefix(doc.lineAt(n.from).text)
  const base = info(root),
    outer = parent ? info(parent) : null
  const before = prev ? info(prev) : null
  const dest = out
    ? (outer?.indent.length ?? 0)
    : before!.indent.length + before!.width
  const delta = dest - base.indent.length
  const items = [root]
  let next = root.nextSibling
  while (
    next &&
    next.name === 'ListItem' &&
    doc.lineAt(next.from).number <= last
  ) {
    items.push(next)
    next = next.nextSibling
  }
  const end = doc.lineAt(items.at(-1)!.to).number
  if (last > end) return false
  const edits: ChangeSpec[] = []
  const roots = new Set(items.map((n) => doc.lineAt(n.from).number))
  const previousList = prev?.lastChild
  const sub =
    previousList?.name === 'OrderedList' ? previousList.lastChild : null
  let number =
    out && outer?.kind === 'ol' ? outer.num : !out && sub ? info(sub).num : 0
  for (let i = first; i <= end; i++) {
    const l = doc.line(i)
    if (!l.text.trim()) continue
    const p = prefix(l.text)
    const from = l.from + p.quote.length
    let insert = ' '.repeat(Math.max(0, p.indent.length + delta)),
      to = from + p.indent.length
    if (roots.has(i)) {
      if (out && !parent && base.indent.length === 0) {
        to = l.from + p.body
      } else if (p.kind === 'ol') {
        insert += String(++number)
        to += p.marker.length - 1
      }
    }
    if (s.sliceDoc(from, to) !== insert) edits.push({ from, to, insert })
  }
  // Only renumber consecutive siblings. Preserve intentionally repeated "1." and custom sequences.
  function shift(node: SyntaxNode | null, expected: number, by: number) {
    while (node && node.name === 'ListItem') {
      const p = info(node)
      if (p.kind !== 'ol' || p.num !== expected || p.num + by < 1) break
      edits.push({
        from: node.from,
        to: node.from + p.marker.length - 1,
        insert: String(p.num + by),
      })
      expected++
      node = node.nextSibling
    }
  }
  if (base.kind === 'ol') {
    shift(
      next,
      base.num + items.length,
      (out ? 1 : base.num) - base.num - items.length,
    )
    if (out && parent && outer?.kind === 'ol')
      shift(parent.nextSibling, outer.num + 1, items.length)
  }
  if (edits.length) commit(v, edits)
  return true
}
export function home(v: EditorView, extend = false) {
  if (ctx.source || v.composing) return false
  const s = v.state,
    sel = s.selection.main,
    l = s.doc.lineAt(sel.head)
  const p = prefix(l.text)
  const heading = l.text.slice(p.body).match(/^#{1,6}[ \t]+/)?.[0] || ''
  if (!(heading || p.quote || p.kind) || ancestor(s, l.from + p.start, literal))
    return false
  const head = l.from + p.body + heading.length
  if (sel.head <= head || v.moveToLineBoundary(sel, false).head > head)
    return false
  v.dispatch({
    selection: { anchor: extend ? sel.anchor : head, head },
    scrollIntoView: true,
    userEvent: 'select',
  })
  return true
}
export function backAtMarker(v: EditorView) {
  if (ctx.source || v.composing) return false
  const s = v.state,
    sel = s.selection.main
  if (!sel.empty) return false
  const l = s.doc.lineAt(sel.head),
    p = prefix(l.text)
  if (sel.head === l.from + p.body && p.kind && listItem(s, l))
    return indentItems(v, true)
  const h = l.text.slice(p.body).match(/^#{1,6}[ \t]+/)?.[0]
  if (
    h &&
    sel.head === l.from + p.body + h.length &&
    !ancestor(s, l.from + p.body, literal)
  ) {
    commit(v, { from: l.from + p.body, to: sel.head })
    return true
  }
  return false
}
