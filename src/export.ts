import { isPageBreak } from './pagebreak'
import { bracketMathEnd, mathEnd } from './math'
import {
  mathBlocks,
  numberMath,
  prepareMath,
  type MathIndex,
} from './numbering'
import { mediaRules } from './media'
import { slugger } from './headings'
import { imageMeta } from './images'
import { exportStyles } from './theme'
import { safeStyle, frames, frameAttrs, embeds, noFetch } from './html'
import { settings } from './ui'
import { smartTypography } from './punctuation'
import MarkdownIt from 'markdown-it'
import mark from 'markdown-it-mark'
import sub from 'markdown-it-sub'
import sup from 'markdown-it-sup'
import tasks from 'markdown-it-task-lists'
import foot from 'markdown-it-footnote'
import { full as emoji } from 'markdown-it-emoji'
import hl from 'highlight.js/lib/common'
import clean from 'dompurify'
import katex from 'katex'
import { $, ctx, call, notice, node } from './shared'
// Equation numbers and references for the document being exported.
let index: MathIndex = { labels: new Map(), numbers: new Map() },
  lineStarts: number[] = []
function eq(source: string, displayMode = false, at?: number) {
  const tex = prepareMath(source.trim(), index, at)
  const result = katex.renderToString(tex, {
    throwOnError: false,
    trust: false,
    displayMode,
    maxSize: 30,
    maxExpand: 500,
    output: 'mathml',
  })
  // The sanitizer unwraps annotation tags, leaving a duplicate plain text node.
  // Keep TeX on the outer span for round-trip conversion and render only MathML.
  const content = result.replace(
    /<annotation\b[^>]*>[\s\S]*?<\/annotation>/g,
    '',
  )
  return (
    '<span data-tex="' +
    md.utils.escapeHtml(tex) +
    '"' +
    (displayMode ? ' data-display="true"' : '') +
    '>' +
    content +
    '</span>'
  )
}
const md = new MarkdownIt({
  linkify: true,
  html: true,
  highlight: (source, lang) =>
    hl.getLanguage(lang) ? hl.highlight(source, { language: lang }).value : '',
})
  .use(mediaRules)
  .use(mark)
  .use(sub)
  .use(sup)
  .use(tasks)
  .use(foot)
  .use(emoji)
smartTypography(md)
md.inline.ruler.before('escape', 'math', (s, silent) => {
  if (s.src[s.pos] !== '$') return false
  const to = mathEnd(s.src, s.pos)
  if (to < 0) return false
  if (!silent)
    s.push('html_inline', '', 0).content = eq(s.src.slice(s.pos + 1, to))
  s.pos = to + 1
  return true
})
md.block.ruler.before(
  'fence',
  'pageBreak',
  (s, start, end, silent) => {
    if (!isPageBreak(s.src.slice(s.bMarks[start], s.eMarks[start])))
      return false
    if (!silent) {
      s.push('html_block', '', 0).content = '<div class="manual-break"></div>\n'
      s.line = start + 1
    }
    return true
  },
  { alt: ['paragraph'] },
)
md.block.ruler.before('fence', 'math', (s, start, end, silent) => {
  const line = (i) => s.src.slice(s.bMarks[i], s.eMarks[i]).trim()
  if (line(start) !== '$$') return false
  let to = start + 1
  while (to < end && line(to) !== '$$') to++
  if (to >= end) return false
  if (!silent) {
    s.push('html_block', '', 0).content = eq(
      s.src.slice(s.eMarks[start], s.bMarks[to]),
      true,
      s.bMarks[start],
    )
    s.line = to + 1
  }
  return true
})
// \[ ... \] display math, across lines or alone on one line.
md.block.ruler.before('fence', 'mathBracket', (s, start, end, silent) => {
  const line = (i) => s.src.slice(s.bMarks[i], s.eMarks[i]).trim()
  const first = line(start)
  if (!settings.latexMath || !first.startsWith('\\[')) return false
  const single = /^\\\[\s*([\s\S]*?)\s*\\\]$/.exec(first)
  let to = start
  if (!single) {
    if (first !== '\\[') return false
    while (to < end && line(to) !== '\\]') to++
    if (to >= end) return false
  }
  if (!silent) {
    s.push('html_block', '', 0).content = eq(
      single ? single[1] : s.src.slice(s.eMarks[start], s.bMarks[to]),
      true,
      s.bMarks[start],
    )
    s.line = to + 1
  }
  return true
})
md.inline.ruler.before('escape', 'mathBracket', (s, silent) => {
  if (!settings.latexMath || s.src[s.pos] !== '\\') return false
  const to = bracketMathEnd(s.src, s.pos)
  if (to < 0) return false
  if (!silent)
    s.push('html_inline', '', 0).content = eq(s.src.slice(s.pos + 2, to))
  s.pos = to + 2
  return true
})
// A ```math fence is display math, like on GitHub and GitLab. Rendering it
// here rather than from the DOM keeps the line number needed for its tag.
const plainFence = md.renderer.rules.fence
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx]
  return settings.latexMath &&
    token.info.trim().toLowerCase() === 'math' &&
    token.map
    ? eq(token.content, true, lineStarts[token.map[0]]) + '\n'
    : plainFence!(tokens, idx, options, env, self)
}
// Numbers need the whole document, and positions must match what markdown-it
// sees, so index the exact string it renders.
function numberExport(body: string) {
  let at = 0
  const lines = body.split('\n').map((text) => {
    const entry = { text, at }
    at += text.length + 1
    return entry
  })
  lineStarts = lines.map((line) => line.at)
  index = numberMath(mathBlocks(lines), settings.mathNumber)
}
const outlineCSS = `
.typemd-outline{font:14px/1.6 system-ui,sans-serif;margin:0 0 24px;border-bottom:1px solid #9995;padding-bottom:12px}
.typemd-outline summary{cursor:pointer;font-weight:600;padding:6px 0}
.typemd-outline a{display:block;text-decoration:none;overflow-wrap:anywhere;padding-block:4px}
.typemd-outline a:hover{text-decoration:underline}
@media(min-width:1320px){.typemd-outline{position:fixed;top:48px;left:24px;width:208px;max-height:calc(100vh - 96px);overflow:auto;border:0}}
@media print{.typemd-outline{display:none}}`
function outline(headings: NodeListOf<Element>) {
  if (!headings.length) return ''
  const details = document.createElement('details')
  details.className = 'typemd-outline'
  details.open = true
  const nav = document.createElement('nav')
  details.append(node('summary', '', '目录'), nav)
  for (const h of headings) {
    const a = document.createElement('a')
    a.href = '#' + encodeURIComponent(h.id)
    a.textContent = h.textContent
    a.style.paddingLeft = (Number(h.tagName[1]) - 1) * 12 + 'px'
    nav.append(a)
  }
  return details.outerHTML
}
// Heiti SC comes first: Skia cannot embed PingFang SC, which system-ui and
// sans-serif resolve Chinese text to on macOS, and drops such text from the
// PDF entirely. Neither font exists on Windows or Linux, so nothing changes
// there.
const css = `.manual-break{break-after:page;page-break-after:always}.diagram-export{text-align:center}body{margin:0 auto;max-width:800px;padding:40px 24px}article{font:16px/1.8 "Heiti SC",system-ui,"Microsoft YaHei",sans-serif;color:#30343a;overflow-wrap:anywhere}h1,h2{border-bottom:1px solid #ddd;padding-bottom:.3em}a{color:#3975b9}blockquote{color:#64717b;border-left:4px solid #ced8df;margin:1em 0;padding-left:1em}img,svg{max-width:100%}p>img:only-child{display:block;margin:auto}pre,code{font:14px/1.6 Consolas,monospace;background:#f5f6f8;border-radius:4px}code{padding:2px 5px}pre{padding:1em;white-space:pre-wrap}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:5px 12px}th,tr:nth-child(2n){background:#f7f8f9}.task-list-item{list-style:none}.hljs-keyword{color:#bc405d}.hljs-string{color:#398452}.hljs-title{color:#3768b7}h1,h2,h3{break-after:avoid}tr,pre,blockquote,svg,img{break-inside:avoid}math[display=block]{margin:1em 0}`
export async function render(kind: string, source: string, name: string) {
  const title = name.replace(/\.[^.]+$/, '')
  const article = $('article')
  const { root } = imageMeta(source.slice(0, 8192))
  md.set({ breaks: settings.exportBreaks })
  const body = source.replace(
    /^---\n(?=[\w-]+:)[\s\S]*?\n(?:---|\.\.\.)\s*\n/,
    '',
  )
  numberExport(body)
  const markup = md.render(body)
  if (article.hasAttribute('aria-busy')) return notice('正在导出文档，请稍候')
  const directory = ctx.dir
  const template = document.createElement('template')
  const remote = embeds.remote
  template.innerHTML = clean.sanitize(markup, {
    FORBID_TAGS: ['style', 'form', ...(remote ? [] : ['iframe'])],
    ADD_TAGS: remote ? ['iframe'] : [],
    ADD_ATTR: remote ? frameAttrs : [],
  })
  if (remote) frames(template.content)
  noFetch(template.content)
  // Inline CSS is narrowed to what the editor also renders, and HTML
  // comments stay the author's notes rather than shipping in the file.
  for (const el of Array.from(
    template.content.querySelectorAll<HTMLElement>('[style]'),
  )) {
    const style = safeStyle(el.style.cssText)
    if (style) el.setAttribute('style', style)
    else el.removeAttribute('style')
  }
  const walker = document.createTreeWalker(
      template.content,
      NodeFilter.SHOW_COMMENT,
    ),
    comments: Comment[] = []
  for (let c = walker.nextNode(); c; c = walker.nextNode())
    comments.push(c as Comment)
  for (const c of comments) c.remove()
  const styles = css + exportStyles(settings.useExportTheme)
  article.setAttribute('aria-busy', 'true')
  try {
    // Resolve local paths before attaching any images to the active document.
    const preserve = new Map<string, string>()
    for (const img of template.content.querySelectorAll('img')) {
      const url = img.getAttribute('src')
      if (!url || /^data:image\//i.test(url)) continue
      const data = /^(?:https?:|\/\/)/i.test(url)
        ? null
        : await call('loadImage', { url, dir: directory, root }).catch(
            () => null,
          )
      if (data) img.src = data
      else {
        const id = String(preserve.size)
        preserve.set(id, url)
        img.removeAttribute('src')
        img.dataset.omitted = id
      }
    }
    // Players cannot load from the editor's origin, and remote ones must not
    // fetch during an export. Their addresses rejoin the HTML output below.
    const sources: [Element, string][] = []
    for (const m of template.content.querySelectorAll('video, audio, source')) {
      const url = m.getAttribute('src')
      if (!url) continue
      sources.push([m, url])
      m.removeAttribute('src')
      m.setAttribute('data-src', url)
    }
    article.replaceChildren(template.content)
    await Promise.all(
      Array.from(article.querySelectorAll('img[src]'), (img) =>
        (img as HTMLImageElement).decode().catch(() => {}),
      ),
    )
    for (const code of article.querySelectorAll('code.language-mermaid')) {
      const div = node('div', 'diagram-export')
      div.dataset.mermaid = code.textContent || ''
      code.parentElement!.replaceWith(div)
      await (await import('./diagram')).diagram(div, code.textContent || '')
    }
    const headings = article.querySelectorAll('h1,h2,h3,h4,h5,h6')
    const slug = slugger()
    headings.forEach((h) => {
      h.id = slug(h.textContent || '')
    })
    for (const p of article.querySelectorAll('p')) {
      if (p.textContent?.toLowerCase() === '[toc]') {
        p.replaceChildren()
        headings.forEach((h) => {
          const link = document.createElement('a')
          link.href = '#' + h.id
          link.textContent = h.textContent
          link.style.marginLeft = Number(h.tagName[1]) * 12 + 'px'
          p.append(link, document.createElement('br'))
        })
      }
    }

    if (kind === 'docx') {
      const data = await (await import('./word')).word(article, title)
      if (await call('export', { ext: kind, data, name: title }))
        notice('已导出 Word')
      return
    }
    for (const el of article.querySelectorAll<HTMLElement>('[data-mermaid]')) {
      el.dataset.mermaid = encodeURIComponent(el.dataset.mermaid!)
      el.dataset.encoded = 'true'
    }
    if (
      ['html', 'htmlPlain', 'copyHTML'].includes(kind) &&
      (preserve.size || sources.length)
    ) {
      template.content.append(...article.childNodes)
      for (const el of template.content.querySelectorAll<HTMLImageElement>(
        'img[data-omitted]',
      )) {
        const url = preserve.get(el.dataset.omitted!)
        if (url) el.setAttribute('src', url)
        delete el.dataset.omitted
      }
      for (const [m, url] of sources) {
        m.setAttribute('src', url)
        m.removeAttribute('data-src')
      }
    } else if (sources.length)
      // Paper and pictures show where a player would be.
      for (const [m, url] of sources)
        m.replaceWith(
          node(
            'span',
            '',
            '[音视频 · ' +
              decodeURIComponent(url.split('/').pop() || url) +
              ']',
          ),
        )
    const body = template.content.childNodes.length
      ? template.innerHTML
      : article.innerHTML
    if (kind === 'copyHTML') {
      await call('clipboard', body)
      notice('已复制 HTML')
      return
    }
    const side =
      kind === 'html' && settings.htmlOutline ? outline(headings) : ''
    const layout =
      kind === 'pdf'
        ? 'body{max-width:none;padding:0;margin:0}article>:first-child{margin-top:0}'
        : kind === 'jpg' || kind === 'png'
          ? 'body{max-width:none;padding:36px 5%;margin:0;overflow:hidden}article>:first-child{margin-top:0}article>:last-child{margin-bottom:0}'
          : side
            ? outlineCSS
            : ''
    const html =
      '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>' +
      md.utils.escapeHtml(title) +
      '</title>' +
      (kind === 'htmlPlain' ? '' : '<style>' + styles + layout + '</style>') +
      '<body>' +
      side +
      '<article>' +
      body +
      '</article></body></html>'
    if (kind === 'html' || kind === 'htmlPlain') {
      if (await call('export', { ext: 'html', html, name: title }))
        notice('已导出 HTML')
      return
    }
    if (kind !== 'print') {
      const options = {
        paper: settings.pdfPaper,
        landscape: settings.pdfLandscape,
        margin: settings.pdfMargin,
        header: settings.pdfHeader,
        pages: settings.pdfPages,
        outline: settings.pdfOutline,
        width: settings.imageWidth,
        quality: settings.jpegQuality,
      }
      if (await call('export', { ext: kind, name: title, html, options }))
        notice('已导出 ' + (kind === 'jpg' ? 'JPEG' : kind.toUpperCase()))
      return
    }
    const print = node('style', '', '@media print{' + styles + '}')
    article.prepend(print)
    await document.fonts.ready
    await call('print')
  } finally {
    article.removeAttribute('aria-busy')
    article.replaceChildren()
  }
}
