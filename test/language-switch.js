const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/language-switch.js: a pick, "Match my computer" and the computer's language under it
// apply at once, with no reload and nothing held back by a call or a secure room; Arabic's font
// loads first; main hears the new words. The renderer's module is an ES module, so it is read and
// evaluated here (as test/avatar.js does) with stand-ins for what it imports: the device settings
// and js/i18n.js (its live `lang` and `words` included), the bridge, the page's fonts and its
// window events

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'language-switch.js')
const SOURCE = fs.readFileSync(FILE, 'utf8')
const BODY = SOURCE.replace(/^import [^]*? from .*$/gm, '').replace(/^export /gm, '')

const WORDS = { en: {}, 'pt-BR': { Hello: 'Olá' }, es: { Hello: 'Hola' }, ar: { Hello: 'مرحبًا' } }
const LANGUAGES = [{ code: 'en' }, { code: 'pt-BR' }, { code: 'es' }, { code: 'ar', rtl: true }]

function page({ saved = 'en', computer = 'en', font = () => Promise.resolve() } = {}) {
  const state = { saved, auto: false, computer, theme: 'dark' }
  const changes = new Map()
  const settings = {
    get: (key) => ({ language: state.saved, languageAuto: state.auto, theme: state.theme })[key],
    onChange: (key, fn) => changes.set(key, [...(changes.get(key) || []), fn])
  }
  const wanted = () => (state.auto ? state.computer : state.saved)
  const looks = []
  const fonts = []
  const windowEvents = new Map()
  const window = {
    bridge: { setLook: (look) => looks.push(look) },
    addEventListener: (type, fn) => windowEvents.set(type, fn)
  }
  const document = {
    fonts: {
      load: (spec, text) => {
        fonts.push([spec, text])
        return font()
      }
    }
  }
  const switched = []
  const module = new Function(
    'settings',
    'wanted',
    'LANGUAGES',
    'WORDS',
    'window',
    'document',
    'switched',
    // js/i18n.js's live bindings, as the module reads them
    "let lang = 'en'\nlet words = {}\n" +
      'const setLanguage = (code) => {\n' +
      '  if (code === lang) return false\n' +
      '  lang = code\n  words = WORDS[code]\n  switched.push(code)\n  return true\n}\n' +
      BODY +
      '\nreturn { apply, start, lang: () => lang }'
  )(settings, wanted, LANGUAGES, WORDS, window, document, switched)
  module.start()
  const fire = (key) => Promise.all((changes.get(key) || []).map((fn) => fn()))
  return {
    ...module,
    state,
    looks,
    fonts,
    switched,
    // Saves a language on this device, as Settings does
    async pick(code) {
      state.saved = code
      await fire('language')
    },
    async auto(on) {
      state.auto = on
      await fire('languageAuto')
    },
    async computerSays(code) {
      state.computer = code
      await windowEvents.get('languagechange')?.()
    }
  }
}

test('a pick applies at once, in place, and main hears the new words', async (t) => {
  const p = page()
  await p.pick('pt-BR')
  t.alike(p.switched, ['pt-BR'], 'the page speaks it')
  t.is(p.lang(), 'pt-BR')
  t.alike(p.looks, [{ theme: 'dark', words: WORDS['pt-BR'], lang: 'pt-BR' }])
  await p.pick('pt-BR')
  t.alike(p.switched, ['pt-BR'], 'the language in use again: nothing to do')
  t.is(p.looks.length, 1)
})

test('nothing holds it back, and nothing reloads', async (t) => {
  const p = page()
  t.absent(
    /reloadWindow|location\.reload|reloadIgnoringCache/.test(BODY),
    'no reload in the module'
  )
  await p.pick('es')
  await p.pick('en')
  t.alike(p.switched, ['es', 'en'])
})

test('Arabic’s font is loaded before the page switches to it', async (t) => {
  let loaded = null
  const p = page({ font: () => new Promise((resolve) => (loaded = resolve)) })
  const going = p.pick('ar')
  await Promise.resolve()
  t.alike(p.switched, [], 'the page waits for the font')
  t.is(p.fonts.length, 1)
  t.ok(p.fonts[0][0].includes('Noto Sans Arabic'))
  loaded()
  await going
  await p.apply()
  t.alike(p.switched, ['ar'])
})

test('a font that fails to load doesn’t stop the switch', async (t) => {
  const p = page({ font: () => Promise.reject(new Error('no font')) })
  await p.pick('ar')
  await p.apply()
  t.alike(p.switched, ['ar'])
})

test('two picks in a row: the last one is spoken', async (t) => {
  let loaded = null
  const p = page({ font: () => new Promise((resolve) => (loaded = resolve)) })
  const first = p.pick('ar')
  await Promise.resolve()
  const second = p.pick('es')
  loaded()
  await first
  await second
  t.is(p.lang(), 'es', 'Arabic was picked over before its font came')
  t.absent(p.switched.includes('ar'))
})

test('Match my computer follows the computer’s language while it is on', async (t) => {
  const p = page({ computer: 'pt-BR' })
  await p.auto(true)
  t.is(p.lang(), 'pt-BR')
  await p.computerSays('es')
  await p.apply()
  t.is(p.lang(), 'es', 'the computer changed its language')
  await p.auto(false)
  p.state.saved = 'es'
  await p.computerSays('en')
  await p.apply()
  t.is(p.lang(), 'es', 'off: the computer’s change is nothing to it')
})
