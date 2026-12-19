// Appearance: theme, accent and language, settings of this device (js/settings.js). The theme
// and the accent apply at once (js/look.js), and so does a new language, in place
// (js/language-switch.js), a call or a secure room going on through it.
import * as settings from '../../settings.js'
import { t, say, lang, wanted, arrowStep, LANGUAGES, liveWords, onLanguage } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { flag } from './flags.js'
import { el, append, hero, pill, panel } from './ui.js'

export const id = 'appearance'
export const label = () => t('Appearance')
export const blurb = () => t('Theme and language')
export const navIcon = 'palette'
export const tone = 4

const THEMES = liveWords(() => [
  ['dark', t('Dark'), t('Capy at night, by the water')],
  ['light', t('Light'), t('Capy by day, in the sun')],
  ['system', t('System'), t('Follows your computer')]
])
const ACCENTS = liveWords(() => [t('Lavender'), t('Mint'), t('Amber'), t('Sky'), t('Rose')])

export function render(root) {
  const top = hero({
    eyebrow: t('Appearance'),
    title: t('Appearance'),
    lede: t(
      'How Capy looks and speaks on this device. Your rooms and the people in them see no change.'
    )
  })

  const themes = el('div', 'theme-cards')
  themes.setAttribute('role', 'radiogroup')
  themes.setAttribute('aria-label', t('Theme'))
  const themeOptions = THEMES.map(([value, name, line]) => {
    const option = el('button', 'theme-card theme-card--' + value)
    option.type = 'button'
    option.dataset.theme = value
    option.setAttribute('role', 'radio')
    const window_ = el('span', 'theme-card__window')
    window_.setAttribute('aria-hidden', 'true')
    append(
      window_,
      el('span', 'theme-card__side'),
      append(
        el('span', 'theme-card__body'),
        el('i', 'theme-card__bubble'),
        el('i', 'theme-card__bubble theme-card__bubble--mine')
      )
    )
    const caption = append(
      el('span', 'theme-card__caption'),
      el('span', 'theme-card__name', name),
      pill(t('In use'), 'ok')
    )
    option.append(window_, caption, el('span', 'theme-card__line', line))
    option.addEventListener('click', () => settings.set('theme', value))
    themes.append(option)
    return option
  })
  const showTheme = () => {
    for (const option of themeOptions) {
      option.setAttribute('aria-checked', String(option.dataset.theme === settings.get('theme')))
    }
  }

  const accents = el('div', 'accent-row')
  accents.setAttribute('role', 'radiogroup')
  accents.setAttribute('aria-label', t('Accent colour'))
  const accentName = el('span', 'accent-name')
  const accentOptions = ACCENTS.map((name, index) => {
    const option = el('button', 'accent-dot accent-dot--' + index)
    option.type = 'button'
    option.setAttribute('role', 'radio')
    option.setAttribute('aria-label', name)
    option.title = name
    option.addEventListener('click', () => settings.set('accent', index))
    accents.append(option)
    return option
  })
  accents.append(accentName)
  const showAccent = () => {
    const chosen = settings.get('accent')
    accentOptions.forEach((option, index) => {
      option.setAttribute('aria-checked', String(index === chosen))
    })
    accentName.textContent = ACCENTS[chosen] || ACCENTS[0]
  }

  // Language: a card per language with its flag, the picked one ringed, "Match my computer" in
  // the corner and a preview of a composer in the language and direction picked. A pick is In use
  // at once: the page speaks it in place
  const auto = el('button', 'lang-auto')
  auto.type = 'button'
  auto.setAttribute('role', 'switch')
  // the standard's switch in the pill, drawn: the pill is the button, the switch its picture
  const autoSwitch = el('span', 'switch')
  autoSwitch.setAttribute('aria-hidden', 'true')
  auto.append(el('span', 'lang-auto__label', t('Match my computer')), autoSwitch)
  auto.addEventListener('click', () => {
    if (settings.get('languageAuto')) {
      // Off: stay with the language the computer gave
      settings.set('language', wanted())
      settings.set('languageAuto', false)
    } else {
      settings.set('languageAuto', true)
    }
  })

  const options = LANGUAGES.map((language) => {
    const option = el('button', 'lang-option')
    option.type = 'button'
    option.dataset.code = language.code
    option.setAttribute('role', 'radio')
    const ring = el('span', 'lang-flag')
    ring.append(flag(language.code))
    const line = el('span', 'lang-option__line')
    line.append(el('span', 'lang-option__sub', t(language.english + ' · ' + language.region)))
    if (language.code === 'en') line.append(el('span', 'lang-tag', t('Default')))
    if (language.rtl) line.append(el('span', 'lang-tag lang-tag--accent', t('RTL')))
    // The language in itself, then its name in English letters (not through t(): it stays
    // English in every language, so a card is findable whatever the app speaks)
    const name = el('span', 'lang-option__name', language.card || language.name)
    name.setAttribute('lang', language.code)
    name.setAttribute('dir', language.rtl ? 'rtl' : 'ltr')
    const title = append(el('span', 'lang-option__title'), name)
    if (language.latin && language.latin !== (language.card || language.name)) {
      const latin = el('span', 'lang-option__latin', language.latin)
      latin.setAttribute('lang', 'en')
      latin.setAttribute('dir', 'ltr')
      title.append(latin)
    }
    const state = el('span', 'lang-option__state')
    state.append(pill(t('In use'), 'ok'), pill(t('Pending'), 'accent'), el('i', 'lang-radio'))
    option.append(ring, append(el('span', 'lang-option__text'), title, line), state)
    option.addEventListener('click', () => {
      settings.set('language', language.code)
      settings.set('languageAuto', false)
    })
    return option
  })
  const grid = el('div', 'lang-grid')
  grid.setAttribute('role', 'radiogroup')
  grid.setAttribute('aria-label', t('Language'))
  grid.append(...options)
  // A radio group by keyboard: the arrows move to the next card and pick it (the left arrow goes
  // forward right to left); only the picked card is a tab stop
  grid.addEventListener('keydown', (event) => {
    const step = arrowStep(event.key) || { ArrowDown: 1, ArrowUp: -1 }[event.key]
    const at = options.indexOf(document.activeElement)
    if (!step || at < 0) return
    event.preventDefault()
    const next = options[(at + step + options.length) % options.length]
    next.focus()
    next.click()
  })

  // The preview: a composer as the picked language writes it
  const previewLabel = el('span', 'lang-preview__label mono', t('Preview'))
  const previewDirection = el('span', 'lang-preview__dir')
  // A picture of the composer on the standard's controls: the field and its Send
  const previewInput = el('span', 'lang-preview__input')
  const previewSend = el('span', 'btn btn--primary btn--lg btn--pill lang-preview__send')
  const clip = el('span', 'lang-preview__clip')
  clip.setAttribute('aria-hidden', 'true')
  const clipIcon = icon('paperclip')
  clipIcon.classList.add('input__icon')
  clip.append(clipIcon)
  const composer = append(
    el('div', 'lang-preview__composer'),
    append(el('span', 'input input--lg lang-preview__field'), clip, previewInput),
    previewSend
  )
  const preview = append(
    el('div', 'lang-preview'),
    append(el('div', 'lang-preview__head'), previewLabel, previewDirection),
    composer
  )

  const languagePanel = append(
    el('section', 'lang-card'),
    append(
      el('div', 'lang-card__head'),
      append(
        el('div', 'lang-card__copy'),
        el('h2', 'lang-card__title', t('Language')),
        el(
          'p',
          'lang-card__desc',
          t('Menus, buttons and system messages. What people write stays as they wrote it.')
        )
      ),
      auto
    ),
    grid,
    preview
  )

  const showLanguage = () => {
    const picked = wanted()
    const automatic = Boolean(settings.get('languageAuto'))
    auto.setAttribute('aria-checked', String(automatic))
    autoSwitch.setAttribute('aria-checked', String(automatic)) // its picture, as the pill is
    const pickedLanguage = LANGUAGES.find((item) => item.code === picked) || LANGUAGES[0]
    for (const option of options) {
      const code = option.dataset.code
      option.setAttribute('aria-checked', String(code === picked))
      option.tabIndex = code === picked ? 0 : -1
      option.classList.toggle('is-picked', code === picked)
      // (a pick is In use as soon as the page speaks it: no Pending in between)
      option.classList.toggle('is-current', code === lang)
    }
    // The preview speaks the picked language, in its direction
    composer.setAttribute('dir', pickedLanguage.rtl ? 'rtl' : 'ltr')
    composer.setAttribute('lang', picked)
    previewInput.textContent = say(picked, 'Message this room')
    previewSend.textContent = say(picked, 'Send')
    previewDirection.textContent = t(pickedLanguage.rtl ? 'Right to left' : 'Left to right')
  }

  showTheme()
  showAccent()
  showLanguage()
  settings.onChange('theme', showTheme)
  settings.onChange('accent', showAccent)
  settings.onChange('language', showLanguage)
  settings.onChange('languageAuto', showLanguage)
  onLanguage(showLanguage) // the pick, In use once the page speaks it

  root.classList.add('set-panel--wide')
  root.append(
    top.head,
    panel({ title: t('Theme') }, themes),
    panel({ title: t('Accent'), description: t('Buttons, links and your own bubbles.') }, accents),
    languagePanel
  )
}
