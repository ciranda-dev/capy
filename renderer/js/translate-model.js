// Translating a message, the plan part, kept apart from the bubbles so it can be tested without a
// page: which messages offer Translate, into which language, what each answer of the AI worker
// (workers/qvac.js translate-message) shows, and which Bergamot models Settings lists. A
// translation is made on this computer and kept in this window's memory only: nothing here is sent,
// stored or indexed.

// The model constant for one way: BERGAMOT_EN_PT
export function modelOf(from, to) {
  return 'BERGAMOT_' + String(from).toUpperCase() + '_' + String(to).toUpperCase()
}

// Its two languages, or null for what isn't a Bergamot model's constant
export function pairOf(name) {
  const match = /^BERGAMOT_([A-Z]{2,3})_([A-Z]{2,3})$/.exec(typeof name === 'string' ? name : '')
  if (!match || match[1] === match[2]) return null
  return { from: match[1].toLowerCase(), to: match[2].toLowerCase() }
}

export const WAITING_MAX = 20 // translations waiting their turn; a 21st takes the oldest's place
export const KEPT_MAX = 200 // translations this window keeps, the oldest dropped

// 'pt-BR' → 'pt'; '' for what isn't a language code
export function baseOf(code) {
  if (typeof code !== 'string') return ''
  const base = code.trim().toLowerCase().split(/[-_]/)[0]
  return /^[a-z]{2,3}$/.test(base) ? base : ''
}

// The language messages are translated into: the last one picked on this device, or the app's
export function targetOf(picked, appLanguage) {
  return baseOf(picked) || baseOf(appLanguage) || 'en'
}

// Whether a message offers Translate: words someone wrote (a caption too), here and readable, in
// a room that isn't a secure one (no AI there). Not a sticker on its own, a voice or video
// message, a poll, nor a line Capy writes
export function translatable(room, message) {
  if (!room || room.secure || !message || typeof message !== 'object') return false
  if (message.deleted || message.locked || message.refused) return false
  if (message.sticker || message.voice || message.clip || message.poll || message.meeting) {
    return false
  }
  if (message.left || message.renamed !== undefined || message.pictured !== undefined) return false
  if (message.asking !== undefined || message.recordingRule !== undefined) return false
  return typeof message.text === 'string' && message.text.trim() !== ''
}

// A language as the app names it: its own name from the list (Português), or what Intl calls it
// in its own language for one the list doesn't have, or its code
export function languageName(code, list = []) {
  const base = baseOf(code)
  if (!base) return ''
  const found = list.find((language) => language?.id === base)
  if (found) return found.label
  try {
    return new Intl.DisplayNames([base], { type: 'language' }).of(base) || base
  } catch {
    return base
  }
}

// Of the models a translation needs and this computer lacks (1 or 2), the one to name: the one
// from the message's language when both are missing (the person gets one, then the other is
// said). { model, side: 'from' | 'to', language } or null
export function missingOf(models) {
  const pairs = (Array.isArray(models) ? models : [])
    .map((model) => ({ model, pair: pairOf(model) }))
    .filter((item) => item.pair)
  if (pairs.length === 0) return null
  const from = pairs.find((item) => item.pair.from !== 'en')
  if (from) return { model: from.model, side: 'from', language: from.pair.from }
  const to = pairs[0]
  return { model: to.model, side: 'to', language: to.pair.to }
}

// What an answer of the worker shows under the message: { state, … }
//   'done' { text, from }, 'same' { language }
//   'empty', 'language', 'no-model' { model, side, language }, 'error' { reason, retry }
//   null: nothing (a cancel, or a secure room's refusal)
export function stateOfResult(result, to) {
  if (!result || typeof result !== 'object') return { state: 'error', reason: '', retry: true }
  if (result.via === null) return { state: 'same', language: baseOf(result.from) || baseOf(to) }
  if (typeof result.text !== 'string') return { state: 'error', reason: '', retry: true }
  return { state: 'done', text: result.text, from: baseOf(result.from) }
}

export function stateOfError(error) {
  if (!error || error.cancelled) return null
  const code = typeof error.code === 'string' ? error.code : ''
  if (code === 'secure') return null
  if (code === 'empty') return { state: 'empty' }
  if (code === 'language') return { state: 'language' }
  if (code === 'no-model') {
    const missing = missingOf(error.models)
    if (missing) return { state: 'no-model', ...missing }
  }
  const reason = typeof error.message === 'string' ? error.message : ''
  // no model goes between the two: trying again changes nothing
  return { state: 'error', reason, retry: code !== 'no-pair' }
}

// Settings' rows: the target's model from English first (its own row, for the messages and
// captions), then each other language's into English. `list` the languages (their ids), `target`
// the messages' language and `captions` the captions' ('off' or a language).
// [{ model, kind: 'to' | 'from', language, mine }]
export function modelRows(list, target, captions = 'off') {
  const rows = []
  const seen = new Set()
  const add = (row) => {
    if (seen.has(row.model)) return
    seen.add(row.model)
    rows.push(row)
  }
  const to = baseOf(target)
  if (to && to !== 'en') add({ model: modelOf('en', to), kind: 'to', language: to, mine: true })
  const caption = captions === 'off' ? '' : baseOf(captions) // 'off': as they're said
  if (caption && caption !== 'en' && caption !== to) {
    add({ model: modelOf('en', caption), kind: 'to', language: caption, mine: false })
  }
  for (const id of list) {
    const language = baseOf(id)
    if (!language || language === 'en') continue
    add({ model: modelOf(language, 'en'), kind: 'from', language, mine: false })
  }
  return rows
}

// The mentions of the original message, found again in its translation in the same order: the
// same people lit where their '@name' is still as typed (a model may move it, never rename it)
export function mentionsIn(message, translated) {
  const text = typeof message?.text === 'string' ? message.text : ''
  const out = []
  let after = 0
  for (const mention of Array.isArray(message?.mentions) ? message.mentions : []) {
    const { key, start, end } = mention || {}
    if (typeof key !== 'string' || !Number.isInteger(start) || !Number.isInteger(end)) continue
    const token = text.slice(start, end)
    if (!token.startsWith('@') || token.length < 2) continue
    const at = translated.indexOf(token, after)
    if (at === -1) continue
    out.push({ key, start: at, end: at + token.length })
    after = at + token.length
  }
  return out
}

// A translation asked for: the waiting list with it at its end, the oldest waiting one dropped
// past WAITING_MAX. { list, dropped }
export function admit(list, job) {
  const next = [...list.filter((other) => other.id !== job.id), job]
  const dropped = next.length > WAITING_MAX ? next.splice(0, next.length - WAITING_MAX) : []
  return { list: next, dropped }
}
