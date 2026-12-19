// Settings → Notes & AI → Translation models: the Bergamot models captions and a
// message's Translate run on, one for each way between a language and English, downloaded here on
// a click and removed on a click (nmt-models.js, over the AI worker's nmt-status, nmt-load and
// nmt-delete). Each row says whether its model is on this computer and the size QVAC's registry
// gives it, read when the block shows ("Checking…" until then), never a guess; one the registry
// doesn't have isn't listed. The model the messages' language needs is first. Above them, the
// language captions are translated to and the one messages are.
// Nothing downloads by itself from here.
import * as settings from '../../settings.js'
import * as ai from '../../ai.js'
import * as nmt from '../../nmt-models.js'
import { select as uiSelect } from '../../ui/select.js'
import { t, lang } from '../../i18n.js'
import { el, panel, tile, button } from './ui.js'
import { attempt, listOf, numberOf, safely } from '../../safe.js'
import { languageName, modelRows, targetOf } from '../../translate-model.js'

const FLASH_MS = 1800

// `captions`: the "Translate captions to" picker ({ element, sync })
export function translationPanel(captions) {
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
  let asked = false // the worker was asked about the rows' models since the block showed
  let lost = false // …and didn't answer
  let flashed = null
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
      // the row's pair in the button's name, for whoever doesn't see the row
      action.setAttribute(
        'aria-label',
        verb === t('Download')
          ? row.kind === 'to'
            ? t('Download the model to {language}', { language })
            : t('Download the model from {language}', { language })
          : verb + ' · ' + title.firstChild.textContent
      )
      // one download at a time: the others wait for it
      if (coming && !mine && status && !status.cached) action.disabled = true
    }
    const item = el('div', 'ai-pair')
    item.setAttribute('role', 'listitem')
    item.dataset.model = row.model
    if (flashed === row.model) item.classList.add('is-flash')
    const text = el('span', 'ai-pair__text')
    text.append(title, line)
    item.append(tile('globe', row.mine ? 2 : 3, 'set-tile ai-pair__tile'), text)
    if (action) item.append(action)
    return item
  }

  function paint() {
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

  // 'translation:<model>' from a message's Open Settings: its row, flashed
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
        nmt.onChange(safely(paint)),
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

// "Translate messages to": the app's language, or one of the captions' list (kept on this device)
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
