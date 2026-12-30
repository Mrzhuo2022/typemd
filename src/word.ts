import {
  Document,
  Paragraph,
  HeadingLevel,
  TextRun,
  ExternalHyperlink,
  InternalHyperlink,
  ImageRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  Packer,
  FootnoteReferenceRun,
  Bookmark,
  BorderStyle,
  LevelFormat,
  AlignmentType,
  TableLayoutType,
  PageBreak,
  type ParagraphChild,
  type IRunOptions,
  type NumberingDefinition,
  type NoteContent,
  type IParagraphOptions,
  type IImageOptions,
} from 'docx'
import { equation, equationLine } from './equation'

const headings = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
]
const line = { style: BorderStyle.SINGLE, size: 5, color: 'D8DEE6' }
const font = { ascii: 'Calibri', hAnsi: 'Calibri', eastAsia: 'Microsoft YaHei' }
const usable = 9360
type Block = Paragraph | Table

function decode(url: string) {
  try {
    return decodeURIComponent(url)
  } catch {
    return url
  }
}
function fit(width: number, height: number, max = 624) {
  const scale = Math.min(1, max / width, 820 / height)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}
function raster(img: HTMLImageElement, width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * 2)
  canvas.height = Math.ceil(height * 2)
  const painter = canvas.getContext('2d')!
  painter.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}
async function diagram(container: HTMLElement) {
  const svg = container.querySelector('svg')
  if (!svg) return null
  const box = svg.viewBox.baseVal
  if (!box.width || !box.height) return null
  const transformation = fit(box.width, box.height)
  const vector = svg.cloneNode(true) as SVGSVGElement
  vector.setAttribute('width', String(transformation.width * 2))
  vector.setAttribute('height', String(transformation.height * 2))
  vector.style.maxWidth = 'none'
  const data = new XMLSerializer().serializeToString(vector)
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data)
  await img.decode()
  const fallback = {
    type: 'png' as const,
    data: raster(img, transformation.width, transformation.height),
  }
  return new ImageRun({
    type: 'svg',
    data: new TextEncoder().encode(data),
    fallback,
    transformation,
    altText: {
      title: 'Mermaid',
      description: container.dataset.mermaid || '流程图',
      name: 'Mermaid',
    },
  })
}
function image(n: HTMLImageElement, max: number) {
  const type = /^data:image\/(png|jpeg|jpg|gif|bmp|webp|svg\+xml|avif);base64,/i
    .exec(n.src)?.[1]
    .toLowerCase()
  if (!type || !n.naturalWidth) return new TextRun(n.alt || '（图片未加载）')
  const dimension = (raw: string, base: number) =>
    parseFloat(raw) * (raw.endsWith('%') ? base / 100 : 1)
  const zoom = dimension(n.style.zoom, 1) || 1
  const w = dimension(n.style.width, max) || 0,
    h = dimension(n.style.height, n.naturalHeight) || 0
  const width =
    w || (h ? (h * n.naturalWidth) / n.naturalHeight : n.naturalWidth)
  const transformation = fit(
    width * zoom,
    (h || (width * n.naturalHeight) / n.naturalWidth) * zoom,
    max,
  )
  const fallback = ['webp', 'svg+xml', 'avif'].includes(type)
  return new ImageRun({
    type: fallback ? 'png' : type === 'jpeg' ? 'jpg' : type,
    data: fallback
      ? raster(n, transformation.width, transformation.height)
      : n.src,
    transformation,
    altText: { name: n.alt || '图片', title: n.title, description: n.alt },
  } as IImageOptions)
}
const styles: Record<string, IRunOptions> = {
  B: { bold: true },
  STRONG: { bold: true },
  I: { italics: true },
  EM: { italics: true },
  S: { strike: true },
  DEL: { strike: true },
  STRIKE: { strike: true },
  U: { underline: {} },
  INS: { underline: {} },
  MARK: { highlight: 'yellow' },
  CODE: {
    style: 'TypeMDInline',
    font: 'Consolas',
    size: 21,
    shading: { fill: 'F3F5F7' },
  },
  KBD: { font: 'Consolas' },
  SUP: { superScript: true },
  SUB: { subScript: true },
}
// Elements that usually wrap Markdown. Their children are laid out as
// themselves instead of being flattened into one paragraph.
const containers = new Set([
  'DIV',
  'DETAILS',
  'SUMMARY',
  'SECTION',
  'ARTICLE',
  'ASIDE',
  'FIGURE',
  'FIGCAPTION',
  'CENTER',
  'DIALOG',
  'NAV',
  'HEADER',
  'FOOTER',
  'MAIN',
])
const blockTags = new Set([
  ...containers,
  'P',
  'UL',
  'OL',
  'TABLE',
  'PRE',
  'BLOCKQUOTE',
  'HR',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
])
const fontSizes = [14, 18, 22, 28, 36, 48, 64]
const palette = document.createElement('canvas').getContext('2d')
// Any CSS color becomes a Word color. Canvas normalization also resolves
// named colors, which Chromium keeps as names in inline styles.
function hex(color: string) {
  if (!palette || !color) return ''
  palette.fillStyle = '#010203'
  palette.fillStyle = color
  return /^#([0-9a-f]{6})$/i.exec(palette.fillStyle)?.[1]?.toUpperCase() || ''
}
const alignment = (el: Element) => {
  const n = el as HTMLElement,
    align = n.style.textAlign || n.getAttribute('align') || ''
  return align === 'center'
    ? AlignmentType.CENTER
    : align === 'right'
      ? AlignmentType.RIGHT
      : undefined
}
// Inline CSS and font attributes from raw HTML, as far as Word has an
// equivalent. Sizes are converted to half-points.
function inlineStyle(n: HTMLElement): IRunOptions {
  const s = n.style
  const color = hex(s.color) || hex(n.getAttribute('color') || '')
  const size = /^(\d+(?:\.\d+)?)(px|pt|em|%)$/.exec(s.fontSize)
  const scaled = size
    ? (Number(size[1]) * (size[2] === 'px' ? 1.5 : size[2] === 'pt' ? 2 : 23)) /
      (size[2] === '%' ? 100 : 1)
    : fontSizes[Number(n.getAttribute('size')) - 1]
  return {
    ...(color ? { color } : {}),
    ...(Number(s.fontWeight) >= 600 ? { bold: true } : {}),
    ...(s.fontStyle === 'italic' ? { italics: true } : {}),
    ...(s.textDecorationLine.includes('underline') ? { underline: {} } : {}),
    ...(s.textDecorationLine.includes('line-through') ? { strike: true } : {}),
    ...(scaled ? { size: Math.min(96, Math.round(scaled)) } : {}),
  }
}
function tableWidths(table: HTMLTableElement) {
  const weights: number[] = []
  for (const row of table.rows) {
    for (const cell of row.cells) {
      const length = Array.from(cell.textContent || '').reduce(
        (n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1),
        0,
      )
      weights[cell.cellIndex] = Math.max(
        weights[cell.cellIndex] || 6,
        Math.min(28, length),
      )
    }
  }
  const total = weights.reduce((sum, w) => sum + w, 0)
  return weights.map((w) => Math.floor((usable * w) / total))
}
export async function word(el: HTMLElement, title: string) {
  const bookmarks = new Map<string, string>()
  el.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((n, i) =>
    bookmarks.set(n.id, 'Section_' + (i + 1)),
  )
  const footnotes: Record<string, NoteContent> = {}
  const ids = new Map<string, number>()
  const numbering: NumberingDefinition[] = []
  const codeStyles = new Map<string, string>()
  const seen = new Set<number>()
  function runs(
    nodes: Iterable<Node>,
    style: IRunOptions = {},
    max = 624,
  ): ParagraphChild[] {
    const out: ParagraphChild[] = []
    for (const n of nodes) {
      if (n.nodeType === Node.TEXT_NODE) {
        const text = (n.textContent || '').replace(/\n/g, ' ')
        if (text) out.push(new TextRun({ ...style, text }))
        continue
      }
      if (!(n instanceof Element)) continue
      if (n.hasAttribute('data-tex')) out.push(equation(n))
      else if (n instanceof HTMLImageElement) out.push(image(n, max))
      else if (n.classList.contains('footnote-backref')) continue
      else if (n.classList.contains('footnote-ref')) {
        const id = ids.get(n.querySelector('a')?.getAttribute('href') || '')
        if (id && !seen.has(id)) {
          seen.add(id)
          out.push(
            new Bookmark({
              id: 'Note_' + id,
              children: [new FootnoteReferenceRun(id)],
            }),
          )
        } else if (id)
          out.push(
            new InternalHyperlink({
              anchor: 'Note_' + id,
              children: [new TextRun({ text: String(id), superScript: true })],
            }),
          )
        else out.push(new TextRun(n.textContent || ''))
      } else if (n instanceof HTMLAnchorElement) {
        const url = n.getAttribute('href') || ''
        const anchor = url.startsWith('#')
          ? bookmarks.get(decode(url.slice(1)))
          : null
        const nested = runs(
          n.childNodes,
          { ...style, style: 'Hyperlink', color: '2C65A0' },
          max,
        )
        if (anchor)
          out.push(new InternalHyperlink({ anchor, children: nested }))
        else if (/^(https?:|mailto:)/i.test(url))
          out.push(new ExternalHyperlink({ link: url, children: nested }))
        else out.push(...nested)
      } else if (n.tagName === 'BR') out.push(new TextRun({ break: 1 }))
      else if (n instanceof HTMLInputElement)
        out.push(
          new TextRun({ text: n.checked ? '☑' : '☐', font: 'Segoe UI Symbol' }),
        )
      else if (n.tagName === 'VIDEO' || n.tagName === 'AUDIO')
        out.push(
          new TextRun({
            color: '6A737D',
            text:
              '[' +
              (n.tagName === 'VIDEO' ? '视频' : '音频') +
              ' · ' +
              decodeURIComponent(
                (n.getAttribute('data-src') || n.getAttribute('src') || '')
                  .split('/')
                  .pop() || '',
              ) +
              ']',
          }),
        )
      else
        out.push(
          ...runs(
            n.childNodes,
            {
              ...style,
              ...inlineStyle(n as HTMLElement),
              ...styles[n.tagName],
            },
            max,
          ),
        )
    }
    return out
  }
  function table(t: HTMLTableElement) {
    const columnWidths = tableWidths(t)
    const rows = Array.from(
      t.rows,
      (row, i) =>
        new TableRow({
          tableHeader: i === 0 ? true : undefined,
          cantSplit: true,
          children: Array.from(row.cells, (cell, index) => {
            const header = cell.tagName === 'TH'
            return new TableCell({
              width: { type: WidthType.DXA, size: columnWidths[index] },
              shading: {
                fill: header ? 'E9EEF4' : i % 2 ? 'FFFFFF' : 'F6F8FA',
              },
              children: [
                new Paragraph({
                  keepNext: header,
                  alignment:
                    cell.style.textAlign === 'right'
                      ? AlignmentType.RIGHT
                      : cell.style.textAlign === 'center'
                        ? AlignmentType.CENTER
                        : AlignmentType.LEFT,
                  spacing: { before: 0, after: 0, line: 295 },
                  children: runs(
                    cell.childNodes,
                    { bold: header },
                    Math.max(8, (columnWidths[index] - 240) / 15),
                  ),
                }),
              ],
            })
          }),
        }),
    )
    return new Table({
      rows,
      columnWidths,
      layout: TableLayoutType.FIXED,
      width: { size: usable, type: WidthType.DXA },
      margins: { top: 80, bottom: 80, left: 120, right: 120 },
      borders: {
        top: line,
        bottom: line,
        left: line,
        right: line,
        insideHorizontal: line,
        insideVertical: line,
      },
    })
  }
  function list(ul: Element, out: Block[], depth = 0, quote = 0) {
    const ordered = ul.tagName === 'OL'
    const level = Math.min(8, depth)
    const reference = 'List_' + numbering.length
    const start = Number(ul.getAttribute('start') ?? 1)
    numbering.push({
      reference,
      levels: Array.from({ length: level + 1 }, (_, i) => ({
        level: i,
        start: i === level ? start : 1,
        format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
        text: ordered ? '%' + (i + 1) + '.' : ['•', '◦', '▪'][i % 3],
        alignment: AlignmentType.LEFT,
        style: {
          paragraph: {
            indent: { left: (i + 1) * 410 + quote * 360, hanging: 340 },
          },
        },
      })),
    })
    for (const li of ul.children) {
      let first = true,
        inline: Node[] = []
      const flush = () => {
        if (!inline.length) return
        const task = inline.some((n) => n instanceof HTMLInputElement)
        if (inline.some((x) => x.nodeType !== 3 || x.textContent?.trim())) {
          out.push(
            new Paragraph({
              children: runs(inline),
              spacing: { before: 0, after: 60, line: 295 },
              ...(first && !task
                ? { numbering: { reference, level } }
                : {
                    indent: {
                      left: (level + 1) * 410 + quote * 360,
                      hanging: task ? 340 : 0,
                    },
                  }),
            }),
          )
          first = false
        }
        inline = []
      }
      for (const n of li.childNodes) {
        if (n instanceof Element && ['OL', 'UL'].includes(n.tagName)) {
          flush()
          list(n, out, depth + 1, quote)
        } else if (n instanceof Element && n.tagName === 'P') {
          flush()
          inline.push(...n.childNodes)
          flush()
        } else if (
          n instanceof Element &&
          ['BLOCKQUOTE', 'PRE', 'TABLE'].includes(n.tagName)
        ) {
          flush()
          block(n, out, quote + 1)
        } else inline.push(n)
      }
      flush()
    }
  }
  const drawings = new Map<Element, ImageRun>()
  for (const div of el.querySelectorAll<HTMLElement>('.diagram-export')) {
    const drawing = await diagram(div).catch(() => null)
    if (drawing) drawings.set(div, drawing)
  }
  function block(n: Element, out: Block[], quote = 0) {
    const tag = n.tagName
    const base: IParagraphOptions = {
      spacing: { after: 145, line: 310 },
      ...(quote
        ? {
            indent: { left: quote * 360 },
            border: {
              left: {
                style: BorderStyle.SINGLE,
                size: 16,
                color: 'AFC5DB',
                space: 10,
              },
            },
          }
        : {}),
    }
    if (
      n.classList.contains('footnotes') ||
      n.classList.contains('footnotes-sep')
    )
      return
    if (n instanceof HTMLTableElement) {
      out.push(table(n))
      return
    }
    if (tag === 'OL' || tag === 'UL') {
      list(n, out, 0, quote)
      return
    }
    if (tag === 'BLOCKQUOTE') {
      for (const c of n.children) block(c, out, quote + 1)
      return
    }
    if (
      tag === 'PRE' ||
      (n.classList.contains('diagram-export') && !drawings.has(n))
    ) {
      const raw = n.getAttribute('data-mermaid') || n.textContent || ''
      const lang = n.classList.contains('diagram-export')
        ? 'mermaid'
        : n
            .querySelector('code')
            ?.className.match(/language-([\w+#.-]{1,35})/)?.[1] || ''
      const id = 'TypeMDCode' + codeStyles.size
      if (!codeStyles.has(lang)) codeStyles.set(lang, id)
      const children = raw
        .replace(/\n$/, '')
        .split('\n')
        .map(
          (text, i) =>
            new TextRun({
              font: 'Consolas',
              size: 20,
              text,
              ...(i ? { break: 1 } : {}),
            }),
        )
      out.push(
        new Paragraph({
          ...base,
          style: codeStyles.get(lang),
          spacing: { before: 80, after: 130, line: 270 },
          shading: { fill: 'F3F5F7' },
          children,
        }),
      )
      return
    }
    if (n.classList.contains('manual-break')) {
      out.push(new Paragraph({ children: [new PageBreak()] }))
      return
    }
    if (tag === 'HR') {
      out.push(
        new Paragraph({
          border: { bottom: line },
          spacing: { after: 140, line: 40 },
        }),
      )
      return
    }
    const draw = drawings.get(n)
    if (draw || n.hasAttribute('data-tex')) {
      out.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 140, after: 180 },
          children: draw ? [draw] : equationLine(n),
        }),
      )
      return
    }
    if (containers.has(tag)) {
      const align = alignment(n),
        own = inlineStyle(n as HTMLElement)
      let inline: Node[] = []
      const flush = () => {
        if (inline.some((x) => x.nodeType !== 3 || x.textContent?.trim()))
          out.push(
            new Paragraph({
              ...base,
              alignment: align,
              children: runs(inline, own),
            }),
          )
        inline = []
      }
      for (const c of n.childNodes) {
        if (c instanceof Element && blockTags.has(c.tagName)) {
          flush()
          block(c, out, quote)
        } else inline.push(c)
      }
      flush()
      return
    }
    const h = /^H([1-6])$/.exec(tag)
    const anchor = bookmarks.get(n.id)
    const items = runs(n.childNodes)
    out.push(
      new Paragraph({
        ...base,
        heading: h ? headings[Number(h[1]) - 1] : undefined,
        ...(h
          ? {
              keepNext: true,
              keepLines: true,
              spacing: { before: out.length ? 210 : 0, after: 120 },
            }
          : {}),
        alignment:
          alignment(n) ??
          (n.children.length === 1 && n.firstElementChild?.tagName === 'IMG'
            ? AlignmentType.CENTER
            : undefined),
        children: anchor
          ? [new Bookmark({ id: anchor, children: items })]
          : items,
      }),
    )
  }
  for (const item of el.querySelectorAll('.footnotes li.footnote-item')) {
    const id = ids.size + 1
    const children: Block[] = []
    for (const c of item.children) block(c, children)
    if (!children.length)
      children.push(new Paragraph({ children: runs(item.childNodes) }))
    footnotes[String(id)] = { children }
    ids.set('#' + item.id, id)
  }
  const children: Block[] = []
  for (const n of el.children) block(n, children)
  const defaults = {
    document: {
      run: { font, size: 23, color: '242A31' },
      paragraph: { spacing: { line: 300, after: 130 } },
    },
  }
  for (let i = 0; i < 6; i++)
    defaults['heading' + (i + 1)] = {
      run: {
        font,
        size: [38, 30, 26, 24, 23, 22][i],
        bold: true,
        color: '20252B',
      },
      paragraph: { keepNext: true, keepLines: true },
    }
  return Packer.toBase64String(
    new Document({
      creator: 'TypeMD',
      title,
      footnotes,
      numbering: { config: numbering },
      styles: {
        default: defaults,
        characterStyles: [
          {
            id: 'TypeMDInline',
            name: 'TypeMD Inline',
            run: { font: 'Consolas' },
          },
        ],
        paragraphStyles: Array.from(codeStyles, ([lang, id]) => ({
          id,
          name: 'TypeMD Code ' + lang,
          run: { font: 'Consolas' },
        })),
      },
      sections: [
        {
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { left: 1273, right: 1273, top: 1190, bottom: 1190 },
            },
          },
          children,
        },
      ],
    }),
  )
}
