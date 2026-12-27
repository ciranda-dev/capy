const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

// answers each text with "es <text>", and one that says "bad" without its placeholder
const CLAUDE = `#!/usr/bin/env node
let input = ''
process.stdin.on('data', (data) => (input += data))
process.stdin.on('end', () => {
  const texts = JSON.parse(input).map(([text]) => (text.includes('bad') ? 'es' : 'es ' + text.split('|')[0]))
  console.log(JSON.stringify({ structured_output: { texts } }))
})
`

test(
  'i18n:fill translates what each kind of file misses, and says what it could not',
  { skip: isBare || process.platform === 'win32' },
  (t) => {
    const fs = require('fs')
    const os = require('os')
    const path = require('path')
    const { execFileSync, spawnSync } = require('child_process')
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-i18n-fill-'))
    t.teardown(() => fs.rmSync(repo, { recursive: true, force: true }))
    const write = (name, text) => {
      fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true })
      fs.writeFileSync(path.join(repo, name), text)
    }
    const read = (name) => fs.readFileSync(path.join(repo, name), 'utf8')
    write('bin/claude', CLAUDE)
    fs.chmodSync(path.join(repo, 'bin/claude'), 0o755)
    write('.prettierrc', '{ "singleQuote": true }')
    write('renderer/js/i18n/pt-BR.js', "export default { Old: 'Velho', 'joy|emoji': 'alegria' }")
    write('renderer/js/i18n/es.js', "export default { Old: 'Viejo' }")
    write('renderer/app.js', "t(on ? 'Camera on' : 'Camera off'); t('paused')")
    write('messages/en.json', '{ "a": { "b": ["One", "bad {n}"] } }')
    write('messages/es.json', '{ "a": { "b": [] } }')
    write(
      'Localizable.xcstrings',
      JSON.stringify({
        strings: {
          '%@ of %lld': {},
          Hi: { localizations: { es: { stringUnit: { value: 'Hola' } } } }
        }
      })
    )
    execFileSync('git', ['init', '-q'], { cwd: repo })

    const script = path.join(__dirname, '..', 'scripts', 'i18n-fill.js')
    const run = spawnSync(process.execPath, [script, '--lang', 'es', repo], {
      env: { ...process.env, PATH: path.join(repo, 'bin') + path.delimiter + process.env.PATH },
      encoding: 'utf8'
    })
    const es = read('renderer/js/i18n/es.js')
    t.ok(es.includes("'Camera off': 'es Camera off'"), 'both sides of a pick')
    t.ok(es.includes("paused: 'es paused'"), 'a lowercase word')
    t.ok(es.includes("Old: 'Viejo'"), 'what was there stays')
    t.absent(es.includes('emoji'))
    t.alike(JSON.parse(read('messages/es.json')).a.b, ['es One', null], 'no English in its place')
    t.is(
      JSON.parse(read('Localizable.xcstrings')).strings['%@ of %lld'].localizations.es.stringUnit
        .value,
      'es %1$@ of %2$lld',
      'two values are numbered'
    )
    t.ok(run.stdout.includes('es: not translated: a.b.1'))
    t.is(run.status, 1)
  }
)
