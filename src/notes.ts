import type { Text } from '@codemirror/state'
export type Footnote = {
  from: number
  body: number
  to: number
  content: string
}
export const definition = /^ {0,3}\[\^([^\s\]]+)\]:[ \t]*/
export function noteBody(doc: Text, from: number, marker: string): Footnote {
  const line = doc.lineAt(from),
    body = from + marker.length
  let to = line.to,
    content = doc.sliceString(body, to)
  for (let i = line.number + 1; i <= doc.lines; i++) {
    const next = doc.line(i)
    if (
      !next.text.trim() &&
      i < doc.lines &&
      /^(?: {4}|\t)/.test(doc.line(i + 1).text)
    ) {
      content += '\n'
      continue
    }
    if (!/^(?: {4}|\t)/.test(next.text)) break
    content += '\n' + next.text.replace(/^(?: {4}|\t)/, '')
    to = next.to
  }
  return { from, body, to, content }
}
export function freshLabel(doc: Text) {
  const used = new Set<string>()
  for (const line of doc.iterLines())
    if (line.includes('[^'))
      for (const match of line.matchAll(/\[\^(\d+)\]/g)) used.add(match[1])
  let i = 1
  while (used.has(String(i))) i++
  return String(i)
}
