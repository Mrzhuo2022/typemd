const { execFileSync } = require('node:child_process')
const { launch } = require('./launch.cjs')
const fs = require('node:fs/promises'),
  path = require('node:path')
const test = require('node:test'),
  assert = require('node:assert/strict')

const ps = (script) =>
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-STA',
      '-Command',
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; ' + script,
    ],
    { encoding: 'utf8', timeout: 25000 },
  )

// Locate the per-user Recycle Bin folder and find an $I metadata record that
// names our original file path. No Shell.Application COM enumeration needed.
// whoami is called by its full path: a Git Bash on PATH shadows it with the
// GNU tool, which knows no /user.
async function recycleDir(originalPath) {
  const whoami = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'whoami.exe',
  )
  const out = execFileSync(whoami, ['/user', '/fo', 'csv', '/nh'], {
    encoding: 'utf8',
    timeout: 10000,
  })
  const m = out.match(/"(S-1-[0-9-]+)"/)
  assert.ok(m, '无法取得当前用户 SID: ' + out)
  return path.join(path.parse(originalPath).root, '$Recycle.Bin', m[1])
}
async function recycleRecordFor(originalPath, binDir) {
  const files = await fs.readdir(binDir).catch(() => [])
  const needle = Buffer.from(originalPath, 'utf16le')
  for (const f of files) {
    if (!f.startsWith('$I')) continue
    const data = await fs.readFile(path.join(binDir, f)).catch(() => null)
    if (data && data.includes(needle))
      return {
        binDir,
        iFile: path.join(binDir, f),
        rFile: path.join(binDir, f.replace(/^\$I/, '$R')),
      }
  }
  return null
}

test(
  'file tree trash really moves a file to the Windows Recycle Bin',
  { skip: process.platform !== 'win32', timeout: 60000 },
  async (t) => {
    const name = `typemd-recycle-${Date.now()}.md`
    const { win, app, press, root, err } = await launch(
      t,
      '当前.md',
      '保留文件',
    )
    const filePath = path.join(root, name)
    await fs.writeFile(filePath, '待删除内容')
    // Without a bin for this user on this drive, as on a fresh CI runner,
    // there is nothing here to verify.
    const binDir = await recycleDir(filePath)
    if (!(await fs.stat(binDir).catch(() => null))?.isDirectory())
      return t.skip('此环境没有回收站目录: ' + binDir)
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 0 })
    })
    let record = null
    t.after(async () => {
      record ||= await recycleRecordFor(filePath, binDir)
      if (record) {
        await fs.rm(record.iFile, { force: true }).catch(() => {})
        await fs.rm(record.rFile, { force: true }).catch(() => {})
      }
    })

    await press('Control+Shift+3') // 文件树
    await win.waitForSelector('.entry')
    const row = win.locator('.entry').filter({ hasText: name })
    await row.waitFor({ timeout: 8000 })
    await row.click({ button: 'right' })
    await win.locator('.fileMenu').getByText('移到回收站…').click()

    for (let i = 0; i < 50; i++) {
      const gone = await fs.stat(filePath).then(
        () => false,
        () => true,
      )
      record = await recycleRecordFor(filePath, binDir)
      if (gone && record) break
      await win.waitForTimeout(100)
    }
    await assert.rejects(fs.stat(filePath), /ENOENT/)
    assert.ok(record, '在回收站 $Recycle.Bin 元数据中未找到原始文件路径记录')
    assert.deepEqual(err, [])
  },
)

test(
  'clipboard interops with an external process for both text/HTML and paste',
  { skip: process.platform !== 'win32', timeout: 60000 },
  async (t) => {
    const { win, press, err } = await launch(
      t,
      '剪贴板.md',
      '加粗样本 **中文加粗** 结尾',
    )
    await press('Control+a')
    await press('Control+c')
    await win.waitForTimeout(300)

    // Another process may hold the clipboard for a moment; retry briefly.
    const readScript = [
      `Add-Type -AssemblyName System.Windows.Forms`,
      `$t = ''; $h = $null`,
      `for ($i = 0; $i -lt 20; $i++) { try { $t = [System.Windows.Forms.Clipboard]::GetText(); $h = [System.Windows.Forms.Clipboard]::GetDataObject().GetData([System.Windows.Forms.DataFormats]::Html); break } catch { Start-Sleep -Milliseconds 250 } }`,
      `if ($h -is [System.IO.MemoryStream]) { $h.Position = 0; $h = (New-Object System.IO.StreamReader($h, [System.Text.Encoding]::UTF8)).ReadToEnd() }`,
      `Write-Output ("TEXT=" + $t)`,
      `Write-Output ("HTML=" + $h)`,
    ].join('; ')
    const out = ps(readScript)
    assert.ok(out.includes('加粗样本') && out.includes('中文加粗'), out)
    assert.match(out, /HTML=[\s\S]*<(strong|b)[ >]/i)

    const external = '外部程序写入的文本' + Date.now().toString().slice(-4)
    ps(
      `Add-Type -AssemblyName System.Windows.Forms; $ok = $false; for ($i = 0; $i -lt 20 -and -not $ok; $i++) { try { [System.Windows.Forms.Clipboard]::SetText('${external}'); $ok = $true } catch { Start-Sleep -Milliseconds 250 } }`,
    )
    await press('Escape')
    await win.locator('.cm-content').focus()
    await press('Control+End')
    await press('Control+v')
    await win.waitForFunction(
      (text) =>
        document.querySelector('.cm-content')?.textContent.includes(text),
      external,
    )
    assert.deepEqual(err, [])
  },
)
