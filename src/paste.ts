import { slugger } from './headings'
import Turndown from 'turndown'
import { gfm } from 'turndown-plugin-gfm'
import clean from 'dompurify'

const converter = new Turndown({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  emDelimiter: '*',
}).use(gfm)
for (const [tag, open, close] of [
  ['u', '<u>', '</u>'],
  ['mark', '==', '=='],
  ['kbd', '<kbd>', '</kbd>'],
  ['sub', '~', '~'],
  ['sup', '^', '^'],
]) {
  converter.addRule(tag, {
    filter: tag as any,
    replacement: (c) => open + c + close,
  })
}
converter.addRule('lineBreak', { filter: 'br', replacement: () => '\n' })
converter.addRule('codeFence', {
  filter: 'pre',
  replacement: (_, n) => {
    const code = n.textContent?.replace(/\n$/, '') ?? ''
    const lang =
      n
        .querySelector('code')
        ?.className.match(/(?:lang|language)-([\w+#.-]+)/)?.[1] || ''
    let length = 3
    for (const m of code.matchAll(/^ {0,3}(`+)/gm))
      length = Math.max(length, m[1].length + 1)
    const marks = '`'.repeat(length)
    return '\n\n' + marks + lang + '\n' + code + '\n' + marks + '\n\n'
  },
})
function url(value: string) {
  return value
    .trim()
    .replace(/\s/g, (c) => encodeURIComponent(c))
    .replaceAll('(', '%28')
    .replaceAll(')', '%29')
}
converter.addRule('link', {
  filter: 'a',
  replacement: (content, n) => {
    const href = n.getAttribute('href')
    if (!href) return content
    const title = n.getAttribute('title')?.replace(/["\n]/g, ' ')
    return (
      '[' +
      (content || href) +
      '](' +
      url(href) +
      (title ? ' "' + title + '"' : '') +
      ')'
    )
  },
})
converter.addRule('image', {
  filter: 'img',
  replacement: (_, n) => {
    const src = n.getAttribute('src')
    const alt = (n.getAttribute('alt') || '').replace(/[[\]]/g, '')
    return src ? '![' + alt + '](' + url(src) + ')' : alt
  },
})
converter.addRule('cell', {
  filter: ['th', 'td'],
  replacement: (content, node) =>
    (node.previousElementSibling ? ' ' : '| ') +
    content.trim().replace(/\n+/g, '<br>').replace(/\|/g, '\\|') +
    ' |',
})
export function toMarkdown(
  html: string,
  imported = false,
  alignments: string[][] = [],
) {
  const safe = clean.sanitize(html, {
    RETURN_DOM: true,
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      'style',
      'form',
      'iframe',
      'script',
      'object',
      'embed',
      'video',
      'audio',
      'source',
      'link',
      'meta',
      'base',
      'template',
    ],
    FORBID_ATTR: [
      'srcset',
      ...(imported ? [] : ['id']),
      'name',
      'action',
      'formaction',
    ],
  })
  if (!safe) return ''
  const doc = safe.ownerDocument
  const token = 'Markdown' + crypto.randomUUID().replaceAll('-', '')
  const special: string[] = []
  function put(el: Element, value: string) {
    el.replaceWith(doc.createTextNode(token + special.length + 'X'))
    special.push(value)
  }
  if (imported) {
    safe
      .querySelectorAll(
        '.typemd-outline,hr.footnotes-sep,a.footnote-backref,a[href^="#footnote-ref-"]',
      )
      .forEach((el) => el.remove())
    const slug = slugger(),
      targets = new Map<string, string>()
    for (const h of safe.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
      const id = slug(h.textContent || '')
      const mark = h.querySelector('a[id]')?.id || h.id
      if (mark) targets.set('#' + mark, id)
    }
    for (const a of safe.querySelectorAll('a[href^="#"]')) {
      const href = a.getAttribute('href')!
      let decoded = href
      try {
        decoded = decodeURIComponent(href)
      } catch {}
      const anchor = targets.get(href) ?? targets.get(decoded)
      if (anchor) a.setAttribute('href', '#' + anchor)
      const ref = /^#(?:fn|footnote-)(\d+)$/.exec(href)
      if (ref && a.parentElement?.tagName === 'SUP')
        put(a.parentElement, '[^' + ref[1] + ']')
      else if (/^#Note_\d+$/.test(href)) put(a, '[^' + href.slice(6) + ']')
    }
    for (const span of safe.querySelectorAll('span[data-tex]')) {
      const tex = span.getAttribute('data-tex')!
      put(
        span,
        span.hasAttribute('data-display')
          ? '\n\n$$\n' + tex + '\n$$\n\n'
          : '$' + tex + '$',
      )
    }
    for (const div of safe.querySelectorAll('div[data-mermaid]')) {
      let src = div.getAttribute('data-mermaid') || ''
      if (div.hasAttribute('data-encoded'))
        try {
          src = decodeURIComponent(src)
        } catch {}
      const pre = doc.createElement('pre'),
        code = doc.createElement('code')
      code.className = 'language-mermaid'
      code.textContent = src
      pre.append(code)
      div.replaceWith(pre)
    }
    for (const br of safe.querySelectorAll('div.manual-break'))
      put(br, '\n\n<!-- pagebreak -->\n\n')
    for (const li of safe.querySelectorAll('li[id]')) {
      const match = /^(?:fn|footnote-)(\d+)$/.exec(li.id)
      if (!match) continue
      const content = converter
        .turndown(li.innerHTML)
        .trim()
        .replace(/\n/g, '\n    ')
      const group = li.parentElement!
      li.remove()
      const p = doc.createElement('p')
      safe.append(p)
      put(p, '\n\n[^' + match[1] + ']: ' + content)
      if (!group.childElementCount) group.remove()
    }
    for (const n of safe.querySelectorAll('[id]')) n.removeAttribute('id')
  }
  // Many office suites serialize formatting as styles on spans.
  for (const n of safe.querySelectorAll<HTMLElement>('span[style]')) {
    const { fontWeight, fontStyle, textDecoration, textDecorationLine } =
      n.style
    const deco = textDecoration + ' ' + textDecorationLine
    for (const [enabled, tag] of [
      [fontWeight === 'bold' || Number(fontWeight) >= 600, 'strong'],
      [fontStyle === 'italic', 'em'],
      [deco.includes('line-through'), 'del'],
      [deco.includes('underline'), 'u'],
    ] as const) {
      if (!enabled || n.closest(tag) || n.querySelector(tag)) continue
      const wrap = doc.createElement(tag)
      wrap.append(...n.childNodes)
      n.append(wrap)
    }
  }
  for (const [idx, table] of safe.querySelectorAll('table').entries()) {
    const row = table.rows[0]
    if (row && !table.querySelector('th'))
      for (const cell of Array.from(row.cells)) {
        const th = doc.createElement('th')
        th.append(...cell.childNodes)
        cell.replaceWith(th)
      }
    if (row && alignments[idx])
      for (const cell of row.cells) {
        const value = alignments[idx][cell.cellIndex]
        if (['left', 'center', 'right'].includes(value))
          cell.setAttribute('align', value)
      }
  }
  for (const cell of safe.querySelectorAll<HTMLElement>('th[style]')) {
    const alignment = cell.style.textAlign
    if (['left', 'center', 'right'].includes(alignment))
      cell.setAttribute('align', alignment)
  }
  for (const n of safe.querySelectorAll('[style]')) n.removeAttribute('style')
  const result = converter.turndown(safe as HTMLElement)
  if (!special.length) return result
  function fill(text: string): string {
    return text.replace(
      new RegExp('(\\n*)' + token + '(\\d+)X(\\n*)', 'g'),
      (_, left, idx, right) => {
        const value = fill(special[Number(idx)])
        return (
          (value.startsWith('\n\n') ? '' : left) +
          value +
          (value.endsWith('\n\n') ? '' : right)
        )
      },
    )
  }
  return fill(result).trim()
}
