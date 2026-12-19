// Notes & AI: the switches and the models (QVAC, in ~/.qvac/models) of what Capy writes down from calls
import * as settings from '../../settings.js'
import * as ai from '../../ai.js'
import { STATUS_WAIT, modelPicker, shownModels } from './model-picker.js'
import { icon } from '../../ui/icons.js'
import { select as uiSelect } from '../../ui/select.js'
import { t } from '../../i18n.js'
import { el, hero, pill, panel, rows, switchRow, tile, button } from './ui.js'
import { guardPane } from './dialog.js'
import { openLicenses } from './licenses.js'
import { translationPanel } from './translation.js'
import { attempt, listOf, safely, within } from '../../safe.js'

export const id = 'notes'

export const label = () => t('Notes & AI')

export const blurb = () => t('Transcripts and minutes')

export const navIcon = 'sparkle'

export const tone = 2

export const render = guardPane(build)

function build(root) {
  const top = hero({
    eyebrow: t('Notes & AI'),
    title: t('Notes & AI'),
    badge: pill(t('On this computer'), 'ok'),
    lede: t('Transcripts and minutes of your calls, written on this computer.')
  })

  const language = languagePicker()
  const translateTo = captionLanguagePicker()
  const asr = modelPicker('asr', t('Transcription model'), () => refresh())
  const llm = modelPicker('llm', t('Minutes model'), () => refresh())
  const pickers = [asr, llm]
  const translation = translationPanel(translateTo)
  // their switches are off and say so until a model is here
  const transcribe = switchRow({
    key: 'transcribe',
    icon: 'mic',
    tone: 1,
    title: t('Transcribe my voice in calls'),
    description: t('Off, the room still sees when you talk, but not what you say.'),
    fallback: true
  })
  const minutes = switchRow({
    key: 'autoMinutes',
    icon: 'sparkle',
    tone: 2,
    title: t('Write the minutes when a call ends'),
    description: t(
      'When a call ends, this computer writes your own minutes, then gets the suggestions and the chapters ready. If the room has no minutes yet, yours are shared with it. Nothing in them becomes a task or a decision until someone adds it.'
    ),
    fallback: true
  })
  const finds = [
    switchRow({
      key: 'suggestFindings',
      icon: 'flag',
      tone: 2,
      title: t('Find decisions and tasks'),
      description: t('In a call and in its notes. You add each one.'),
      fallback: true
    }),
    switchRow({
      key: 'suggestAgenda',
      icon: 'agenda',
      tone: 3,
      title: t('Follow the agenda'),
      description: t('Suggests the item being talked about. It never moves by itself.'),
      fallback: true
    }),
    switchRow({
      key: 'suggestQuestions',
      icon: 'info',
      tone: 4,
      title: t('Find questions nobody answered'),
      description: t('When a call ends, the questions left open.'),
      fallback: true
    })
  ]
  const findSwitches = finds.map((row) => row.querySelector('.switch'))
  const catchUp = switchRow({
    key: 'catchUp',
    icon: 'sparkle',
    tone: 2,
    title: t('Catch me up when I join late'),
    description: t('A short summary of what you missed. Never shared.'),
    fallback: true
  })
  const transcribeSwitch = transcribe.querySelector('.switch')
  const transcribeNote = transcribe.querySelector('.set-item__sub')
  const minutesSwitch = minutes.querySelector('.switch')
  const minutesNote = minutes.querySelector('.set-item__sub')

  root.append(
    top.head,
    panel(
      {
        title: t('In calls'),
        description: t('Your voice becomes text on this computer and goes to the room.')
      },
      rows(
        transcribe,
        switchRow({
          key: 'captions',
          icon: 'captions',
          tone: 3,
          title: t('Show captions in calls'),
          description: t('Each sentence on screen as it’s said, translated if you like.'),
          fallback: false
        }),
        // also Follow in the call's Transcript tab, the same switch
        switchRow({
          key: 'autoScroll',
          icon: 'arrowDown',
          tone: 4,
          title: t('Follow the live transcript'),
          description: t(
            'New lines come into view while you are at the bottom; scroll up to read and it waits. Off, it never scrolls by itself.'
          ),
          fallback: true
        })
      )
    ),
    panel(
      {
        title: t('After calls'),
        description: t('What was decided and who does what next.')
      },
      rows(minutes, catchUp)
    ),
    panel(
      {
        title: t('Suggestions'),
        description: t('Nothing is saved or changed until you click.')
      },
      rows(...finds)
    ),
    panel(
      {
        title: t('Models'),
        description: t('Models download once and run on this computer.')
      },
      asr.element,
      language.element,
      llm.element,
      modelLicenses()
    ),
    translation.element,
    el(
      'p',
      'ai-note',
      t('Everything here runs on your computer. Models download once; nothing goes to a server.')
    )
  )

  let shown = false
  const offs = []
  let fitAsked = null // what QVAC was last asked about: the models here and the picks

  // by itself it asks only about the models on this computer; one that isn't here is asked on its card
  function askFit(status) {
    if (!status || typeof status !== 'object') return
    const here = ['asr', 'llm', 'embed'].map((kind) => listOf(status[kind]?.downloaded).join(','))
    const key = [...here, settings.get(ai.KEYS.asr), settings.get(ai.KEYS.llm)].join('|')
    if (key === fitAsked) return
    fitAsked = key
    ai.assessFit(shownModels())
  }

  function paint(status = attempt(() => ai.lastKnownStatus(), null)) {
    // one that throws is reported and the others still draw
    for (const picker of pickers) attempt(() => picker.paint(status), null)
    if (shown) attempt(() => askFit(status), null)
    const asrHere = attempt(() => ai.hasModel('asr'), false)
    const llmHere = attempt(() => ai.hasModel('llm'), false)
    setSwitch(transcribeSwitch, asrHere, settings.get('transcribe') !== false)
    setSwitch(minutesSwitch, llmHere, settings.get('autoMinutes') !== false)
    ;['suggestFindings', 'suggestAgenda', 'suggestQuestions'].forEach((key, i) =>
      setSwitch(findSwitches[i], llmHere, settings.get(key) !== false)
    )
    transcribeNote.textContent = asrHere
      ? t('Off, the room still sees when you talk, but not what you say.')
      : t('Download a transcription model below to turn this on.')
    minutesNote.textContent = llmHere
      ? t(
          'When a call ends, this computer writes your own minutes, then gets the suggestions and the chapters ready. If the room has no minutes yet, yours are shared with it. Nothing in them becomes a task or a decision until someone adds it.'
        )
      : t('Download a minutes model below to turn this on.')
  }

  // one that doesn't answer in time is "couldn't reach the AI worker", never "Checking…" for ever
  async function refresh() {
    try {
      paint(await within(ai.status(), STATUS_WAIT, 'The AI stopped answering.'))
    } catch (err) {
      for (const picker of pickers) attempt(() => picker.fail(err?.message), null)
    }
  }

  return {
    show(intent) {
      if (shown) {
        attempt(() => translation.flash(intent), null)
        return
      }
      shown = true
      attempt(() => translation.show(intent), null)
      fitAsked = null
      const repaint = safely(() => paint())
      offs.push(
        ai.onStatus(safely((status) => paint(status))),
        ai.onProgress(
          safely((event) => {
            for (const picker of pickers) attempt(() => picker.progress(event), null)
          })
        ),
        settings.onChange(
          'speechLanguage',
          safely(() => {
            language.sync()
            paint()
          })
        ),
        settings.onChange(
          'captionLanguage',
          safely(() => translateTo.sync())
        ),
        settings.onChange('transcribe', repaint),
        settings.onChange('autoMinutes', repaint),
        ...['suggestFindings', 'suggestAgenda', 'suggestQuestions'].map((key) =>
          settings.onChange(key, repaint)
        ),
        ...pickers.map((picker) => settings.onChange(ai.KEYS[picker.kind], repaint))
      )
      attempt(() => language.sync(), null)
      attempt(() => translateTo.sync(), null)
      paint()
      refresh()
    },
    hide() {
      if (!shown) return
      shown = false
      for (const off of offs.splice(0)) off()
      attempt(() => translation.hide(), null)
    }
  }
}

function setSwitch(element, allowed, on) {
  if (!element) return
  element.disabled = !allowed
  element.setAttribute('aria-checked', String(allowed && on))
}

function modelLicenses() {
  const line = el('p', 'set-hint ai-hint ai-licenses')
  const open = button(t('Model licenses'), 'ai-licenses__open')
  open.addEventListener(
    'click',
    safely(() => openLicenses({ focus: 'models' }))
  )
  line.append(
    el(
      'span',
      '',
      t(
        'Search & ask uses Google’s EmbeddingGemma (Gemma Terms of Use), and translated captions use Mozilla’s Bergamot models (MPL 2.0).'
      ) + ' '
    ),
    open
  )
  return line
}

function languagePicker() {
  const field = el('div', 'input input--lg av-select')
  const select = uiSelect({
    label: t('The language I speak'),
    className: 'input__control av-select__control',
    options: ai.LANGUAGES.map((language) => ({ value: language.id, label: language.label }))
  })
  field.append(tile('globe', 3, 'set-tile av-select__tile'), select)
  select.addEventListener('change', () => settings.set('speechLanguage', select.value))

  const element = el('div', 'ai-model-field')
  element.append(
    el('p', 'input-label ai-label', t('The language I speak')),
    field,
    el(
      'p',
      'input-hint ai-hint ai-hint--under',
      t('Picking yours is more accurate than detecting it.')
    )
  )

  return {
    element,
    sync() {
      select.value = settings.get('speechLanguage') || 'auto'
    }
  }
}

function captionLanguagePicker() {
  const field = el('div', 'input input--lg av-select')
  const select = uiSelect({
    label: t('Translate captions to'),
    className: 'input__control av-select__control',
    options: [
      { value: 'off', label: t('Off, as they’re said') },
      ...ai.CAPTION_LANGUAGES.map((language) => ({ value: language.id, label: language.label }))
    ]
  })
  field.append(tile('globe', 1, 'set-tile av-select__tile'), select)
  select.addEventListener('change', () => settings.set('captionLanguage', select.value))

  const element = el('div', 'ai-model-field')
  element.append(
    el('p', 'input-label ai-label', t('Translate captions to')),
    field,
    el(
      'p',
      'input-hint ai-hint ai-hint--under',
      t('Hover a translated caption to see what was said.')
    )
  )

  return {
    element,
    sync() {
      select.value = settings.get('captionLanguage') || 'off'
    }
  }
}
