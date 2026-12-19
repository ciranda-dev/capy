// The app's words in the language picked in Settings → Appearance (a device setting). The
// English text is the key: t('Copy invite') is English as it stands, and a language's
// dictionary (js/i18n/<code>.js) maps it. {name} placeholders are filled from `vars`. A text
// that needs two translations takes a context after a pipe, t('Open|state'), which English
// drops.
//
// A new language applies in place (js/language-switch.js): nothing reloads. `lang`, `words`,
// `rtl` and `clockLocale` are live bindings (`export let`). Each t() remembers its text and vars,
// so setLanguage() writes the page's texts and labels again in the new language, then tells the
// views (onLanguage). What a person wrote is never translated: dir="auto", translate="no",
// editable, a lang of its own, or a text a view says is someone's (keepTexts). Tables of words
// built when a module loads go through liveWords(), which builds them again when next read.
import * as settings from './settings.js'
import ptBR from './i18n/pt-BR.js'
import es from './i18n/es.js'
import ar from './i18n/ar.js'

// The app's languages: `code` is what the setting keeps, the page's lang and the locale
// for Intl; `name` is the language in itself; `english` and `region` make the muted line on its
// card ("English · United States"), `latin` is the language's name in English letters, shown
// beside its own name on the card when that differs (never translated: someone in the wrong
// language must still find the way back), `rtl` turns the page right to left (dir on <html>, look.js)
export const LANGUAGES = [
  { code: 'en', name: 'English', english: 'English', region: 'United States', rtl: false },
  {
    code: 'pt-BR',
    name: 'Português',
    english: 'Portuguese',
    latin: 'Portuguese (Brazil)',
    region: 'Brazil',
    rtl: false,
    words: ptBR
  },
  {
    code: 'es',
    name: 'Español',
    english: 'Spanish',
    latin: 'Spanish',
    region: 'Spain',
    rtl: false,
    words: es
  },
  {
    code: 'ar',
    name: 'العربية',
    card: 'العربية الفصحى',
    english: 'Arabic',
    latin: 'Arabic (MSA)',
    region: 'Modern Standard',
    rtl: true,
    words: ar
  }
]

export function languageOf(locale) {
  const base = String(locale || '')
    .toLowerCase()
    .split(/[-_]/)[0]
  return LANGUAGES.find((item) => item.code.toLowerCase().split('-')[0] === base)?.code || 'en'
}

// "Match my computer" (Settings → Appearance): the first of the computer's languages that Capy
// speaks (Chromium's navigator.languages, nothing is requested), or English
export function computerLanguage() {
  const list = (typeof navigator !== 'undefined' && navigator.languages) || []
  for (const locale of list) {
    const code = languageOf(locale)
    if (code !== 'en' || /^en\b/i.test(locale)) return code
  }
  return 'en'
}

// The language this device wants: the computer's when "Match my computer" is on, else the pick
export function wanted() {
  const code = settings.get('languageAuto') ? computerLanguage() : settings.get('language')
  return LANGUAGES.some((item) => item.code === code) ? code : 'en'
}

export let lang = 'en' // also the locale for Intl and toLocale* calls
export let words = {}
export let rtl = false
export let clockLocale // English keeps the computer's 12 or 24 h (undefined), the others their own
// Bumped by every switch: what liveWords() built in another language is built again
let version = 0

function use(code) {
  const chosen = LANGUAGES.find((item) => item.code === code) || LANGUAGES[0]
  lang = chosen.code
  words = chosen.words || {}
  rtl = chosen.rtl === true
  clockLocale = lang === 'en' ? undefined : lang
}
use(wanted())

// A text with a {count} may have six forms in a language that has them (Arabic): [zero, one, two,
// few, many, other], the order of Intl.PluralRules
const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other']
const plurals = new Map()
export function form(entry, count, code = lang) {
  if (!Array.isArray(entry)) return entry
  if (!plurals.has(code)) plurals.set(code, new Intl.PluralRules(code))
  const at = FORMS.indexOf(
    plurals.get(code).select(Number.isFinite(Number(count)) ? Number(count) : 0)
  )
  return entry[at] ?? entry[entry.length - 1]
}

// A name or a title in the middle of a right-to-left sentence is wrapped in isolates, so its own
// direction can't pull the punctuation or the words around it
const FSI = '\u2068'
const PDI = '\u2069'
const isolate = (value) => (typeof value === 'string' && value ? FSI + value + PDI : value)

export function t(text, vars) {
  const out = speak(text, vars)
  remember(out, text, vars, null)
  return out
}

function speak(text, vars) {
  const out = form(words[text] ?? text.split('|')[0], vars?.count)
  if (!vars) return out
  return out.replace(/\{(\w+)\}/g, (all, name) =>
    name in vars ? (rtl ? isolate(vars[name]) : vars[name]) : all
  )
}

// A line made of more than one t(): `make()` writes it, and writes it again after a switch
export function phrase(make) {
  const out = String(make())
  remember(out, null, null, make)
  return out
}

// What each text on screen came from: the words t() gave → how to say them again ({ text, vars }
// or { make }) and in which language, the most recent last. A text said again moves to the end,
// so the ones that go past MEMORY are those nothing said for longest
const said = new Map()
const MEMORY = 50000
const PER_TEXT = 4

function remember(out, text, vars, make) {
  if (typeof out !== 'string' || out === '') return
  let list = said.get(out)
  if (!list) {
    if (said.size >= MEMORY) said.delete(said.keys().next().value)
    said.set(out, [{ text, vars: vars ? { ...vars } : null, make, lang }])
    return
  }
  const known = list.findIndex(
    (item) =>
      item.lang === lang && item.make === make && item.text === text && sameVars(item.vars, vars)
  )
  if (known !== list.length - 1) {
    if (known !== -1) list.splice(known, 1)
    list.push({ text, vars: vars ? { ...vars } : null, make, lang })
    if (list.length > PER_TEXT) list = list.slice(-PER_TEXT)
  }
  said.delete(out)
  said.set(out, list)
}

function sameVars(a, b) {
  if (!a || !b) return !a && !b
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => a[key] === b[key])
}

function again(out, from) {
  const list = said.get(out)
  if (!list) return null
  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i]
    if (item.lang !== from) continue
    try {
      return item.make ? phrase(item.make) : t(item.text, item.vars || undefined)
    } catch {
      return null
    }
  }
  return null
}

// A table of words (or an Intl formatter) a module builds once: built again in the new language
// the first time it is read after a switch. What is kept of it is the table's own, so it is never written to
export function liveWords(build) {
  let made = build()
  let at = version
  const now = () => {
    if (at !== version) {
      made = build()
      at = version
    }
    return made
  }
  const list = Array.isArray(made)
  return new Proxy(list ? [] : {}, {
    get(target, key) {
      const value = now()
      const out = Reflect.get(value, key)
      return typeof out === 'function' ? out.bind(value) : out
    },
    has: (target, key) => Reflect.has(now(), key),
    ownKeys: () => Reflect.ownKeys(now()),
    getOwnPropertyDescriptor(target, key) {
      const found = Reflect.getOwnPropertyDescriptor(now(), key)
      if (!found) return undefined
      if (list && key === 'length') return found // an array's own length, as the target's
      return { ...found, configurable: true }
    },
    set: () => false,
    deleteProperty: () => false,
    defineProperty: () => false
  })
}

const listeners = new Set()
export function onLanguage(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// What a person wrote, from the views that show it: never translated, even when it reads as one of the app's words
const keepers = new Set()
export function keepTexts(fn) {
  keepers.add(fn)
  return () => keepers.delete(fn)
}

// The labels a text can be in: what screen readers say, tooltips, placeholders, a fit.js label's
// room (data-label, drawn by the CSS), and the labels the privacy screen keeps aside while it is
// on (js/privacy.js)
const LABELS = [
  'title',
  'aria-label',
  'aria-description',
  'aria-placeholder',
  'aria-roledescription',
  'aria-valuetext',
  'placeholder',
  'alt',
  'label',
  'data-label',
  'data-privacy-label',
  'data-privacy-title'
]
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'svg', 'SVG'])

export function setLanguage(code, { root = globalThis.document } = {}) {
  const before = lang
  use(code)
  if (lang === before) return false
  version++
  const html = root?.documentElement
  if (html) {
    html.setAttribute('lang', lang)
    html.setAttribute('dir', rtl ? 'rtl' : 'ltr')
  }
  const keep = new Set()
  for (const fn of keepers) {
    try {
      for (const text of fn() || []) if (typeof text === 'string' && text) keep.add(text)
    } catch {}
  }
  if (root?.body) retranslate(root.body, before, keep)
  for (const fn of listeners) {
    try {
      fn(lang, before)
    } catch (err) {
      globalThis.reportError?.(err)
    }
  }
  return true
}

export function retranslate(node, from, keep = new Set()) {
  if (!node) return
  if (node.nodeType === 3) {
    const value = node.data
    const next = swap(value, from, keep)
    if (next !== null && next !== value) node.data = next
    return
  }
  if (node.nodeType !== 1 && node.nodeType !== 11) return
  if (node.nodeType === 1) {
    // a text in a language of its own on purpose (a language's name in itself, a caption, a
    // translation that only takes its room) is that language's, whatever the page speaks
    if (node.hasAttribute?.('lang')) return
    if (SKIP.has(node.tagName) || SKIP.has(node.localName)) return labels(node, from, keep)
    labels(node, from, keep)
    // what a person wrote keeps its words: a message, the composer, a name marked so
    if (
      node.getAttribute('dir') === 'auto' ||
      node.getAttribute('translate') === 'no' ||
      node.getAttribute('contenteditable') === 'true' ||
      node.getAttribute('contenteditable') === ''
    ) {
      return
    }
  }
  for (const child of [...node.childNodes]) retranslate(child, from, keep)
}

function labels(element, from, keep) {
  for (const name of LABELS) {
    const value = element.getAttribute(name)
    if (!value) continue
    const next = swap(value, from, keep)
    if (next !== null && next !== value) element.setAttribute(name, next)
  }
}

function swap(value, from, keep) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text || keep.has(text)) return null
  const next = again(text, from) ?? (text === value ? null : again(value, from))
  if (next === null) return null
  return text === value ? next : value.replace(text, next)
}

// A text in another language than the page's (the switch line speaks the language picked)
export function say(code, text, vars = {}) {
  const words = LANGUAGES.find((item) => item.code === code)?.words || {}
  const out = form(words[text] ?? text.split('|')[0], vars.count, code)
  return out.replace(/\{(\w+)\}/g, (all, name) => vars[name] ?? all)
}

// Which way an arrow key goes along a row of things: 1 forward, -1 back, 0 for any other key. Right
// to left the left arrow goes forward, as the row itself runs the other way
export function arrowStep(key) {
  const step = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0
  return rtl ? -step : step
}

// A date that starts a label: Portuguese writes weekdays and months in lowercase
export const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)
