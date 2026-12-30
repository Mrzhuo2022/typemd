import { analyze } from './analyze'
import { measure } from './counting'
import { Text, ChangeSet } from '@codemirror/state'
let doc = Text.empty
let revision = -1
self.onmessage = ({ data }) => {
  if (data.selectionId) {
    if (revision === data.revision)
      self.postMessage({
        selectionId: data.selectionId,
        revision,
        result: measure(doc.slice(data.from, data.to)),
      })
    return
  }
  revision = data.revision
  if (data.bytes)
    doc = Text.of(new TextDecoder().decode(data.bytes).split(/\r\n?|\n/))
  else if (data.text != null) doc = Text.of(data.text.split('\n'))
  else doc = ChangeSet.fromJSON(data.changes).apply(doc)
  self.postMessage(analyze(doc, revision))
}
