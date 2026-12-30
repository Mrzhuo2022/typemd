import { smartTypography } from './punctuation'
import { mediaRules } from './media'
import type { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import MarkdownIt from 'markdown-it'
import mark from 'markdown-it-mark'
import sub from 'markdown-it-sub'
import sup from 'markdown-it-sup'
import { full as emoji } from 'markdown-it-emoji'
import clean from 'dompurify'
import { ctx, emit, notice } from './shared'
import { settings } from './ui'
import { toMarkdown } from './paste'
import { containing, fenceIndex } from './fences'

const internal = 'text/x-typemd-markdown'
let md: InstanceType<typeof MarkdownIt>
function literal(state: EditorState) {
  if (ctx.source) return true
  const { from, to } = state.selection.main
  const hit = containing(
    state.field(fenceIndex).blocks,
    state.doc.lineAt(from).from,
  )
  if (hit && to <= hit.to && from > hit.from) return true
  for (const bias of [1, -1] as const) {
    for (let n = syntaxTree(state).resolve(from, bias); n; n = n.parent!) {
      if (to > n.to) continue
      if (
        [
          'FencedCode',
          'MathDisplay',
          'InlineCode',
          'Formula',
          'CodeBlock',
          'FrontMatter',
          'URL',
          'LinkTitle',
        ].includes(n.name) &&
        ((n.from < from && from < n.to) ||
          ['URL', 'CodeBlock', 'LinkTitle'].includes(n.name))
      )
        return true
    }
  }
  return false
}

function flavors(source: string) {
  md ??= new MarkdownIt({ html: true, linkify: true, breaks: true })
    .use(mediaRules)
    .use(mark)
    .use(sub)
    .use(sup)
    .use(emoji)
    .use(smartTypography)
  const tree = clean.sanitize(md.render(source), { RETURN_DOM: true })
  if (!tree) throw Error('Invalid clipboard content')
  if (!settings.copyUnstyled) {
    const css = getComputedStyle(document.body)
    const style = (selector: string, values: Record<string, string>) => {
      tree
        .querySelectorAll<HTMLElement>(selector)
        .forEach((el) => Object.assign(el.style, values))
    }
    style('a', { color: css.getPropertyValue('--blue') })
    style('pre,code', {
      backgroundColor: css.getPropertyValue('--code'),
      fontFamily: 'monospace',
    })
    style('blockquote', {
      borderLeft: '3px solid ' + css.getPropertyValue('--border'),
      paddingLeft: '12px',
    })
    style('table', { borderCollapse: 'collapse' })
    style('th,td', {
      border: '1px solid ' + css.getPropertyValue('--border'),
      padding: '5px 9px',
    })
  }
  const html = tree.innerHTML
  // Read the inert DOM, keeping line breaks and cells in plain text.
  for (const img of tree.querySelectorAll('img')) img.replaceWith(img.alt)
  for (const br of tree.querySelectorAll('br')) br.replaceWith('\n')
  for (const td of tree.querySelectorAll(
    'td:not(:last-child),th:not(:last-child)',
  ))
    td.append('\t')
  for (const li of tree.querySelectorAll('li')) {
    const list = li.parentElement
    const marker =
      list?.tagName === 'OL'
        ? String(
            (Number(list.getAttribute('start')) || 1) +
              Array.prototype.indexOf.call(list.children, li),
          ) + '. '
        : '• '
    li.prepend(marker)
  }
  const plain = Array.from(
    tree.children,
    (el) => el.textContent?.trimEnd() || '',
  )
    .join('\n\n')
    .replace(/\n[ \t]*\n[ \t]*\n+/g, '\n\n')
  const left = source.match(/^[ \t]*/)?.[0] || ''
  const right = source.match(/[ \t\n]*$/)?.[0] || ''
  return { html, plain: plain ? left + plain + right : source }
}

// Rendered text without Markdown markup, for "copy as plain text". Code and
// source mode keep their literal characters. Without a selection the whole
// document is rendered, regardless of where the cursor is.
export function plainText(state: EditorState, from = 0, to = state.doc.length) {
  const source = state.sliceDoc(from, to)
  if (!source || ctx.source) return source
  const sel = state.selection.main
  if (sel.from === from && sel.to === to && literal(state)) return source
  try {
    return flavors(source).plain
  } catch {
    return source
  }
}

function copy(e: ClipboardEvent, view: EditorView) {
  const data = e.clipboardData,
    s = view.state,
    { from, to, empty } = s.selection.main
  if (!data || empty || s.selection.ranges.length !== 1) return false
  const source = s.sliceDoc(from, to)
  data.clearData()
  data.setData('text/plain', source)
  if (!literal(s) && source.length <= 1000000) {
    try {
      const { plain, html } = flavors(source)
      data.setData('text/html', html)
      data.setData(internal, source)
      if (!settings.copyMarkdown) data.setData('text/plain', plain)
    } catch {
      notice('已改为复制 Markdown 原文')
    }
  }
  if (e.type === 'cut' && !s.readOnly)
    view.dispatch({
      changes: { from, to },
      selection: { anchor: from },
      userEvent: 'delete.cut',
      scrollIntoView: true,
    })
  return true
}
export const clipboardEvents = EditorView.domEventHandlers({
  copy,
  cut: copy,
  paste(e, view) {
    const data = e.clipboardData
    if (!data || view.state.readOnly) return false
    const plain = data.getData('text/plain')
    if (literal(view.state)) return false
    const local = data.getData(internal)
    const html = data.getData('text/html')
    let text = local
    if (
      !text &&
      data.files[0]?.type.startsWith('image/') &&
      (!html || !plain)
    ) {
      emit('pasteImage')
      return true
    }
    if (
      !text &&
      html &&
      !/data-cm-|cm-content/.test(html) &&
      /<(?:h[1-6]|p|li|a|strong|i|b|table|pre|em|blockquote|code|del|s|u|mark|kbd|sup|sub|img|span\s+[^>]*style)\b/i.test(
        html,
      )
    ) {
      try {
        text = toMarkdown(html)
      } catch {
        if (!plain) notice('无法转换剪贴板内容')
      }
    }
    if (!text) return false
    view.dispatch({
      ...view.state.replaceSelection(text),
      userEvent: 'input.paste',
      scrollIntoView: true,
    })
    return true
  },
})
