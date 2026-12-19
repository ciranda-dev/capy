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

// static SVG from art.js only, never anything a peer or the user typed: this is innerHTML
export function svg(markup) {
  const template = document.createElement('template')
  template.innerHTML = markup.trim()
  return template.content.firstElementChild
}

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

const CHIP_TONES = { ok: 'ok', now: 'accent', warn: 'warn' }

export function pill(text, tone = '') {
  const chip = CHIP_TONES[tone]
  return h('span', { class: 'chip' + (chip ? ' chip--' + chip : '') }, text)
}

export function hintLine(props = {}) {
  return h('p', { ...props, class: 'input-hint' + (props.class ? ' ' + props.class : '') })
}

export function hintTone(line, kind = '') {
  line.classList.toggle('is-invalid', kind === 'error')
  line.classList.toggle('is-ok', kind === 'ok')
}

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
