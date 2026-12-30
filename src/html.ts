import clean from 'dompurify'
import type { SyntaxNode } from '@lezer/common'
import type { Range, Text } from '@codemirror/state'
import { Decoration } from '@codemirror/view'
import { htmlImage, validURL } from './media'
import { previewURL } from './preview'

// Whether this window may load remote embeds. It follows the content
// security policy the page was served with, which is fixed at load time;
// the preference itself only reaches windows opened afterwards.
export const embeds = { remote: false }

// Raw HTML is rendered from a sanitized DOM. Scripts never run, and in the
// editor the markup also loses classes, ids and layout CSS that could bleed
// into CodeMirror's own structure.
const invisible = new Set([
  'script',
  'style',
  'meta',
  'link',
  'title',
  'head',
  'html',
  'body',
  'base',
  'noframes',
  'param',
  'track',
  'iframe',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'option',
  'optgroup',
  'label',
  'fieldset',
])
// Tags that usually enclose Markdown separated by blank lines. A closing tag
// standing alone is dropped from the preview; the Markdown inside shows as
// itself, which is also how an HTML export lays it out.
const containers = new Set([
  'details',
  'summary',
  'div',
  'section',
  'article',
  'aside',
  'figure',
  'figcaption',
  'center',
  'dialog',
  'blockquote',
  'nav',
  'header',
  'footer',
  'main',
  'p',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'pre',
  'tbody',
  'thead',
  'tfoot',
  'tr',
  'td',
  'th',
  'caption',
  'span',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
])
const styleProps = [
  'color',
  'background-color',
  'font-size',
  'font-weight',
  'font-style',
  'text-decoration',
  'font-family',
  'letter-spacing',
  'vertical-align',
  'border',
  'border-radius',
  'padding',
  'margin',
  'opacity',
  'text-align',
  'width',
  'height',
  'max-width',
  'display',
  'zoom',
]
const pairMarks: Record<string, string> = {
  b: 'bold',
  strong: 'bold',
  i: 'italic',
  em: 'italic',
  del: 'strike',
  s: 'strike',
  strike: 'strike',
  mark: 'highlight',
  code: 'inlineCode',
  kbd: 'inlineCode',
  u: 'under',
  ins: 'under',
  small: 'small',
  big: 'big',
  sub: 'sub',
  sup: 'sup',
}
// Rendered as plain text: the tags are hidden, the content stays.
const plain = new Set(['abbr', 'cite', 'time', 'dfn', 'var', 'samp', 'tt'])
const sizes = ['', '10px', '13px', '16px', '18px', '24px', '32px']

// What a block of raw HTML becomes: rendered, a comment placeholder, hidden,
// or nothing (it stays as source).
export function htmlBlock(raw: string): '' | 'html' | 'comment' | 'hidden' {
  const text = raw.trim()
  if (text.startsWith('<!--')) return 'comment'
  const lone = /^<\/\s*([a-zA-Z][\w-]*)\s*>$/.exec(text)
  if (lone) return containers.has(lone[1].toLowerCase()) ? 'hidden' : ''
  const name = /^<([a-zA-Z][\w-]*)/.exec(text)?.[1]?.toLowerCase()
  if (!name || (invisible.has(name) && !(name === 'iframe' && embeds.remote)))
    return ''
  // A single image keeps the image widget with its menu and viewer.
  if (name === 'img' && htmlImage(raw)) return ''
  return 'html'
}
export function safeStyle(css: string) {
  const probe = document.createElement('span')
  probe.style.cssText = css
  const out: string[] = []
  for (const prop of styleProps) {
    const value = probe.style.getPropertyValue(prop)
    if (value && !/url\(|expression|javascript:/i.test(value))
      out.push(prop + ':' + value)
  }
  return out.join(';')
}
// Remote embeds are only honoured once the reader allows them, and even
// then a frame is a sandbox that cannot navigate or reach this page.
const frameAttrs = ['allow', 'allowfullscreen', 'frameborder', 'referrerpolicy']
export { frameAttrs }
export function fragment(raw: string) {
  const remote = embeds.remote
  const safe = clean.sanitize(raw, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: [...invisible, 'object', 'embed'].filter(
      (t) => t !== 'iframe' || !remote,
    ),
    FORBID_ATTR: ['class', 'id'],
    ALLOW_DATA_ATTR: false,
    ADD_TAGS: remote ? ['iframe'] : [],
    ADD_ATTR: remote ? frameAttrs : [],
  }) as DocumentFragment
  for (const el of Array.from(safe.querySelectorAll<HTMLElement>('[style]'))) {
    const style = safeStyle(el.style.cssText)
    if (style) el.setAttribute('style', style)
    else el.removeAttribute('style')
  }
  if (remote) frames(safe)
  return safe
}
// Only secure addresses qualify, and every frame gets the same sandbox.
export function frames(root: ParentNode) {
  for (const f of Array.from(root.querySelectorAll('iframe'))) {
    const url = f.getAttribute('src') || ''
    if (!/^https:\/\/[^\s/]+/i.test(url)) {
      f.remove()
      continue
    }
    f.setAttribute('sandbox', frameSandbox)
    f.setAttribute('referrerpolicy', 'no-referrer')
    f.setAttribute('loading', 'lazy')
    if (!f.width && !f.height && !f.style.width && !f.style.height)
      f.style.cssText += ';width:100%;aspect-ratio:16/9;border:0'
  }
}
const frameSandbox =
  'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation'
const text = (value: string) => document.createTextNode(value)
// Attributes that fetch on their own, without a src attribute to catch.
export function noFetch(el: ParentNode) {
  for (const s of Array.from(el.querySelectorAll('[srcset]')))
    s.removeAttribute('srcset')
  for (const n of Array.from(el.querySelectorAll('image, use, feImage'))) {
    const href = n.getAttribute('href') || n.getAttribute('xlink:href') || ''
    if (/^(#|data:)/i.test(href)) continue
    n.removeAttribute('href')
    n.removeAttribute('xlink:href')
  }
}
// Pictures and players share the image preview scheme. Remote sources are
// dropped so nothing is fetched until the reader allows remote embeds. This
// runs on the inert sanitized nodes before they join the document.
function media(
  el: ParentNode,
  dir: string,
  root: string,
  holders: HTMLElement[],
) {
  noFetch(el)
  for (const img of Array.from(el.querySelectorAll('img'))) {
    const url = img.getAttribute('src') || ''
    if (/^data:image\//i.test(url)) continue
    const name = img.alt || '图片'
    if (/^(?:https?:)?\/\//i.test(url)) {
      img.replaceWith(text('[网络图片 · ' + name + ']'))
      continue
    }
    img.removeAttribute('src')
    if (!validURL(url, true)) continue
    holders.push(img)
    previewURL(img, dir, url, root)
      .then((src) => {
        if (src) img.src = src
      })
      .catch(() => img.replaceWith(text('[无法读取图片 · ' + name + ']')))
  }
  // Players only ever carry a typemd:// address or an allowed remote one, so
  // no request goes out against the editor's own origin while one resolves.
  for (const m of Array.from(
    el.querySelectorAll<HTMLMediaElement>('video, audio'),
  )) {
    m.preload = 'metadata'
    m.controls = true
  }
  for (const m of Array.from(
    el.querySelectorAll<HTMLElement>('video, audio, source'),
  )) {
    const url = m.getAttribute('src') || ''
    const base = url.split('/').pop() || url
    let name = base
    try {
      name = decodeURIComponent(base)
    } catch {}
    if (/^(?:https?:)?\/\//i.test(url)) {
      if (embeds.remote) continue
      m.replaceWith(text('[网络音视频 · ' + name + ']'))
      continue
    }
    m.removeAttribute('src')
    if (!validURL(url, true)) continue
    holders.push(m)
    previewURL(m, dir, url, root)
      .then((src) => {
        if (src) m.setAttribute('src', src)
      })
      .catch(() => m.replaceWith(text('[无法读取音视频 · ' + name + ']')))
  }
}
export function renderHTML(
  raw: string,
  dir: string,
  root: string,
  holders: HTMLElement[],
) {
  // The sanitized nodes still belong to an inert document here. Neutralize
  // their sources before they join ours: a media element starts fetching as
  // soon as it is adopted, even while detached.
  const safe = fragment(raw)
  // A details left open here encloses Markdown rendered outside it, so its
  // own content must not start collapsed.
  if (!/<\/\s*details/i.test(raw))
    for (const d of Array.from(safe.querySelectorAll('details'))) d.open = true
  media(safe, dir, root, holders)
  const el = document.createElement('span')
  el.append(...safe.childNodes)
  return el
}
const closing = (name: string) => new RegExp('^</\\s*' + name + '\\s*>$', 'i')
const opening = (name: string) => new RegExp('^<' + name + '[\\s/>]', 'i')
function match(doc: Text, node: SyntaxNode, name: string) {
  let depth = 1
  for (let s = node.nextSibling; s; s = s.nextSibling) {
    if (s.name !== 'HTMLTag') continue
    const text = doc.sliceString(s.from, s.to).trim()
    if (closing(name).test(text)) {
      if (--depth === 0) return s
    } else if (opening(name).test(text)) depth++
  }
  return null
}
function inlineTag(raw: string, name: string) {
  const cls = pairMarks[name]
  if (cls) return { cls, style: '', href: '' }
  if (plain.has(name)) return { cls: '', style: '', href: '' }
  const tpl = document.createElement('template')
  tpl.innerHTML = raw
  const el = tpl.content.firstElementChild as HTMLElement | null
  if (!el || el.localName.toLowerCase() !== name) return null
  if (name === 'span')
    return { cls: '', style: safeStyle(el.style.cssText), href: '' }
  if (name === 'font') {
    const size = sizes[Number(el.getAttribute('size'))] || '',
      color = el.getAttribute('color') || '',
      face = el.getAttribute('face') || ''
    return {
      cls: '',
      style: safeStyle(
        [
          color && 'color:' + color,
          size && 'font-size:' + size,
          face && 'font-family:' + face,
        ]
          .filter(Boolean)
          .join(';'),
      ),
      href: '',
    }
  }
  if (name === 'a') {
    const href = el.getAttribute('href') || ''
    return validURL(href, false) ? { cls: 'link', style: '', href } : null
  }
  return null
}
// Decorations for one inline tag, or null when it should stay as source.
// `replace` builds the widget for a hidden range; an empty kind hides only.
export function inlineHTML(
  doc: Text,
  node: SyntaxNode,
  cursor: number,
  root: string,
  replace: (from: number, to: number, kind: string, raw: string) => Decoration,
): Range<Decoration>[] | null {
  const raw = doc.sliceString(node.from, node.to),
    name = /^<([a-zA-Z][\w-]*)/.exec(raw)?.[1]?.toLowerCase()
  if (!name || /^<\//.test(raw) || name === 'img') return null
  const out: Range<Decoration>[] = []
  const inside = (n: SyntaxNode) => cursor >= n.from && cursor <= n.to
  const hide = (from: number, to: number, kind = '') =>
    out.push(replace(from, to, kind, doc.sliceString(from, to)).range(from, to))
  const syntax = (n: SyntaxNode) =>
    out.push(Decoration.mark({ class: 'syntax' }).range(n.from, n.to))
  if (name === 'br') {
    if (!inside(node)) hide(node.from, node.to, 'break')
    return out
  }
  const player = name === 'video' || name === 'audio'
  const frame = name === 'iframe' && embeds.remote
  if (player || frame) {
    const close = match(doc, node, name),
      end = close ? close.to : node.to
    if (inside(node) || (close && inside(close))) {
      syntax(node)
      if (close) syntax(close)
    } else if (doc.lineAt(node.from).number === doc.lineAt(end).number)
      hide(node.from, end, 'media')
    return out
  }
  const tag = inlineTag(raw, name)
  if (!tag) return null
  const close = match(doc, node, name)
  // An unclosed tag stays visible so the author can see what is missing.
  if (!close) return null
  const attributes: Record<string, string> = {}
  if (tag.style) attributes.style = tag.style
  if (tag.href) {
    attributes['data-href'] = tag.href
    attributes.title = tag.href
  }
  if (tag.cls || tag.style || tag.href)
    out.push(
      Decoration.mark({ class: tag.cls || 'htmlInline', attributes }).range(
        node.to,
        close.from,
      ),
    )
  // Hiding happens here and at the closer, so the cursor reveals either tag.
  if (inside(node)) syntax(node)
  else hide(node.from, node.to)
  if (inside(close)) syntax(close)
  else hide(close.from, close.to)
  return out
}
