import type MarkdownIt from 'markdown-it'
import { Prec } from '@codemirror/state'
import { EditorView, WidgetType, Decoration } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { isolateHistory } from '@codemirror/commands'
import { settings } from './ui'
import { ctx, node } from './shared'
import type { EditorState, Range } from '@codemirror/state'
import type { Tree } from '@lezer/common'

function quote(ch: string, previous: string) {
  const opening = !previous || /[\s([{<：，。？！、；「『“‘«—–]/.test(previous)
  const pattern = settings.quotePattern
  const pair =
    pattern === '「」'
      ? ch === '"'
        ? '「」'
        : '『』'
      : pattern === '«»'
        ? ch === '"'
          ? '«»'
          : '‹›'
        : ch === '"'
          ? '“”'
          : '‘’'
  return pair[opening ? 0 : 1]
}
function protectedAt(tree: Tree, pos: number) {
  for (const side of [-1, 1] as const) {
    for (let n = tree.resolve(pos, side); n; n = n.parent!) {
      if (
        [
          'CodeBlock',
          'FrontMatter',
          'FencedCode',
          'MathDisplay',
          'URL',
          'LinkTitle',
          'HTMLBlock',
          'HTMLTag',
          'CommentBlock',
          'Autolink',
          'LinkReference',
          'Table',
          'Image',
        ].includes(n.name)
      )
        return true
      if (
        ['InlineCode', 'Formula'].includes(n.name) &&
        pos >= n.from &&
        pos < n.to
      )
        return true
    }
  }
  return false
}
function input(v: EditorView, from: number, to: number, ch: string) {
  const quotes = ch === '"' || ch === "'"
  const dashes = ch === '-' || ch === '.'
  if (
    !(
      (quotes && settings.smartQuotes === '输入时转换') ||
      (dashes && settings.smartDashes === '输入时转换')
    ) ||
    ctx.source ||
    v.composing
  )
    return false
  const state = v.state,
    sel = state.selection.main
  if (
    sel.from !== from ||
    sel.to !== to ||
    protectedAt(syntaxTree(state), from)
  )
    return false
  const line = state.doc.lineAt(from)
  if (to > line.to) return false
  const before = state.sliceDoc(Math.max(line.from, from - 256), from)
  if (/(?:https?:\/\/|\]\()[^\s)]*$/i.test(before) || before.endsWith('\\'))
    return false
  let replacement = '',
    consume = 0
  if (quotes) {
    if (!sel.empty) {
      const text = quote(ch, '') + state.sliceDoc(from, to) + quote(ch, 'a')
      v.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + 1, head: to + 1 },
        userEvent: 'input.type',
        scrollIntoView: true,
      })
      return true
    }
    replacement = quote(ch, before.slice(-1))
  } else {
    if (!sel.empty || !before.trim() || /^\s*[-.|: ]+$/.test(before))
      return false
    if (ch === '.' && before.endsWith('..')) {
      consume = 2
      replacement = '…'
    }
    if (ch === '-' && before.endsWith('-')) {
      consume = 1
      replacement = '–'
    }
    if (ch === '-' && before.endsWith('–')) {
      consume = 1
      replacement = '—'
    }
    if (!replacement || before.at(-consume - 1) === '\\') return false
  }
  // Keep the literal keystroke as a separate undo target.
  v.dispatch({
    changes: { from, to, insert: ch },
    selection: { anchor: from + 1 },
    userEvent: 'input.type',
  })
  v.dispatch({
    changes: { from: from - consume, to: from + 1, insert: replacement },
    selection: { anchor: from - consume + 1 },
    userEvent: 'input.smart',
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
  })
  return true
}
export const smartInput = Prec.highest(EditorView.inputHandler.of(input))
export const displaySmart = () =>
  settings.smartQuotes === '仅排版' || settings.smartDashes === '仅排版'

function changes(
  text: string,
  emit: (pos: number, len: number, value: string) => void,
  prev = '',
) {
  for (const m of text.matchAll(/---|--|\.\.\.|["']/g)) {
    const i = m.index,
      raw = m[0]
    if (i && text[i - 1] === '\\') continue
    if (raw.length === 1) {
      if (settings.smartQuotes === '仅排版')
        emit(i, 1, quote(raw, i ? text[i - 1] : prev))
    } else if (settings.smartDashes === '仅排版') {
      emit(i, raw.length, raw === '...' ? '…' : raw === '--' ? '–' : '—')
    }
  }
}
class Glyph extends WidgetType {
  constructor(readonly text: string) {
    super()
  }
  eq(other: Glyph) {
    return this.text === other.text
  }
  toDOM() {
    return node('span', 'smartGlyph', this.text)
  }
}
export function smartLine(
  state: EditorState,
  tree: Tree,
  from: number,
  text: string,
  ranges: Range<Decoration>[],
) {
  if (text.length > 16000 || /^\s*([-_.|: ]+)$/.test(text)) return
  changes(text, (i, len, value) => {
    const pos = from + i
    if (
      protectedAt(tree, pos) ||
      (state.selection.main.head > pos && state.selection.main.head < pos + len)
    )
      return
    ranges.push(
      Decoration.replace({ widget: new Glyph(value) }).range(pos, pos + len),
    )
  })
}
export function displayText(text: string, previous = '') {
  let result = '',
    last = 0
  changes(
    text,
    (i, len, value) => {
      result += text.slice(last, i) + value
      last = i + len
    },
    previous,
  )
  return result + text.slice(last)
}
export function smartTypography(md: InstanceType<typeof MarkdownIt>) {
  md.core.ruler.after('inline', 'smart-punctuation', (state) => {
    if (!displaySmart()) return
    for (const token of state.tokens) {
      if (token.type !== 'inline' || !token.children) continue
      let prev = '',
        auto = false
      for (const part of token.children) {
        if (part.type === 'link_open' && part.info === 'auto') auto = true
        if (part.type === 'link_close') auto = false
        if (part.type === 'text' && !auto)
          part.content = displayText(part.content, prev)
        if (part.type === 'softbreak' || part.type === 'hardbreak') prev = ''
        else if (part.content) prev = part.content.slice(-1)
      }
    }
  })
}
