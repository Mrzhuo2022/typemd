import { windowThreshold, containing, fenceIndex } from './fences'
import { Language, ParseContext } from '@codemirror/language'
import {
  Parser,
  Tree,
  type Input,
  type PartialParse,
  TreeFragment,
} from '@lezer/common'
import type { LanguageSupport } from '@codemirror/language'

// Keep the normal incremental parser for typical documents. Large documents
// can otherwise spend a synchronous parse budget catching up on every edit
// after a long jump. Only feed complete lines surrounding the viewport to Lezer.
class WindowParser extends Parser {
  private parsed = new WeakMap<Tree, { start: number; end: number }>()
  private margins = new WeakMap<Tree, { left: number; right: number }>()
  constructor(readonly base: Parser) {
    super()
  }
  createParse(
    input: Input,
    fragments: readonly TreeFragment[],
    ranges: readonly { from: number; to: number }[],
  ): PartialParse {
    const cx = ParseContext.get()
    if (!cx || input.length < windowThreshold)
      return this.base.createParse(input, fragments, ranges)
    const { doc } = cx.state,
      vp = cx.viewport
    const a = doc.lineAt(Math.max(0, vp.from - 2800))
    const b = doc.lineAt(Math.min(doc.length, vp.to + 2800))
    let from = a.from,
      to = b.to
    for (
      let i = a.number - 1;
      i > 0 && a.number - i <= 30 && doc.line(i).length;
      i--
    )
      from = doc.line(i).from
    for (
      let i = b.number + 1;
      i <= doc.lines && i - b.number <= 30 && doc.line(i).length;
      i++
    )
      to = doc.line(i).to
    // ParseContext carries skipped ranges across changes. Register a margin
    // only when a prior tree fragment no longer covers it, so typing doesn't
    // enqueue two new skipped ranges on every keystroke.
    const first = fragments[0],
      last = fragments.at(-1)
    const margins = this.margins
    const left =
      first?.from === 0
        ? Math.min(first.to, margins.get(first.tree)?.left || 0)
        : 0
    const right =
      last?.to === input.length
        ? Math.min(input.length - last.from, margins.get(last.tree)?.right || 0)
        : 0
    const fence = containing(cx.state.field(fenceIndex).blocks, from)
    const nearby = [{ from, to }]
    // Lezer supports disjoint ranges, so include the original language line
    // without parsing the potentially huge intervening code.
    if (fence && fence.from < from) {
      const head = doc.lineAt(fence.from)
      nearby.unshift({ from: fence.from, to: head.to + 1 })
    }
    const base = this.base
    // A sparse tree only describes its old viewport. Restrict reuse to this
    // intersection so an unparsed gap can never be mistaken for blank text.
    const parsed = this.parsed
    const reuse: TreeFragment[] = []
    if (!fence && nearby.length === 1 && to - from <= 120000) {
      for (const fragment of fragments) {
        const extent = parsed.get(fragment.tree)
        if (!extent) continue
        const start = Math.max(
          from,
          fragment.from,
          extent.start - fragment.offset,
        )
        const end = Math.min(to, fragment.to, extent.end - fragment.offset)
        if (end - start < 128) continue
        reuse.push(
          new TreeFragment(
            start,
            end,
            fragment.tree,
            fragment.offset,
            true,
            true,
          ),
        )
      }
    }
    return {
      parsedPos: 0,
      stoppedAt: null,
      stopAt() {},
      advance() {
        if (from > left) cx.skipUntilInView(0, from)
        if (input.length - to > right) cx.skipUntilInView(to, input.length)
        // Extremely long unbroken lines are kept as plain editable text.
        const tree =
          to - from > 120000 ? base.parse('') : base.parse(input, reuse, nearby)
        const result = new Tree(
          tree.type,
          tree.children,
          tree.positions.map((pos) => pos + nearby[0].from),
          input.length,
        )
        margins.set(result, {
          left: Math.max(from, left),
          right: Math.max(input.length - to, right),
        })
        if (!fence && nearby.length === 1 && to - from <= 120000)
          parsed.set(result, { start: from, end: to })
        return result
      },
    }
  }
}
export function bounded(md: LanguageSupport) {
  return [
    fenceIndex,
    new Language(
      md.language.data,
      new WindowParser(md.language.parser),
      [],
      md.language.name,
    ),
    md.support,
  ]
}
