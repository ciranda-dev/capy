const test = require('brittle')
const fs = require('fs')
const path = require('path')

// renderer/js/look.js: the classic script in both pages' <head> that puts the theme, the accent and
// the language on <html> from the device settings before the first paint, and again when they
// change. Run here with a stand-in page: an <html>, localStorage, matchMedia and the window's
// events

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'look.js'), 'utf8')

function page(settings, { light = false, languages = ['en-US'] } = {}) {
  const root = { dataset: {}, lang: '', dir: '' }
  const listeners = new Map()
  const media = { matches: light, listeners: [] }
  media.addEventListener = (type, fn) => media.listeners.push(fn)
  const store = new Map([['capy:settings', JSON.stringify(settings)]])
  const window = {
    matchMedia: () => media,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    }
  }
  const localStorage = { getItem: (key) => (store.has(key) ? store.get(key) : null) }
  new Function('window', 'document', 'localStorage', 'navigator', SOURCE)(
    window,
    { documentElement: root },
    localStorage,
    { languages }
  )
  return {
    root,
    // Another window, or this one, changed the settings
    change(next) {
      store.set('capy:settings', JSON.stringify(next))
    },
    fire(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event)
    },
    // The computer's theme changed
    computer(isLight) {
      media.matches = isLight
      for (const fn of media.listeners) fn()
    }
  }
}

test('look: the theme, the accent and the language on <html> at load', (t) => {
  const dark = page({})
  t.is(dark.root.dataset.theme, 'dark', 'dark by default')
  t.is(dark.root.dataset.accent, '0')
  t.is(dark.root.lang, 'en')

  const light = page({ theme: 'light', accent: 3, language: 'pt-BR' })
  t.is(light.root.dataset.theme, 'light')
  t.is(light.root.dataset.accent, '3')
  t.is(light.root.lang, 'pt-BR')

  t.is(page({ theme: 'system' }, { light: true }).root.dataset.theme, 'light', 'system, light')
  t.is(page({ theme: 'system' }, { light: false }).root.dataset.theme, 'dark', 'system, dark')
  t.is(page({ theme: 'sepia', accent: 9 }).root.dataset.theme, 'dark', 'an unknown theme is dark')
  t.is(page({ theme: 'sepia', accent: 9 }).root.dataset.accent, '0', 'an unknown accent is 0')
  t.is(page({ language: 'xx' }).root.lang, 'en', 'an unknown language is English')
})

test('look: a change of theme or accent applies at once', (t) => {
  const p = page({ theme: 'dark', accent: 0 })
  p.change({ theme: 'light', accent: 1 })
  p.fire('capy:look')
  t.is(p.root.dataset.theme, 'light', 'this window')
  t.is(p.root.dataset.accent, '1')

  p.change({ theme: 'system', accent: 2 })
  p.fire('storage', { key: 'capy:settings' })
  t.is(p.root.dataset.theme, 'dark', 'another window (the popover follows the main one)')
  t.is(p.root.dataset.accent, '2')

  p.computer(true)
  t.is(p.root.dataset.theme, 'light', "System follows the computer's theme")

  p.change({ theme: 'dark' })
  p.fire('storage', { key: 'something else' })
  t.is(p.root.dataset.theme, 'light', 'another key in storage changes nothing')
})

test('look: lang and dir are set as the page loads, and left to js/i18n.js after', (t) => {
  // A new language applies in place in the window (js/i18n.js sets <html lang dir>), and the
  // popover, whose words are read once, is loaded again by main: look.js never sets them again, so
  // a change of theme can't take the page back to the language it loaded with
  const p = page({ theme: 'dark', language: 'en' })
  p.change({ theme: 'dark', accent: 1, language: 'pt-BR' })
  p.fire('capy:look')
  t.is(p.root.dataset.accent, '1', 'the accent applies')
  t.is(p.root.lang, 'en', 'this window: still English')
  p.fire('storage', { key: 'capy:settings' })
  t.is(p.root.lang, 'en', 'the popover: still English')
  p.computer(true)
  t.is(p.root.lang, 'en')

  const back = page({ language: 'pt-BR' })
  back.change({ language: 'en' })
  back.fire('storage', { key: 'capy:settings' })
  t.is(back.root.lang, 'pt-BR', 'and back: Portuguese until the popover loads again')

  // The window switched in place (i18n.js wrote them): a new theme leaves them as they are
  const window_ = page({ language: 'en' })
  window_.root.lang = 'ar'
  window_.root.dir = 'rtl'
  window_.change({ theme: 'light', language: 'ar' })
  window_.fire('capy:look')
  t.is(window_.root.dataset.theme, 'light')
  t.is(window_.root.lang, 'ar', 'the language the window speaks now stays')
  t.is(window_.root.dir, 'rtl')
})

test('look: four languages, Arabic right to left, and Match my computer', (t) => {
  t.is(page({ language: 'es' }).root.lang, 'es')
  t.is(page({ language: 'es' }).root.dir, 'ltr')
  const arabic = page({ language: 'ar' })
  t.is(arabic.root.lang, 'ar')
  t.is(arabic.root.dir, 'rtl', 'Arabic reads right to left')
  t.is(page({}).root.dir, 'ltr', 'English left to right')

  const auto = (languages, picked = 'pt-BR') =>
    page({ languageAuto: true, language: picked }, { languages }).root
  t.is(auto(['ar-SA', 'en-US']).lang, 'ar', "the computer's first language Capy speaks")
  t.is(auto(['ar-SA']).dir, 'rtl')
  t.is(auto(['fr-FR', 'es-MX']).lang, 'es', 'skips one it does not have')
  t.is(auto(['pt-PT']).lang, 'pt-BR', 'any Portuguese is the Brazilian one')
  t.is(auto(['fr-FR']).lang, 'en', 'none of ours: English')
  t.is(auto([]).lang, 'en')
  t.is(
    page({ languageAuto: false, language: 'pt-BR' }, { languages: ['ar'] }).root.lang,
    'pt-BR',
    'the pick wins when the switch is off'
  )
})
