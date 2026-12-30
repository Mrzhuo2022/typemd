import { toMarkdown } from './paste'
import { wordImport } from './word-import'
export async function convert(filename: string, data: string) {
  return filename.toLowerCase().endsWith('.docx')
    ? wordImport(data)
    : toMarkdown(data, true)
}
