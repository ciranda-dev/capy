// Building blocks for the onboarding, after Lario's first-run wizard: one centred card per
// step with a stepper ("Quest 2 of 4" and segmented dots), a title, a subtitle, a body of
// bullets and status rows, and the actions on the right. Children that are strings become
// text nodes, so words and names can never turn into HTML.
//   h('button', { class: 'btn btn--lg', type: 'button', onclick: go }, 'Back')
import { t, say, lang, LANGUAGES } from '../../i18n.js'

export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag)
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue
    if (key === 'class') element.className = value
    else if (key === 'text') element.textContent = value
    else if (key.startsWith('on')) element.addEventListener(key.slice(2), value)
    else if (value === true) element.setAttribute(key, '')
    else element.setAttribute(key, value)
  }
  for (const child of children.flat()) {
    if (child !== null && child !== undefined && child !== false) element.append(child)
  }
  return element
}

// Across the languages, for the first screen, where a pick draws it again in another one: a text that takes the room of its longest translation, so no box moves when the language changes. Every language's version sits in the same grid cell (.ob-fit in onboarding-first.css): the page's own is the text, the others are drawn by the CSS from their label, so they take their room without being read, copied or found. `key` is the English, as for t(); `line` keeps it on one line (a button, a pill); `shown` is the page's own version when it is more than a text (the agreement's links), with `parts` making the others the same way: [text, kind] pairs, a kind of 'link' set as the links are (one box each)
export function fit(key, vars = null, { line = false, shown = null, parts = null } = {}) {
  const element = h('span', { class: 'ob-fit' + (line ? ' ob-fit--line' : '') })
  for (const language of LANGUAGES) {
    if (language.code === lang) {
      element.append(h('span', { class: 'ob-fit__v' }, shown ?? t(key, vars ?? undefined)))
      continue
    }
    const other = {
      class: 'ob-fit__v is-off',
      lang: language.code,
      dir: language.rtl ? 'rtl' : 'ltr',
      'aria-hidden': 'true'
    }
    if (!parts) {
      element.append(h('span', { ...other, 'data-label': say(language.code, key, vars ?? {}) }))
      continue
    }
    const pieces = parts(language.code).map(([text, kind]) =>
      h('span', {
        class: 'ob-fit__part' + (kind ? ' ob-fit__part--' + kind : ''),
        'data-label': text
      })
    )
    element.append(h('span', other, pieces))
  }
  return element
}

// Static SVG markup from art.js only, never anything a peer or the user typed
export function svg(markup) {
  const template = document.createElement('template')
  template.innerHTML = markup.trim()
  return template.content.firstElementChild
}

// "QUEST 2 OF 4 · YOUR WORDS" and one dot per quest: 'past', 'now' or '' (to come)
export function stepper(label, { dots = null, tone = '' } = {}) {
  return h(
    'div',
    { class: 'ob-stepper' },
    h('span', { class: 'ob-stepper__count' + (tone ? ' ob-stepper__count--' + tone : '') }, label),
    dots
      ? h(
          'div',
          { class: 'ob-stepper__dots', 'aria-hidden': 'true' },
          dots.map((dot) => h('span', { class: 'ob-stepper__dot' + (dot ? ' is-' + dot : '') }))
        )
      : null
  )
}

// The step's card. size: '' (560px) or 'wide' (the 24 words). twoLines: the title and the subtitle keep the room of two lines each, for a card whose states swap them
export function card({
  head,
  title,
  subtitle = null,
  body = [],
  actions,
  size = '',
  twoLines = false
}) {
  const two = twoLines ? ' ob-card__title--2' : ''
  return h(
    'section',
    { class: 'ob-card' + (size ? ' ob-card--' + size : '') },
    head,
    h('h1', { class: 'ob-card__title' + two, tabindex: '-1' }, title),
    subtitle || twoLines
      ? h('p', { class: 'ob-card__subtitle' + (twoLines ? ' ob-card__subtitle--2' : '') }, subtitle)
      : null,
    h('div', { class: 'ob-card__body' }, body),
    actions
  )
}

// The card's wizard row: the asides (Skip, a third action) at the far start; then Back, the other actions and the main one at the end, so the eye reads [Skip] … [Back][Next]. In Arabic the row mirrors by itself
export function actions({ aside = [], back = null, extras = [], primary = null }) {
  const start = [].concat(aside).filter(Boolean)
  return h(
    'div',
    { class: 'actions actions--wizard' },
    start.length ? h('span', { class: 'actions__start' }, start) : null,
    back,
    extras,
    primary
  )
}

// The card's buttons are the standard's large ones (48px): the one primary, the secondary (Back
// and every other action that does something) and the quiet one (Skip, the ways out)
export function primaryButton(label, onclick, { disabled = false } = {}) {
  return h(
    'button',
    { class: 'btn btn--lg btn--primary', type: 'button', onclick, disabled },
    label
  )
}

export function secondaryButton(label, onclick) {
  return h('button', { class: 'btn btn--lg', type: 'button', onclick }, label)
}

export function quietButton(label, onclick) {
  return h('button', { class: 'btn btn--lg btn--quiet', type: 'button', onclick }, label)
}

export function bullets(items) {
  return h(
    'ul',
    { class: 'ob-bullets' },
    items.map((item) => h('li', {}, item))
  )
}

// The chip's tone for each of the pill's (a status pill is the standard's .chip)
const CHIP_TONES = { ok: 'ok', now: 'accent', warn: 'warn' }

// A small status: 'ok', 'now', 'warn' or '' (quiet)
export function pill(text, tone = '') {
  const chip = CHIP_TONES[tone]
  return h('span', { class: 'chip' + (chip ? ' chip--' + chip : '') }, text)
}

// The line under a field or a choice (the standard's .input-hint, its height reserved): what it
// says, as 'error', 'ok' or '' (plain)
export function hintLine(props = {}) {
  return h('p', { ...props, class: 'input-hint' + (props.class ? ' ' + props.class : '') })
}

export function hintTone(line, kind = '') {
  line.classList.toggle('is-invalid', kind === 'error')
  line.classList.toggle('is-ok', kind === 'ok')
}

// A status row: an icon (optional), a title with a detail line, a pill on the right
export function row({
  icon = null,
  tone = 'accent',
  title,
  detail = null,
  aside = null,
  cls = ''
}) {
  return h(
    'div',
    { class: 'ob-row' + (cls ? ' ' + cls : '') },
    icon ? h('span', { class: 'ob-row__icon ob-row__icon--' + tone }, svg(icon)) : null,
    h(
      'div',
      { class: 'ob-row__copy' },
      h('strong', {}, title),
      detail ? h('span', {}, detail) : null
    ),
    aside
  )
}

export const pad = (n) => String(n).padStart(2, '0')
