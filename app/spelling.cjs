const { app, session } = require('electron')
const path = require('node:path')
const files = require('./files.cjs')
const mac = process.platform === 'darwin'
const config = path.join(app.getPath('userData'), 'spelling.txt')
let current = ''
const available = () =>
  mac ? ['system'] : session.defaultSession.availableSpellCheckerLanguages
function apply(code) {
  const ses = session.defaultSession
  if (code && !mac) ses.setSpellCheckerLanguages([code])
  ses.setSpellCheckerEnabled(!!code)
  current = code
}
function init(broadcast) {
  let stored = ''
  try {
    stored = require('node:fs').readFileSync(config, 'utf8')
  } catch {}
  apply(stored && available().includes(stored) ? stored : '')
  const ses = session.defaultSession
  for (const [event, message] of [
    ['download-begin', '正在下载拼写词典'],
    ['download-failure', '词典下载失败，请检查网络后重新选择语言'],
    ['download-success', '拼写词典下载完成'],
  ]) {
    ses.on('spellcheck-dictionary-' + event, (_, lang) => {
      if (current === lang) broadcast('spellNotice', message + ' · ' + lang)
    })
  }
}
let pending = Promise.resolve()
function change(code, broadcast) {
  return (pending = pending
    .catch(() => {})
    .then(async () => {
      if (code !== '' && !available().includes(code))
        throw Error('不可用的词典语言')
      await files.atomic(config, code)
      apply(code)
      broadcast('spellingChanged', code)
    }))
}
async function info() {
  const words = mac
    ? []
    : await session.defaultSession.listWordsInSpellCheckerDictionary()
  return { languages: available(), current, words: words.sort() }
}
function remove(word) {
  if (!session.defaultSession.removeWordFromSpellCheckerDictionary(word))
    throw Error('无法移除该词')
}
function items(wc, params, send) {
  const word = params.misspelledWord
  if (!current || !word) return []
  const suggestions = (params.dictionarySuggestions || [])
    .slice(0, 6)
    .map((label) => ({ label, click: () => wc.replaceMisspelling(label) }))
  if (!suggestions.length)
    suggestions.push({ label: '没有拼写建议', enabled: false })
  return [
    ...suggestions,
    { type: 'separator' },
    {
      label: '加入词典',
      click: () => {
        if (!wc.session.addWordToSpellCheckerDictionary(word))
          send('spellNotice', '无法加入词典')
      },
    },
    { label: '拼写检查…', click: () => send('spellcheck') },
    { type: 'separator' },
  ]
}
module.exports = { init, info, change, remove, items, current: () => current }
