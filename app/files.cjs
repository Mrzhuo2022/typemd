const fs = require('node:fs/promises')
const path = require('node:path')
const crypto = require('node:crypto')
const { isUtf8 } = require('node:buffer')
const { encode } = require('./encode.cjs')
const { setTimeout: delay } = require('node:timers/promises')
const md = /\.(?:md|markdown|mdown|mkd|txt|mdx)$/i
const image = /\.(png|jpe?g|jfif|gif|webp|bmp|svg|avif)$/i
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex')
// Legacy encodings a reader may choose from. GB18030 covers GB2312 and GBK.
const encodings = [
  ['UTF-8', 'utf-8'],
  ['GBK', 'gb18030'],
  ['Big5', 'big5'],
  ['Shift_JIS', 'shift_jis'],
  ['EUC-KR', 'euc-kr'],
  ['Windows-1252', 'windows-1252'],
  ['Windows-1251', 'windows-1251'],
  ['UTF-16 LE', 'utf-16le'],
  ['UTF-16 BE', 'utf-16be'],
]
const decoder = (name) => encodings.find(([n]) => n === name)?.[1]
// Frequent characters of each script. A wrong CJK decoding yields rare
// characters that look plausible, so common ones are the useful signal.
const COMMON =
  '的一是不了在人有我他这个们中来上大为和国地到以说时要就出会可也你对生能而子那得于着下自之年过发后作里用道行所然家种事成方多经么去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实日军者意无力它与长把机十民第公此已工使情明性知全三又关点正业外将两高间由问很最重并物手应战向头文体政美相见被利什二等产或新己制身果加西斯月话合回特代内信表化老给世位次度门任常先海通教儿原东声提立及比员解水名真论处走义各入几口认条平系气题活尔更别打女变四神总何电数安少报才结反受目太量再感建务做接必场件计管期市直德资命山金指克许统区保至队形社便空决治展马科司五基眼书非则听白却界达光放强即像难且权思王象完设式色路记南品住告类求据程北边死张该交规万取拉格望觉术领共确传师观清今切院让识候带导争运笑飞风步改收根干造言联持组每济车亲极林服快办议往元英士证近失转夫令准布始怎呢存未远叫台单影具罗字爱击流备兵连调深商算质团集百需价花党华城石级整府离况亚请技际约示复病息究线似官火断精满支视消越器容照须九增研写称企八功吗包片史委乎查轻易早曾除农找装广显吧阿李标谈吃图念六引历首医局突专费号尽另周较注语仅考落青随选列武红响虽推势参希古众构房半节土投某案黑维革划敌致' +
  '的一是不了在人有我他這個們中來上大為和國地到以說時要就出會可也你對生能而子那得於著下自之年過發後作裡用道行所然家種事成方多經麼去法學如都同現當沒動面起看定天分還進好小部其些主樣理心她本前開但因只從想實日軍者意無力它與長把機十民第公此已工使情明性知全三又關點正業外將兩高間由問很最重並物手應戰向頭文體政美相見被利什二等產或新己制身果加西斯月話合回特代內信表化老給世位次度門任常先海通教兒原東聲提立及比員解水名真論處走義各入幾口認條平系氣題活爾更別打女變四神總何電數安少報才結反受目太量再感建務做接必場件計管期市直德資命山金指克許統區保至隊形社便空決治展馬科司五基眼書非則聽白卻界達光放強即像難且權思王象完設式色路記南品住告類求據程北邊死張該交規萬取拉格望覺術領共確傳師觀清今切院讓識候帶導爭運笑飛風步改收根幹造言聯持組每濟車親極林服快辦議往元英士證近失轉夫令準布始怎呢存未遠叫台單影具羅字愛擊流備兵連調深商算質團集百需價花黨華城石級整府離況亞請技際約示復病息究線似官火斷精滿支視消越器容照須九增研寫稱企八功嗎包片史委乎查輕易早曾除農找裝廣顯吧阿李標談吃圖念六引歷首醫局突專費號盡另周較注語僅考落青隨選列武紅響雖推勢參希古眾構房半節土投某案黑維革劃敵致' +
  '日一国会人年大十二本中長出三同時政事自行社見月分議後前民生連五発間対上部東者党地合市業内相方四定今回新場金員九入選立開手米力学問高代明実円関決子動京全目表戦経通外最言氏現理調体化田当八六約主題下首意法不来作性的要用制治度務強気小七成期公持野協取都和統以機平総加山思家話世受区領多県続進正安設保改数記院女初北午指権心界支第産結百派点教報済書府活原先共得解名交資予川向際査勝面委告軍文反元重近厚考認算'
// Common letter pairs of the two alphabets the offered encodings cover.
// Real writing hits them often; the bytes of another script read as these
// letters almost never do. Korean read as Windows-1251 looks like a stream of
// ordinary Cyrillic letters, and Russian read as Windows-1252 like Latin
// ones, but neither reads like ordinary pairs.
const LATIN =
  'th he in er an re on at en nd ti es or te of ed is it al ar st to nt ng se ha as ou io le ve co me de hi ri ro ic ne ea ra ce li ch ll be ma si om ur ca el ta la ns di fo ho pe ec pr no ct us ac ot il tr ly nc et ut ss so rs un lo wa ge ie wh ee wi em ad ol rt po we na ul ni ts mo ow pa im mi ai sh ir su id os iv ia am fi ci vi pl ig tu ev ld ry mp fe bl ab gh ty op wo sa ay ex ke fr oo av ag if ap gr od bo sp ck sc qu ue'
const CYRILLIC =
  'ст но то на по ен пр ко ре ов ни ра во се чт ли ом те ро ан ос ит ет ль бо го ел ес ат ут ор ть од ва ри ка ир ме ма ин ла ей им ыл нь др ты ьн ти ог ьт кт жи зы ча йс ыс зн ич ск ый ки ий ва ля ня ці ді ві іль ої її єю бі гі ав их'
const alphabets = [
  /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u,
  /\p{Script=Latin}/u,
  /\p{Script=Cyrillic}/u,
  /\p{Script=Greek}/u,
  /\p{Script=Arabic}/u,
  /\p{Script=Hebrew}/u,
  /\p{Script=Thai}/u,
]
const latinLetter = /\p{Script=Latin}/u,
  cyrillicLetter = /\p{Script=Cyrillic}/u
// Share of adjacent same-alphabet letter pairs inside words that are common.
// Returns [share, pairs]; a few pairs prove little, so the bonus scales with
// the count. Words of more than a few letters run together only when another
// script's bytes were read as this alphabet (a Chinese line read as
// Windows-1251 is one long Cyrillic "word"), so long words are no evidence.
function familiar(text) {
  let pairs = 0,
    hits = 0
  for (const word of text.toLowerCase().match(/[\p{L}\p{M}]+/gu) || []) {
    const letters = [...word]
    if (letters.length > 20) continue
    for (let i = 1; i < letters.length; i++) {
      const a = letters[i - 1],
        b = letters[i],
        pair = a + b
      if (latinLetter.test(a) && latinLetter.test(b)) {
        pairs++
        if (LATIN.includes(pair)) hits++
      } else if (cyrillicLetter.test(a) && cyrillicLetter.test(b)) {
        pairs++
        if (CYRILLIC.includes(pair)) hits++
      }
    }
  }
  return [pairs ? hits / pairs : 0, pairs]
}
// How much a decoding looks like writing rather than accidental bytes.
// Common characters earn; a word mixing alphabets (an umlaut pair read as a
// Han character) and rare ideographs are the mark of a wrong decoding, so
// they cost. Letters of every alphabet count toward the base, where Latin
// alone used to let Windows-1252 outrank the encoding Cyrillic text uses.
function plausibility(text) {
  const count = (re) => (text.match(re) || []).length
  const common = [...text].filter((c) => COMMON.includes(c)).length
  const [share, pairs] = familiar(text)
  let mixed = 0
  for (const word of text.match(/[\p{L}\p{M}]+/gu) || [])
    if (alphabets.filter((re) => re.test(word)).length > 1) mixed++
  return (
    -10 * count(/\uFFFD/g) -
    10 * count(/\0/g) -
    3 * count(/[\u0080-\u009f]/g) +
    6 * common -
    Math.max(0, count(/[\u3400-\u9fff]/g) - common) +
    2 * count(/[\u3040-\u30ff]/g) +
    2 * count(/[\uac00-\ud7af]/g) -
    3 * mixed +
    Math.min(200, count(/[\p{L}\d\p{P}\p{Zs}\n]/gu)) +
    Math.min(300, 600 * share * Math.min(1, pairs / 100))
  )
}
// Samples for the picker, best guess first. Raw bytes stay in this process.
async function samples(file) {
  // Only the head is needed, whatever the size of the document.
  const handle = await fs.open(file, 'r')
  let head
  try {
    const { buffer, bytesRead } = await handle.read(
      Buffer.alloc(8192),
      0,
      8192,
      0,
    )
    head = buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
  return encodings
    .map(([name, label]) => {
      let text = ''
      try {
        text = new TextDecoder(label).decode(head)
      } catch {}
      const score = plausibility(text)
      return {
        name,
        sample: text
          .replace(/\uFFFD+$/, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80),
        score,
      }
    })
    .sort((a, b) => b.score - a.score)
}
async function read(file, binaryTransfer = false, encoding = '') {
  if (!md.test(file)) throw Error('请选择 Markdown 或纯文本文件')
  const raw = await fs.readFile(file)
  const utf16 =
    raw[0] === 0xff && raw[1] === 0xfe
      ? 'UTF-16 LE'
      : raw[0] === 0xfe && raw[1] === 0xff
        ? 'UTF-16 BE'
        : ''
  encoding ||= utf16
  const info = {
    file,
    version: hash(raw),
    dir: path.dirname(file),
  }
  if (!encoding) {
    // Never guess: a wrong guess saved as UTF-8 would destroy the original.
    // NUL bytes alone may mean UTF-16 without a mark, so offer the picker.
    if (!isUtf8(raw) || raw.includes(0)) {
      const head = raw.subarray(0, 8192)
      for (const b of head)
        if (b < 0x20 && b !== 0 && b !== 9 && b !== 10 && b !== 13)
          throw Error('不支持二进制文件')
      return { needEncoding: true, file }
    }
    return {
      ...info,
      ...(binaryTransfer && raw.length >= 512 * 1024
        ? { bytes: raw }
        : { text: new TextDecoder().decode(raw) }),
      bom: raw.subarray(0, 3).toString() === '\ufeff',
      eol: raw.includes('\r\n') ? 'CRLF' : 'LF',
      encoding: 'UTF-8',
    }
  }
  if (!decoder(encoding)) throw Error('不支持的编码')
  let text
  try {
    text = new TextDecoder(decoder(encoding), { fatal: true }).decode(raw)
  } catch {
    throw Error('无法按 ' + encoding + ' 解码，请选择其他编码')
  }
  if (text.includes('\0')) throw Error('不支持二进制文件')
  // The decoder strips a UTF-16 mark; remember it so a save that keeps the
  // original encoding can write the same mark back.
  const bom =
    (encoding === 'UTF-8' &&
      raw[0] === 0xef &&
      raw[1] === 0xbb &&
      raw[2] === 0xbf) ||
    (encoding === 'UTF-16 LE' && raw[0] === 0xff && raw[1] === 0xfe) ||
    (encoding === 'UTF-16 BE' && raw[0] === 0xfe && raw[1] === 0xff)
  return {
    ...info,
    text,
    bom,
    eol: text.includes('\r\n') ? 'CRLF' : 'LF',
    encoding,
  }
}
// Text for folder search. Non-UTF-8 files are not opened in the picker here;
// use them only when a strict full-file decode succeeds without replacements.
async function searchText(file) {
  const raw = await fs.readFile(file)
  const version = hash(raw)
  if (isUtf8(raw) && !raw.includes(0))
    return {
      text: new TextDecoder().decode(raw),
      version,
      encoding: 'UTF-8',
    }
  const list = await samples(file)
  for (const item of list.slice(0, 3)) {
    const label = decoder(item.name)
    if (!label) continue
    try {
      const text = new TextDecoder(label, { fatal: true }).decode(raw)
      if (!text.includes('\uFFFD') && !text.includes('\0'))
        return { text, version, encoding: item.name }
    } catch {
      // Try the next candidate encoding.
    }
  }
  return { text: null, version: null, encoding: null }
}
async function version(file) {
  try {
    return hash(await fs.readFile(file))
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
}
async function atomic(file, bytes, expected) {
  let mode = 0o600
  try {
    file = await fs.realpath(file)
    mode = (await fs.stat(file)).mode
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const tmp = path.join(
    path.dirname(file),
    '.typemd-' + crypto.randomUUID() + '.tmp',
  )
  try {
    await fs.writeFile(tmp, bytes, { mode, flag: 'wx', flush: true })
    return await replace(tmp, file, expected)
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => {})
  }
}
async function replace(tmp, file, expected) {
  // Readers can briefly prevent replacement on Windows. Check for
  // outside edits again after each wait, before trying the rename.
  for (let attempt = 0; ; attempt++) {
    try {
      if (expected !== undefined && (await version(file)) !== expected)
        return false
      await fs.rename(tmp, file)
      return true
    } catch (error) {
      if (attempt >= 5 || !['EBUSY', 'EACCES', 'EPERM'].includes(error.code))
        throw error
      await delay(16 * 2 ** attempt)
    }
  }
}
// Serialize writes from different editor windows targeting the same file.
const writes = new Map()
async function save(d) {
  let key = await fs.realpath(d.file).catch(() => path.resolve(d.file))
  if (process.platform === 'win32') key = key.toLowerCase()
  const previous = writes.get(key) || Promise.resolve()
  const pending = previous.catch(() => {}).then(() => persist(d))
  writes.set(key, pending)
  try {
    return await pending
  } finally {
    if (writes.get(key) === pending) writes.delete(key)
  }
}
async function persist(d) {
  const text = d.eol === 'CRLF' ? d.text.replace(/\r?\n/g, '\r\n') : d.text
  const target =
    d.keepEncoding && d.encoding && d.encoding !== 'UTF-8'
      ? d.encoding
      : 'UTF-8'
  const bom = target === 'UTF-8' ? !!(d.bom && d.encoding === 'UTF-8') : !!d.bom
  // Encode before touching the disk: unencodable text fails here and leaves
  // the existing file intact.
  const bytes = encode(text, target, bom)
  if (!(await atomic(d.file, bytes, d.version))) return { conflict: true }
  return {
    file: d.file,
    dir: path.dirname(d.file),
    version: hash(bytes),
    encoding: target,
    bom,
  }
}
module.exports = {
  read,
  searchText,
  samples,
  version,
  save,
  atomic,
  replace,
  md,
  image,
}
