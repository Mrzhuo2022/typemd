import { EditorState } from '@codemirror/state'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxTree, ensureSyntaxTree } from '@codemirror/language'
import { bounded } from '../../src/windowed'
const base =
  '# 章一\n\n## 标题\n\n文字 **内容** 和 [链接](here)。\n\n- item\n- one\n\n> 引用\n\n'.repeat(
    5100,
  )
const md = markdown({ base: markdownLanguage })
let state = EditorState.create({ doc: base, extensions: [bounded(md)] })
function signature(tree) {
  const out = []
  tree.iterate({
    to: 1330,
    enter(n) {
      if (n.name !== 'Document' && n.from < 1329)
        out.push(n.name + ' ' + n.from + ' ' + n.to)
    },
  })
  return out
}
let seed = 79
function rand(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed % n
}
for (let i = 0; i < 350; i++) {
  const from = rand(1100),
    to = from + rand(4),
    insert = [
      'x',
      '中',
      '***',
      '[url](link)',
      '\n',
      '\n\n',
      ' ',
      '',
      '## ',
      '> ',
    ][rand(10)]
  state = state.update({ changes: { from, to, insert } }).state
  const a = signature(ensureSyntaxTree(state, 1330, 1000) || syntaxTree(state))
  const b = signature(md.language.parser.parse(state.sliceDoc(0, 5000)))
  if (a.join() != b.join()) {
    let j = 0
    while (a[j] === b[j]) j++
    throw Error(
      JSON.stringify({
        i,
        from,
        to,
        insert,
        j,
        a: a.slice(j, j + 4),
        b: b.slice(j, j + 4),
      }),
    )
  }
}
console.log('350 incremental edits match fresh parse')
