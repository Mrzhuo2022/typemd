// Benchmark folder search on a 10,000-file Markdown tree using the real
// search worker path. Run: node tests/bench/folder-search-bench.cjs [rounds]
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { searchInWorker } = require('../../app/library.cjs')

const rounds = Number(process.argv[2]) || 3

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-10k-'))
  const filler =
    '本地优先 Markdown 编辑器，支持表格、公式与图表。Plain text paragraph for realistic indexing. '
  // 100 subdirectories × 100 files = 10,000 files (~1.5 KB each).
  // Sequential writes keep file descriptors bounded on Windows.
  for (let d = 0; d < 100; d++) {
    const sub = path.join(root, 'dir' + String(d).padStart(3, '0'))
    await fs.mkdir(sub)
    for (let f = 0; f < 100; f++) {
      const index = d * 100 + f
      const body = filler.repeat(12)
      // Every 5th file has two matches -> 2,000 matches total.
      const hit = index % 5 === 0
      await fs.writeFile(
        path.join(sub, `note${f}.md`),
        `# 文档 ${index}\n\n` +
          body +
          (hit
            ? '\n\n基准关键词 出现在这里。\n\n' +
              body.slice(0, 300) +
              '基准关键词。\n'
            : '') +
          body,
      )
    }
  }
  return root
}

async function measure(root) {
  const rss = () => process.memoryUsage().rss
  const before = rss()
  let peak = before
  const sampler = setInterval(() => {
    peak = Math.max(peak, rss())
  }, 20)

  const t0 = performance.now()
  const first = await searchInWorker(
    { dir: root, query: '基准关键词', options: {} },
    new AbortController().signal,
  )
  const firstMs = performance.now() - t0
  const firstRss = rss()

  // A single pass with a raised cap finds all 4,000 matches.
  const t1 = performance.now()
  const full = await searchInWorker(
    { dir: root, query: '基准关键词', options: { limit: 10000 } },
    new AbortController().signal,
  )
  const fullMs = performance.now() - t1

  // Interactive paging resumes at the {file, pos} cursor without re-reading
  // files that are already behind the cursor.
  const t2 = performance.now()
  let cursor = null,
    total = 0,
    pages = 0
  for (;;) {
    const page = await searchInWorker(
      { dir: root, query: '基准关键词', options: { cursor } },
      new AbortController().signal,
    )
    if (!page.hits.length) break
    pages++
    total += page.hits.length
    cursor = page.nextCursor || null
    if (!page.more || !cursor) break
  }
  const pagedMs = performance.now() - t2
  clearInterval(sampler)
  peak = Math.max(peak, rss())
  return {
    firstPageHits: first.hits.length,
    firstPageMs: Math.round(firstMs * 10) / 10,
    firstPageRssDeltaMiB: Math.round(((firstRss - before) / 1048576) * 10) / 10,
    allHits: total,
    fullSinglePassHits: full.hits.length,
    fullSinglePassMs: Math.round(fullMs * 10) / 10,
    pages,
    pagedAllMs: Math.round(pagedMs * 10) / 10,
    peakRssDeltaMiB: Math.round(((peak - before) / 1048576) * 10) / 10,
  }
}

async function main() {
  const root = await fixture()
  try {
    const results = []
    for (let i = 0; i < rounds; i++) {
      const r = await measure(root)
      results.push(r)
      console.error(`round ${i + 1}: ${JSON.stringify(r)}`)
    }
    const median = (k) =>
      results.map((r) => r[k]).sort((a, b) => a - b)[
        Math.floor(results.length / 2)
      ]
    const summary = {
      date: new Date().toISOString().slice(0, 10),
      platform: process.platform + ' ' + process.arch,
      node: process.versions.node,
      files: 10000,
      expectedHits: 4000,
      rounds,
      median: {
        firstPageMs: median('firstPageMs'),
        firstPageRssDeltaMiB: median('firstPageRssDeltaMiB'),
        fullSinglePassMs: median('fullSinglePassMs'),
        pagedAllMs: median('pagedAllMs'),
        peakRssDeltaMiB: median('peakRssDeltaMiB'),
      },
      results,
    }
    if (process.env.TYPEMD_SEARCH_BENCH_OUT)
      await fs.writeFile(
        process.env.TYPEMD_SEARCH_BENCH_OUT,
        JSON.stringify(summary, null, 2) + '\n',
      )
    console.log(JSON.stringify(summary, null, 2))
  } finally {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 })
  }
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
