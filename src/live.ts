import { previewURL, releasePreview } from './preview'
import {
  closedBlock,
  resumeAfterBlock,
  BlockPreview,
  mathEnd,
  mathSource,
  inlineMath,
  bracketMathEnd,
  mathTooltip,
} from './math'
import { settings } from './ui'
import { displaySmart, smartLine } from './punctuation'
import { isPageBreak } from './pagebreak'
import { prefix as listPrefix } from './structure'
import { noteEvents } from './footnotes'
import { contents } from './navigation'
import { prepareMath } from './numbering'
import { htmlBlock, inlineHTML, renderHTML } from './html'
import { linkParts, type Media } from './media'
import { imageMeta } from './images'
import { FenceTools, codeMenu } from './writing'
import { viewImage } from './viewer'
import {
  StateField,
  StateEffect,
  type EditorState,
  type Range,
} from '@codemirror/state'
import {
  EditorView,
  ViewPlugin,
  WidgetType,
  BlockWrapper,
  Decoration,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { HighlightStyle, syntaxTree } from '@codemirror/language'
import { tags as t, highlightTree } from '@lezer/highlight'
import type { MarkdownConfig } from '@lezer/markdown'
import { call, ctx, emit, node } from './shared'
import { tableGrid } from './table'
import emojis from 'markdown-it-emoji/lib/data/full.mjs'

export const codeTheme = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: 'var(--pink)' },
  { tag: [t.number, t.bool, t.atom, t.typeName], color: 'var(--violet)' },
  { tag: [t.string, t.regexp, t.special(t.string)], color: 'var(--green)' },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.tagName],
    color: 'var(--blue)',
  },
  { tag: t.comment, color: 'var(--muted)', fontStyle: 'italic' },
])

const pairs = [
  ['$', '$', 'Formula'],
  ['==', '==', 'Marked'],
  ['<u>', '</u>', 'Underlined'],
  ['<kbd>', '</kbd>', 'Keyboard'],
]
const extensions = {
  Marked: { resolve: 'Marked' },
  Underlined: { resolve: 'Underlined' },
  Keyboard: { resolve: 'Keyboard' },
}
export const custom: MarkdownConfig = {
  defineNodes: [
    { name: 'PageMarker', block: true },
    { name: 'FrontMatter', block: true },
    { name: 'MathDisplay', block: true },
    ...pairs.map((p) => p[2]),
  ],
  parseBlock: [
    {
      name: 'PageMarker',
      before: 'HTMLBlock',
      parse(cx, line) {
        if (!isPageBreak(line.text)) return false
        const from = cx.lineStart
        cx.nextLine()
        cx.addElement(cx.elt('PageMarker', from, cx.prevLineEnd()))
        return true
      },
    },
    {
      name: 'FrontMatter',
      before: 'HorizontalRule',
      parse(cx, line) {
        if (
          cx.lineStart !== 0 ||
          line.text !== '---' ||
          !/^[\w-]+:/.test(cx.peekLine())
        )
          return false
        while (cx.nextLine())
          if (/^(---|\.\.\.)\s*$/.test(line.text)) {
            cx.nextLine()
            break
          }
        cx.addElement(cx.elt('FrontMatter', 0, cx.prevLineEnd()))
        return true
      },
    },
    {
      name: 'MathDisplay',
      parse(cx, line) {
        if (line.text.trim() !== '$$') return false
        const start = cx.lineStart
        while (cx.nextLine())
          if (line.text.trim() === '$$') {
            cx.nextLine()
            break
          }
        cx.addElement(cx.elt('MathDisplay', start, cx.prevLineEnd()))
        return true
      },
    },
    {
      // \[ ... \] display math, across lines or alone on one line.
      name: 'MathBracket',
      parse(cx, line) {
        const text = line.text.trim()
        if (!settings.latexMath || !text.startsWith('\\[')) return false
        const start = cx.lineStart
        if (/^\\\[[\s\S]*\\\]$/.test(text)) cx.nextLine()
        else if (text === '\\[') {
          while (cx.nextLine()) {
            if (line.text.trim() === '\\]') {
              cx.nextLine()
              break
            }
          }
        } else return false
        cx.addElement(cx.elt('MathDisplay', start, cx.prevLineEnd()))
        return true
      },
    },
  ],
  parseInline: [
    {
      name: 'MathBracket',
      before: 'Escape',
      parse(cx, ch, pos) {
        if (ch !== 92) return -1
        const end = bracketMathEnd(cx.text, pos - cx.offset)
        return end < 0
          ? -1
          : cx.addElement(cx.elt('Formula', pos, end + cx.offset + 2))
      },
    },
    {
      name: 'Extra',
      before: 'HTMLTag',
      parse(cx, ch, pos) {
        if (ch !== 36 && ch !== 61 && ch !== 60) return -1
        if (ch === 61 && cx.char(pos + 1) === 61) {
          if (cx.char(pos - 1) === 61 || cx.char(pos + 2) === 61) return -1
          return cx.addDelimiter(
            extensions.Marked,
            pos,
            pos + 2,
            !/\s/.test(cx.slice(pos + 2, pos + 3)),
            !/\s/.test(cx.slice(pos - 1, pos)),
          )
        }
        if (ch === 60) {
          const tag = /^<(\/?)(u|kbd)>/i.exec(cx.slice(pos, pos + 6))
          if (!tag) return -1
          return cx.addDelimiter(
            tag[2].toLowerCase() === 'u'
              ? extensions.Underlined
              : extensions.Keyboard,
            pos,
            pos + tag[0].length,
            !tag[1],
            !!tag[1],
          )
        }
        if (ch !== 36) return -1
        const end = mathEnd(cx.text, pos - cx.offset)
        return end < 0
          ? -1
          : cx.addElement(cx.elt('Formula', pos, end + cx.offset + 1))
      },
    },
  ],
}
const region = StateEffect.define<{ from: number; to: number }>()
const refresh = StateEffect.define<null>()
export const repaint = () => refresh.of(null)
class Rendered extends WidgetType {
  // Media elements that hold a preview URL, released with the widget.
  holders: HTMLElement[] = []
  destroy(el: HTMLElement) {
    if (this.kind === 'image') releasePreview(el)
    for (const m of this.holders) releasePreview(m)
  }
  constructor(
    readonly kind: string,
    readonly raw: string,
    readonly pos: number,
    readonly dir = ctx.dir,
    readonly root = '',
    readonly media?: Media,
    readonly headingRevision = ctx.headingRevision,
    readonly mathIndex = ctx.math,
  ) {
    super()
  }
  eq(other: Rendered) {
    return (
      (this.kind !== 'toc' || this.headingRevision === other.headingRevision) &&
      // Equation numbers and references come from the document-wide index.
      ((this.kind !== 'math' && this.kind !== 'formula') ||
        this.mathIndex === other.mathIndex) &&
      this.kind === other.kind &&
      this.raw === other.raw &&
      (this.kind === 'image' ||
        this.kind === 'toc' ||
        this.pos === other.pos) &&
      this.dir === other.dir &&
      this.root === other.root &&
      this.media?.url === other.media?.url &&
      this.media?.title === other.media?.title
    )
  }
  updateDOM(el: HTMLElement) {
    if (this.kind !== 'toc' || !el.classList.contains('toc')) return false
    contents(el)
    return true
  }
  toDOM(view: EditorView) {
    const { pos, raw, kind } = this
    const el = node('span', 'widget ' + kind)
    const currentPosition = () =>
      el.isConnected && kind !== 'math' && kind !== 'diagram'
        ? view.posAtDOM(el)
        : pos
    const reveal = () => {
      const offset =
        kind === 'math' || kind === 'diagram'
          ? raw.indexOf('\n') + 1
          : kind === 'formula' && raw.startsWith('\\(')
            ? 2
            : 1
      view.dispatch({ selection: { anchor: currentPosition() + offset } })
      view.focus()
    }
    el.onmousedown = (e) => {
      e.preventDefault()
      reveal()
    }
    if (kind === 'html' || kind === 'media') {
      this.holders = []
      const box = renderHTML(raw, this.dir, this.root, this.holders)
      el.append(...box.childNodes)
      // Links, toggles and players keep working; the rest enters the source.
      // Preventing the default keeps the caret from landing inside the block.
      const interactive = (e: MouseEvent) =>
        (e.target as HTMLElement).closest('a, summary, video, audio')
      el.onmousedown = (e) => {
        e.preventDefault()
        if (interactive(e)) e.stopPropagation()
        else reveal()
      }
      el.onclick = (e) => {
        const target = interactive(e)
        if (!target) return
        e.stopPropagation()
        const link = target.closest('a')
        if (link?.getAttribute('href')) {
          e.preventDefault()
          // Links follow the Markdown rule: Ctrl or ⌘ click opens them.
          if (e.ctrlKey || e.metaKey) emit('linkTo', link.getAttribute('href'))
          else reveal()
        }
      }
      return el
    }
    if (kind === 'check') {
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.setAttribute('aria-label', '切换任务完成状态')
      box.checked = /x/i.test(raw)
      el.onmousedown = (e) => e.preventDefault()
      box.onchange = () => {
        const pos = currentPosition()
        view.dispatch({
          changes: {
            from: pos + 1,
            to: pos + 2,
            insert: box.checked ? 'x' : ' ',
          },
          userEvent: 'input',
        })
        view.focus()
      }
      el.append(box)
    } else if (kind === 'table') {
      return tableGrid(raw, view, pos)
    } else if (kind === 'image') {
      const media = this.media!
      const url = media.url
      const img = new Image()
      img.alt = media.label || '图片'
      if (media.width) img.style.width = media.width
      if (media.height) img.style.height = media.height
      if (media.zoom) img.style.zoom = media.zoom
      el.textContent = img.alt
      el.title = media.title || url
      el.onmousedown = (e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        // Modified clicks enter the Markdown instead of opening the viewer.
        if (e.ctrlKey || e.metaKey || e.shiftKey) reveal()
      }
      el.onclick = (e) => {
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return
        e.preventDefault()
        const image = el.querySelector('img')
        // Without a loaded picture, editing the source is the useful action.
        if (image?.getAttribute('src'))
          viewImage(image, view, reveal, media.label)
        else reveal()
      }
      el.oncontextmenu = (e) => {
        e.preventDefault()
        e.stopPropagation()
        emit('inspect', currentPosition())
      }
      img.decoding = 'async'

      img.onload = () => {
        if (!el.isConnected) return
        el.replaceChildren(img)
        view.requestMeasure()
      }
      if (/^data:image\//i.test(url)) img.src = url
      else if (/^https?:/i.test(url))
        el.textContent = '[网络图片 · ' + img.alt + ']'
      else {
        const fail = () => {
          el.textContent = '[无法读取图片 · ' + img.alt + ']'
        }
        img.onerror = fail
        previewURL(el, this.dir, url, this.root)
          .then((src) => {
            if (src) img.src = src
          })
          .catch(fail)
      }
    } else if (kind === 'math' || kind === 'formula') {
      el.textContent = raw
      import('katex').then(({ default: k }) => {
        const block = kind === 'math'
        if (!el.isConnected) return
        k.render(
          prepareMath(
            block ? mathSource(raw) : inlineMath(raw),
            ctx.math,
            block ? pos : undefined,
          ),
          el,
          {
            throwOnError: false,
            displayMode: block,
            trust: false,
            maxExpand: 500,
            maxSize: 30,
          },
        )
        view.requestMeasure()
      })
    } else if (kind === 'diagram') {
      el.textContent = raw
      import('./diagram').then(async ({ diagram }) => {
        if (el.isConnected) {
          await diagram(el, raw.split('\n').slice(1, -1).join('\n'))
          view.requestMeasure()
        }
      })
    } else if (kind === 'pageBreak') el.textContent = '分页符'
    else if (kind === 'comment') el.textContent = '注释'
    else if (kind === 'break') el.append(document.createElement('br'))
    else if (kind === 'entity') {
      const tpl = document.createElement('template')
      tpl.innerHTML = raw
      el.textContent = tpl.content.textContent || raw
    } else if (kind === 'toc') {
      contents(el)
    } else if (kind === 'number') el.textContent = raw.trim()
    else if (kind === 'bullet') el.textContent = '•'
    else if (kind === 'emoji') el.textContent = emojis[raw.slice(1, -1)]
    return el
  }
}
const codeScroll = BlockWrapper.create({
  tagName: 'div',
  attributes: { class: 'codeScroll', spellcheck: 'false' },
})
function blocks(s: EditorState, from: number, to: number) {
  const wrappers: Range<BlockWrapper>[] = []
  const out: Range<Decoration>[] = []
  let interactive = false
  if (!ctx.source)
    syntaxTree(s).iterate({
      from,
      to,
      enter(n) {
        const { name, from: a, to: b } = n
        if (
          ![
            'Table',
            'MathDisplay',
            'FencedCode',
            'HTMLBlock',
            'CommentBlock',
          ].includes(name)
        )
          return (
            name === 'Document' ||
            name === 'BulletList' ||
            name === 'OrderedList' ||
            name === 'ListItem' ||
            name === 'Blockquote'
          )
        if (name === 'FencedCode') {
          const first = s.doc.lineAt(a)
          const special = /^(?:`{3,}|~{3,})(mermaid|math)[ \t]*$/i.exec(
            first.text.trimStart(),
          )
          if (!(
            special &&
            (special[1].toLowerCase() === 'mermaid' || settings.latexMath)
          )) {
            if (!settings.codeWrap) {
              // Leave both fence markers outside the scroller so the language
              // picker stays put, even at the end of a very long line.
              const last = s.doc.lineAt(b)
              // A block wrapper includes the line that starts at its end, so
              // stop before the closing fence's line start to keep it outside.
              const start = first.to + 1,
                end =
                  n.node.getChildren('CodeMark').length >= 2 ? last.from - 1 : b
              if (start < end) wrappers.push(codeScroll.range(start, end))
            }
            return false
          }
        }
        if (b - a > 100000) return false
        const raw = s.sliceDoc(a, b),
          pos = s.selection.main.head
        let kind = ''
        const fence =
          name === 'FencedCode'
            ? /^(?:`{3,}|~{3,})(mermaid|math)[ \t]*\n/i.exec(raw)
            : null
        if (name === 'Table') kind = 'table'
        else if (
          name === 'MathDisplay' &&
          /(?:\$\$|\\\])$/.test(raw.trimEnd()) &&
          raw.length > 4
        )
          kind = 'math'
        else if (
          fence &&
          n.node.getChildren('CodeMark').length >= 2 &&
          (fence[1].toLowerCase() !== 'math' || settings.latexMath)
        )
          kind = fence[1].toLowerCase() === 'mermaid' ? 'diagram' : 'math'
        else if (name === 'HTMLBlock' || name === 'CommentBlock') {
          // Invisible tags such as script and style stay as source.
          const html = htmlBlock(raw)
          if (html) kind = html
        }
        if (kind) interactive = true
        if (
          kind &&
          (pos <= a ||
            pos > b ||
            (pos === b &&
              (kind === 'table' || s.field(closedBlock, false) === b)))
        ) {
          // Keep an editable line after a final block. Chromium can otherwise move IME input to the preceding paragraph.
          const tail =
            s.field(closedBlock, false) === b && pos === b && b === s.doc.length
          const edge = tail ? s.doc.lineAt(b).from : b
          out.push(
            kind === 'hidden'
              ? // Take the line break too, so a dropped closer leaves no gap.
                Decoration.replace({ block: true }).range(
                  a,
                  edge +
                    (!tail &&
                    edge < s.doc.length &&
                    s.doc.sliceString(edge, edge + 1) === '\n'
                      ? 1
                      : 0),
                )
              : Decoration.replace({
                  widget: new Rendered(kind, raw, a),
                  block: true,
                }).range(a, edge),
          )
          if (tail) out.push(Decoration.replace({}).range(edge, b))
        } else if (
          settings.mathPreview &&
          s.selection.main.empty &&
          (kind === 'math' || kind === 'diagram')
        ) {
          out.push(
            Decoration.widget({
              widget: new BlockPreview(kind, raw, a),
              block: true,
              side: 1,
            }).range(b),
          )
        }
        return false
      },
    })
  return {
    from,
    to,
    interactive,
    wrappers: BlockWrapper.set(wrappers, true),
    deco: Decoration.set(out, true),
  }
}
const blockField = StateField.define<{
  from: number
  to: number
  deco: DecorationSet
  interactive: boolean
  wrappers: ReturnType<typeof BlockWrapper.set>
}>({
  create: (s) => blocks(s, 0, Math.min(5000, s.doc.length)),
  update(v, tr) {
    let { from, to } = v,
      redraw = false
    for (const e of tr.effects) {
      if (e.is(region)) {
        from = e.value.from
        to = e.value.to
        redraw = true
      }
      if (e.is(refresh)) redraw = true
    }
    if (tr.docChanged) {
      from = tr.changes.mapPos(from)
      to = tr.changes.mapPos(to, 1)
    }
    if (
      !redraw &&
      !tr.docChanged &&
      (!tr.selection || !v.interactive) &&
      syntaxTree(tr.state) === syntaxTree(tr.startState)
    )
      return v
    return blocks(tr.state, from, to)
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.deco),
    EditorView.blockWrappers.from(f, (v) => v.wrappers),
  ],
})
const styles = {
  StrongEmphasis: 'bold',
  Emphasis: 'italic',
  Strikethrough: 'strike',
  InlineCode: 'inlineCode',
  Superscript: 'sup',
  Subscript: 'sub',
  Underlined: 'under',
  Marked: 'highlight',
  Keyboard: 'inlineCode',
}
// These instances are immutable. Only decorations with document-specific
// attributes or widgets need to be allocated on every viewport change.
const plainMarks = new Map<string, Decoration>()
const plainLines = new Map<string, Decoration>()
const hiddenSyntax = Decoration.replace({})
function shared(cache: Map<string, Decoration>, cls: string) {
  let d = cache.get(cls)
  if (!d) {
    d =
      cache === plainMarks
        ? Decoration.mark({
            class: cls,
            attributes:
              cls === 'inlineCode' ? { spellcheck: 'false' } : undefined,
          })
        : Decoration.line({
            class: cls,
            attributes: cls.includes('fenced')
              ? { spellcheck: 'false' }
              : undefined,
          })
    cache.set(cls, d)
  }
  return d
}
function inline(view: EditorView, visible = view.visibleRanges) {
  if (ctx.source) return Decoration.none
  const ranges: Range<Decoration>[] = []
  const s = view.state,
    doc = s.doc,
    sel = s.selection.main
  const cursor = sel.head,
    tree = syntaxTree(s)
  const smart = displaySmart()
  const lineClasses = new Map<number, string>()
  function line(pos: number, cls: string) {
    const at = doc.lineAt(pos).from
    const cur = lineClasses.get(at)
    if (!cur) lineClasses.set(at, cls)
    else if (cur !== cls && !cur.split(' ').includes(cls))
      lineClasses.set(at, cur + ' ' + cls)
  }
  const mark = (
    from: number,
    to: number,
    cls: string,
    attributes?: Record<string, string>,
  ) => {
    if (to > from)
      ranges.push(
        (attributes
          ? Decoration.mark({ class: cls, attributes })
          : shared(plainMarks, cls)
        ).range(from, to),
      )
  }
  function hide(from: number, to: number, kind = '', media?: Media) {
    if (to <= from || doc.lineAt(from).number !== doc.lineAt(to).number) return
    const widget = kind
      ? new Rendered(
          kind,
          s.sliceDoc(from, to),
          from,
          ctx.dir,
          kind === 'image' ? imageMeta(doc.sliceString(0, 8192)).root : '',
          media,
        )
      : undefined
    ranges.push(
      (widget ? Decoration.replace({ widget }) : hiddenSyntax).range(from, to),
    )
  }
  let rootUrl = ''
  const mediaRoot = () => (rootUrl ||= imageMeta(doc.sliceString(0, 8192)).root)
  const replaceHTML = (from: number, to: number, kind: string, raw: string) =>
    kind
      ? Decoration.replace({
          widget: new Rendered(kind, raw, from, ctx.dir, mediaRoot()),
        })
      : hiddenSyntax
  let focusFrom = sel.from,
    focusTo = sel.to
  if (ctx.focus && sel.empty) {
    const side = doc.lineAt(cursor).from === cursor ? 1 : -1
    for (let n = tree.resolve(cursor, side); n; n = n.parent!) {
      if (
        [
          'Paragraph',
          'FencedCode',
          'CodeBlock',
          'MathDisplay',
          'FrontMatter',
          'SetextHeading1',
          'SetextHeading2',
        ].includes(n.name)
      ) {
        focusFrom = n.from
        focusTo = n.to
        break
      }
    }
  }
  for (const range of visible) {
    // CodeMirror's stock highlighter walks the entire visible syntax tree on
    // each edit. In live mode prose already has its own decoration pass.
    let needsColor = false
    const min = doc.lineAt(range.from).number,
      max = doc.lineAt(range.to).number
    for (let i = min; i <= max; i++) {
      const l = doc.line(i)
      if (smart && l.length) smartLine(s, tree, l.from, l.text, ranges)
      if (ctx.focus && focusTo >= l.from && focusFrom <= l.to)
        line(l.from, 'focused')
      if (!l.length) line(l.from, 'gap')
    }
    tree.iterate({
      ...range,
      enter(n) {
        const { name, from, to } = n
        if (
          name === 'FencedCode' ||
          name === 'CodeBlock' ||
          name === 'HTMLBlock' ||
          name === 'HTMLTag' ||
          name === 'Comment' ||
          name === 'CommentBlock' ||
          name === 'LinkTitle' ||
          name === 'TaskMarker'
        )
          needsColor = true
        const active = cursor >= from && cursor <= to
        // Skip structural markers already handled by their parent.
        if (name === 'Document' || (name === 'Paragraph' && to - from !== 5))
          return
        const l = doc.lineAt(from),
          here = cursor >= l.from && cursor <= l.to
        if (name === 'MathDisplay') {
          if (active) {
            const end = doc.lineAt(to)
            for (
              let i = Math.max(min, l.number);
              i <= Math.min(max, end.number);
              i++
            ) {
              const a = doc.line(i)
              line(a.from, 'mathSource')
              if (
                i === l.number ||
                (i === end.number &&
                  (a.text.trim() === '$$' || a.text.trim() === '\\]'))
              )
                line(a.from, 'mathMark')
            }
          }
          return false
        }
        if (name === 'Table') return false
        if (
          name === 'FencedCode' ||
          name === 'CodeBlock' ||
          name === 'FrontMatter'
        ) {
          const last = doc.lineAt(to)
          for (
            let i = Math.max(min, l.number);
            i <= Math.min(max, last.number);
            i++
          ) {
            const a = doc.line(i)
            line(a.from, 'fenced')
            if (name === 'FencedCode' && i > l.number && i < last.number) {
              ranges.push(
                Decoration.line({
                  attributes: { 'data-code-line': String(i - l.number) },
                }).range(a.from),
              )
            }
            if (
              name === 'FencedCode' &&
              i === last.number &&
              i !== l.number &&
              /^\s*(`{3,}|~{3,})\s*$/.test(a.text)
            ) {
              const lang = l.text
                .replace(/^\s*(`{3,}|~{3,})/, '')
                .trim()
                .split(/\s+/)[0]
              ranges.push(
                Decoration.widget({
                  widget: new FenceTools(l.from, lang),
                  side: 1,
                }).range(a.to),
              )
            }
            if (i === l.number || i === last.number) {
              line(a.from, i === l.number ? 'fenceTop' : 'fenceBottom')
              if (
                !here &&
                i === l.number &&
                name === 'FencedCode' &&
                /^\s*(`{3,}|~{3,})\s*$/.test(last.text) &&
                last.number !== l.number
              )
                hide(a.from, a.to)
              if (
                cursor !== a.from &&
                i === last.number &&
                i !== l.number &&
                name === 'FencedCode' &&
                /^\s*(`{3,}|~{3,})\s*$/.test(a.text) &&
                !(cursor > a.from && cursor <= a.to)
              )
                hide(a.from, a.to)
            }
          }
          return false
        }
        if (name === 'SetextHeading1' || name === 'SetextHeading2') {
          line(from, 'h' + name.slice(-1))
          if (!active) {
            const under = doc.lineAt(to)
            hide(under.from, under.to)
            line(under.from, 'gap')
          }
        } else if (/^ATXHeading/.test(name)) {
          line(from, 'h' + name.slice(-1))
          const prefix = l.text.match(/^\s*#+[ \t]*/)?.[0]
          if (prefix) {
            if (here && cursor < l.from + prefix.length)
              mark(l.from, l.from + prefix.length, 'syntax')
            else hide(l.from, l.from + prefix.length)
          }
        } else if (name === 'QuoteMark') {
          line(from, 'quote')
          const alert = /^>\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]/i.exec(
            l.text,
          )
          if (alert) {
            line(from, 'alert ' + alert[1].toLowerCase())
            mark(
              l.from + alert[0].indexOf('['),
              l.from + alert[0].length,
              'bold',
            )
          }
          if (!here) hide(from, to + (s.sliceDoc(to, to + 1) === ' ' ? 1 : 0))
          else mark(from, to, 'syntax')
        } else if (name === 'ListMark') {
          line(from, 'list')
          const p = listPrefix(l.text)
          if (p.start + l.from !== from || !p.kind) return
          if (here && cursor < l.from + p.body) {
            mark(from, l.from + p.body, 'syntax')
            return
          }
          let depth = 0
          for (
            let ancestor = n.node.parent;
            ancestor;
            ancestor = ancestor.parent
          )
            if (ancestor.name === 'ListItem') depth++
          const lead = Math.max(1.95, 0.63 * p.marker.length + 0.64)
          const indent = 1.75 * Math.min(8, Math.max(0, depth - 1))
          ranges.push(
            Decoration.line({
              class: 'hanging level' + Math.min(depth, 3),
              attributes: {
                style: '--lead:' + lead + 'em;--nest:' + indent + 'em',
              },
            }).range(l.from),
          )
          if (from > l.from + p.quote.length)
            hide(l.from + p.quote.length, from)
          if (p.kind === 'task') {
            const start = from + p.width
            hide(from, start)
            hide(start, l.from + p.body, 'check')
            if (p.check !== ' ') mark(l.from + p.body, l.to, 'completed')
          } else
            hide(from, l.from + p.body, p.kind === 'ol' ? 'number' : 'bullet')
        } else if (name === 'TaskMarker') {
          return false
        } else if (name === 'PageMarker') {
          if (!here) hide(from, to, 'pageBreak')
        } else if (name === 'HorizontalRule') {
          if (!here) hide(from, to, 'rule')
        } else if (name === 'FootnoteDefinition') {
          line(from, 'noteLine')
        } else if (name === 'FootnoteMark') {
          if (!here) {
            const key = s.sliceDoc(from, to).match(/\[\^([^\]]+)\]/)?.[1] || ''
            const start = from + s.sliceDoc(from, to).indexOf('[')
            mark(start + 2, start + 2 + key.length, 'noteLabel', {
              'data-note-back': key,
              title: '返回正文引用',
            })
            hide(start, start + 2)
            hide(start + 2 + key.length, to)
          }
          return false
        } else if (name === 'FootnoteReference') {
          mark(from + 2, to - 1, 'sup link noteRef', {
            'data-note': s.sliceDoc(from + 2, to - 1),
          })
          if (cursor <= from || cursor >= to) {
            hide(from, from + 2)
            hide(to - 1, to)
          }
          return false
        } else if (name === 'LinkReference') {
          line(from, 'reference')
          return false
        } else if (name === 'HTMLTag') {
          const pieces = inlineHTML(
            doc,
            n.node,
            cursor,
            mediaRoot(),
            replaceHTML,
          )
          if (pieces) {
            ranges.push(...pieces)
            return false
          }
          // Images keep their own path, which also validates the attributes.
          const info = linkParts(doc, n.node, ctx.refs)
          if (info?.image && (cursor <= from || cursor >= to))
            hide(from, to, 'image', info)
          return false
        } else if (name === 'Entity') {
          if (!active) hide(from, to, 'entity')
          return false
        } else if (name === 'Comment') {
          if (!active) hide(from, to)
          return false
        } else if (
          name === 'Image' ||
          name === 'HTMLBlock' ||
          name === 'Link' ||
          name === 'Autolink' ||
          name === 'URL'
        ) {
          if (name === 'Link') {
            const raw = s.sliceDoc(from, to)
            if (/^\[\^[^\]]+\]$/.test(raw) && !active) {
              mark(from + 2, to - 1, 'sup link', { 'data-href': '#' + raw })
              hide(from, from + 2)
              hide(to - 1, to)
              return false
            }
          }
          if (
            name === 'URL' &&
            ['Link', 'Autolink', 'Image'].includes(n.node.parent?.name || '')
          )
            return false
          const info = linkParts(doc, n.node, ctx.refs)
          if (!info) return false
          if (info.image) {
            if (cursor <= from || cursor >= to) hide(from, to, 'image', info)
            return false
          }
          const start = name === 'URL' ? from : from + 1
          const end = start + info.label.length
          mark(start, end, 'link', {
            'data-href': info.url,
            'data-position': '',
            title: info.title || info.url,
          })
          if (!active) {
            hide(from, start)
            hide(end, to)
          }
          return name === 'Link'
        } else if (name === 'Formula') {
          if (cursor <= from || cursor >= to) hide(from, to, 'formula')
          else mark(from, to, 'inlineMathSource')
        } else if (
          name === 'Emoji' &&
          !active &&
          emojis[s.sliceDoc(from + 1, to - 1)]
        )
          hide(from, to, 'emoji')
        else if (
          name === 'Paragraph' &&
          !active &&
          to - from === 5 &&
          s.sliceDoc(from, to).toLowerCase() === '[toc]'
        ) {
          hide(from, to, 'toc')
          return false
        } else if (Object.hasOwn(styles, name)) {
          const pair = pairs.find((p) => p[2] === name)
          const a = pair
            ? from + pair[0].length
            : (n.node.firstChild?.to ?? from)
          const b = pair ? to - pair[1].length : (n.node.lastChild?.from ?? to)
          mark(a, b, styles[name])
          if (!active) {
            hide(from, a)
            hide(b, to)
          } else {
            mark(from, a, 'syntax')
            mark(b, to, 'syntax')
          }
        }
      },
    })
    if (needsColor)
      highlightTree(
        tree,
        codeTheme,
        (from, to, cls) => mark(from, to, cls),
        range.from,
        range.to,
      )
  }
  lineClasses.forEach((cs, p) => ranges.push(shared(plainLines, cs).range(p)))
  return Decoration.set(ranges, true)
}
// A standalone paragraph or ATX heading cannot change a neighbouring
// block while it remains a single line of the same type. Check both trees
// before reusing anything, including when deleting the last Markdown mark.
function isolatedLine(s: EditorState) {
  const sel = s.selection.main
  if (!sel.empty || s.selection.ranges.length !== 1) return
  const l = s.doc.lineAt(sel.head)
  if (!l.length || l.length > 8192) return
  let n = syntaxTree(s).resolve(l.from, 1)
  while (n.parent && n.parent.name !== 'Document') n = n.parent
  if (
    n.from !== l.from ||
    n.to !== l.to ||
    (n.name !== 'Paragraph' && !n.name.startsWith('ATXHeading'))
  )
    return
  let plain = false
  if (n.name === 'Paragraph')
    plain = !n.firstChild && !(l.length === 5 && /^\[toc\]$/i.test(l.text))
  else {
    // Changing '# ' or moving across its boundary reveals the markup.
    const prefix = l.text.match(/^#{1,6}[ \t]+/)?.[0]
    if (!prefix || sel.head < l.from + prefix.length) return
    plain = n.firstChild?.name === 'HeaderMark' && !n.firstChild.nextSibling
    return { from: l.from, to: l.to, kind: n.name, plain, prefix }
  }
  return { from: l.from, to: l.to, kind: n.name, plain, prefix: '' }
}
const plugin = ViewPlugin.fromClass(
  class {
    decorations = Decoration.none
    margin?: { from: number; to: number }
    constructor(view: EditorView) {
      this.draw(view)
    }
    draw(view: EditorView) {
      this.margin = undefined
      const { doc } = view.state,
        ranges = view.visibleRanges
      // Share one decorated window across consecutive scroll steps. Keep
      // CodeMirror's exact ranges for folded content and clipped long lines.
      if (ranges.length === 1 && doc.length > 12000) {
        const { from, to } = ranges[0]
        const start = doc.lineAt(from),
          end = doc.lineAt(to)
        if (start.from === from && end.to === to) {
          const a = doc.line(Math.max(1, start.number - 16)).from
          const b = doc.line(Math.min(doc.lines, end.number + 16)).to
          if (from - a <= 1400 && b - to <= 1400) {
            this.margin = { from: a, to: b }
            this.decorations = inline(view, [this.margin])
            return
          }
        }
      }
      if (
        ranges.length === 1 &&
        doc.lineAt(ranges[0].from).from === ranges[0].from &&
        doc.lineAt(ranges[0].to).to === ranges[0].to
      )
        this.margin = { ...ranges[0] }
      this.decorations = inline(view)
    }
    reusePlain(u: ViewUpdate) {
      if (
        !this.margin ||
        ctx.focus ||
        displaySmart() ||
        u.view.visibleRanges.length !== 1
      )
        return false
      const next = isolatedLine(u.state)
      if (!next) return false
      const prev = isolatedLine(u.startState)
      if (
        !prev ||
        prev.from !== next.from ||
        prev.kind !== next.kind ||
        prev.prefix !== next.prefix
      )
        return false
      if (!u.docChanged)
        return (
          prev.plain &&
          next.plain &&
          syntaxTree(u.startState) === syntaxTree(u.state)
        )
      if (prev.from < this.margin.from || prev.to > this.margin.to) return false
      let safe = true
      u.changes.iterChangedRanges((a, b) => {
        if (a < prev.from + prev.prefix.length || b > prev.to) safe = false
      })
      const diff = next.to - prev.to
      if (diff) {
        // The language picker at a closing fence still captures the start
        // of the block. Other inline widgets resolve their position on use.
        this.decorations.between(prev.to, this.margin.to, (_a, _b, d) => {
          if (d.spec.widget instanceof FenceTools) {
            safe = false
            return false
          }
        })
      }
      const range = u.view.visibleRanges[0]
      if (
        !safe ||
        range.from < this.margin.from ||
        range.to > this.margin.to + diff
      )
        return false
      this.margin.to += diff
      if (diff) this.decorations = this.decorations.map(u.changes)
      if (!next.plain || !prev.plain) {
        const add: Range<Decoration>[] = []
        const { from, to } = next
        inline(u.view, [{ from, to }]).between(from, to, (a, b, d) => {
          add.push(d.range(a, b))
        })
        this.decorations = this.decorations.update({
          filterFrom: from,
          filterTo: to,
          filter: (a, b) => b < from || a > to,
          add,
          sort: true,
        })
      }
      return true
    }
    update(u: ViewUpdate) {
      const range = u.view.visibleRanges[0]
      const refreshed = u.transactions.some((t) =>
        t.effects.some((e) => e.is(refresh)),
      )
      const moved =
        u.viewportChanged &&
        (!this.margin ||
          u.view.visibleRanges.length !== 1 ||
          range.from < this.margin.from ||
          range.to > this.margin.to)
      if (
        refreshed ||
        (!u.docChanged && moved) ||
        ((u.docChanged ||
          u.selectionSet ||
          syntaxTree(u.startState) !== syntaxTree(u.state)) &&
          !this.reusePlain(u))
      )
        this.draw(u.view)
      if (u.viewportChanged) {
        const v = u.view
        queueMicrotask(() => {
          const { from, to } = v.viewport,
            old = v.state.field(blockField, false)
          if (
            old &&
            (from < old.from ||
              to > old.to ||
              old.to - old.from > to - from + 20000)
          )
            v.dispatch({
              effects: region.of({
                from: Math.max(0, from - 2000),
                to: Math.min(v.state.doc.length, to + 2000),
              }),
            })
        })
      }
    }
  },
  { decorations: (p) => p.decorations },
)
const revealCodeCursor = EditorView.updateListener.of((u) => {
  if (
    settings.codeWrap ||
    !(
      u.docChanged ||
      u.selectionSet ||
      u.focusChanged ||
      u.transactions.some((t) => t.effects.some((e) => e.is(refresh)))
    )
  )
    return
  u.view.requestMeasure({
    key: revealCodeCursor,
    read(v) {
      const { head } = v.state.selection.main
      if (
        ctx.source ||
        settings.codeWrap ||
        head < v.viewport.from ||
        head > v.viewport.to
      )
        return
      const { node } = v.domAtPos(head)
      const box = (
        node.nodeType === 1 ? (node as Element) : node.parentElement
      )?.closest<HTMLElement>('.codeScroll')
      if (!box) return
      const cursor = v.coordsAtPos(head)
      if (!cursor) return
      const bounds = box.getBoundingClientRect()
      const padding = settings.codeNumbers ? 62 : 18
      const dx =
        cursor.left < bounds.left + padding
          ? cursor.left - bounds.left - padding
          : Math.max(0, cursor.right - bounds.right + 18)
      if (Math.abs(dx) > 0.5) return { box, dx }
    },
    write(value) {
      if (value) value.box.scrollLeft += value.dx
    },
  })
})
export const live = [
  revealCodeCursor,
  EditorView.styleModule.of(codeTheme.module!),
  noteEvents,
  mathTooltip,
  closedBlock,
  resumeAfterBlock,
  blockField,
  plugin,
  EditorView.domEventHandlers({
    mousedown(e) {
      if (e.button !== 2 && !e.ctrlKey && !e.metaKey) return false
      return !!(e.target as HTMLElement).closest('[data-href]')
    },
    contextmenu(e, view) {
      if ((e.target as Element).closest('.fenced')) {
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
        if (pos != null && codeMenu(view, pos, e.clientX, e.clientY, true))
          return true
      }
      const link = (e.target as HTMLElement).closest<HTMLElement>(
        '[data-position]',
      )
      if (!link) return false
      emit('inspect', view.posAtDOM(link))
      return true
    },
    click(e) {
      const link = (e.target as HTMLElement).closest<HTMLElement>('[data-href]')
      if (link && (e.ctrlKey || e.metaKey)) {
        emit('linkTo', link.dataset.href)
        return true
      }
      return false
    },
  }),
]
