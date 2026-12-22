import * as ai from '../../ai.js'
import * as settings from '../../settings.js'
import { select as uiSelect } from '../../ui/select.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'
import { el, panel, tile, button } from './ui.js'
import { fitNumbers } from './model-picker.js'
import { attempt, numberOf, safely } from '../../safe.js'
import { read } from '../../read-aloud.js'
import { askTerms } from '../../model-terms.js'
import { languageName } from '../../translate-model.js'
import { VOICES, VOICE_LANGUAGES, voicesOf } from '../../read-aloud-plan.js'

const SAMPLES = {
  en: 'This is how Capy reads your minutes aloud.',
  pt: 'É assim que o Capy lê as suas atas em voz alta.',
  es: 'Así es como Capy lee tus actas en voz alta.',
  ar: 'هكذا يقرأ Capy محاضر اجتماعاتك بصوت عالٍ.'
}

export function readAloudPanel() {
  const row = el('div', 'ai-pairs')
  const voices = el('div', 'read-voices')
  const element = panel(
    {
      title: t('Read aloud'),
      description: t(
        'Listen to the minutes, a recap or a message in a voice made on this computer, with Supertone’s Supertonic 3 (OpenRAIL-M). Nothing downloads by itself.'
      )
    },
    row,
    voices
  )
  element.classList.add('ai-read')
  let coming = null
  let failure = null
  const offs = []

  function size(value) {
    const bytes = numberOf(value, 0)
    return bytes > 0 ? Math.max(1, Math.round(bytes / 1e6)) + ' MB' : ''
  }

  function paint() {
    const status = ai.lastSpeechStatus()
    const fit = status?.fit
    const line = el('span', 'ai-pair__status')
    let action = null
    if (coming) {
      line.textContent = coming.waiting
        ? t("Still looking for the model's source…")
        : t('Downloading · {percent}% of {size}', {
            percent: Math.floor(coming.percentage || 0),
            size: size(coming.total || status?.size)
          })
      action = button(t('Cancel'), 'btn btn--sm')
      action.addEventListener('click', safely(ai.cancelSpeechDownload))
    } else if (!status && failure) {
      line.classList.add('is-error')
      line.textContent = t(failure)
      action = button(t('Try again'), 'btn btn--sm')
      action.addEventListener('click', safely(check))
    } else if (!status) {
      line.textContent = t('Checking…')
    } else if (status.cached) {
      line.classList.toggle('is-error', !!failure)
      line.textContent = failure
        ? t("Couldn't remove it: {reason}", { reason: t(failure) })
        : t('Downloaded · {size}', { size: size(status.size) })
      action = button(t('Remove'), 'btn btn--sm btn--quiet')
      action.addEventListener(
        'click',
        safely(() => {
          failure = ''
          return ai.deleteSpeech().catch((err) => {
            failure = err?.message || 'Something went wrong. Try again.'
            paint()
          })
        })
      )
    } else if (fit?.verdict === 'too-large') {
      line.classList.add('is-error')
      line.textContent = fitNumbers(fit)
    } else if (failure) {
      line.classList.add('is-error')
      line.textContent = t("Couldn't download it: {reason}", { reason: t(failure) })
      action = button(t('Try again'), 'btn btn--sm')
      action.addEventListener('click', safely(download))
    } else {
      line.textContent = t('Not downloaded · {size}', { size: size(status.size) })
      action = button(t('Download'), 'btn btn--sm btn--primary')
      action.addEventListener('click', safely(download))
    }
    const text = el('span', 'ai-pair__text')
    text.append(el('span', 'ai-pair__name', t('Supertonic 3 · 31 languages')), line)
    const item = el('div', 'ai-pair')
    item.append(tile('volume', 2, 'set-tile ai-pair__tile'), text)
    if (action) {
      action.classList.add('ai-pair__action')
      item.append(action)
    }
    row.replaceChildren(item)
    voices.replaceChildren(...(status?.cached ? VOICE_LANGUAGES.map(voiceRow) : []))
  }

  function voiceRow(code) {
    const language = languageName(code, ai.CAPTION_LANGUAGES)
    const select = uiSelect({
      label: t('Voice for {language}', { language }),
      className: 'input__control av-select__control',
      value: voicesOf(settings.get('readAloudVoices'))[code],
      options: VOICES.map((id, i) => ({
        value: id,
        label:
          id[0] === 'F' ? t('Female voice {n}', { n: i + 1 }) : t('Male voice {n}', { n: i - 4 })
      }))
    })
    select.addEventListener('change', () => {
      settings.set('readAloudVoices', {
        ...voicesOf(settings.get('readAloudVoices')),
        [code]: select.value
      })
    })
    const field = el('div', 'input input--lg av-select read-voices__field')
    field.append(tile('globe', 3, 'set-tile av-select__tile'), select)
    const sample = button('', 'btn btn--sm read-voices__sample')
    sample.append(icon('play'), document.createTextNode(t('Play a sample')))
    sample.setAttribute('aria-label', t('Play a sample in {language}', { language }))
    sample.addEventListener(
      'click',
      safely(() => read(SAMPLES[code], language, { language: code, secure: false }))
    )
    const out = el('div', 'read-voices__row')
    out.append(el('p', 'input-label ai-label', language), field, sample)
    return out
  }

  async function download() {
    if (!(await askTerms('supertonic'))) return
    failure = null
    coming = { percentage: 0 }
    paint()
    try {
      await ai.downloadSpeech()
      await ai.speechStatus()
    } catch (err) {
      if (!err?.cancelled) failure = err?.message || 'Something went wrong. Try again.'
    }
    coming = null
    paint()
  }

  function check() {
    failure = null
    paint()
    ai.speechStatus({ fit: true }).catch((err) => {
      failure = err?.message || 'Something went wrong. Try again.'
      paint()
    })
  }

  return {
    element,
    show() {
      for (const off of offs.splice(0)) off()
      offs.push(
        ai.onSpeech(safely(paint)),
        ai.onProgress(
          safely((event) => {
            if (event.kind !== 'tts' || !coming) return
            coming = { ...coming, ...event }
            paint()
          })
        )
      )
      check()
    },
    hide() {
      for (const off of offs.splice(0)) off()
    }
  }
}
