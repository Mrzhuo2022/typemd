import { htmlImage, normalizeLabel } from './media'
import { settings } from './ui'
import { call, ctx, node, modal, notice, basename } from './shared'
import type { EditorView } from '@codemirror/view'
import { markdownLanguage } from '@codemirror/lang-markdown'

export function imageMeta(source: string) {
  const yaml =
    /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)(?:\r?\n|$)/.exec(source)?.[1] || ''
  function field(name: string) {
    const value = new RegExp('^' + name + ':[ \\t]*(.+)$', 'm')
      .exec(yaml)?.[1]
      ?.trim()
    return value?.replace(/^["']|["']$/g, '') || ''
  }
  return {
    root: field('typora-root-url'),
    folder: field('typora-copy-images-to'),
  }
}
export const encodePath = (s: string) =>
  s
    .split('/')
    .map((p) =>
      encodeURIComponent(p)
        .replace(/%3A/gi, ':')
        .replaceAll('(', '%28')
        .replaceAll(')', '%29'),
    )
    .join('/')
type Reference = {
  pos: number
  html?: boolean
  from: number
  to: number
  url: string
  alt: string
}
function images(source: string) {
  const refs: Reference[] = []
  const definitions = new Map<
    string,
    { from: number; to: number; url: string }
  >()
  const tree = markdownLanguage.parser.parse(source)
  tree.iterate({
    enter(n) {
      if (n.name === 'LinkReference') {
        const label = n.node.getChild('LinkLabel'),
          url = n.node.getChild('URL')
        if (label && url) {
          const key = normalizeLabel(source.slice(label.from + 1, label.to - 1))
          if (!definitions.has(key))
            definitions.set(key, {
              from: url.from,
              to: url.to,
              url: source.slice(url.from, url.to).replace(/^<|>$/g, ''),
            })
        }
        return false
      }
      if (n.name === 'CodeBlock' || n.name === 'FencedCode') return false
    },
  })
  tree.iterate({
    enter(n) {
      if (n.name === 'FencedCode' || n.name === 'CodeBlock') return false
      if (n.name === 'HTMLTag' || n.name === 'HTMLBlock') {
        const raw = source.slice(n.from, n.to)
        const m = htmlImage(raw)
        if (m) {
          // Locate the actual attribute, skipping quoted alt/title values.
          const attrs = raw.matchAll(
            /(?:^|\s)([\w:-]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g,
          )
          for (const a of attrs)
            if (a[1].toLowerCase() === 'src') {
              const start = n.from + a.index! + a[0].length - a[2].length
              refs.push({
                from: start,
                to: start + a[2].length,
                url: m.url,
                alt: m.label,
                pos: n.from,
                html: true,
              })
              break
            }
        }
        return false
      }
      if (n.name !== 'Image') return
      const dest = n.node.getChild('URL')
      const marks = n.node.getChildren('LinkMark')
      const alt = source.slice(n.from + 2, marks[1]?.from || n.to)
      if (dest)
        refs.push({
          from: dest.from,
          to: dest.to,
          url: source.slice(dest.from, dest.to).replace(/^<|>$/g, ''),
          alt,
          pos: n.from,
        })
      else {
        const key = n.node.getChild('LinkLabel')
        const ref = definitions.get(
          normalizeLabel(
            (key && source.slice(key.from + 1, key.to - 1)) || alt,
          ),
        )
        if (ref) refs.push({ ...ref, pos: n.from, alt })
      }
      return false
    },
  })
  return refs
}
export async function manageImages(
  view: EditorView,
  docFile: string,
  pos?: number,
) {
  const initial = view.state.doc
  const refs = images(initial.toString())
  const byURL = new Map<string, Reference>()
  for (const r of refs)
    if (!/^(?:https?:|data:)/i.test(r.url)) byURL.set(r.url, r)
  if (!byURL.size) return notice('当前文档没有可管理的本地图片')
  const d = modal('管理本地图片'),
    list = node('div', 'assetList'),
    buttons = node('div', 'dialogBar')
  const selected = new Set<string>()
  const current = pos == null ? null : refs.find((r) => r.pos === pos)
  const meta = imageMeta(initial.sliceString(0, 8192))
  const toggle = node('button', '', '全选 / 取消全选')
  const copy = node('button', '', '复制到图片目录')
  const upload = node('button', 'primary', '通过 PicGo 上传…')
  buttons.append(toggle, copy, upload)
  const summary = node('div', 'assetSummary')
  d.append(summary, list, buttons)
  function count() {
    summary.textContent =
      '已选 ' +
      selected.size +
      ' / ' +
      byURL.size +
      ' 张图片 · 替换相同路径的全部引用'
    copy.toggleAttribute('disabled', !selected.size)
    upload.toggleAttribute('disabled', !selected.size)
  }
  for (const [url, ref] of byURL) {
    const row = node('label', 'assetRow')
    const box = document.createElement('input')
    box.type = 'checkbox'
    if (current?.url === url) {
      box.checked = true
      selected.add(url)
    }
    box.onchange = () => {
      if (box.checked) selected.add(url)
      else selected.delete(url)
      count()
    }
    const title = node('span', '', ref.alt || basename(url))
    title.append(node('small', '', url))
    row.append(box, title)
    list.append(row)
  }
  toggle.onclick = () => {
    const value = selected.size !== byURL.size
    list.querySelectorAll('input').forEach((box) => {
      box.checked = value
      box.dispatchEvent(new Event('change'))
    })
  }
  count()
  async function run(method: string) {
    if (!docFile && method === 'copy') {
      summary.textContent = '请先保存文档'
      return
    }
    const urls = [...selected]
    const file = docFile
    const changes = new Map<string, string>()
    try {
      buttons.querySelectorAll('button').forEach((el) => (el.disabled = true))
      summary.textContent =
        method === 'copy' ? '正在复制图片…' : '等待 PicGo 返回图片链接…'
      const result = await call('manageImages', {
        method,
        urls,
        dir: ctx.dir,
        file,
        root: meta.root,
        folder: settings.useImageFolder ? meta.folder : '',
      })
      if (!result) {
        count()
        return
      }
      urls.forEach((url, i) =>
        changes.set(
          url,
          method === 'copy'
            ? encodePath(result[i])
            : result[i].replaceAll('(', '%28').replaceAll(')', '%29'),
        ),
      )
      if (view.state.doc !== initial || !d.open) {
        notice('文档已改变，未自动替换链接')
        return
      }
      view.dispatch({
        changes: [
          ...new Map(
            refs.filter((r) => changes.has(r.url)).map((r) => [r.from, r]),
          ).values(),
        ]
          .sort((a, b) => a.from - b.from)
          .map((r) => ({
            from: r.from,
            to: r.to,
            insert: r.html
              ? '"' +
                changes
                  .get(r.url)!
                  .replaceAll('&', '&amp;')
                  .replaceAll('"', '&quot;') +
                '"'
              : changes.get(r.url)!,
          })),
        userEvent: 'input.images',
      })
      d.close()
      view.focus()
      notice('已更新 ' + urls.length + ' 张图片的引用')
    } catch (e) {
      summary.textContent = String((e as Error).message).replace(
        /^Error invoking remote method .*?: Error: /,
        '',
      )
    } finally {
      buttons.querySelectorAll('button').forEach((el) => (el.disabled = false))
    }
  }
  copy.onclick = () => run('copy')
  upload.onclick = () => run('upload')
}
