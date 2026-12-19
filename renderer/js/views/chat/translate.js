// Translate a message: the More menu's Translate (and the right-click menu's) puts the message's words in another
// language under them, made on this computer by Mozilla's Bergamot models through the AI worker (ai.js
// translateMessage), marked as such, with the original always above it. Into the app's language, or the last one picked
// from Translate to… on this device. Kept in this window's memory only, for its life (a Map by message id, the oldest
// dropped past KEPT_MAX): never sent, never stored, never indexed, and nobody in the room learns of it. One at a time,
// the others waiting their turn. A model that isn't here is said with the way to Settings → Notes & AI, and nothing
// downloads from here. A secure room has none of it (no AI there).
import * as ai from '../../ai.js'
import * as events from '../../events.js'
import * as settings from '../../settings.js'
import * as nmt from '../../nmt-models.js'
import { t, lang } from '../../i18n.js'
import { h } from './dom.js'
import { aiNoticeText } from '../../ui/ai-notice.js'
import { messageText } from './mentions.js'
import { showMenu } from './popups.js'
import { attempt, report, safely } from '../../safe.js'
import {
  KEPT_MAX,
  admit,
  languageName,
  mentionsIn,
  stateOfError,
  stateOfResult,
  targetOf,
  translatable
} from '../../translate-model.js'

const kept = new Map() // message id -> { id, roomId, source, to, from, state, … }
let waiting = [] // what waits its turn, oldest first
let running = null // the one the worker translates now
const listeners = new Set()

// fn(): something shown under a message changed (the room's list and the thread draw again)
export function onTranslations(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function changed() {
  for (const fn of [...listeners]) attempt(() => fn())
}

const name = (code) => languageName(code, ai.CAPTION_LANGUAGES)

// The language messages go into now
export function target() {
  return targetOf(settings.get('translateTo'), lang)
}

// A model downloaded in Settings: what waited on it translates; one starting or stopping says so
nmt.onLoaded((model) => {
  for (const entry of kept.values()) {
    if ((entry.state === 'no-model' || entry.state === 'downloading') && entry.model === model) {
      queue(entry)
    }
  }
})
nmt.onChange(() => {
  const coming = nmt.downloading()?.model || null
  let moved = false
  for (const entry of kept.values()) {
    if (entry.state === 'no-model' && entry.model === coming) {
      entry.state = 'downloading'
      moved = true
    } else if (entry.state === 'downloading' && entry.model !== coming) {
      entry.state = 'no-model' // cancelled, or it stopped: the line says so again
      moved = true
    }
  }
  if (moved) changed()
})

// What this window keeps for `message`, while its text is what was translated (an edit drops it)
function entryOf(room, message) {
  const entry = kept.get(message.id)
  if (!entry || entry.roomId !== room.id) return null
  if (entry.source !== message.text) {
    drop(message.id)
    return null
  }
  return entry
}

function drop(id) {
  const entry = kept.get(id)
  if (!entry) return
  kept.delete(id)
  waiting = waiting.filter((other) => other !== entry)
  if (running === entry) attempt(() => entry.cancel?.())
}

// Asks for `message` in `to` (from: the language it is in, when the person said)
function translate(room, message, { to = target(), from = '' } = {}) {
  if (!translatable(room, message)) return
  drop(message.id)
  // its people's '@name's go through as typed (the worker keeps their ranges from the model)
  const mentions = Array.isArray(message.mentions) ? message.mentions : []
  const entry = { id: message.id, roomId: room.id, source: message.text, to, from, mentions }
  kept.set(message.id, entry)
  while (kept.size > KEPT_MAX) drop(kept.keys().next().value)
  queue(entry)
}

function queue(entry) {
  entry.state = 'working'
  const { list, dropped } = admit(waiting, entry)
  waiting = list
  for (const gone of dropped) kept.delete(gone.id)
  next()
  changed()
}

function next() {
  if (running || waiting.length === 0) return
  const entry = waiting.shift()
  if (kept.get(entry.id) !== entry) return next()
  running = entry
  // a call's captions translate with the same models: this waits behind them, and says so
  entry.state = attempt(() => ai.busy().nmt, false) ? 'busy' : 'working'
  let job = null
  try {
    job = ai.translateMessage(entry.source, {
      to: entry.to,
      from: entry.from,
      secure: false,
      mentions: entry.mentions
    })
  } catch (err) {
    report(err)
    running = null
    Object.assign(entry, { state: 'error', reason: '', retry: true })
    changed()
    return next()
  }
  entry.cancel = job.cancel
  job.promise
    .then(
      (result) => {
        if (kept.get(entry.id) !== entry) return
        Object.assign(entry, stateOfResult(result, entry.to), { collapsed: false })
      },
      (err) => {
        if (kept.get(entry.id) !== entry) return
        const state = stateOfError(err)
        if (!state) {
          kept.delete(entry.id)
          return
        }
        Object.assign(entry, state)
        if (state.state === 'no-model' && nmt.downloading()?.model === state.model) {
          entry.state = 'downloading'
        }
      }
    )
    .catch(report)
    .finally(() => {
      if (running === entry) running = null
      changed()
      next()
    })
}

// The More menu's rows for it (and the right-click menu's): Translate, or once there is one,
// Hide translation and Translate to…; `anchor()` is where the language list opens
export function translationRows(room, message, anchor) {
  if (!translatable(room, message)) return []
  if (!entryOf(room, message)) {
    return [{ label: t('Translate'), run: () => translate(room, message) }]
  }
  return [
    { label: t('Hide translation'), run: () => hideTranslation(message.id) },
    {
      label: t('Translate to…'),
      haspopup: true,
      run: () => {
        openLanguages(anchor(), room, message, 'to')
        return false // the list takes the menu's place
      }
    }
  ]
}

export function translateNow(room, message) {
  translate(room, message)
}

export function hideTranslation(id) {
  drop(id)
  changed()
}

// The languages (the captions' list), the one in use ticked. 'to' sets the messages' language on
// this device and translates this one into it; 'from' says which language this one is in, for it
// alone (when it couldn't be told)
function openLanguages(anchor, room, message, mode) {
  const entry = entryOf(room, message)
  const current = mode === 'to' ? entry?.to || target() : entry?.from || ''
  showMenu(
    anchor,
    [
      { heading: mode === 'to' ? t('Translate to') : t('This message is in') },
      ...ai.CAPTION_LANGUAGES.map((language) => ({
        label: language.label,
        radio: true,
        checked: language.id === current,
        run: () => {
          if (mode === 'to') {
            settings.set('translateTo', language.id)
            translate(room, message, { to: language.id })
          } else translate(room, message, { to: entry?.to || target(), from: language.id })
        }
      }))
    ],
    { className: 'menu--scroll', align: 'end' }
  )
}

// The block under the message's text, or null when it has none
export function translationBlock(room, message) {
  if (!translatable(room, message)) return null
  const entry = entryOf(room, message)
  if (!entry) return null
  const block = h('div', {
    class: 'bubble__translation',
    role: 'group',
    'aria-label': t('Translation')
  })
  if (entry.state === 'done' && !entry.collapsed) {
    // as the message draws: its code as code, its links as links, its people lit
    const words = messageText(
      {
        id: message.id + ':translated',
        from: message.from,
        text: entry.text,
        mentions: mentionsIn(message, entry.text)
      },
      'bubble__translated-text',
      { links: !room.secure, copy: !room.secure }
    )
    block.append(h('div', { class: 'bubble__translated', dir: 'auto' }, words))
  }
  block.append(footOf(room, message, entry))
  return block
}

function footOf(room, message, entry) {
  const foot = h('p', { class: 'bubble__translation-foot', role: 'status' })
  const busy = () => h('span', { class: 'bubble__translation-spin', 'aria-hidden': 'true' })
  const action = (label, run, className = 'btn btn--sm btn--quiet') => {
    const button = h(
      'button',
      { type: 'button', class: className + ' bubble__translation-btn' },
      label
    )
    button.addEventListener(
      'click',
      safely((event) => {
        event.stopPropagation()
        run(button)
      })
    )
    return button
  }
  switch (entry.state) {
    case 'done': {
      const toggle = action(entry.collapsed ? t('Show translation') : t('Show original'), () => {
        entry.collapsed = !entry.collapsed
        changed()
      })
      toggle.classList.add('bubble__translation-toggle')
      toggle.setAttribute('aria-pressed', String(!!entry.collapsed))
      foot.append(
        h('span', { class: 'bubble__translation-mark', 'aria-hidden': 'true' }, '✦'),
        h(
          'span',
          {},
          t('Translated on this computer · from {language}', { language: name(entry.from) })
        ),
        toggle
      )
      if (!entry.collapsed) {
        foot.append(h('span', { class: 'bubble__translation-notice' }, aiNoticeText()))
      }
      break
    }
    case 'same':
      foot.append(t('Already in {language}', { language: name(entry.language) }))
      break
    case 'language':
      foot.append(
        h('span', {}, t("Couldn't tell what language this is.")),
        action(t('Pick it…'), (button) => openLanguages(button, room, message, 'from'))
      )
      break
    case 'no-model':
      foot.append(
        h(
          'span',
          {},
          entry.side === 'to'
            ? t('To translate to {language}, download its model in Settings → Notes & AI.', {
                language: name(entry.language)
              })
            : t('To translate from {language}, download its model in Settings → Notes & AI.', {
                language: name(entry.language)
              })
        ),
        action(
          t('Open Settings'),
          () =>
            events.emit('open-settings', { tab: 'notes', intent: 'translation:' + entry.model }),
          'btn btn--sm'
        )
      )
      break
    case 'downloading':
      foot.append(
        busy(),
        t('Downloading the {language} model in Settings…', { language: name(entry.language) })
      )
      break
    case 'busy':
      foot.append(t("Capy is busy with a call right now; it translates when it's free."))
      break
    case 'empty':
      foot.append(t('Nothing to translate: this message is code, links or names.'))
      break
    case 'error':
      foot.classList.add('is-error')
      foot.append(
        h(
          'span',
          {},
          entry.reason
            ? t("Couldn't translate: {reason}", { reason: t(entry.reason) })
            : t("Couldn't translate this message.")
        )
      )
      if (entry.retry) foot.append(action(t('Try again'), () => translate(room, message, entry)))
      break
    default:
      foot.append(busy(), t('Translating on this computer…'))
  }
  return foot
}

// A log out: nothing translated stays
export function forgetTranslations() {
  for (const id of [...kept.keys()]) drop(id)
  waiting = []
  changed()
}
