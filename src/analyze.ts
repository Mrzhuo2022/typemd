import { measure } from './counting'
import { definition, noteBody, type Footnote } from './notes'
import { normalizeLabel, type Target } from './media'
import { documentHeadings } from './headings'
import { mathBlocks } from './numbering'
import type { Text } from '@codemirror/state'

export function analyze(doc: Text, revision: number) {
  let toc = false
  const headings = Array.from(documentHeadings(doc))
  let pos = 0
  let meta = false,
    fence = ''
  const notes = new Map<string, Footnote>()
  const refs = new Map<string, Target>()
  const lines: { text: string; at: number }[] = []
  for (const line of doc.iterLines()) {
    if (
      pos === 0 &&
      line === '---' &&
      doc.lines > 1 &&
      /^[\w-]+:/.test(doc.line(2).text)
    )
      meta = true
    else if (meta && /^(---|\.\.\.)\s*$/.test(line)) meta = false
    if (meta) {
      pos += line.length + 1
      continue
    }
    lines.push({ text: line, at: pos })
    const marker = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)
    if (marker) {
      if (!fence) fence = marker[1]
      else if (
        marker[1].startsWith(fence) &&
        !line.slice(marker[0].length).trim()
      )
        fence = ''
    }
    if (!fence && /^ {0,3}\[/.test(line)) {
      const note = definition.exec(line)
      if (note && !notes.has(note[1]))
        notes.set(note[1], noteBody(doc, pos, note[0]))
      if (/^\[toc\]$/i.test(line)) toc = true
      const match =
        /^ {0,3}\[([^\]^][^\]]*)\]:\s*(?:<([^>]+)>|(\S+))(?:\s+(?:"([^"]*)"|'([^']*)'|\(([^)]*)\)))?\s*$/.exec(
          line,
        )
      if (match) {
        const key = normalizeLabel(match[1])
        if (!refs.has(key))
          refs.set(key, {
            url: match[2] || match[3],
            title: match[4] || match[5] || match[6] || '',
          })
      }
    }

    pos += line.length + 1
  }
  return {
    notes,
    refs,
    headings,
    totals: measure(doc),
    toc,
    math: mathBlocks(lines),
    revision,
  }
}
