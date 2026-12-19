// A kind's models on Notes & AI: what each needs, whether it fits this computer, and its download
import * as settings from '../../settings.js'
import * as ai from '../../ai.js'
import * as errors from '../../errors.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { fitLabel } from '../../ui/fit.js'
import { el, append, button } from './ui.js'
import { openLicenses } from './licenses.js'
import { askTerms } from '../../model-terms.js'
import { attempt, listOf, numberOf, safely, settle, textOf, within } from '../../safe.js'

export const STATUS_WAIT = 20000

// QVAC's registry has 40 s for a description, its fitter 30 s for each set it measures
const CHECK_WAIT = 5 * 60 * 1000

export function modelPicker(kind, name, retry = () => {}) {
  let downloading = null // the model on its way (its id)
  let percent = 0 // how far it is
  let mine = false // that download started here
  let looking = false // the worker has seen no byte for 20 s: still looking for a source
  let bytes = null // { downloaded, total } in bytes, when the SDK says them
  let speed = 0 // bytes per second, from the last sample
  let sampled = null // { at, bytes } the speed is measured from
  let stale = null // the timer that drops a speed nothing has come for (3 s, rate.js's window)
  let error = ''
  let failed = null // the model whose download didn't come
  let last = null // the newest status for this kind
  let memory = null // this computer's, from the worker
  let lostContact = false // the worker's status didn't come: a Try again stands in its place

  const choices = el('div', 'ai-models')
  choices.setAttribute('role', 'radiogroup')
  choices.setAttribute('aria-label', name)
  const cards = new Map() // model id -> { card, flags, model, download }
  for (const model of ai.MODELS[kind]) {
    const card = el('div', 'ai-model')
    card.dataset.model = model.id
    card.setAttribute('role', 'radio')
    card.tabIndex = 0
    const head = el('span', 'ai-model__head')
    append(
      head,
      el('span', 'ai-model__dot'),
      el('span', 'ai-model__name', model.label),
      el('span', 'ai-model__size mono', size(ai.sizeOf(model)))
    )
    card.append(head, el('span', 'ai-model__note', model.note))
    if (model.languages) card.dataset.limited = ''
    if (model.tongues) {
      const tongues = el('span', 'ai-model__tongues', model.tongues)
      tongues.title = model.tonguesFull || model.tongues
      card.append(tongues)
    }
    // the card says what it does; the model's own name ("Qwen3 8B") is under the pointer
    if (model.name) card.title = model.name
    if (model.memory && !model.tongues) {
      card.append(
        el(
          'span',
          'ai-model__about',
          t('Needs about {size} of memory', { size: size(model.memory) })
        )
      )
    }
    // Enter on the license is its own, not the card's
    if (model.license) {
      const license = button('', 'ai-model__license')
      license.append(icon('document'), el('span', '', model.license))
      license.title = t('Read its license')
      license.addEventListener(
        'click',
        safely((event) => {
          event.stopPropagation()
          openLicenses({ focus: model.id })
        })
      )
      license.addEventListener('keydown', (event) => event.stopPropagation())
      card.append(license)
    }
    if (model.builtWith) card.append(el('span', 'ai-model__built', model.builtWith))
    const flags = el('span', 'ai-model__flags')
    // a model that isn't here is checked only on a click: QVAC's registry gives its description, never the model
    const checkLabel = fitLabel([t('Check if it fits'), t('Checking…'), t('Try again')])
    const check = button('', 'ai-model__check')
    check.append(icon('search'), checkLabel.element)
    check.title = t(
      'Fetches this model’s description (not the model) from QVAC’s registry, over the network a download uses, and measures it against the memory free right now.'
    )
    check.hidden = true
    check.addEventListener(
      'click',
      safely((event) => {
        event.stopPropagation()
        if (check.getAttribute('aria-busy') === 'true') return
        checkFit(model)
      })
    )
    check.addEventListener('keydown', (event) => event.stopPropagation())
    flags.append(check)
    card.append(flags)
    // "Download" and "Try again" keep the button's width, so the card doesn't move
    const downloadLabel = fitLabel([t('Download'), t('Try again')])
    const download = button('', 'btn btn--primary ai-model__download')
    download.append(icon('download'), downloadLabel.element)
    const action = el('span', 'ai-model__action')
    action.append(download)
    card.append(action)
    card.addEventListener(
      'click',
      safely(() => {
        // the others are downloaded first, and the one that is here is the one in use
        if (!hereList().includes(model.id)) return
        if (settings.get(ai.KEYS[kind]) === model.id) return
        error = ''
        settings.set(ai.KEYS[kind], model.id)
      })
    )
    card.addEventListener(
      'keydown',
      safely((event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        card.click()
      })
    )
    download.addEventListener(
      'click',
      safely((event) => {
        event.stopPropagation()
        start(model)
      })
    )
    cards.set(model.id, { card, flags, model, download, downloadLabel, action, check, checkLabel })
    choices.append(card)
  }

  // `checking`: asked and not over; `unsaid`: came back with nothing measured, id -> whether a held model kept it from being asked
  const checking = new Set()
  const unsaid = new Map()
  // for a screen reader (nothing is said of the worker's own checks)
  const said = el('span', 'visually-hidden')
  said.setAttribute('aria-live', 'polite')

  async function checkFit(model) {
    if (checking.has(model.id)) return
    checking.add(model.id)
    unsaid.delete(model.id)
    paint()
    let held = false
    try {
      held = (
        await within(ai.checkFit(model.id, shownModels()), CHECK_WAIT, 'The AI stopped answering.')
      ).held
    } catch {}
    checking.delete(model.id)
    const fit = attempt(() => ai.fitOf(model.id), null)
    if (!fit) unsaid.set(model.id, held)
    paint()
    const line = !fit
      ? unsaidFlag({ held })
      : fit.verdict === 'unknown'
        ? unsaidFlag({ why: fit.why })
        : fitFlag(fit)
    said.textContent = t('{model}: {result}', { model: model.label, result: line.textContent })
  }

  const state = el('div', 'ai-status')
  const mark = el('span', 'ai-status__mark')
  const text = el('span', 'ai-status__text')
  const bar = el('span', 'ai-status__bar')
  bar.append(el('i', 'ai-status__fill'))
  bar.hidden = true
  const actions = el('span', 'actions ai-status__actions')
  state.append(mark, text, bar, actions)
  // kept empty until there is one, so the fields below it don't move
  const problem = el('p', 'input-hint is-invalid ai-hint')

  const again = button(t('Try again'), 'btn')
  again.addEventListener(
    'click',
    safely(() => {
      lostContact = false
      error = ''
      paint()
      retry()
    })
  )

  const remove = button('', 'btn btn--quiet')
  remove.append(icon('trash'), t('Remove'))
  const cancel = button('', 'btn btn--quiet')
  cancel.append(icon('x'), t('Cancel'))

  async function start(model) {
    if (downloading !== null) return
    if (model.terms && !(await askTerms(model.terms))) return
    if (downloading !== null) return
    mine = true
    downloading = model.id
    percent = 0
    looking = false
    bytes = null
    speed = 0
    sampled = null
    error = ''
    paint()
    try {
      await ai.download(kind, model.id)
      failed = null
      // The minutes model is big: it waits on disk until a call ends
      if (kind === 'llm') await settle(ai.unload(kind), null)
    } catch (err) {
      if (!err?.cancelled) {
        const reason = reasonOf(err)
        failed = model.id
        error = t("Couldn't download it: {reason}", { reason: t(reason) })
        // nothing is sent by itself
        attempt(
          () => errors.capture({ source: 'ai-worker', message: 'Model download: ' + reason }),
          null
        )
      }
    }
    mine = false
    downloading = null
    looking = false
    try {
      keep(await within(ai.status(), STATUS_WAIT, 'The AI stopped answering.'))
    } catch {}
    paint()
  }

  function keep(status) {
    const entry = status?.[kind]
    if (entry && typeof entry === 'object') last = entry
  }

  function hereList() {
    return listOf(attempt(() => ai.downloaded(kind), [])).filter((id) => typeof id === 'string')
  }

  cancel.addEventListener(
    'click',
    safely(() => {
      if (downloading === null) return
      ai.cancelLoad(kind)
    })
  )

  remove.addEventListener(
    'click',
    safely(async () => {
      remove.disabled = true
      error = ''
      try {
        keep(await within(ai.remove(kind), STATUS_WAIT, 'The AI stopped answering.'))
      } catch (err) {
        error = t("Couldn't remove it: {reason}", { reason: t(reasonOf(err)) })
      }
      remove.disabled = false
      paint()
    })
  )

  function paint() {
    const model = attempt(() => ai.picked(kind), null) // the one in use: on this computer
    attempt(() => paintCards(model), null)
    attempt(() => paintState(model), null)
  }

  function paintCards(model) {
    const here = new Set(hereList())
    for (const [id, choice] of cards) {
      attempt(() => {
        choice.card.setAttribute('aria-checked', String(!!model && id === model.id))
        // QVAC's answer where it gave one, for 10 minutes; a "can't say" keeps the rule of thumb
        const fit = attempt(() => ai.fitOf(id), null)
        const answered = !!fit && fit.verdict !== 'unknown'
        if (fit || here.has(id)) unsaid.delete(id)
        const heavy = answered ? fit.verdict !== 'fits' : ai.tooBig(choice.model, memory)
        choice.card.classList.toggle('is-heavy', heavy)
        const flags = []
        if (here.has(id)) flags.push(flag('check', t('Downloaded'), 'ok'))
        // Parakeet ai.knows 25 European languages: a person who speaks another is kept on Whisper
        if (!ai.knows(choice.model, settings.get('speechLanguage'))) {
          flags.push(
            flag(
              'alert',
              ai.used(kind)?.id !== id
                ? t('Doesn’t know the language you speak: another model transcribes you')
                : t('Doesn’t know the language you speak: download another model too'),
              'warn'
            )
          )
        }
        if (answered) flags.push(fitFlag(fit))
        else if (heavy) {
          flags.push(
            flag(
              'alert',
              t('This computer has {size} of memory: it may be slow, or not load', {
                size: ram(memory)
              }),
              'warn'
            )
          )
        }
        if (fit?.verdict === 'unknown') {
          flags.push(unsaidFlag({ here: here.has(id), why: fit.why }))
        } else if (unsaid.has(id)) flags.push(unsaidFlag({ held: unsaid.get(id) }))
        // drawn around the check, never over it, so a focused one keeps its focus
        for (const old of [...choice.flags.children]) if (old !== choice.check) old.remove()
        choice.check.before(...flags)
        const busy = checking.has(id)
        // a Mac's Parakeet that isn't here has its answer once it is (its encoder comes with it)
        const offer = !here.has(id) && downloading !== id && !answered && fit?.why !== 'encoder'
        if (choice.check.hidden === offer) {
          if (!offer && document.activeElement === choice.check) choice.card.focus()
          choice.check.hidden = !offer
        }
        choice.checkLabel.show(
          busy
            ? t('Checking…')
            : offer && (unsaid.has(id) || fit)
              ? t('Try again')
              : t('Check if it fits')
        )
        choice.check.setAttribute('aria-busy', String(busy))
        if (busy) choice.check.setAttribute('aria-disabled', 'true')
        else choice.check.removeAttribute('aria-disabled')
        choice.flags.classList.toggle('is-empty', flags.length === 0 && !offer)
        choice.action.hidden = here.has(id) || downloading === id
        choice.download.replaceChildren(icon('download'))
        choice.downloadLabel.show(failed === id ? t('Try again') : t('Download'))
      }, null)
    }
  }

  function paintState(model) {
    const coming = downloading ? ai.MODELS[kind].find((entry) => entry.id === downloading) : null
    const totalSize = ai.sizeOf(coming || model)
    state.classList.toggle('is-ready', !!model && downloading === null)
    bar.hidden = downloading === null || looking
    bar.style.setProperty('--progress', (percent / 100).toFixed(3))
    mark.replaceChildren(icon(model && downloading === null ? 'check' : 'download'))

    if (downloading !== null) {
      const total = bytes?.total || totalSize
      if (looking) {
        text.replaceChildren(el('b', '', t("Still looking for the model's source…")))
      } else if (bytes) {
        text.replaceChildren(
          el('b', '', t('Downloading')),
          ' · ' + t('{done} of {size}', { done: size(bytes.downloaded), size: size(total) }),
          ...(speed > 0 ? [' · ' + t('{speed}/s', { speed: size(speed) })] : [])
        )
      } else {
        text.replaceChildren(
          el('b', '', t('Downloading')),
          ' · ' + t('{percent}% of {size}', { percent: Math.floor(percent), size: size(total) })
        )
      }
      actions.replaceChildren(cancel)
    } else if (!last && lostContact) {
      text.replaceChildren()
      actions.replaceChildren(again)
    } else if (!last) {
      text.replaceChildren(el('b', '', t('Checking…')))
      actions.replaceChildren()
    } else if (model) {
      text.replaceChildren(el('b', '', t('Downloaded')), ' · ' + size(totalSize))
      actions.replaceChildren(remove)
    } else {
      text.replaceChildren(el('b', '', t('Pick a model to download')))
      actions.replaceChildren()
    }
    problem.textContent = error
  }

  const element = el('div', 'ai-model-field')
  element.append(el('p', 'input-label ai-label', t('Model')), choices, state, problem, said)

  return {
    kind,
    element,
    paint(status) {
      const entry = status?.[kind]
      if (entry && typeof entry === 'object') last = entry
      if (status && typeof status === 'object' && 'memory' in status) {
        memory = numberOf(status.memory, null)
      }
      if (status && typeof status === 'object' && lostContact) {
        lostContact = false
        error = ''
      }
      if (!mine && last?.cached) downloading = null
      paint()
    },
    // { percentage }, { downloaded, total } or { waiting }, whoever asked for the model
    progress(event) {
      if (!event || typeof event !== 'object' || event.kind !== kind) return
      if (event.waiting !== undefined) looking = event.waiting === true
      if (event.waiting) {
        speed = 0
        sampled = null
      }
      const now100 = numberOf(event.percentage, null)
      if (event.percentage !== undefined && now100 !== null) {
        if (!mine && now100 >= 100) return
        percent = Math.min(100, Math.max(0, now100))
        const downloaded = numberOf(event.downloaded, null)
        const total = numberOf(event.total, 0)
        if (downloaded !== null && total > 0) {
          const now = Date.now()
          if (sampled && now - sampled.at >= 400) {
            speed = Math.max(0, (downloaded - sampled.bytes) / ((now - sampled.at) / 1000))
            sampled = { at: now, bytes: downloaded }
            // no bytes for 3 s: the transfers' own window
            clearTimeout(stale)
            stale = setTimeout(() => {
              speed = 0
              sampled = null
              paint()
            }, 3000)
          } else if (!sampled) sampled = { at: now, bytes: downloaded }
          bytes = { downloaded, total }
        }
      }
      paint()
    },
    fail(message) {
      lostContact = true
      error = t("Couldn't reach the AI worker: {reason}", { reason: t(textOf(message, 300)) })
      paint()
    }
  }
}

function flag(name, text, tone) {
  const line = el('span', 'ai-model__flag ai-model__flag--' + tone)
  line.append(icon(name), el('span', '', text))
  return line
}

// measured, never guessed: free memory is QVAC's, less the headroom it keeps for the rest of the computer
function fitFlag(fit) {
  const counted =
    fit.counted === 'coreml'
      ? t('Counts its Core ML encoder too, from its files on this computer.')
      : ''
  if (fit.verdict === 'fits') {
    const line = flag('check', t('Fits this computer'), 'ok')
    if (counted) line.title = counted
    return line
  }
  const numbers = fitNumbers(fit)
  if (fit.verdict !== 'tight') {
    const line = flag('alert', numbers, 'warn')
    if (counted) line.title = counted
    return line
  }
  const line = flag('alert', besideText(fit.beside), 'warn')
  line.title = counted ? numbers + ' ' + counted : numbers
  return line
}

function fitNumbers(fit) {
  if (fit.free === null) return t('May not fit this computer')
  const free = size(fit.free)
  if (fit.need === null) return t('May not fit: {free} of memory free', { free })
  return fit.needs === 'about'
    ? t('May not fit: needs about {need}, {free} of memory free', { need: size(fit.need), free })
    : t('May not fit: needs at least {need}, {free} of memory free', { need: size(fit.need), free })
}

// `held`: a model Capy holds would have counted against it; `why` 'encoder': a Mac's Parakeet not downloaded yet
function unsaidFlag({ held = false, here = false, why = null } = {}) {
  if (held) {
    const line = flag('info', t('Not checked: Capy is using a model right now'), 'note')
    line.title = t(
      'Capy has a model in memory, for a call or the minutes, and QVAC would count it against the memory free. Try again once it’s done.'
    )
    return line
  }
  const line = flag('info', t('QVAC couldn’t say whether it fits'), 'note')
  line.title = here
    ? t(
        'It read the model’s file on this computer and gave no verdict, or couldn’t measure the memory free. Nothing was fetched.'
      )
    : why === 'encoder'
      ? t(
          'Its registry describes the model alone. On a Mac the Core ML encoder comes with the download and is counted only from its files here, so the answer comes once it’s downloaded.'
        )
      : t('Its registry didn’t answer, or holds no description of this model.')
  return line
}

function besideText(kind) {
  if (kind === 'asr') return t('Fits alone, but may not beside the transcription model')
  if (kind === 'embed') return t('Fits alone, but may not beside Search & ask’s model')
  return t('Fits alone, but may not beside the minutes model')
}

export function shownModels() {
  return ai.modelIds()
}

// GB of 10^9 bytes, as every size on this tab: GiB beside GB would make a model look smaller than it is
function ram(bytes) {
  return Math.round(numberOf(bytes, 0) / 1e9) + ' GB'
}

// a slow download's speed is in KB, which "0 MB/s" would hide
function size(value) {
  const bytes = numberOf(value, 0)
  if (bytes <= 0) return '—'
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + ' GB'
  if (bytes >= 1e7) return Math.round(bytes / 1e6) + ' MB'
  if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + ' MB'
  return Math.max(1, Math.round(bytes / 1e3)) + ' KB'
}

function reasonOf(err) {
  return textOf(err?.message, 300) || 'Something went wrong. Try again.'
}
