import { EditorState, type ChangeSet } from '@codemirror/state'
import {
  ensureSyntaxTree,
  indentRange,
  indentUnit,
  LanguageDescription,
} from '@codemirror/language'
import { toggleComment } from '@codemirror/commands'
import { languages } from '@codemirror/language-data'

// Parse a fence in isolation. Its body can extend far past the live Markdown
// viewport, and the Markdown opening and closing lines must never be edited.
self.onmessage = async ({ data }) => {
  try {
    const { text, language, width, from, to, operation } = data
    const desc = LanguageDescription.matchLanguageName(
      languages,
      language,
      true,
    )
    if (!desc) throw Error('未找到该语言的代码工具，请先选择代码语言')
    const syntax = await desc.load()
    const state = EditorState.create({
      doc: text,
      selection: { anchor: from, head: to },
      extensions: [
        syntax,
        EditorState.tabSize.of(width),
        indentUnit.of(' '.repeat(width)),
      ],
    })
    if (!ensureSyntaxTree(state, state.doc.length, 5000))
      throw Error('代码解析用时过长，未修改内容')
    let changes: ChangeSet | undefined
    if (operation === 'comment') {
      if (
        !toggleComment({
          state,
          dispatch: (tr) => {
            changes = tr.changes
          },
        })
      )
        throw Error('该语言没有可用的注释规则')
    } else {
      const end = to > from && to === state.doc.lineAt(to).from ? to - 1 : to
      changes = indentRange(state, from, end)
    }
    const edits: { from: number; to: number; insert: string }[] = []
    changes?.iterChanges((from, to, _a, _b, inserted) => {
      edits.push({ from, to, insert: inserted.toString() })
    })
    self.postMessage({ edits })
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : '无法处理这段代码',
    })
  }
}
