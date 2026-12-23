// Runs the parts-list test. Needs Node 22+, Chrome or Edge, and the signed-in Claude Code CLI.
//   node run.mjs photo <product> <image>    save the photo at most 1024 px on its long side
//   node run.mjs call <product>...          one REAL AI call per product, in parallel
//   node run.mjs correct <product>...       one REAL correction call per product
//   node run.mjs render <product>...        build the saved answers and save pictures
//   node run.mjs check                      run the made-up samples through the page, no AI
// PARTS_CLI replaces the CLI with a fake one and logs to a separate file, for trying the script.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const MAX_CALLS = 10
const here = fileURLToPath(new URL('.', import.meta.url))
const fake = process.env.PARTS_CLI
const logFile = fake ? join(tmpdir(), 'parts-list-fake-calls.json') : join(here, 'calls.json')
const out = (id) => {
  const dir = fake ? join(tmpdir(), 'parts-list-fake', id) : join(here, 'products', id)
  mkdirSync(dir, { recursive: true })
  return dir
}
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const save = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
const products = json(join(here, 'products.json'))
const readLog = () => (existsSync(logFile) ? json(logFile) : [])

function product(id) {
  if (!Object.hasOwn(products, id)) throw new Error(`unknown product ${id}`)
  return products[id]
}

// Opens viewer.html in a headless browser and gives a function that evaluates in it.
async function withPage(work) {
  const browser = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p))
  const child = spawn(browser, ['--headless=new', '--remote-debugging-port=0', '--enable-unsafe-swiftshader',
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'parts-list-browser-'))}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  try {
    const port = await new Promise((resolve, reject) => {
      let text = ''
      child.stderr.on('data', (chunk) => { const hit = (text += chunk).match(/127\.0\.0\.1:(\d+)\//); if (hit) resolve(hit[1]) })
      child.on('exit', () => reject(new Error('browser stopped')))
    })
    const [tab] = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page')
    const socket = new WebSocket(tab.webSocketDebuggerUrl)
    await new Promise((resolve) => socket.addEventListener('open', resolve))
    const waiting = new Map()
    let id = 0
    socket.addEventListener('message', ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m); waiting.delete(m.id) })
    const send = (method, params) => new Promise((resolve) => { waiting.set(++id, resolve); socket.send(JSON.stringify({ id, method, params })) })
    const evaluate = async (code) => {
      const { result } = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true })
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'page error')
      return result.result.value
    }
    await send('Page.navigate', { url: pathToFileURL(join(here, 'viewer.html')).href })
    for (let i = 0; !(await evaluate('window.ready === true').catch(() => false)); i++) {
      if (i > 100) throw new Error('the page did not load')
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    return await work(evaluate)
  } finally { child.kill() }
}

const dataUrl = (file) => `data:image/${extname(file) === '.png' ? 'png' : 'jpeg'};base64,${readFileSync(file, 'base64')}`
const saveImage = (file, url) => writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'))
const loadImage = 'const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src })'

async function photo(id, source) {
  product(id)
  await withPage(async (evaluate) => saveImage(join(out(id), 'photo.jpg'), await evaluate(`(async () => { ${loadImage}
    const image = await load(${JSON.stringify(dataUrl(source))})
    const scale = Math.min(1, 1024 / Math.max(image.width, image.height))
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) })
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.88) })()`)))
}

async function render(ids) {
  await withPage(async (evaluate) => {
    for (const id of ids) {
      const pictures = [[join(here, 'products', id, 'photo.jpg'), 'Product photo']]
      for (const round of [1, 2]) {
        const answer = join(out(id), `answer-${round}.json`)
        if (!existsSync(answer)) continue
        const result = await evaluate(`window.showAnswer(${JSON.stringify(json(answer))}, ${product(id).side})`)
        console.log(id, round, JSON.stringify(result))
        if (!result.ok) continue
        const file = join(out(id), `result-${round}.png`)
        saveImage(file, await evaluate(`document.getElementById('view').toDataURL('image/png')`))
        // The side the photo does not show matters too: people walk around the furniture.
        await evaluate(`window.showAnswer(${JSON.stringify(json(answer))}, ${product(id).side + 180})`)
        saveImage(join(out(id), `back-${round}.png`), await evaluate(`document.getElementById('view').toDataURL('image/png')`))
        pictures.push([file, round === 1 ? 'First answer' : 'After one correction round'])
      }
      if (!existsSync(pictures[0][0])) continue
      saveImage(join(out(id), 'compare.png'), await evaluate(`(async () => { ${loadImage}
        const items = ${JSON.stringify(pictures.map(([file, label]) => [dataUrl(file), label]))}
        const c = Object.assign(document.createElement('canvas'), { width: items.length * 620, height: 660 })
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
        g.fillStyle = '#222'; g.font = '20px sans-serif'; g.imageSmoothingQuality = 'high'
        for (const [n, [src, label]] of items.entries()) {
          const i = await load(src), s = Math.min(600 / i.width, 600 / i.height)
          g.fillText(label, n * 620 + 10, 30)
          g.drawImage(i, n * 620 + 10 + (600 - i.width * s) / 2, 50 + (600 - i.height * s) / 2, i.width * s, i.height * s)
        }
        return c.toDataURL('image/png') })()`))
    }
  })
}

async function call(id, round) {
  const { side, ...facts } = product(id)
  const fill = (text, values) => text.replace(/\{\{(\w+)\}\}/g, (_, key) => values[key])
  let prompt = fill(readFileSync(join(here, 'prompt.md'), 'utf8'), facts)
  // The tool works in an empty folder that holds only the pictures it may read.
  const work = mkdtempSync(join(tmpdir(), 'parts-list-call-'))
  copyFileSync(join(here, 'products', id, 'photo.jpg'), join(work, 'photo.jpg'))
  if (round === 2) {
    copyFileSync(join(out(id), 'result-1.png'), join(work, 'model.png'))
    prompt += fill(readFileSync(join(here, 'correction.md'), 'utf8'), { parts: JSON.stringify(json(join(out(id), 'answer-1.json')).parts) })
  }

  // Logged before the call starts, so a crash still counts.
  const log = readLog()
  if (log.length >= MAX_CALLS) throw new Error(`stopped: ${log.length} calls already made`)
  const n = log.length + 1
  save(logFile, [...log, { n, product: id, round, startedAt: new Date().toISOString(), outcome: 'started' }])

  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(ANTHROPIC_|CLAUDE)/.test(key)))
  const args = ['-p', '--model', 'opus', '--effort', 'low', '--output-format', 'json',
    '--json-schema', JSON.stringify(json(join(here, 'answer.schema.json'))),
    '--safe-mode', '--restricted', '--strict-mcp-config', '--no-session-persistence', '--tools', 'Read', '--allowedTools', 'Read']
  const [command, ...before] = fake ? JSON.parse(fake) : ['claude']
  const started = Date.now()
  const { code, text, errors } = await new Promise((resolve) => {
    const child = spawn(command, [...before, ...args], { cwd: work, env })
    let text = '', errors = ''
    child.stdout.on('data', (d) => { text += d })
    child.stderr.on('data', (d) => { errors += d })
    child.on('error', (error) => resolve({ code: -1, text, errors: error.message }))
    child.on('close', (code) => resolve({ code, text, errors }))
    child.stdin.end(prompt)
  })
  const entry = { seconds: Math.round((Date.now() - started) / 100) / 10 }
  let reply
  try { reply = JSON.parse(text) } catch { /* reported below */ }
  const parts = reply?.structured_output?.parts
  Object.assign(entry, {
    outcome: code === 0 && !reply?.is_error && Array.isArray(parts) ? 'answered' : `failed: ${(reply?.result || errors || 'no answer').slice(0, 300)}`,
    parts: parts?.length, turns: reply?.num_turns, models: Object.keys(reply?.modelUsage ?? {}), usage: reply?.usage && {
      input: reply.usage.input_tokens + (reply.usage.cache_creation_input_tokens ?? 0) + (reply.usage.cache_read_input_tokens ?? 0),
      output: reply.usage.output_tokens,
    },
  })
  save(logFile, readLog().map((row) => (row.n === n ? { ...row, ...entry } : row)))
  if (parts) save(join(out(id), `answer-${round}.json`), { product: facts, parts })
  console.log(n, id, round, JSON.stringify(entry))
}

async function check() {
  const dir = join(here, 'samples')
  let bad = 0
  await withPage(async (evaluate) => {
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const { expect, ...data } = json(join(dir, file))
      const result = await evaluate(`window.showAnswer(${JSON.stringify(data)})`)
      const pass = expect === 'ok' ? result.ok : !result.ok && result.reason.includes(expect)
      if (!pass) bad++
      console.log(pass ? 'pass' : 'FAIL', file, JSON.stringify(result))
      if (file === 'all-shapes.json') saveImage(join(dir, 'all-shapes.png'), await evaluate(`document.getElementById('view').toDataURL()`))
    }
  })
  process.exitCode = bad ? 1 : 0
}

const [command, ...rest] = process.argv.slice(2)
if (command === 'photo') await photo(...rest)
else if (command === 'call') await Promise.all(rest.map((id) => call(id, 1)))
else if (command === 'correct') await Promise.all(rest.map((id) => call(id, 2)))
else if (command === 'render') await render(rest)
else if (command === 'check') await check()
else console.log('photo | call | correct | render | check')
