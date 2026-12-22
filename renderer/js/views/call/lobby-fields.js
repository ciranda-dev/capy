import * as settings from '../../settings.js'
import { icon } from '../../ui/icons.js'
import { select as uiSelect } from '../../ui/select.js'
import { chime } from '../../media/tones.js'
import * as ai from '../../ai.js'
import { t } from '../../i18n.js'
import { sizeOf } from '../chat/incoming.js'
import { roomOn, setRoomOn } from '../../room-voices.js'
import { report } from '../../safe.js'
import { listDevices, chosen, cameraOf, KINDS } from '../../media/devices.js'
import { el } from '../call.js'

export function deviceFields(onPick) {
  const selects = {}
  const element = el('div', 'lobby__devices')
  for (const [kind, label] of [
    ['audioinput', t('Microphone')],
    ['videoinput', t('Camera')],
    ['audiooutput', t('Speaker')]
  ]) {
    const field = el('label', 'lobby__field')
    const name = el('span', 'lobby__label', label)
    const select = uiSelect({ label, className: 'input input--select lobby__select' })
    select.addEventListener('change', () => onPick(kind, select.value))
    selects[kind] = select
    const row = el('span', 'lobby__select-row')
    row.append(select)
    if (kind === 'audiooutput') {
      const test = el('button', 'btn lobby__test')
      test.type = 'button'
      test.append(icon('volume'), document.createTextNode(t('Test')))
      test.addEventListener('click', () => chime('join'))
      row.append(test)
    }
    field.append(name, row)
    element.append(field)
  }
  return { element, selects }
}

export async function fillDevices(selects, state) {
  let lists = null
  try {
    lists = await listDevices()
  } catch (err) {
    report(err)
    return
  }
  if (state.closed) return
  for (const kind of Object.keys(KINDS)) {
    const select = selects[kind]
    const list = lists[kind]
    const value = chosen(kind) || (kind === 'videoinput' ? cameraOf(state.camera) : '')
    const options = list.map((device) => ({ value: device.id, label: device.label }))
    if (list.length === 0) {
      options.push({ value: '', label: kind === 'videoinput' ? t('No camera') : t('None found') })
    }
    select.setOptions(options)
    select.value = list.some((device) => device.id === value) ? value : (list[0]?.id ?? '')
    select.disabled = list.length === 0
  }
}

export function audioOnlyField(onChange) {
  const element = el('label', 'check-row lobby__audio')
  const check = el('input', 'check')
  check.type = 'checkbox'
  const text = el('span')
  text.append(
    el('strong', '', t('Audio only')),
    document.createTextNode(' · ' + t('no video goes out or comes in, for a weak connection'))
  )
  element.append(check, text)
  const sync = () => {
    check.checked = settings.get('audioOnly') === true
  }
  check.addEventListener('change', () => {
    settings.set('audioOnly', check.checked)
    onChange(check.checked)
  })
  sync()
  return { element, sync }
}

export function roomField(roomId) {
  const element = el('label', 'check-row lobby__transcribe lobby__room')
  const check = el('input', 'check')
  check.type = 'checkbox'
  const text = el('span')
  element.append(check, text)
  const show = () => {
    element.hidden = settings.get('transcribe') === false || !ai.roomFits()
    check.checked = roomOn(roomId)
    const download = ai.roomDownload()
    const line = [
      t(
        'Capy keeps the sound here until you name the voices, then shares what each one said with the room. Tell the people with you.'
      ),
      t('Uses NVIDIA’s Nemotron 3 Diarization (OpenMDW License 1.1).'),
      download
        ? t('The first time, Capy downloads the model once: {size}.', { size: sizeOf(download) })
        : ''
    ]
      .filter(Boolean)
      .join(' ')
    text.replaceChildren(
      el('strong', '', t('Several people at this computer')),
      document.createTextNode(' · ' + line)
    )
  }
  check.addEventListener('change', () => {
    setRoomOn(roomId, check.checked)
    show()
  })
  const offs = [ai.onStatus(show), settings.onChange('transcribe', show)]
  show()
  return {
    element,
    close() {
      for (const off of offs) off()
    }
  }
}

export function transcribeField(secure) {
  const element = el('label', 'check-row lobby__transcribe')
  const check = el('input', 'check')
  check.type = 'checkbox'
  check.checked = settings.get('transcribe') !== false
  const text = el('span')
  element.append(check, text)
  let here = null
  const show = (percentage) => {
    const wanted = settings.get('transcribe') !== false
    check.checked = here !== false && wanted
    check.disabled = here === false
    let line
    if (here === false) line = t('Download a model in Settings → Notes & AI')
    else if (!wanted) line = t('off: only when you speak counts, for the insights')
    else if (percentage !== undefined && percentage < 100) {
      line = t('getting the model ready, once ({percent}%)', { percent: Math.round(percentage) })
    } else line = t('on this computer, shared with the room as text for the notes')
    text.replaceChildren(
      el('strong', '', t('Transcribe my voice')),
      document.createTextNode(' · ' + line)
    )
  }
  check.addEventListener('change', async () => {
    settings.set('transcribe', check.checked)
    show()
    if (!check.checked) return
    here = await ai.ready('asr')
    show()
    if (here) ai.load('asr').catch(() => {})
  })
  show()
  const offProgress = ai.onProgress(({ kind, percentage }) => {
    if (kind === 'asr') show(percentage)
  })
  const offStatus = ai.onStatus(() => {
    here = ai.hasModel('asr')
    show()
  })
  if (check.checked) {
    ai.ready('asr').then((ready) => {
      here = ready
      show()
      if (ready && !secure) ai.load('asr').catch(() => {})
    })
  }
  return {
    element,
    close() {
      offProgress()
      offStatus()
    }
  }
}
