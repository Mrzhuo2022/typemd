// Lists every package that ends up in the editor bundle, with its license
// and copyright line, so a release can ship the notices those licenses ask
// for. Run from the repository root: node scripts/third-party-notices.mjs
import { build } from 'esbuild'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const result = await build({
  entryPoints: [
    'src/index.ts',
    'src/stats.ts',
    'src/find-worker.ts',
    'src/code-worker.ts',
  ],
  outdir: 'dist',
  bundle: true,
  write: false,
  metafile: true,
  format: 'esm',
  splitting: true,
  logLevel: 'silent',
})
const packages = new Map()
for (const input of Object.keys(result.metafile.inputs)) {
  // The last node_modules segment names the package actually bundled, which
  // matters when a dependency carries its own nested copy of another one.
  const hits = [
    ...input.matchAll(new RegExp('node_modules/((?:@[^/]+/)?[^/]+/)', 'g')),
  ]
  const name = hits.at(-1)?.[1]
  if (!name || packages.has(name)) continue
  let dir = path.dirname(input)
  const manifest = path.join('node_modules', name, 'package.json')
  while (
    dir.length > 1 &&
    !(await readFile(path.join(dir, manifest)).catch(() => null))
  )
    dir = path.dirname(dir)
  const pkg = await readFile(path.join(dir, manifest), 'utf8')
    .then(JSON.parse)
    .catch(() => null)
  if (!pkg) continue
  const folder = path.join(dir, 'node_modules', name)
  const files = await readdir(folder).catch(() => [])
  const notice = files.find((f) =>
    /^(licen[cs]e|copying|notice)(\.|$)/i.test(f),
  )
  const text = notice ? await readFile(path.join(folder, notice), 'utf8') : ''
  // Only lines that carry a copyright sign; license templates talk about
  // copyright in prose. Without one, the manifest's author stands in.
  const author =
    typeof pkg.author === 'string'
      ? pkg.author.replace(/\s*<.*>$/, '')
      : pkg.author?.name
  const copyright =
    text
      .split(/\r?\n/)
      .map((line) => line.replace(/^[/#*\s]+/, '').trim())
      .filter((line) => /^copyright\s+[([]?(c|©)/i.test(line))
      .slice(0, 2)
      .join('; ') ||
    author ||
    ''
  const raw = pkg.license ?? pkg.licenses
  // "(MIT OR Apache-2.0)" and similar spellings from the manifest.
  const license = (
    Array.isArray(raw) ? raw.map((l) => l.type ?? l) : [raw?.type ?? raw]
  )
    .filter(Boolean)
    .join(' OR ')
    .replace(/^\(|\)$/g, '')
  const repository = String(pkg.repository?.url ?? pkg.repository ?? '')
    .replace(/^git\+/, '')
    .replace(/\.git$/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^ssh:\/\/git@/, 'https://')
  packages.set(name, {
    name: pkg.name,
    version: pkg.version,
    license: license || 'SEE LICENSE IN PACKAGE',
    copyright,
    repository: /^https?:\/\//.test(repository) ? repository : '',
  })
}
// Code-point order keeps the file byte-identical on every platform; a
// locale-aware compare would let a contributor's system locale reorder it.
const sorted = [...packages.values()].sort((a, b) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
)
const byLicense = new Map()
for (const pkg of sorted) {
  if (!byLicense.has(pkg.license)) byLicense.set(pkg.license, [])
  byLicense.get(pkg.license).push(pkg)
}
const cell = (value) => String(value ?? '').replace(/\|/g, '\\|')
const texts = {
  MIT: `MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`,
  ISC: `ISC License

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`,
  'BSD-2-Clause': `BSD 2-Clause License

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`,
  'BSD-3-Clause': `BSD 3-Clause License

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`,
}
const links = {
  'Apache-2.0': 'https://www.apache.org/licenses/LICENSE-2.0',
  'MPL-2.0': 'https://www.mozilla.org/en-US/MPL/2.0/',
  Unlicense: 'https://unlicense.org/',
  'CC0-1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  '0BSD': 'https://opensource.org/licenses/0BSD',
  'BlueOak-1.0.0': 'https://blueoakcouncil.org/license/1.0.0',
  'Python-2.0': 'https://opensource.org/licenses/Python-2.0',
}
let out = `# 第三方软件许可 / Third-Party Notices

TypeMD 自身以 MIT 许可证发布，见仓库根目录的 LICENSE。它随安装包分发的编辑器打包了下列开源组件，各组件的版权归其作者所有，并按各自许可证使用。本文件由 \`scripts/third-party-notices.mjs\` 根据实际打包结果生成，请勿手工编辑。

TypeMD is released under the MIT license (see LICENSE). Its bundles include the open-source components below, each copyrighted by its authors and used under its own license. This file is generated by \`scripts/third-party-notices.mjs\` from the bundle contents; do not edit it by hand.

共 ${sorted.length} 个组件。
`
for (const [license, list] of [...byLicense].sort((a, b) =>
  a[0].localeCompare(b[0]),
)) {
  out += `\n## ${license}\n\n`
  out += `| 组件 | 版本 | 版权 | 源码 |\n| --- | --- | --- | --- |\n`
  for (const p of list)
    out += `| ${cell(p.name)} | ${cell(p.version)} | ${cell(p.copyright)} | ${p.repository ? `[${cell(p.repository.replace(/^https?:\/\//, ''))}](${p.repository})` : ''} |\n`
  // A dual license leaves the choice to the licensee; TypeMD takes the
  // permissive option, which the texts below cover in full.
  const options = license.split(' OR '),
    chosen =
      options.find((l) => l in texts) ??
      options.find((l) => l === 'Apache-2.0') ??
      options[0]
  if (options.length > 1) out += `\nTypeMD 在这些许可证中选用 ${chosen}。\n`
  if (chosen in texts)
    out += `\n<details><summary>许可证全文</summary>\n\n\`\`\`text\n${texts[chosen]}\n\`\`\`\n\n</details>\n`
  else if (links[chosen])
    out += `\n许可证全文：[${links[chosen].replace(/^https?:\/\//, '')}](${links[chosen]})。\n`
}
await writeFile('THIRD-PARTY-NOTICES.md', out)
console.log(
  `${sorted.length} packages, ${byLicense.size} licenses -> THIRD-PARTY-NOTICES.md`,
)
for (const [license, list] of byLicense)
  console.log(`  ${license}: ${list.length}`)
