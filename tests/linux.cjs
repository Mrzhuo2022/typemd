/* Smoke-test the unpacked Linux binary using its own Node runtime. */
const path = require('node:path'),
  fs = require('node:fs/promises'),
  os = require('node:os')
const { spawn } = require('node:child_process'),
  { once } = require('node:events')
const { setTimeout: delay } = require('node:timers/promises')
const assert = require('node:assert/strict')
async function run() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-linux-'))
  const file = path.join(dir, '跨平台.md')
  await fs.writeFile(file, '# Linux\n\n验证 **中文**\n')
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  // Keep headless clipboard operations separate from the host desktop.
  const gui = process.env.TYPEMD_TEST_X11 === '1'
  if (!gui) {
    delete env.DISPLAY
    delete env.WAYLAND_DISPLAY
    delete env.WAYLAND_SOCKET
  }
  const proc = spawn(
    process.execPath,
    [
      gui ? '--ozone-platform=x11' : '--ozone-platform=headless',
      '--disable-gpu',
      '--remote-debugging-port=0',
      '--typemd-no-auto-update',
      '--user-data-dir=' + dir,
      file,
    ],
    { env, stdio: 'inherit' },
  )
  try {
    let page
    for (let i = 0; i < 100 && !page; i++) {
      await delay(150)
      try {
        const port = (
          await fs.readFile(path.join(dir, 'DevToolsActivePort'), 'utf8')
        ).split('\n')[0]
        page = (
          await (await fetch('http://127.0.0.1:' + port + '/json')).json()
        ).find((t) => t.url.startsWith('typemd:'))
      } catch {}
    }
    assert.ok(page, 'missing renderer')
    const socket = new WebSocket(page.webSocketDebuggerUrl)
    await once(socket, 'open')
    let serial = 0
    function send(method, params) {
      return new Promise((resolve, reject) => {
        const id = ++serial
        socket.onmessage = (e) => {
          const r = JSON.parse(e.data)
          if (r.id === id) {
            if (r.error) reject(Error(r.error.message))
            else resolve(r.result)
          }
        }
        socket.send(JSON.stringify({ id, method, params }))
      })
    }
    async function evaluate(expression) {
      const result = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
      })
      if (result.exceptionDetails)
        throw Error(
          result.exceptionDetails.exception?.description ||
            result.exceptionDetails.text,
        )
      return result.result.value
    }
    for (
      let i = 0;
      i < 50 && !(await evaluate('!!document.querySelector(".bold")'));
      i++
    )
      await delay(100)
    assert.equal(
      await evaluate('document.querySelector(".bold")?.innerText'),
      '中文',
    )
    await send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await evaluate('document.querySelector(".cm-content").focus()')
    await delay(300)
    await send('Input.insertText', { text: '测试' })
    await evaluate(
      'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"s",code:"KeyS",ctrlKey:true,bubbles:true}))',
    )
    await delay(850)
    console.log(await evaluate('document.body.innerText.slice(0,500)'))
    assert.match(await fs.readFile(file, 'utf8'), /测试/)
    console.log('Linux live formatting, input and file save passed')
    const command = async (cmd) => {
      await evaluate(
        'window.desktop.invoke("edit",' + JSON.stringify(cmd) + ')',
      )
      await delay(150)
    }
    if (!gui) {
      await command('selectAll')
      await command('copy')
      await evaluate(`document.querySelector('.cm-content').addEventListener('paste',e=>{
      const clip=e.clipboardData
      window.observed=[clip.getData('text/plain'),clip.getData('text/html'),clip.getData('text/x-typemd-markdown')]
    },{once:true,capture:true})`)
      await command('paste')
      const [plain, html, source] = await evaluate('window.observed')
      assert.match(plain, /验证 中文/)
      assert.doesNotMatch(plain, /\*\*/)
      assert.match(html, /<strong>中文<\/strong>/)
      assert.equal(
        source.replace(/\r\n/g, '\n'),
        await fs.readFile(file, 'utf8'),
      )
      await command('selectAll')
      await command('pasteAndMatchStyle')
      await evaluate(
        'window.dispatchEvent(new CustomEvent("action",{detail:{name:"save"}}))',
      )
      await delay(600)
      assert.equal(
        await fs.readFile(file, 'utf8'),
        plain.replace(/\r\n/g, '\n'),
      )
      console.log('Linux native copy, paste and paste as plain text passed')
    }
    const shortcut = async (key, shift = false) =>
      evaluate(
        `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'${key}',code:'Key${key.toUpperCase()}',ctrlKey:true,shiftKey:${shift},bubbles:true,cancelable:true}))`,
      )
    const waitFor = async (expr) => {
      for (let i = 0; i < 60; i++) {
        if (await evaluate(expr)) return
        await delay(100)
      }
      throw Error(
        expr + ' ' + (await evaluate('document.body.innerText.slice(-400)')),
      )
    }
    await shortcut('f')
    await waitFor('!!document.querySelector(".findBar")')
    await send('Input.insertText', { text: '中文' })
    await waitFor('document.querySelector(".findCount")?.textContent==="1 / 1"')
    await evaluate(
      'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}))',
    )
    await shortcut('f', true)
    await waitFor('!!document.querySelector(".folderFind")')
    await send('Input.insertText', { text: '中文' })
    await waitFor(
      'document.querySelector(".results mark")?.textContent==="中文"',
    )
    console.log('Linux document and folder search workers passed')
    await evaluate(
      'document.querySelector("dialog").close();document.querySelector(".cm-content").focus()',
    )
    await command('selectAll')
    await send('Input.insertText', { text: '\n' })
    await shortcut('b')
    await send('Input.insertText', { text: '重点' })
    await shortcut('b')
    await send('Input.insertText', { text: '说明' })
    await shortcut('s')
    await delay(400)
    assert.match(await fs.readFile(file, 'utf8'), /\*\*重点\*\*说明/)
    await command('selectAll')
    await send('Input.insertText', {
      text: '# 练习\n\n$$\nx^2\n$$\n\n- [ ] 任务',
    })
    await waitFor('!!document.querySelector(".math .katex")')
    await evaluate(
      'document.querySelector(".math").dispatchEvent(new MouseEvent("mousedown",{bubbles:true,cancelable:true}))',
    )
    await waitFor('!!document.querySelector(".mathPreview .katex")')
    await evaluate('document.querySelector(".finishBlock").click()')
    await waitFor('!!document.querySelector(".math .katex")')
    await waitFor('!!document.querySelector(".check input")')
    await evaluate('document.querySelector(".check input").click()')
    await shortcut('s')
    await delay(500)
    assert.equal(
      await fs.readFile(file, 'utf8'),
      '# 练习\n\n$$\nx^2\n$$\n\n- [x] 任务',
    )
    console.log(
      'Linux format toggles, display math preview, and task markers passed',
    )
    if (gui) {
      await command('selectAll')
      const note =
        '# 山里的气象站\n\n## 初冬的第一场雪\n\n凌晨四点，风停了。值班室外的温度计指向 **零下五度**，远处的松林已经披上薄薄一层雪。\n\n> 早班交接时，记得检查百叶箱。\n\n## 上午观测\n\n| 时间 | 气温 | 天气 |\n| --- | ---: | --- |\n| 06:00 | −5 °C | 小雪 |\n| 08:00 | −3 °C | 多云 |\n\n## 交接清单\n\n- [x] 整理昨夜记录\n- [ ] 抄录积雪深度\n- [ ] 给相机换电池'
      await send('Input.insertText', { text: note })
      await shortcut('s')
      await waitFor(
        'document.querySelectorAll(".h2").length===3&&document.querySelectorAll(".tableGrid td").length===6',
      )
      await evaluate('document.querySelector(".heading").click()')
      await delay(3400)
      assert.equal(await fs.readFile(file, 'utf8'), note)
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      await fs.writeFile('docs/images/linux.png', Buffer.from(data, 'base64'))
      console.log('Linux X11 document screenshot saved')
    }
    socket.close()
  } finally {
    if (proc.exitCode === null) {
      proc.kill('SIGTERM')
      await once(proc, 'exit')
    }
    await fs.rm(dir, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 150,
    })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
