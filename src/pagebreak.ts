export const pageMarker = '<!-- pagebreak -->'
export const isPageBreak = (line: string) =>
  /^(?:<!--\s*pagebreak\s*-->|<div\s+style=["']\s*page-break-after\s*:\s*always\s*;?\s*["']\s*>\s*<\/div>)$/i.test(
    line.trim(),
  )
