import { searchOptions } from './find'
import { modal, node, call, notice } from './shared'
export async function searchLibrary(
  root: string,
  open: (
    file: string,
    pos: number,
    end: number,
    version: string | null,
    encoding?: string | null,
  ) => Promise<void>,
  current?: { file: string; text: string; encoding?: string },
) {
  if (!root) {
    notice('请先打开一个文件夹')
    return
  }
  const hint = current
    ? '当前文档包含未保存的更改，其他文档使用磁盘内容'
    : '搜索已保存的 Markdown 和文本文件'
  const dialog = modal('在文件夹中查找'),
    q = document.createElement('input'),
    list = node('div', 'results'),
    info = node('p', 'empty', hint),
    moreBtn = node('button', 'moreResults', '加载更多结果') as HTMLButtonElement
  moreBtn.hidden = true
  q.placeholder = '输入正文关键词'
  const controls = node('div', 'findRow folderFind')
  const options = searchOptions(controls, () => {
    q.focus()
    update()
  })
  controls.prepend(q)
  dialog.append(controls, info, list, moreBtn)
  q.focus()
  let prev = 0,
    timer: number,
    shown = 0,
    skipped = 0,
    cursor: { file: string; pos: number } | null = null,
    hasMore = false,
    loadingMore = false,
    active = 0
  q.oninput = () => update()
  function renderHits(hits: any[]) {
    for (const hit of hits) {
      const b = node('button', list.childNodes.length ? '' : 'highlighted')
      const start = hit.highlight,
        end = Math.min(hit.snippet.length, start + hit.end - hit.pos)
      b.append(
        hit.snippet.slice(0, start),
        node('mark', '', hit.snippet.slice(start, end)),
        hit.snippet.slice(end),
        node(
          'small',
          '',
          hit.name +
            (hit.version ? '' : '（编辑中）') +
            ' · 第 ' +
            hit.line +
            ' 行',
        ),
      )
      b.onclick = () => {
        dialog.close()
        open(hit.file, hit.pos, hit.end, hit.version, hit.encoding).catch(
          notice,
        )
      }
      list.append(b)
    }
  }
  function describe(
    count: number,
    skipped: number,
    more: boolean,
    partial: boolean,
  ) {
    return (
      (more ? '已显示 ' + count + ' 处匹配' : count + ' 处匹配') +
      (partial
        ? more
          ? '（本次已接近时间上限，可继续加载）'
          : '（已达到时间上限，未能搜完全部文件）'
        : '') +
      (skipped ? ' · 跳过 ' + skipped + ' 个超大或无法读取的文件' : '')
    )
  }
  // Show one page and update the counters. Resolves false when the page is
  // not the current query's.
  async function show(data: any) {
    renderHits(data.hits)
    shown += data.hits.length
    skipped += data.skipped || 0
    cursor = data.nextCursor || null
    hasMore = !!data.more && !!cursor
    moreBtn.hidden = !hasMore
    info.textContent = describe(shown, skipped, hasMore, !!data.partial)
  }
  async function loadMore() {
    if (loadingMore || !hasMore || !q.value) return
    loadingMore = true
    moreBtn.disabled = true
    moreBtn.textContent = '正在加载…'
    const id = prev
    try {
      // A page cut by the time budget may hold nothing new when slow files
      // sit between hits. Keep paging quietly so one click brings results.
      for (let round = 0; ; round++) {
        const data = await call('search', {
          dir: root,
          query: q.value,
          options: { ...options, current, cursor },
        })
        if (id !== prev || !dialog.isConnected) return
        show(data)
        if (data.hits.length || !hasMore || !data.partial || round >= 4) break
      }
    } catch (e) {
      if (id === prev) {
        notice(e)
        hasMore = false
        moreBtn.hidden = true
      }
    } finally {
      // A newer query owns the button now.
      if (id === prev) {
        loadingMore = false
        moreBtn.disabled = false
        moreBtn.textContent = '加载更多结果'
      }
    }
  }
  moreBtn.onclick = () => loadMore()
  function update() {
    active = 0
    loadingMore = false
    call('cancelSearch')
    const id = ++prev
    clearTimeout(timer)
    list.replaceChildren()
    shown = skipped = 0
    cursor = null
    hasMore = false
    moreBtn.hidden = true
    if (!q.value) {
      info.textContent = hint
      return
    }
    info.textContent = '正在搜索…'
    timer = window.setTimeout(async () => {
      try {
        const data = await call('search', {
          dir: root,
          query: q.value,
          options: { ...options, current },
        })
        if (id !== prev) return
        show(data)
      } catch (e) {
        if (id === prev)
          info.textContent =
            String((e as Error).message)
              .split('Error: ')
              .at(-1) || '查找失败'
      }
    }, 180)
  }
  q.onkeydown = (e) => {
    if (e.isComposing) return
    const results = list.querySelectorAll('button')
    if (!results.length) return
    if (e.key === 'Enter') {
      e.preventDefault()
      results[active]?.click()
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      results[active]?.classList.remove('highlighted')
      active =
        (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) %
        results.length
      results[active].classList.add('highlighted')
      results[active].scrollIntoView({ block: 'nearest' })
    }
  }
  dialog.addEventListener(
    'close',
    () => {
      prev++
      clearTimeout(timer)
      call('cancelSearch')
    },
    { once: true },
  )
}
export async function history(file: string, restore: (text: string) => void) {
  if (!file) {
    notice('请先保存文档')
    return
  }
  const d = modal('本地版本历史')
  const choices = await call('versions', file)
  if (!choices.length) {
    d.append(node('p', 'empty', '暂无历史版本。可在偏好设置中启用保存历史。'))
    return
  }
  const select = document.createElement('select'),
    preview = node('pre', 'versionPreview'),
    button = node('button', 'primary', '恢复到编辑器')
  for (const name of choices)
    select.add(
      new Option(new Date(Number(name.split('-')[0])).toLocaleString(), name),
    )
  select.onchange = async () => {
    const name = select.value
    button.setAttribute('disabled', '')
    try {
      const prior = await call('restore', { file, name })
      if (select.value !== name) return
      preview.textContent =
        prior.text.slice(0, 100000) + (prior.text.length > 100000 ? '\n…' : '')
      button.removeAttribute('disabled')
      button.onclick = () => {
        d.close()
        restore(prior.text.replace(/\r\n?/g, '\n'))
      }
    } catch (e) {
      notice(e)
    }
  }
  d.append(
    select,
    preview,
    node('p', 'empty', '恢复会替换编辑区内容，可以撤销。'),
    button,
  )
  select.dispatchEvent(new Event('change'))
}
