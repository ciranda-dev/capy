// Settings → About → Open-source licenses (16aa). Capy is under the AGPL-3.0-only, and what it
// includes comes under licenses of its own: this lists them as this app was packaged with them
// (scripts/notices.js wrote licenses.json into it; electron/notices.js reads it), grouped as
// THIRD-PARTY-NOTICES.txt is, searchable, each component with its copyright, where it is in
// Capy, where its source is when the license asks for that, and its license texts. The texts
// are the app's own: nothing is fetched. A component's page and the LGPL libraries' source are
// links that open in the browser only on a click; the notices as a text file and Chromium's
// licenses open in the system's own viewer.
import { t } from '../../i18n.js'
import { icon } from '../../ui/icons.js'
import { el, append, button } from './ui.js'
import { attempt, listOf, report, safely, settle, textOf } from '../../safe.js'

const bridge = window.bridge

// The notices' sections, by their ids in licenses.json
const SECTION_TITLES = {
  capy: () => t('Capy'),
  lgpl: () => t('LGPL libraries and their source'),
  electron: () => t('Electron and Chromium'),
  native: () => t('Native libraries'),
  linux: () => t('Linux packages'),
  npm: () => t('npm packages'),
  code: () => t('Templates and ported code'),
  fonts: () => t('Fonts'),
  data: () => t('Data'),
  included: () => t('Included with Capy: code, models and pictures'),
  models: () => t('AI models (downloaded when you ask, not part of Capy)')
}

let open = null // the dialog on screen, so a second ask focuses it instead of opening another

// focus: a component's id in licenses.json ('model:LLAMA_3_2_1B_INST_Q4_0'), or a model's
// registry name, opened and scrolled to
export function openLicenses({ focus = '' } = {}) {
  try {
    if (open) {
      open.focus(focus)
      return
    }
    open = build(focus)
  } catch (err) {
    report(err)
    attempt(() => open?.dialog.remove(), null)
    open = null
  }
}

function build(focus) {
  const returnFocus = attempt(() => document.activeElement, null)
  const dialog = el('dialog', 'set-modal lic-modal')
  dialog.setAttribute('aria-labelledby', 'lic-modal-title')
  const heading = el('h2', 'set-modal__title', t('Open-source licenses'))
  heading.id = 'lic-modal-title'
  const close = button('', 'btn btn--icon btn--quiet set-modal__close')
  close.setAttribute('aria-label', t('Close'))
  close.title = t('Close')
  close.append(icon('x'))
  close.addEventListener('click', () => dialog.close())

  const lede = el(
    'p',
    'set-modal__sub',
    t(
      'Capy is open-source software, © 2026 Ciranda, under the AGPL-3.0-only. It includes the open-source components below, each under its own license, and nothing in Capy’s license limits what those licenses let you do.'
    )
  )
  const lgpl = el('div', 'lic-lgpl')
  const actions = el('div', 'lic-actions')
  const search = el('input', 'input__control')
  search.type = 'search'
  search.placeholder = t('Search the components')
  search.setAttribute('aria-label', t('Search the components'))
  const glass = icon('search')
  glass.classList.add('input__icon')
  const field = append(el('label', 'input input--search lic-search'), glass, search)
  const status = el('p', 'set-hint lic-status', t('Reading the list…'))
  status.setAttribute('aria-live', 'polite')
  const list = el('div', 'lic-list')
  const english = el(
    'p',
    'set-hint lic-english',
    t('The licenses and their notes are in English, as their authors wrote them.')
  )
  dialog.append(heading, lede, lgpl, actions, field, status, list, english, close)
  document.body.append(dialog)

  const handle = {
    dialog,
    focus: (id) => {
      attempt(() => reveal(list, id), null)
    }
  }
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close()
  })
  dialog.addEventListener('close', () => {
    open = null
    attempt(() => dialog.remove(), null)
    if (returnFocus && returnFocus.isConnected) attempt(() => returnFocus.focus(), null)
  })
  dialog.showModal()
  attempt(() => close.focus(), null)

  settle(
    attempt(() => bridge.licenses?.(), null),
    null
  ).then(
    safely((notices) => {
      if (!dialog.isConnected) return
      if (!notices || !Array.isArray(notices.sections)) {
        status.textContent = t('This copy of Capy has no list of its licenses.')
        field.hidden = true
        return
      }
      fill(notices)
      if (focus) reveal(list, focus)
    })
  )

  function fill(notices) {
    const app = notices.app && typeof notices.app === 'object' ? notices.app : {}
    const texts = notices.texts && typeof notices.texts === 'object' ? notices.texts : {}
    // The LGPL sentence FFmpeg asks for, and where the source of this version is
    const tarball = textOf(app.tarball, 200)
    append(
      lgpl,
      el(
        'p',
        'set-modal__sub lic-lgpl__line',
        t(
          'Capy uses libraries from the FFmpeg project under the LGPLv2.1. The source code of every LGPL library in this version, with how each was built, is {file}, attached to this version’s release.',
          { file: tarball || 'capy-lgpl-sources.tar.gz' }
        )
      )
    )
    const sourceAt = textOf(app.sourceAt, 500)
    if (/^https:\/\//.test(sourceAt) && bridge.openLink) {
      const release = button(t('Open the release page'), 'btn btn--quiet lic-btn')
      release.append(icon('globe'))
      release.title = sourceAt
      release.addEventListener(
        'click',
        safely(() => bridge.openLink(sourceAt))
      )
      actions.append(release)
    }
    const text = button(t('Open as a text file'), 'btn btn--quiet lic-btn')
    text.append(icon('document'))
    const chromium = button(t('Chromium’s licenses'), 'btn btn--quiet lic-btn')
    chromium.append(icon('document'))
    for (const [element, which] of [
      [text, 'notices'],
      [chromium, 'chromium']
    ]) {
      element.addEventListener(
        'click',
        safely(async () => {
          const result = await settle(
            attempt(() => bridge.openNotice?.(which), null),
            null
          )
          if (result?.ok) return
          status.hidden = false
          status.textContent = result?.path
            ? t('Your computer couldn’t open it. The file is at {path}', {
                path: textOf(result.path, 500)
              })
            : t('This copy of Capy doesn’t have that file.')
        })
      )
      actions.append(element)
    }

    const sections = listOf(notices.sections).filter(
      (section) => section && listOf(section.items).length
    )
    const groups = []
    for (const section of sections) {
      const group = el('section', 'lic-group')
      group.dataset.section = textOf(section.id, 40)
      const title = SECTION_TITLES[section.id]?.() || textOf(section.title, 200)
      const count = listOf(section.items).length
      group.append(
        append(
          el('h3', 'lic-group__title'),
          el('span', '', title),
          el('span', 'lic-group__count mono', String(count))
        )
      )
      const items = listOf(section.items).map((item) => itemView(item, texts))
      group.append(...items.map((entry) => entry.element))
      groups.push({ group, items })
      list.append(group)
    }
    const total = groups.reduce((sum, entry) => sum + entry.items.length, 0)
    status.textContent = countOf(total)

    search.addEventListener(
      'input',
      safely(() => {
        const query = search.value.trim().toLowerCase()
        let shown = 0
        for (const { group, items } of groups) {
          let any = false
          for (const entry of items) {
            const match = !query || entry.words.includes(query)
            entry.element.hidden = !match
            if (match) any = true
            if (match) shown++
          }
          group.hidden = !any
        }
        status.textContent = query
          ? shown
            ? countOf(shown)
            : t('Nothing here matches “{query}”', { query: search.value.trim() })
          : countOf(total)
      })
    )
  }

  return handle
}

function countOf(count) {
  return count === 1 ? t('1 component') : t('{count} components', { count })
}

// One component: its name, version and license, and under it the rest
function itemView(item, texts) {
  const name = textOf(item?.name, 200)
  const version = textOf(item?.version, 80)
  const license = textOf(item?.license, 200)
  const element = el('details', 'lic-item')
  element.dataset.id = textOf(item?.id, 300)
  element.dataset.models = listOf(item?.models)
    .map((id) => textOf(id, 80))
    .join(' ')
  const summary = append(
    el('summary', 'lic-item__head'),
    el('span', 'lic-item__name', name),
    version ? el('span', 'lic-item__version mono', version) : null,
    el('span', 'lic-item__license', license)
  )
  element.append(summary)
  const body = el('div', 'lic-item__body')
  const line = (label, value) => {
    if (!value) return
    body.append(
      append(el('p', 'lic-item__line'), el('span', 'lic-item__label', label), el('span', '', value))
    )
  }
  if (item?.builtWith) body.append(el('p', 'lic-item__built', textOf(item.builtWith, 80)))
  line(t('By'), textOf(item?.by, 200))
  for (const copyright of listOf(item?.copyright)) line('', textOf(copyright, 300))
  for (const place of listOf(item?.in)) line(t('Inside'), textOf(place, 300))
  line(t('Source'), textOf(item?.source, 500))
  line(t('Notice'), textOf(item?.notice, 500))
  if (item?.note) body.append(el('p', 'lic-item__note', textOf(item.note, 2000)))
  const url = textOf(item?.url, 500)
  if (/^https:\/\//.test(url) && bridge.openLink) {
    const home = button(url.replace(/^https:\/\//, ''), 'lic-item__url')
    home.title = t('Opens in your browser')
    home.addEventListener(
      'click',
      safely(() => bridge.openLink(url))
    )
    body.append(home)
  }
  // Each text under its own fold, drawn the first time it opens (some are tens of KB)
  for (const id of listOf(item?.texts)) {
    const entry = texts[id]
    if (!entry || typeof entry !== 'object') continue
    const fold = el('details', 'lic-text')
    fold.append(el('summary', 'lic-text__name', textOf(entry.name, 200)))
    fold.addEventListener('toggle', () => {
      if (!fold.open || fold.querySelector('pre')) return
      fold.append(el('pre', 'lic-text__body', textOf(entry.text, 200000)))
    })
    body.append(fold)
  }
  element.append(body)
  const words = [name, version, license, ...listOf(item?.in), item?.by]
    .map((word) => textOf(word, 300).toLowerCase())
    .join(' ')
  return { element, words }
}

// Opens a component, by its id or one of its models' names, and brings it into view; a section's
// id ('models') brings that section
function reveal(list, focus) {
  const id = textOf(focus, 300)
  if (!id) return
  const section = [...list.querySelectorAll('.lic-group')].find(
    (group) => group.dataset.section === id
  )
  if (section) {
    section.hidden = false
    section.scrollIntoView({ block: 'start' })
    return
  }
  const target = [...list.querySelectorAll('.lic-item')].find(
    (item) => item.dataset.id === id || item.dataset.models.split(' ').includes(id)
  )
  if (!target) return
  target.hidden = false
  if (target.parentElement) target.parentElement.hidden = false
  target.open = true
  target.scrollIntoView({ block: 'start' })
  target.querySelector('summary')?.focus()
}
