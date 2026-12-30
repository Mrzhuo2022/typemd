import type { SyntaxNode } from '@lezer/common'
import type { Text } from '@codemirror/state'
export type Target = { url: string; title: string }
export type Media = Target & {
  label: string
  image: boolean
  width?: string
  height?: string
  zoom?: string
  ref?: string
  html?: boolean
}
export function normalizeLabel(s: string) {
  return s.trim().replace(/\s+/g, ' ').toLowerCase()
}
const decode = (s: string) =>
  s.replace(/\\([[\]\\()"'])/g, '$1').replace(/&amp;/g, '&')
export function linkParts(
  doc: Text,
  n: SyntaxNode,
  refs: Map<string, Target>,
): Media | null {
  const text = (x: SyntaxNode) => doc.sliceString(x.from, x.to)
  const image = n.name === 'Image'
  if (n.name === 'HTMLTag' || n.name === 'HTMLBlock') return htmlImage(text(n))
  if (n.name === 'URL' || n.name === 'Autolink') {
    const label = text(n).replace(/^<|>$/g, '')
    const url = /^www\./i.test(label)
      ? 'https://' + label
      : !label.includes('://') &&
          label.includes('@') &&
          !/^mailto:/i.test(label)
        ? 'mailto:' + label
        : label
    return { label, url, title: '', image: false }
  }
  const marks = n.getChildren('LinkMark')
  if (marks.length < 2) return null
  const label = doc.sliceString(marks[0].to, marks[1].from)
  const url = n.getChild('URL'),
    title = n.getChild('LinkTitle')
  if (marks.length > 2)
    return {
      label,
      image,
      url: url ? decode(text(url).replace(/^<|>$/g, '')) : '',
      title: title ? decode(text(title).slice(1, -1)) : '',
    }
  const dest = n.getChild('LinkLabel')
  const ref = normalizeLabel((dest && text(dest).slice(1, -1)) || label)
  const value = refs.get(ref)
  return value ? { ...value, label, image, ref } : null
}
const imgPattern = /^<img\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/i
export function htmlImage(raw: string): Media | null {
  if (!/^<img\b/i.test(raw) || imgPattern.exec(raw)?.[0] !== raw) return null
  const tpl = document.createElement('template')
  tpl.innerHTML = raw
  const img = tpl.content.firstElementChild as HTMLImageElement
  const url = img?.getAttribute('src') || ''
  if (!url || !validURL(url, true)) return null
  const dimension = (p: 'width' | 'height') => {
    const v = img.style[p] || img.getAttribute(p) || ''
    return /^\d{1,5}(\.\d+)?(?:%|px)?$/.test(v) && parseFloat(v) > 0
      ? v.endsWith('%') || v.endsWith('px')
        ? v
        : v + 'px'
      : ''
  }
  const z = img.style.zoom
  const percent = parseFloat(z) * (z.endsWith('%') ? 1 : 100)
  return {
    url,
    image: true,
    label: img.alt,
    title: img.title,
    width: dimension('width'),
    height: dimension('height'),
    zoom:
      percent >= 1 && percent <= 1000 ? Number(percent.toFixed(2)) + '%' : '',
    html: true,
  }
}
export function validURL(url: string, image: boolean) {
  if (!url || /[\x00-\x1f]/.test(url) || /^[/\\]{2}/.test(url)) return false
  return (
    !/^[a-z][\w+.-]*:/i.test(url) ||
    /^[a-z]:[\\/]/i.test(url) ||
    /^https?:\/\//i.test(url) ||
    (!image && /^mailto:/i.test(url)) ||
    (image && /^data:image\/(png|gif|jpeg|webp|avif|bmp);base64,/i.test(url))
  )
}
function escape(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}
export function imageTag(media: Media) {
  const styles = ['width', 'height', 'zoom']
    .filter((key) => media[key])
    .map((key) => key + ':' + media[key])
    .join(';')
  return (
    '<img src="' +
    escape(media.url) +
    '" alt="' +
    escape(media.label) +
    '"' +
    (media.title ? ' title="' + escape(media.title) + '"' : '') +
    (styles ? ' style="' + styles + ';"' : '') +
    ' />'
  )
}
export function markdownFor(m: Media) {
  if (m.image && (m.width || m.height || m.zoom || m.html)) return imageTag(m)
  const href = m.url
    .replace(/\s/g, (x) => encodeURIComponent(x))
    .replaceAll('(', '%28')
    .replaceAll(')', '%29')
    .replaceAll('<', '%3C')
    .replaceAll('>', '%3E')
  const label = m.label.replace(/(?<!\\)([[\]])/g, '\\$1')
  return (
    (m.image ? '!' : '') +
    '[' +
    label +
    '](' +
    href +
    (m.title ? ' "' + m.title.replace(/["\\]/g, '\\$&') + '"' : '') +
    ')'
  )
}
export function mediaRules(md: any) {
  md.inline.ruler.before('escape', 'safe-inline', (st, silent) => {
    if (st.src[st.pos] !== '<') return false
    const src = st.src.slice(st.pos)
    const tag = /^<\/?(?:u|kbd|br\s*\/?)>/i.exec(src)?.[0]
    const raw = tag || imgPattern.exec(src)?.[0]
    if (!raw) return false
    const img = !tag && htmlImage(raw)
    if (!tag && !img) return false
    if (!silent)
      st.push('html_inline', '', 0).content = img ? imageTag(img) : tag
    st.pos += raw.length
    return true
  })
}
