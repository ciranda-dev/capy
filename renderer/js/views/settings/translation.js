import * as settings from '../../settings.js'
import * as ai from '../../ai.js'
import * as nmt from '../../nmt-models.js'
import { select as uiSelect } from '../../ui/select.js'
import { icon } from '../../ui/icons.js'
import { t, lang } from '../../i18n.js'
import { el, panel, tile, button } from './ui.js'
import { fitNumbers } from './model-picker.js'
import { attempt, listOf, numberOf, safely } from '../../safe.js'
import { languageName, modelRows, targetOf } from '../../translate-model.js'

const FLASH_MS = 1800

export function translationPanel(captions, changed) {
  const messages = messagesPicker()
  const list = el('div', 'ai-pairs')
  list.setAttribute('role', 'list')
  list.setAttribute('aria-label', t('Translation models'))
  const element = panel(
    {
      title: t('Translation models'),
      description: t(
        "Captions in calls and messages are translated on this computer with Mozilla's Bergamot models (MPL 2.0), one for each way. A text in another language goes through English, so it needs its model into English as well. Nothing downloads by itself."
      )
    },
    captions.element,
    messages.element,
    list
  )
  element.classList.add('ai-trans')
  let asked = false
  let lost = false
  let flashed = null
  let fitsShown = ''
  const offs = []

  const name = (code) => languageName(code, ai.CAPTION_LANGUAGES)
  const target = () => targetOf(settings.get('translateTo'), lang)

  function rows() {
    return modelRows(
      ai.CAPTION_LANGUAGES.map((language) => language.id),
      target(),
      settings.get('captionLanguage') || 'off'
    )
  }

  function size(value) {
    const bytes = numberOf(value, 0)
    if (bytes <= 0) return '—'
    if (bytes >= 1e9) return (bytes / 1e9).toFixed(1) + ' GB'
    return Math.max(1, Math.round(bytes / 1e6)) + ' MB'
  }

  function rowOf(row) {
    const status = nmt.statusOf(row.model)
    const coming = nmt.downloading()
    const mine = coming?.model === row.model
    const failure = nmt.failureOf(row.model)
    const language = name(row.language)
    const title = el('span', 'ai-pair__name')
    title.append(
      row.kind === 'to'
        ? t('From English · to {language}', { language })
        : t('From {language}, through English', { language })
    )
    if (row.mine) title.append(el('span', 'ai-pair__for', t('For your messages and captions')))
    const line = el('span', 'ai-pair__status')
    let action = null
    if (mine) {
      const total = coming.total > 0 ? coming.total : status?.size
      line.textContent = t('Downloading · {percent}% of {size}', {
        percent: Math.floor(coming.percentage),
        size: size(total)
      })
      action = button(t('Cancel'), 'btn btn--sm')
      action.addEventListener(
        'click',
        safely(() => nmt.cancel())
      )
    } else if (!status) {
      line.textContent = t('Checking…')
    } else if (status.cached) {
      line.textContent = t('Downloaded · {size}', { size: size(status.size) })
      action = button(t('Remove'), 'btn btn--sm btn--quiet')
      action.addEventListener(
        'click',
        safely(() => nmt.remove(row.model).catch(() => {}))
      )
    } else if (failure) {
      line.classList.add('is-error')
      line.textContent = t("Couldn't download it: {reason}", { reason: t(failure) })
      action = button(t('Try again'), 'btn btn--sm')
      action.addEventListener(
        'click',
        safely(() => nmt.download(row.model))
      )
    } else {
      line.textContent = t('Not downloaded · {size}', { size: size(status.size) })
      action = button(t('Download'), 'btn btn--sm btn--primary')
      action.addEventListener(
        'click',
        safely(() => nmt.download(row.model))
      )
    }
    if (action) {
      action.classList.add('ai-pair__action')
      const verb = action.textContent
      action.setAttribute(
        'aria-label',
        verb === t('Download')
          ? row.kind === 'to'
            ? t('Download the model to {language}', { language })
            : t('Download the model from {language}', { language })
          : verb + ' · ' + title.firstChild.textContent
      )
      if (coming && !mine && status && !status.cached) action.disabled = true
    }
    const item = el('div', 'ai-pair')
    item.setAttribute('role', 'listitem')
    item.dataset.model = row.model
    if (flashed === row.model) item.classList.add('is-flash')
    const text = el('span', 'ai-pair__text')
    text.append(title, line)
    const fit = status?.cached ? ai.fitOf(row.model) : null
    if (fit?.verdict === 'tight' || fit?.verdict === 'too-large') {
      const warn = el('span', 'ai-model__flag ai-model__flag--warn ai-pair__fit')
      const tight = fit.verdict === 'tight'
      warn.append(
        icon('alert'),
        el('span', '', tight ? t('May not fit beside the transcription model') : fitNumbers(fit))
      )
      if (tight) warn.title = fitNumbers(fit)
      text.append(warn)
    }
    item.append(tile('globe', row.mine ? 2 : 3, 'set-tile ai-pair__tile'), text)
    if (action) item.append(action)
    return item
  }

  function fitsNow() {
    return JSON.stringify(rows().map((row) => ai.fitOf(row.model)))
  }

  function paint() {
    fitsShown = fitsNow()
    const shown = rows().filter((row) => !asked || lost || nmt.statusOf(row.model))
    list.replaceChildren(...shown.map((row) => attempt(() => rowOf(row), null)).filter(Boolean))
    if (lost) {
      list.append(el('p', 'set-hint ai-hint', t('The AI stopped answering.')))
    }
  }

  async function check() {
    asked = false
    lost = false
    paint()
    try {
      await nmt.check(rows().map((row) => row.model))
      asked = true
    } catch {
      lost = true
    }
    paint()
  }

  function flash(intent) {
    if (typeof intent !== 'string' || !intent.startsWith('translation:')) return
    flashed = intent.slice('translation:'.length)
    paint()
    attempt(() => element.scrollIntoView({ block: 'start' }))
    setTimeout(
      safely(() => {
        flashed = null
        for (const row of list.querySelectorAll('.ai-pair.is-flash')) {
          row.classList.remove('is-flash')
        }
      }),
      FLASH_MS
    )
  }

  return {
    element,
    show(intent) {
      for (const off of offs.splice(0)) off()
      offs.push(
        nmt.onChange(
          safely(() => {
            paint()
            changed()
          })
        ),
        // a status comes after each set the worker checks: repaint, and lose focus, only for a new answer
        ai.onStatus(
          safely(() => {
            if (fitsNow() !== fitsShown) paint()
          })
        ),
        settings.onChange(
          'translateTo',
          safely(() => {
            messages.sync()
            check()
          })
        ),
        settings.onChange('captionLanguage', safely(check))
      )
      attempt(() => messages.sync(), null)
      check()
      flash(intent)
    },
    flash,
    hide() {
      for (const off of offs.splice(0)) off()
    }
  }
}

function messagesPicker() {
  const field = el('div', 'input input--lg av-select')
  const select = uiSelect({
    label: t('Translate messages to'),
    className: 'input__control av-select__control',
    options: [
      { value: '', label: t("The app's language") },
      ...listOf(ai.CAPTION_LANGUAGES).map((language) => ({
        value: language.id,
        label: language.label
      }))
    ]
  })
  field.append(tile('globe', 2, 'set-tile av-select__tile'), select)
  select.addEventListener('change', () => settings.set('translateTo', select.value))
  const element = el('div', 'ai-model-field')
  element.append(el('p', 'input-label ai-label', t('Translate messages to')), field)
  return {
    element,
    sync() {
      select.value = settings.get('translateTo') || ''
    }
  }
}
