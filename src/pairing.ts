import {
  StateEffect,
  StateField,
  Prec,
  MapMode,
  EditorSelection,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { ctx } from './shared'
import { settings } from './ui'

// Only skip delimiters that this editor just inserted. A literal asterisk
// typed next to an existing one must still be able to change the source.
type Pair = { pos: number; open: number; ch: string }
const add = StateEffect.define<Pair>()
const pending = StateField.define<readonly Pair[]>({
  create: () => [],
  update(previous, tr) {
    if (!previous.length && !tr.effects.some((e) => e.is(add))) return previous
    const line = tr.newDoc.lineAt(tr.newSelection.main.head)
    const result: Pair[] = []
    for (const pair of previous) {
      const pos = tr.changes.mapPos(pair.pos, 1, MapMode.TrackAfter)
      if (pos == null || pos < tr.newSelection.main.head || pos > line.to)
        continue
      const open = tr.changes.mapPos(pair.open, 1, MapMode.TrackAfter)
      if (
        open != null &&
        open >= line.from &&
        tr.newDoc.sliceString(open, open + 1) === pair.ch &&
        tr.newDoc.sliceString(pos, pos + 1) === pair.ch
      )
        result.push({ pos, open, ch: pair.ch })
    }
    for (const effect of tr.effects)
      if (effect.is(add)) result.push(effect.value)
    return result.slice(-32)
  },
})
function enabled(v: EditorView) {
  return (
    settings.markdownPairs &&
    !ctx.source &&
    !v.composing &&
    !v.state.readOnly &&
    v.state.selection.ranges.length === 1
  )
}
function backspace(v: EditorView) {
  if (!enabled(v)) return false
  const s = v.state,
    { head, empty } = s.selection.main
  if (!empty || !head) return false
  const pair = s.field(pending).find((p) => p.pos === head)
  if (!pair || pair.open !== head - 1 || s.sliceDoc(head - 1, head) !== pair.ch)
    return false
  v.dispatch({
    changes: { from: head - 1, to: head + 1 },
    selection: { anchor: head - 1 },
    userEvent: 'delete.backward',
  })
  return true
}
function handle(v: EditorView, from: number, to: number, ch: string) {
  if (ch.length !== 1 || !'*_`$=~^ '.includes(ch) || !enabled(v)) return false
  const s = v.state,
    sel = s.selection.main
  if (sel.from !== from || sel.to !== to) return false
  const line = s.doc.lineAt(from)
  if (to > line.to) return false
  const prev = from > line.from ? s.sliceDoc(from - 1, from) : ''
  const next = s.sliceDoc(to, to + 1)
  const auto = s.field(pending).find((p) => p.pos === from)
  const empty = from === to
  if (
    empty &&
    auto &&
    auto.open === from - 1 &&
    auto.ch === prev &&
    ch === ' ' &&
    (prev === '*' || prev === '_')
  ) {
    v.dispatch({
      changes: { from, to: from + 1, insert: ' ' },
      selection: { anchor: from + 1 },
      userEvent: 'input.type',
    })
    return true
  }
  if (ch === ' ') return false
  const grow =
    auto?.ch === ch &&
    auto.open === from - 1 &&
    prev === ch &&
    ['*', '_'].includes(ch) &&
    s.sliceDoc(Math.max(line.from, from - 2), from) !== ch + ch
  if (empty && auto?.ch === ch && !grow) {
    v.dispatch({
      selection: { anchor: from + 1 },
      scrollIntoView: true,
      userEvent: 'select',
    })
    return true
  }
  if (prev === '\\' || (empty && '=~^'.includes(ch))) return false
  for (let n = syntaxTree(s).resolve(from, -1); n; n = n.parent!) {
    if (
      [
        'FencedCode',
        'CodeBlock',
        'FrontMatter',
        'MathDisplay',
        'URL',
        'LinkTitle',
      ].includes(n.name)
    )
      return false
    if (['InlineCode', 'Formula'].includes(n.name) && from < n.to) return false
  }
  if (empty && !grow) {
    if (
      ch === prev ||
      ch === next ||
      (ch === '_' && /[\p{L}\p{N}]/u.test(prev))
    )
      return false
    if (next && /[\p{L}\p{N}]/u.test(next)) return false
  }
  const selection =
    sel.anchor > sel.head
      ? EditorSelection.single(to + 1, from + 1)
      : EditorSelection.single(from + 1, to + 1)
  v.dispatch({
    changes: { from, to, insert: ch + s.sliceDoc(from, to) + ch },
    selection,
    effects: add.of({ pos: to + 1, open: from, ch }),
    scrollIntoView: true,
    userEvent: 'input.type',
  })
  return true
}
export const markdownPairs = [
  pending,
  Prec.highest(EditorView.inputHandler.of(handle)),
]
export { backspace as erasePair }
