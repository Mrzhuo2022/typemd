import type { SyntaxNode } from '@lezer/common'
import { syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  type EditorState,
  type ChangeSpec,
} from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'
import { linkParts } from './media'
import { ctx, $ } from './shared'

const spec: Record<string, string[]> = {
  bold: ['StrongEmphasis', '**'],
  italic: ['Emphasis', '*'],
  code: ['InlineCode', '`'],
  strike: ['Strikethrough', '~~'],
  underline: ['Underlined', '<u>', '</u>'],
  math: ['Formula', '$'],
  highlight: ['Marked', '=='],
  sup: ['Superscript', '^'],
  sub: ['Subscript', '~'],
}
const names = new Map(Object.entries(spec).map(([cmd, [name]]) => [name, cmd]))
function body(s: EditorState, n: SyntaxNode) {
  const { from, to, name } = n
  const cmd = names.get(name)
  if (cmd) {
    const [, left, right = left] = spec[cmd]
    let a = from + left.length,
      b = to - right.length
    if (cmd === 'code' && n.firstChild && n.lastChild) {
      a = n.firstChild.to
      b = n.lastChild.from
      if (
        s.sliceDoc(a, a + 1) === ' ' &&
        s.sliceDoc(b - 1, b) === ' ' &&
        s.sliceDoc(a, b).trim()
      ) {
        a++
        b--
      }
    }
    if (a <= b) return { a, b }
  }
  if ((name === 'Link' || name === 'Image') && linkParts(s.doc, n, ctx.refs)) {
    const marks = n.getChildren('LinkMark')
    return { a: marks[0].to, b: marks[1].from }
  }
  if (name === 'Keyboard') return { a: from + 5, b: to - 6 }
  return null
}
export function commit(
  v: EditorView,
  edits: ChangeSpec,
  select?: { from: number; to: number },
) {
  const s = v.state,
    sel = s.selection.main
  const changes = s.changes(edits)
  let selection = s.selection.map(changes)
  if (select) {
    const { from, to } = select
    selection = EditorSelection.single(
      sel.anchor > sel.head ? to : from,
      sel.anchor > sel.head ? from : to,
    )
  }
  v.dispatch({
    changes,
    selection,
    scrollIntoView: true,
    userEvent: 'input.format',
    annotations: isolateHistory.of('full'),
  })
  v.focus()
}
function styleAt(s: EditorState, cmd: string) {
  const { from, to, empty } = s.selection.main
  const tree = syntaxTree(s)
  for (const bias of [1, -1] as const) {
    for (let n: SyntaxNode | null = tree.resolve(from, bias); n; n = n.parent) {
      if (names.get(n.name) !== cmd || n.to < to) continue
      const span = body(s, n)
      if (!span) continue
      const { a, b } = span
      if (
        empty
          ? from >= a && from <= b
          : (from === n.from || from >= a) && (to === n.to || to <= b)
      )
        return { n, a, b }
    }
  }
}
function delimiters(cmd: string, text: string) {
  const [, left, right = left] = spec[cmd]
  if (cmd !== 'code' || !text.includes('`')) return [left, right]
  let length = 1
  for (const run of text.matchAll(/`+/g))
    length = Math.max(length, run[0].length + 1)
  const fence = '`'.repeat(length),
    pad = /^`|`$/.test(text) ? ' ' : ''
  return [fence + pad, pad + fence]
}
export function toggleStyle(v: EditorView, cmd: string) {
  if (!Object.hasOwn(spec, cmd)) return false
  const s = v.state,
    sel = s.selection.main
  let { from, to } = sel
  const text = s.sliceDoc(from, to)
  const [left, right] = delimiters(cmd, text)
  if (sel.empty) {
    if (
      from >= left.length &&
      s.sliceDoc(from - left.length, from) === left &&
      s.sliceDoc(from, from + right.length) === right
    ) {
      commit(v, { from: from - left.length, to: to + right.length })
      return true
    }
    const hit = styleAt(s, cmd)
    if (hit) {
      const { n, a, b } = hit
      if (from === b) {
        v.dispatch({
          selection: { anchor: n.to },
          scrollIntoView: true,
          userEvent: 'select',
        })
        v.focus()
      } else
        commit(v, [
          { from: n.from, to: a },
          { from: b, to: n.to },
        ])
      return true
    }
    commit(
      v,
      { from, insert: left + right },
      { from: from + left.length, to: from + left.length },
    )
    return true
  }
  const hit = styleAt(s, cmd)
  if (hit) {
    const { n, a, b } = hit
    commit(v, [
      { from: n.from, to: a },
      { from: b, to: n.to },
    ])
    return true
  }
  // Preserve paragraph breaks and list/heading markers around a multiline selection.
  const first = s.doc.lineAt(from),
    last = s.doc.lineAt(to - 1)
  const spans: {
    from: number
    to: number
    text: string
    unwrap?: { a: number; b: number }
  }[] = []
  const tree = syntaxTree(s)
  for (let i = first.number; i <= last.number; i++) {
    const l = s.doc.line(i)
    let a = Math.max(l.from, from),
      b = Math.min(l.to, to)
    if (a === l.from)
      a += l.text.match(
        /^(?:[ \t]*> ?)*(?:[ \t]*(?:#{1,6}|[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\] )?)?/,
      )![0].length
    if (b <= a) continue
    const line = s.sliceDoc(a, b)
    a += line.length - line.trimStart().length
    b -= line.length - line.trimEnd().length
    if (a >= b) continue
    let unwrap: { a: number; b: number } | undefined
    for (let n: SyntaxNode | null = tree.resolve(a, 1); n; n = n.parent) {
      if (n.from === a && n.to === b && names.get(n.name) === cmd) {
        unwrap = body(s, n) ?? undefined
        break
      }
    }
    spans.push({ from: a, to: b, text: s.sliceDoc(a, b), unwrap })
  }
  if (!spans.length) return true
  const remove = spans.every((r) => r.unwrap)
  const edits: ChangeSpec[] = []
  for (const part of spans) {
    const { from: a, to: b, text, unwrap } = part
    if (unwrap) {
      if (remove)
        edits.push({ from: a, to: unwrap.a }, { from: unwrap.b, to: b })
    } else {
      const [l, r] = delimiters(cmd, text)
      edits.push({ from: a, insert: l }, { from: b, insert: r })
    }
  }
  if (spans.length === 1 && !remove) {
    const [l] = delimiters(cmd, spans[0].text)
    commit(v, edits, {
      from: spans[0].from + l.length,
      to: spans[0].to + l.length,
    })
  } else commit(v, edits, { from, to: s.changes(edits).mapPos(to, 1) })
  return true
}

export function clearFormatting(v: EditorView) {
  const s = v.state,
    sel = s.selection.main,
    line = s.doc.lineAt(sel.from)
  const from = sel.empty ? line.from : sel.from,
    to = sel.empty ? line.to : sel.to
  const cuts: { from: number; to: number }[] = []
  function cut(a: number, b: number) {
    if (b > a) cuts.push({ from: a, to: b })
  }
  syntaxTree(s).iterate({
    from,
    to,
    enter(ref) {
      const n = ref.node
      if (
        [
          'FencedCode',
          'CodeBlock',
          'FrontMatter',
          'MathDisplay',
          'LinkReference',
        ].includes(n.name)
      )
        return false
      const span = body(s, n)
      if (span) {
        const { a, b } = span
        if ((from <= a && to >= b) || (from >= a && to <= b && !sel.empty)) {
          cut(n.from, a)
          cut(b, n.to)
        }
        return
      }
      if (n.from < from || n.to > to) return
      if (
        ['HeaderMark', 'ListMark', 'QuoteMark', 'TaskMarker'].includes(n.name)
      ) {
        const space = s.sliceDoc(n.to, n.to + 1) === ' ' ? 1 : 0
        if (n.name === 'HeaderMark' && n.parent?.name.startsWith('Setext'))
          cut(n.from - 1, n.to)
        else if (n.name === 'HeaderMark' && n.from !== n.parent?.from)
          cut(n.from - 1, n.to)
        else cut(n.from, n.to + space)
      }
    },
  })
  if (cuts.length)
    commit(
      v,
      cuts.sort((a, b) => a.from - b.from),
    )
}
export function toolbarState(s: EditorState) {
  const tools = $('#tools')
  if (!tools || tools.hidden) return
  const active = new Set<string>()
  const { from, to, empty } = s.selection.main
  if (!ctx.source) {
    for (
      let n: SyntaxNode | null = syntaxTree(s).resolve(
        from,
        from === s.doc.lineAt(from).to ? -1 : 1,
      );
      n;
      n = n.parent
    ) {
      if (n.to < to) continue
      const cmd = names.get(n.name)
      if (cmd) {
        const range = body(s, n)
        if (!empty || (range && from >= range.a && from <= range.b))
          active.add(cmd)
      }
      if (/^(ATX|Setext)Heading/.test(n.name))
        active.add('h' + n.name.slice(-1))
      if (n.name === 'Blockquote') active.add('quote')
      if (n.name === 'Link') active.add('link')
      if (n.name === 'Task') active.add('task')
      if (
        (n.name === 'BulletList' || n.name === 'OrderedList') &&
        !['ol', 'ul', 'task'].some((key) => active.has(key))
      )
        active.add(n.name === 'BulletList' ? 'ul' : 'ol')
    }
  }
  for (const b of tools.querySelectorAll<HTMLElement>('[data-action]')) {
    const k = b.dataset.action!
    if (['undo', 'redo', 'table', 'chooseImage'].includes(k)) continue
    const a = active.has(k)
    if (b.classList.contains('active') !== a) b.classList.toggle('active', a)
    if (b.getAttribute('aria-pressed') !== String(a))
      b.setAttribute('aria-pressed', String(a))
  }
}
