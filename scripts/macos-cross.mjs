// Cross-package on a POSIX host, without implying a Developer ID signature.
// Official releases must still be run, signed and notarized on macOS.
import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { mkdtemp, readFile, writeFile, cp, rm, mkdir } from 'node:fs/promises'

// Electron's Node mode otherwise treats ASAR files as folders during packaging.
if (process.versions.electron) process.noAsar = true
const json = async (f) => JSON.parse(await readFile(f, 'utf8'))
const { name, version, main, productName, description, build } =
  await json('package.json')
const { version: electronVersion } = await json(
  'node_modules/electron/package.json',
)
const staging = await mkdtemp(join(tmpdir(), 'typemd-mac-'))
const app = join(staging, 'src'),
  output = resolve('release', version)
await mkdir(output, { recursive: true })
try {
  await mkdir(app)
  await writeFile(
    join(app, 'package.json'),
    JSON.stringify({ name, version, productName, description, main }),
  )
  for (const f of ['app', 'dist'])
    await cp(f, join(app, f), { recursive: true })
  const icon = join(staging, 'TypeMD.icns')
  const png = await readFile('build/icon.png')
  const header = Buffer.alloc(16)
  header.write('icns')
  header.writeUInt32BE(16 + png.length, 4)
  header.write('ic09', 8)
  header.writeUInt32BE(8 + png.length, 12)
  await writeFile(icon, Buffer.concat([header, png]))
  for (const arch of ['arm64', 'x64']) {
    const options = {}
    if (process.argv[2]) {
      const zip = resolve(process.argv[2]),
        filename = 'electron-v' + electronVersion + '-darwin-' + arch + '.zip'
      const sum = createHash('sha256')
        .update(await readFile(join(zip, filename)))
        .digest('hex')
      const checksums = await json('node_modules/electron/checksums.json')
      if (sum !== checksums[filename])
        throw Error('Electron archive checksum mismatch')
      options.electronZipDir = zip
    }
    const [dir] = await packager({
      ...options,
      dir: app,
      out: join(staging, 'out'),
      platform: 'darwin',
      arch,
      icon,
      electronVersion,
      asar: true,
      prune: false,
      name: productName,
      appVersion: version,
      appBundleId: build.appId,
      appCategoryType: build.mac.category,
      extendInfo: {
        CFBundleDocumentTypes: [
          {
            CFBundleTypeName: 'Markdown',
            CFBundleTypeRole: 'Editor',
            CFBundleTypeExtensions: build.fileAssociations[0].ext,
          },
        ],
      },
    })
    execFileSync(
      'python3',
      ['scripts/archive-mac.py', dir, output, arch, version],
      { stdio: 'inherit' },
    )
  }
} finally {
  await rm(staging, { recursive: true, force: true })
}
