import * as afterCall from '../../after-call.js'
import { getMe } from '../../me.js'
import { t } from '../../i18n.js'
import { report } from '../../safe.js'
import { toast } from '../../ui/toast.js'
import { limitField } from '../../ui/limit.js'
import { TEXT } from '../../limits.js'
import { namesIn, keepNames } from '../../room-voices.js'
import { clock } from '../call/insights.js'
import { members, el } from './state.js'

const QUOTE = 140
const LOOKS = 5
const drafts = new Map()

export function voicesCard(roomId, callId, state) {
  const box = el('section', 'notes-voices')
  const title = el('h2', 'notes-voices__title')
  title.id = 'notes-voices-' + callId
  box.setAttribute('aria-labelledby', title.id)
  if (state.step === 'voices') {
    title.textContent = t('Telling the voices apart…')
    const line =
      state.percentage !== undefined && state.percentage < 100
        ? t('Getting the voice model ready, once ({percent}%)', {
            percent: Math.round(state.percentage)
          })
        : t('On this computer. The minutes wait for the names.')
    const said = el('p', 'notes-voices__text', line)
    said.setAttribute('role', 'status')
    box.append(title, said)
    box.setAttribute('aria-busy', 'true')
    return box
  }
  if (!state.voices) {
    title.textContent = t("Couldn't tell the voices apart")
    const again = el('button', 'btn btn--primary', t('Try again'))
    again.type = 'button'
    again.addEventListener('click', () => afterCall.retry(roomId, callId))
    box.append(
      title,
      el('p', 'notes-voices__text', t(state.voicesError)),
      actions(again, skipButton(roomId, callId))
    )
    return box
  }
  const voices = voicesOf(state.voices)
  title.textContent = t('Who spoke at this computer?')
  box.append(
    title,
    el(
      'p',
      'notes-voices__text',
      voices.length === 1
        ? t('Capy heard one voice. Name it so the transcript and the minutes say who said what.')
        : t(
            'Capy heard {count} voices. Name them so the transcript and the minutes say who said what.',
            { count: voices.length }
          )
    )
  )
  const list = el('ol', 'notes-voices__list')
  const suggestions = el('datalist')
  suggestions.id = 'notes-voices-names-' + callId
  for (const name of namesFor(roomId)) {
    const option = el('option')
    option.value = name
    suggestions.append(option)
  }
  const fields = new Map()
  const draft = drafts.get(callId) || { names: {}, mine: null }
  drafts.set(callId, draft)
  let mine = draft.mine
  const paint = () => {
    draft.mine = mine
    for (const [voice, { input, me }] of fields) {
      const on = mine === voice
      me.setAttribute('aria-pressed', String(on))
      input.disabled = on
      input.value = on ? getMe()?.name || t('You') : draft.names[voice] || ''
    }
  }
  for (const voice of voices) {
    const item = el('li', 'notes-voices__voice')
    const badge = el('span', 'notes-voices__badge mono', String(voice.voice))
    badge.setAttribute('aria-hidden', 'true')
    badge.style.setProperty('--voice', `var(--look-${voice.voice % LOOKS})`)
    const said = el('p', 'notes-voices__said')
    const points = [...voice.said]
    const quote = el(
      'q',
      '',
      points.length > QUOTE ? points.slice(0, QUOTE).join('') + '…' : voice.said
    )
    quote.dir = 'auto'
    quote.translate = false
    said.append(
      el('span', 'notes-voices__when mono', clock(voice.startMs)),
      quote,
      el(
        'span',
        'notes-voices__count',
        voice.lines === 1 ? t('1 line') : t('{count} lines', { count: voice.lines })
      )
    )
    const label = t('Name of voice {number}', { number: voice.voice })
    const input = el('input', 'input notes-voices__name')
    input.type = 'text'
    input.dir = 'auto'
    limitField(input, TEXT.voiceName)
    input.autocomplete = 'off'
    input.placeholder = t('Voice {number}', { number: voice.voice })
    input.setAttribute('aria-label', label)
    input.setAttribute('list', suggestions.id)
    input.addEventListener('input', () => {
      draft.names[voice.voice] = input.value
    })
    const me = el('button', 'btn btn--quiet notes-voices__me', t("That's me"))
    me.type = 'button'
    me.addEventListener('click', () => {
      mine = mine === voice.voice ? null : voice.voice
      paint()
      ;(mine === null ? input : me).focus()
    })
    fields.set(voice.voice, { input, me })
    const row = el('div', 'notes-voices__row')
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', t('Voice {number}', { number: voice.voice }))
    row.append(input, me)
    item.append(badge, said, row)
    list.append(item)
  }
  paint()
  const save = el('button', 'btn btn--primary', t('Save names'))
  save.type = 'button'
  save.addEventListener('click', async () => {
    const names = {}
    const typed = []
    for (const [voice, { input }] of fields) {
      if (voice === mine) continue
      const name = input.value.trim()
      if (name) typed.push(name)
      names[voice] = name || t('Voice {number}', { number: voice })
    }
    save.disabled = true
    try {
      await afterCall.nameVoices(roomId, callId, names)
      keepNames(roomId, typed)
      drafts.delete(callId)
    } catch (err) {
      report(err)
      save.disabled = false
      toast(t("Couldn't save the names: {error}", { error: t(err.message) }))
    }
  })
  box.append(suggestions, list, actions(save, skipButton(roomId, callId)))
  return box
}

function voicesOf(segments) {
  const voices = new Map()
  for (const { voice, text, startMs } of segments) {
    const seen = voices.get(voice) || { voice, said: '', startMs, lines: 0 }
    seen.lines++
    // the longest line says most about whose voice it is
    if (text.length > seen.said.length) Object.assign(seen, { said: text, startMs })
    voices.set(voice, seen)
  }
  return [...voices.values()].sort((a, b) => a.voice - b.voice)
}

function namesFor(roomId) {
  const me = getMe()?.key
  const people = (members.get(roomId) || [])
    .filter((person) => person.key !== me && person.name)
    .map((person) => person.name)
  return [...new Set([...namesIn(roomId), ...people])]
}

function skipButton(roomId, callId) {
  const skip = el('button', 'btn btn--quiet', t('Skip'))
  skip.type = 'button'
  skip.title = t('Keep the transcript as it is: everything said here counts as yours')
  skip.addEventListener('click', () => {
    drafts.delete(callId)
    afterCall.skipVoices(roomId, callId)
  })
  return skip
}

function actions(...buttons) {
  const row = el('div', 'actions notes-voices__actions')
  row.append(...buttons)
  return row
}
