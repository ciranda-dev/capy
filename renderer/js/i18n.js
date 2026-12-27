import * as settings from './settings.js'
import ptBR from './i18n/pt-BR.js'
import es from './i18n/es.js'
import ar from './i18n/ar.js'
import zhCN from './i18n/zh-CN.js'
import fr from './i18n/fr.js'
import it from './i18n/it.js'
import de from './i18n/de.js'
import nl from './i18n/nl.js'
import pl from './i18n/pl.js'
import ru from './i18n/ru.js'
import uk from './i18n/uk.js'
import tr from './i18n/tr.js'
import ja from './i18n/ja.js'
import ko from './i18n/ko.js'
import hi from './i18n/hi.js'

export const LANGUAGES = [
  { code: 'en', name: 'English', about: () => t('English · United States') },
  {
    code: 'pt-BR',
    name: 'Português',
    latin: 'Portuguese (Brazil)',
    about: () => t('Portuguese · Brazil'),
    words: ptBR
  },
  { code: 'es', name: 'Español', latin: 'Spanish', about: () => t('Spanish · Spain'), words: es },
  {
    code: 'ar',
    name: 'العربية',
    card: 'العربية الفصحى',
    latin: 'Arabic (MSA)',
    about: () => t('Arabic · Modern Standard'),
    rtl: true,
    words: ar
  },
  {
    code: 'zh-CN',
    name: '简体中文',
    latin: 'Chinese (Simplified)',
    about: () => t('Chinese · Simplified'),
    words: zhCN
  },
  { code: 'fr', name: 'Français', latin: 'French', about: () => t('French · France'), words: fr },
  { code: 'it', name: 'Italiano', latin: 'Italian', about: () => t('Italian · Italy'), words: it },
  { code: 'de', name: 'Deutsch', latin: 'German', about: () => t('German · Germany'), words: de },
  {
    code: 'nl',
    name: 'Nederlands',
    latin: 'Dutch',
    about: () => t('Dutch · Netherlands'),
    words: nl
  },
  { code: 'pl', name: 'Polski', latin: 'Polish', about: () => t('Polish · Poland'), words: pl },
  { code: 'ru', name: 'Русский', latin: 'Russian', about: () => t('Russian · Russia'), words: ru },
  {
    code: 'uk',
    name: 'Українська',
    latin: 'Ukrainian',
    about: () => t('Ukrainian · Ukraine'),
    words: uk
  },
  { code: 'tr', name: 'Türkçe', latin: 'Turkish', about: () => t('Turkish · Turkey'), words: tr },
  { code: 'ja', name: '日本語', latin: 'Japanese', about: () => t('Japanese · Japan'), words: ja },
  {
    code: 'ko',
    name: '한국어',
    latin: 'Korean',
    about: () => t('Korean · South Korea'),
    words: ko
  },
  { code: 'hi', name: 'हिन्दी', latin: 'Hindi', about: () => t('Hindi · India'), words: hi }
]

export function languageOf(locale) {
  const base = String(locale || '')
    .toLowerCase()
    .split(/[-_]/)[0]
  return LANGUAGES.find((item) => item.code.toLowerCase().split('-')[0] === base)?.code || 'en'
}

export function computerLanguage() {
  const list = (typeof navigator !== 'undefined' && navigator.languages) || []
  for (const locale of list) {
    const code = languageOf(locale)
    if (code !== 'en' || /^en\b/i.test(locale)) return code
  }
  return 'en'
}

export function wanted() {
  const code = settings.get('languageAuto') ? computerLanguage() : settings.get('language')
  return LANGUAGES.some((item) => item.code === code) ? code : 'en'
}

export let lang = 'en'
export let words = {}
export let rtl = false
export let clockLocale
let version = 0

function use(code) {
  const chosen = LANGUAGES.find((item) => item.code === code) || LANGUAGES[0]
  lang = chosen.code
  words = chosen.words || {}
  rtl = chosen.rtl === true
  clockLocale = lang === 'en' ? undefined : lang
}
use(wanted())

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

const FSI = '\u2068'
const PDI = '\u2069'
export const isolate = (value) => (typeof value === 'string' && value ? FSI + value + PDI : value)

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

export function phrase(make) {
  const out = String(make())
  remember(out, null, null, make)
  return out
}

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

function sourceOf(out, from) {
  return said.get(out)?.findLast((item) => item.lang === from) || null
}

function again(item) {
  try {
    return item.make ? phrase(item.make) : t(item.text, item.vars || undefined)
  } catch {
    return null
  }
}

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
      if (list && key === 'length') return found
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

const keepers = new Set()
export function keepTexts(fn) {
  keepers.add(fn)
  return () => keepers.delete(fn)
}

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
  if (root?.body) retranslate(root.body, before, keptTexts())
  for (const fn of listeners) {
    try {
      fn(lang, before)
    } catch (err) {
      globalThis.reportError?.(err)
    }
  }
  return true
}

export function keptTexts() {
  const keep = new Set()
  for (const fn of keepers) {
    try {
      for (const text of fn() || []) if (typeof text === 'string' && text) keep.add(text)
    } catch {}
  }
  return keep
}

export function retranslate(node, from, keep = new Set()) {
  if (!node) return
  if (node.nodeType === 3) {
    const value = node.data
    const next = swap(node, 'data', value, from, keep)
    if (next !== null && next !== value) node.data = next
    return
  }
  if (node.nodeType !== 1 && node.nodeType !== 11) return
  if (node.nodeType === 1) {
    if (node.hasAttribute?.('lang')) return
    if (SKIP.has(node.tagName) || SKIP.has(node.localName)) return labels(node, from, keep)
    labels(node, from, keep)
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
    const next = swap(element, name, value, from, keep)
    if (next !== null && next !== value) element.setAttribute(name, next)
  }
}

// what each node says and where it came from: two texts that read the same in one language part again in the next
const origins = new WeakMap()

function swap(node, name, value, from, keep) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text || keep.has(text)) return null
  const known = origins.get(node)?.[name]
  const item = known?.out === text ? known.item : sourceOf(text, from) || sourceOf(value, from)
  const next = item && again(item)
  if (next === null) return null
  origins.set(node, { ...origins.get(node), [name]: { item, out: next.trim() } })
  return text === value ? next : value.replace(text, next)
}

export function say(code, text, vars = {}) {
  const words = LANGUAGES.find((item) => item.code === code)?.words || {}
  const out = form(words[text] ?? text.split('|')[0], vars.count, code)
  return out.replace(/\{(\w+)\}/g, (all, name) => vars[name] ?? all)
}

export function arrowStep(key) {
  const step = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0
  return rtl ? -step : step
}

export const capital = (text) => text.charAt(0).toLocaleUpperCase(lang) + text.slice(1)
