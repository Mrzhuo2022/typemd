// Equation numbers and \label / \ref references. KaTeX has neither, so the
// TeX is prepared before rendering. This module stays free of DOM and editor
// imports because the document analysis runs in a worker.

export type MathBlock = {
  at: number
  label?: string
  tag?: string
  ams?: boolean
}
export type MathIndex = {
  labels: Map<string, string>
  numbers: Map<number, string>
}
const label = /\\label\s*\{([^{}]*)\}/
const tag = /\\tag\s*\{([^{}]*)\}/
const ams =
  /\\begin\{(?:equation|align|gather|multline|flalign|alignat|eqnarray)\}/

// Display math blocks in document order, keyed by the offset of their first
// line. Which ones get a number is decided later by the reader's preference.
export function mathBlocks(doc: readonly { text: string; at: number }[]) {
  const out: MathBlock[] = []
  let i = 0
  const add = (at: number, body: string[]) => {
    const tex = body.join('\n')
    out.push({
      at,
      label: label.exec(tex)?.[1],
      tag: tag.exec(tex)?.[1],
      ams: ams.test(tex),
    })
  }
  while (i < doc.length) {
    const { text, at } = doc[i],
      trimmed = text.trim()
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text)
    if (fence) {
      // Neither a backtick nor a tilde is special in a regular expression.
      const close = new RegExp(
        '^ {0,3}' + fence[1][0] + '{' + fence[1].length + ',}[ \t]*$',
      )
      const isMath = /^math\b/.test(fence[2].trim())
      const body: string[] = []
      while (++i < doc.length && !close.test(doc[i].text))
        body.push(doc[i].text)
      i++
      if (isMath && i <= doc.length) add(at, body)
      continue
    }
    if (trimmed === '$$' || trimmed === '\\[') {
      const end = trimmed === '$$' ? '$$' : '\\]',
        body: string[] = []
      while (++i < doc.length && doc[i].text.trim() !== end)
        body.push(doc[i].text)
      i++
      if (i <= doc.length) add(at, body)
      continue
    }
    const single = /^\\\[\s*([\s\S]*?)\s*\\\]$/.exec(trimmed)
    if (single) add(at, [single[1]])
    i++
  }
  return out
}

// Number the blocks. An explicit \tag always wins; automatic numbers only
// count the equations that receive one.
export function numberMath(blocks: readonly MathBlock[], mode: string) {
  const labels = new Map<string, string>(),
    numbers = new Map<number, string>()
  let n = 0
  for (const b of blocks) {
    let number = b.tag
    if (
      number === undefined &&
      (mode === '全部' || (mode === 'LaTeX 规则' && b.ams))
    )
      number = String(++n)
    if (number === undefined) continue
    numbers.set(b.at, number)
    if (b.label && !labels.has(b.label)) labels.set(b.label, number)
  }
  return { labels, numbers }
}

// Strip \label, resolve references and append the number for a block at `at`.
export function prepareMath(tex: string, index: MathIndex, at?: number) {
  const lookup = (name: string) => index.labels.get(name) ?? '?'
  let out = tex
    .replace(/\\label\s*\{[^{}]*\}/g, '')
    .replace(
      /\\eqref\s*\{([^{}]*)\}/g,
      (_m, name: string) => '(' + lookup(name) + ')',
    )
    .replace(/\\ref\s*\{([^{}]*)\}/g, (_m, name: string) => lookup(name))
  const number = at === undefined ? undefined : index.numbers.get(at)
  if (number !== undefined && !/\\tag\s*\{/.test(out))
    out += ' \\tag{' + number + '}'
  return out
}
