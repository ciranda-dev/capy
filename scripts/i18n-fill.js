// Translates every text a language still misses, here or in the checkouts given:
//   npm run i18n:fill -- [--lang fr,it] [../capy-mobile ...]
// It needs Node 22.13 or later. --lang fills those languages only, and starts them where a file doesn't have them yet
const fs = require('fs')
const os = require('os')
const path = require('path')
const { stripTypeScriptTypes } = require('module')
const { execFile, execFileSync } = require('child_process')

const RULES = path.join(__dirname, 'i18n')
const MODEL = 'sonnet'
const BATCH = 60
const AT_ONCE = 10
const SCHEMA = {
  type: 'object',
  required: ['texts'],
  properties: {
    texts: {
      type: 'array',
      items: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] }
    }
  }
}

const args = process.argv.slice(2)
const only = args[0] === '--lang' ? args.splice(0, 2)[1].split(',') : null
const repos = (args.length ? args : ['.']).map((dir) => path.resolve(dir))
const known = new Map()

const english = (key) => key.split('|')[0]
const holes = (text) => (text.match(/\{\w+\}?|%(\d+\$)?(lld|@|d)|<\/?\w+>/g) || []).sort().join()

const COUNT = /\{count\}|%(\d+\$)?lld/
const others = (text) => holes(text.replace(COUNT, ''))

// zero, one and two may leave the count out, and nothing else
function good(source, entry) {
  const forms = Array.isArray(entry) ? entry : [entry]
  if (Array.isArray(entry) && (entry.length !== 6 || !COUNT.test(source))) return false
  return forms.every(
    (form, at) =>
      typeof form === 'string' &&
      form.trim() &&
      (holes(form) === holes(source) ||
        (forms.length > 1 && at < 3 && holes(form) === others(source)))
  )
}

function ask(code, texts) {
  const glossary = read(path.join(RULES, 'rules.md')) + read(path.join(RULES, code + '.md'))
  const system = `You translate the interface of Capy, a peer-to-peer meeting app, from English into ${code}.
You get a JSON array of [text, the same text in Brazilian Portuguese or null] and answer with the array of the texts'
translations, in the same order and of the same length. The Portuguese is there to tell which meaning the English has.
What follows a "|" says where the text is used: never translate it or repeat it. Keep every tag such as <link>.
Follow these rules and terms:

${glossary}`
  const flags = ['-p', '--model', MODEL, '--output-format', 'json', '--no-session-persistence']
  flags.push('--tools', '', '--strict-mcp-config', '--setting-sources', '')
  flags.push('--system-prompt', system, '--json-schema', JSON.stringify(SCHEMA))
  return new Promise((resolve, reject) => {
    const child = execFile(
      'claude',
      flags,
      { cwd: os.tmpdir(), maxBuffer: 1 << 26 },
      (err, out) => {
        if (err) return reject(new Error(out || err.message))
        try {
          resolve(JSON.parse(out).structured_output.texts)
        } catch {
          reject(new Error(out.slice(0, 200)))
        }
      }
    )
    child.stdin.end(JSON.stringify(texts))
  })
}

// texts: [english, portuguese] each, as JSON, so one asked twice is translated once
async function translate(code, texts) {
  const words = known.get(code) || new Map()
  known.set(code, words)
  for (let round = 0; round < 3; round++) {
    const left = [...new Set(texts)].filter((text) => !words.has(text))
    const batches = []
    while (left.length) batches.push(left.splice(0, BATCH))
    const work = async () => {
      for (let batch = batches.pop(); batch; batch = batches.pop()) {
        const said = await ask(code, batch.map(JSON.parse)).catch(
          (err) => console.log(err.message) || []
        )
        if (said.length !== batch.length) {
          console.log(`${code}: ${said.length} answers for ${batch.length} texts, asked again`)
          continue
        }
        batch.forEach((text, i) => {
          if (good(english(JSON.parse(text)[0]), said[i])) words.set(text, said[i])
        })
        console.log(`${code}: ${words.size} texts, ${batches.length} batches to go`)
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, work))
  }
  return words
}

const read = (file) => fs.readFileSync(file, 'utf8')
const load = (source) => new Function(source.replace('export default', 'return'))()

// { "a.b.0": "text" }, as the site's messages are nested
function flat(value, prefix = '', out = {}) {
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === 'object') flat(child, prefix + key + '.', out)
    else if (child !== null) out[prefix + key] = child
  }
  return out
}

function nest(shape, words, prefix = '') {
  if (!shape || typeof shape !== 'object') return words[prefix]
  const at = (key) => (prefix ? prefix + '.' + key : key)
  if (Array.isArray(shape)) return shape.map((child, i) => nest(child, words, at(i)))
  return Object.fromEntries(
    Object.entries(shape).map(([key, child]) => [key, nest(child, words, at(key))])
  )
}

const lines = (entries) =>
  Object.entries(entries)
    .map(([key, entry]) => `${JSON.stringify(key)}: ${JSON.stringify(entry)}`)
    .join(',\n')

// one file a language: i18n/es.js
function dictionary(dir, spoken) {
  const languages = {}
  for (const name of fs.readdirSync(dir)) {
    languages[path.basename(name, '.js')] = load(read(path.join(dir, name)))
  }
  const source = Object.fromEntries(spoken.map((key) => [key, key]))
  const save = (code, entries) => {
    const words = { ...languages[code], ...entries }
    fs.writeFileSync(path.join(dir, code + '.js'), `export default {${lines(words)}}`)
    return path.join(dir, code + '.js')
  }
  return { source, languages, save }
}

// every language in one file: strings.ts
function area(file) {
  const text = read(file)
  const code = stripTypeScriptTypes(text).replace(/export default words/, 'return words')
  const save = (code, entries) => {
    const now = read(file)
    const block = new RegExp(`^  '?${code}'?: \\{(\\}|[^]*?\\n  \\})`, 'm').exec(now)
    const at = block ? block.index + block[0].length - 1 : now.search(/\n\}/)
    const comma = block && !/\{\s*\}$/.test(block[0]) ? ',' : ''
    const added = block ? comma + lines(entries) : `,'${code}': {${lines(entries)}}`
    fs.writeFileSync(file, now.slice(0, at) + added + now.slice(at))
    return file
  }
  return { source: {}, languages: load(code), save }
}

// one JSON a language, keyed by id: messages/es.json, locales/es.json
function messages(dir) {
  const languages = {}
  for (const name of fs.readdirSync(dir)) {
    languages[path.basename(name, '.json')] = flat(JSON.parse(read(path.join(dir, name))))
  }
  const { en: source, ...others } = languages
  const save = (code, entries) => {
    const shape = JSON.parse(read(path.join(dir, 'en.json')))
    const words = { ...languages[code], ...entries }
    const file = path.join(dir, code + '.json')
    fs.writeFileSync(file, JSON.stringify(nest(shape, words), null, 2) + '\n')
  }
  return { source, languages: others, save }
}

const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other']

// Xcode's string catalog: a text made of substitutions is left to Xcode, and two values in a text are numbered, so a
// translation can swap them
function catalog(file) {
  const all = JSON.parse(read(file))
  const languages = {}
  const source = {}
  for (const [key, { localizations = {} }] of Object.entries(all.strings)) {
    const { en, ...others } = localizations
    if (en?.substitutions) continue
    const text = en?.stringUnit?.value || en?.variations.plural.other.stringUnit.value || key
    let at = 0
    source[key] =
      text.match(/%(lld|@)/g)?.length > 1
        ? text.replace(/%(lld|@)/g, (all, kind) => `%${++at}$${kind}`)
        : text
    for (const [apple, entry] of Object.entries(others)) {
      const code = apple === 'zh-Hans' ? 'zh-CN' : apple
      ;(languages[code] ??= {})[key] =
        entry.stringUnit?.value || entry.variations.plural.other.stringUnit.value
    }
  }
  const save = (code, entries) => {
    const { pluralCategories } = new Intl.PluralRules(code).resolvedOptions()
    const unit = (value) => ({ stringUnit: { state: 'translated', value } })
    for (const [key, value] of Object.entries(entries)) {
      const localizations = (all.strings[key].localizations ??= {})
      localizations[code === 'zh-CN' ? 'zh-Hans' : code] = Array.isArray(value)
        ? {
            variations: {
              plural: Object.fromEntries(
                pluralCategories.map((form) => [form, unit(value[FORMS.indexOf(form)])])
              )
            }
          }
        : unit(value)
    }
    fs.writeFileSync(file, JSON.stringify(all, null, 2) + '\n')
  }
  return { source, languages, save }
}

const CALL = /\bt\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)/g
const PICK = /\bt\(\s*(?!['"`])[^()?]*?\?\s*'((?:[^'\\\n]|\\.)*)'\s*:\s*'((?:[^'\\\n]|\\.)*)'/g

// the texts the code says and no dictionary has yet
function unsaid(repo, files, groups) {
  const has = new Set(
    groups.flatMap((group) => Object.values(group.languages).flatMap(Object.keys))
  )
  const found = new Set()
  for (const file of files.filter((name) =>
    /^(renderer|electron|src|ui|native)\/.*\.[jt]sx?$/.test(name)
  )) {
    const code = read(path.join(repo, file))
    for (const [, ...texts] of [...code.matchAll(CALL), ...code.matchAll(PICK)]) {
      for (const text of texts.filter(Boolean)) {
        const key = text.replace(/\\(.)/g, (all, char) => (char === 'n' ? '\n' : char))
        if (!has.has(key)) found.add(key)
      }
    }
  }
  return [...found]
}

async function fill(repo) {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: repo })
    .toString()
    .trim()
    .split('\n')
  const at = (name) => path.join(repo, name)
  const groups = files
    .filter((name) => /strings\.ts$|native\/i18n\/\w+\.ts$/.test(name))
    .map((name) => area(at(name)))
  groups.push(
    ...files.filter((name) => name.endsWith('.xcstrings')).map((name) => catalog(at(name)))
  )
  for (const dir of ['messages', 'locales']) {
    if (files.includes(dir + '/en.json')) groups.push(messages(at(dir)))
  }
  const main = files.find((name) => name.endsWith('i18n/pt-BR.js'))
  if (main) {
    const dir = at(path.dirname(main))
    groups.push(dictionary(dir, unsaid(repo, files, [...groups, dictionary(dir, [])])))
  }
  const written = []
  for (const { source, languages, save } of groups) {
    for (const words of Object.values(languages)) {
      for (const key of Object.keys(words)) if (!key.endsWith('|emoji')) source[key] ??= key
    }
    for (const code of only || Object.keys(languages)) {
      const missing = Object.keys(source).filter((key) => !(key in (languages[code] || {})))
      const asked = (key) => JSON.stringify([source[key], languages['pt-BR']?.[key] ?? null])
      const words = await translate(code, missing.map(asked))
      const entries = {}
      for (const key of missing) {
        if (words.has(asked(key))) entries[key] = words.get(asked(key))
        else {
          console.log(`${code}: not translated: ${key}`)
          process.exitCode = 1
        }
      }
      if (Object.keys(entries).length) written.push(save(code, entries))
    }
  }
  const code = [...new Set(written.filter(Boolean))]
  const prettier = path.join(__dirname, '..', 'node_modules', '.bin', 'prettier')
  if (code.length) execFileSync(prettier, ['--write', ...code], { cwd: repo })
}

async function main() {
  for (const repo of repos) {
    console.log(repo)
    await fill(repo)
  }
}
main()
