// Encoders for the encodings offered when opening a non-UTF-8 file.
// Node and Chromium only encode UTF-8 natively, so legacy tables are built
// once per process by inverting TextDecoder. Each character maps to the byte
// sequence that decodes back to it, so decoding saved bytes always restores
// the editor text exactly. Where an encoding has duplicate mappings the
// lowest sequence wins, so a file written with the other sequence is saved
// in canonical form: same text in the same encoding, not always the same
// bytes.
const labels = {
  'UTF-8': 'utf-8',
  GBK: 'gb18030',
  Big5: 'big5',
  Shift_JIS: 'shift_jis',
  'EUC-KR': 'euc-kr',
  'Windows-1252': 'windows-1252',
  'Windows-1251': 'windows-1251',
  'UTF-16 LE': 'utf-16le',
  'UTF-16 BE': 'utf-16be',
}

const tables = new Map()
function table(label) {
  let map = tables.get(label)
  if (map) return map
  const decode = new TextDecoder(label, {
    fatal: false,
    ignoreBOM: true,
  })
  map = new Map()
  // Single bytes first, then pairs in ascending byte order so duplicate
  // mappings prefer the lower, canonical byte sequence.
  for (let a = 0; a < 0x100; a++) {
    const s = decode.decode(Uint8Array.of(a))
    if (s.length === 1 && s !== '\uFFFD' && !map.has(s))
      map.set(s, Uint8Array.of(a))
  }
  const pair = new Uint8Array(2)
  for (let a = 0x80; a < 0x100; a++) {
    pair[0] = a
    for (let b = 0; b < 0x100; b++) {
      pair[1] = b
      const s = decode.decode(pair)
      if (s.length === 1 && s !== '\uFFFD' && !map.has(s))
        map.set(s, Uint8Array.of(a, b))
    }
  }
  tables.set(label, map)
  return map
}

function encode(text, encoding, bom = false) {
  const label = labels[encoding]
  if (!label) throw Error('不支持的编码 ' + encoding)
  if (encoding === 'UTF-8')
    return Buffer.from((bom ? '\ufeff' : '') + text, 'utf8')
  if (encoding === 'UTF-16 LE' || encoding === 'UTF-16 BE') {
    const body = Buffer.from(text, 'utf16le')
    if (encoding === 'UTF-16 BE') body.swap16()
    const mark = Buffer.from(
      bom ? (encoding === 'UTF-16 LE' ? [0xff, 0xfe] : [0xfe, 0xff]) : [],
    )
    return Buffer.concat([mark, body])
  }
  const map = table(label)
  const out = new Uint8Array(text.length * 2)
  let at = 0
  const missing = []
  let missingCount = 0
  for (const ch of text) {
    const bytes = map.get(ch)
    if (!bytes) {
      missingCount++
      if (!missing.includes(ch) && missing.length < 5) missing.push(ch)
      continue
    }
    out.set(bytes, at)
    at += bytes.length
  }
  if (missingCount)
    throw Error(
      '有 ' +
        missingCount +
        ' 个字符无法用 ' +
        encoding +
        ' 表示（如 ' +
        missing.map((c) => '「' + c + '」').join('') +
        '），文件未改动。可替换这些字符，或关闭「非 UTF-8 文件按原编码保存」后以 UTF-8 保存',
    )
  return Buffer.from(out.subarray(0, at))
}
module.exports = { encode, labels }
