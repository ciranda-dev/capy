const test = require('brittle')
const fs = require('fs')
const path = require('path')

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'i18n.js')
const BODY = fs
  .readFileSync(FILE, 'utf8')
  .replace(/^import \* as settings from .*$/m, '')
  .replace(/^import (\w+) from '.\/i18n\/(.+)\.js'$/gm, "const $1 = WORDS['$2']")
  .replace(/^export /gm, '')

const WORDS = {
  'pt-BR': {
    Hello: 'Olá',
    'Hi {name}': 'Oi {name}',
    'Open|state': 'Aberto',
    Used: 'Usado',
    'In use': 'Em uso'
  },
  es: {
    Hello: 'Hola',
    'Hi {name}': 'Hola {name}',
    '{count} peers': '{count} pares',
    Used: 'En uso',
    'In use': 'En uso'
  },
  ar: {
    Hello: 'مرحبًا',
    'Hi {name}': 'أهلًا {name}',
    '{count} peers': [
      'لا أقران',
      'قرين واحد',
      'قرينان',
      '{count} أقران',
      '{count} قرينًا',
      '{count} قرين'
    ]
  }
}

function page({ language = 'en', auto = false, languages = ['en-US'] } = {}) {
  const saved = { language, languageAuto: auto }
  const settings = { get: (key) => saved[key] }
  const run = new Function(
    'settings',
    'WORDS',
    'navigator',
    BODY +
      '\nreturn { LANGUAGES, languageOf, computerLanguage, wanted, t, say, form, lang, rtl, capital,' +
      ' setLanguage, retranslate, liveWords, phrase, onLanguage, keepTexts, keptTexts,' +
      ' now: () => ({ lang, rtl, clockLocale, words }) }'
  )
  return run(settings, WORDS, { languages })
}

test('every dictionary is a language, named in itself, Arabic alone right to left', (t) => {
  const { LANGUAGES } = page()
  const files = fs.readdirSync(path.join(__dirname, '..', 'renderer', 'js', 'i18n'))
  t.alike(
    LANGUAGES.map((item) => item.code).sort(),
    ['en', ...files.map((name) => path.basename(name, '.js'))].sort()
  )
  t.is(LANGUAGES.find((item) => item.code === 'zh-CN').name, '简体中文')
  t.alike(
    LANGUAGES.filter((item) => item.rtl).map((item) => item.code),
    ['ar']
  )
})

test('a text in English, Portuguese and Spanish, with its placeholders', (t) => {
  const en = page()
  t.is(en.lang, 'en')
  t.is(en.rtl, false)
  t.is(en.t('Hello'), 'Hello', 'English is the key')
  t.is(en.t('Open|state'), 'Open', 'its context is dropped')
  t.is(en.t('Hi {name}', { name: 'Ana' }), 'Hi Ana')
  t.is(en.t('Hi {name} {other}', { name: 'Ana' }), 'Hi Ana {other}', 'an unknown hole stays')

  const pt = page({ language: 'pt-BR' })
  t.is(pt.t('Hello'), 'Olá')
  t.is(pt.t('Open|state'), 'Aberto')
  t.is(pt.t('Hi {name}', { name: 'Ana' }), 'Oi Ana')
  t.is(pt.t('No entry'), 'No entry', 'a text without an entry shows in English')

  const es = page({ language: 'es' })
  t.is(es.lang, 'es')
  t.is(es.t('Hi {name}', { name: 'Ana' }), 'Hola Ana')
  t.is(es.t('{count} peers', { count: 3 }), '3 pares')
})

test('Arabic: six plural forms, and names isolated in the sentence', (t) => {
  const ar = page({ language: 'ar' })
  t.is(ar.lang, 'ar')
  t.is(ar.rtl, true)
  const peers = (count) => ar.t('{count} peers', { count })
  t.is(peers(0), 'لا أقران', 'zero')
  t.is(peers(1), 'قرين واحد', 'one')
  t.is(peers(2), 'قرينان', 'two')
  t.is(peers(3), '3 أقران', 'few')
  t.is(peers(10), '10 أقران', 'few, up to ten')
  t.is(peers(11), '11 قرينًا', 'many')
  t.is(peers(99), '99 قرينًا', 'many, up to 99')
  t.is(peers(100), '100 قرين', 'other')
  t.is(ar.t('{count} peers'), 'لا أقران', 'no count: the zero form')
  t.is(ar.t('Hi {name}', { name: 'Ana' }), 'أهلًا ⁨Ana⁩', 'a name is isolated')
  t.is(ar.t('Hi {name}', { name: 7 }), 'أهلًا 7', 'a number is left as it is')
  t.is(ar.t('Hello'), 'مرحبًا')
  t.is(page().t('{count} peers', { count: 2 }), '2 peers', 'English has one form')
})

test('say(): a text in another language than the page’s', (t) => {
  const en = page()
  t.is(en.say('pt-BR', 'Hello'), 'Olá')
  t.is(
    en.say('ar', 'Hi {name}', { name: 'Ana' }),
    'أهلًا Ana',
    'no isolates: it is a line in English'
  )
  t.is(en.say('ar', '{count} peers', { count: 2 }), 'قرينان')
  t.is(en.say('en', 'Open|state'), 'Open')
  t.is(en.say('xx', 'Hello'), 'Hello')
})

test('a language of the computer as one of ours', (t) => {
  const { languageOf, computerLanguage } = page()
  t.is(languageOf('en-US'), 'en')
  t.is(languageOf('pt-PT'), 'pt-BR', 'any Portuguese is the Brazilian one')
  t.is(languageOf('es-MX'), 'es')
  t.is(languageOf('ES'), 'es')
  t.is(languageOf('ar-SA'), 'ar')
  t.is(languageOf('zh-Hans-CN'), 'zh-CN')
  t.is(languageOf('zh-TW'), 'zh-CN', 'any Chinese is the simplified one')
  t.is(languageOf('sv-SE'), 'en', 'one we do not have is English')
  t.is(languageOf(''), 'en')
  t.is(languageOf(undefined), 'en')
  t.is(
    page({ languages: ['sv-SE', 'es-AR', 'en-US'] }).computerLanguage(),
    'es',
    'the first we have'
  )
  t.is(page({ languages: ['ar'] }).computerLanguage(), 'ar')
  t.is(page({ languages: ['sv', 'fi'] }).computerLanguage(), 'en')
  t.is(page({ languages: [] }).computerLanguage(), 'en')
  t.is(computerLanguage(), 'en')
})

test('Match my computer: the computer’s language, else the pick, else English', (t) => {
  t.is(page({ language: 'pt-BR' }).wanted(), 'pt-BR', 'the pick')
  t.is(
    page({ language: 'pt-BR', auto: true, languages: ['ar-SA'] }).wanted(),
    'ar',
    'the computer wins'
  )
  t.is(
    page({ language: 'pt-BR', auto: true, languages: ['ar-SA'] }).lang,
    'ar',
    'and is what loads'
  )
  t.is(page({ language: 'pt-BR', auto: true, languages: ['ar-SA'] }).rtl, true)
  t.is(page({ language: 'klingon' }).wanted(), 'en', 'an unknown pick is English')
  t.is(
    page({ language: 'es', auto: true, languages: ['sv'] }).wanted(),
    'en',
    'none of ours: English'
  )
})

test('capital() for the weekdays and months a language writes in lowercase', (t) => {
  t.is(page().capital('segunda'), 'Segunda')
})

function tree() {
  const { FakeElement, FakeText } = require('./helpers/fake-dom.js')
  const html = new FakeElement('html')
  const body = new FakeElement('body')
  html.append(body)
  const el = (tag, attrs = {}, ...children) => {
    const node = new FakeElement(tag)
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
    for (const child of children) {
      node.append(typeof child === 'string' ? new FakeText(child) : child)
    }
    return node
  }
  return { root: { documentElement: html, body }, html, body, el }
}

test('setLanguage(): t(), lang, rtl and the locale follow, and the views are told', (t) => {
  const p = page()
  const { root, html } = tree()
  const heard = []
  p.onLanguage((code, before) => heard.push([code, before]))
  t.is(p.setLanguage('pt-BR', { root }), true)
  t.is(p.t('Hello'), 'Olá')
  t.alike(p.now().lang, 'pt-BR')
  t.is(p.now().clockLocale, 'pt-BR')
  t.is(html.getAttribute('lang'), 'pt-BR')
  t.is(html.getAttribute('dir'), 'ltr')
  t.is(p.setLanguage('pt-BR', { root }), false, 'the language in use: nothing to do')
  t.is(p.setLanguage('ar', { root }), true)
  t.is(p.now().rtl, true)
  t.is(html.getAttribute('dir'), 'rtl', 'Arabic, right to left')
  t.is(p.t('Hello'), 'مرحبًا')
  p.setLanguage('en', { root })
  t.is(p.now().clockLocale, undefined, 'English keeps the computer’s clock')
  t.alike(heard, [
    ['pt-BR', 'en'],
    ['ar', 'pt-BR'],
    ['en', 'ar']
  ])
})

test('what is on screen is written again in the new language, not what people wrote', (t) => {
  const p = page()
  const { root, body, el } = tree()
  const label = el('span', { 'data-label': p.t('Hello') })
  const button = el('button', { 'aria-label': p.t('Hi {name}', { name: 'Ana' }), title: 'Plain' })
  const message = el('p', { dir: 'auto' }, p.t('Hello'))
  const name = el('span', { translate: 'no' }, 'Hello')
  const kept = el('span', {}, 'Hello there')
  const code = el('code', {}, 'Hello')
  const spaced = el('span', {}, '  ' + p.t('Hello') + ' ')
  body.append(el('div', {}, label, button, message, name, kept, code, spaced))
  p.keepTexts(() => ['Hello there'])
  p.setLanguage('pt-BR', { root })
  t.is(label.getAttribute('data-label'), 'Olá', 'a fit.js label’s room')
  t.is(button.getAttribute('aria-label'), 'Oi Ana', 'a label, with its vars')
  t.is(button.getAttribute('title'), 'Plain', 'what no t() said stays')
  t.is(message.textContent, 'Hello', 'a message (dir="auto") keeps its words')
  t.is(name.textContent, 'Hello', 'translate="no" keeps them too')
  t.is(kept.textContent, 'Hello there')
  t.is(code.textContent, 'Hello', 'code is never translated')
  t.is(spaced.textContent, '  Olá ', 'the spaces around it stay')
  p.setLanguage('es', { root })
  t.is(button.getAttribute('aria-label'), 'Hola Ana', 'and again, from Portuguese')
  t.is(spaced.textContent, '  Hola ')
})

test('two texts that read the same in one language part again in the next', (t) => {
  const p = page()
  const { root, body, el } = tree()
  const used = el('span', {}, p.t('Used'))
  const inUse = el('span', {}, p.t('In use'))
  body.append(used, inUse)
  p.setLanguage('es', { root })
  t.is(used.textContent, inUse.textContent)
  p.setLanguage('pt-BR', { root })
  t.is(used.textContent, 'Usado')
  t.is(inUse.textContent, 'Em uso')
})

test('what is off the page follows a switch from a listener, with what people wrote kept', (t) => {
  const p = page()
  const { root, el } = tree()
  const title = el('h2', {}, p.t('Hello'))
  const kept = el('span', {}, 'Hello there')
  const pane = el('section', {}, title, kept)
  p.keepTexts(() => ['Hello there'])
  t.alike([...p.keptTexts()], ['Hello there'])
  p.onLanguage((now, before) => p.retranslate(pane, before, p.keptTexts()))
  p.setLanguage('ar', { root })
  t.is(title.textContent, 'مرحبًا')
  t.is(kept.textContent, 'Hello there')
  p.setLanguage('en', { root })
  t.is(title.textContent, 'Hello', 'and back')
})

test('only words said in the language being left are written again', (t) => {
  const p = page({ language: 'pt-BR' })
  const { root, body, el } = tree()
  p.t('Hello')
  const english = el('span', {}, 'Hello')
  body.append(english)
  p.setLanguage('es', { root })
  t.is(english.textContent, 'Hello', 'the page spoke Portuguese: "Hello" is nobody’s word of it')
})

test('phrase(): a line of several texts follows as one', (t) => {
  const p = page()
  const { root, body, el } = tree()
  const line = el(
    'span',
    {},
    p.phrase(() => 'Capy · ' + p.t('Hello'))
  )
  body.append(line)
  p.setLanguage('ar', { root })
  t.is(line.textContent, 'Capy · مرحبًا')
})

test('liveWords(): a table built again in the new language when it is next read', (t) => {
  const p = page()
  let builds = 0
  const table = p.liveWords(() => {
    builds++
    return [
      ['a', p.t('Hello')],
      ['b', p.t('Hi {name}', { name: 'Bo' })]
    ]
  })
  const object = p.liveWords(() => ({ hello: p.t('Hello') }))
  t.is(table.length, 2)
  t.ok(Array.isArray(table), 'an array reads as one')
  t.alike(
    table.map(([id, label]) => id + ':' + label),
    ['a:Hello', 'b:Hi Bo']
  )
  t.alike([...table][0], ['a', 'Hello'], 'it spreads')
  t.is(builds, 1, 'built once while the language stays')
  p.setLanguage('pt-BR', { root: null })
  t.is(table[0][1], 'Olá', 'built again after a switch')
  t.is(object.hello, 'Olá')
  t.alike(Object.keys(object), ['hello'])
  t.ok('hello' in object)
  t.is(JSON.stringify(object), '{"hello":"Olá"}')
  t.is(builds, 2)
  const format = p.liveWords(() => new Intl.NumberFormat(p.now().lang))
  t.is(format.format(1.5), '1,5', 'a formatter’s methods work on it')
  p.setLanguage('en', { root: null })
  t.is(format.format(1.5), '1.5', 'and follow the language')
  try {
    object.hello = 'x'
  } catch {}
  t.is(object.hello, 'Hello', 'what is kept is the table’s own: never written to')
})

test('what capy-worker 1.4.3 says in a room still opening or a refused erase reads in every language', (t) => {
  const SAID = [
    'That room isn’t open here yet',
    'This room could not be erased for everyone: try again',
    'This room will be erased for everyone once it catches up, while Capy stays open',
    'The text reading model is not on this device: download it in Settings'
  ]
  for (const code of ['pt-BR', 'es', 'ar']) {
    const file = path.join(__dirname, '..', 'renderer', 'js', 'i18n', code + '.js')
    const words = new Function(fs.readFileSync(file, 'utf8').replace('export default', 'return'))() // eslint-disable-line no-new-func
    for (const text of SAID) t.ok(words[text], code + ': ' + text)
  }
})
