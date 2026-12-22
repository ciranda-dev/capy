export function modelOf(from, to) {
  return 'BERGAMOT_' + String(from).toUpperCase() + '_' + String(to).toUpperCase()
}

export function pairOf(name) {
  const match = /^BERGAMOT_([A-Z]{2,3})_([A-Z]{2,3})$/.exec(typeof name === 'string' ? name : '')
  if (!match || match[1] === match[2]) return null
  return { from: match[1].toLowerCase(), to: match[2].toLowerCase() }
}

export const WAITING_MAX = 20
export const KEPT_MAX = 200

export function baseOf(code) {
  if (typeof code !== 'string') return ''
  const base = code.trim().toLowerCase().split(/[-_]/)[0]
  return /^[a-z]{2,3}$/.test(base) ? base : ''
}

export function targetOf(picked, appLanguage) {
  return baseOf(picked) || baseOf(appLanguage) || 'en'
}

export function translatable(room, message) {
  if (!room || room.secure || !message || typeof message !== 'object') return false
  if (message.deleted || message.locked || message.refused) return false
  if (message.sticker || message.voice || message.clip || message.poll || message.meeting) {
    return false
  }
  if (message.left || message.renamed !== undefined || message.pictured !== undefined) return false
  if (message.joined || message.removed) return false
  if (message.asking !== undefined || message.recordingRule !== undefined) return false
  return typeof message.text === 'string' && message.text.trim() !== ''
}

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
  return { state: 'error', reason, retry: code !== 'no-pair' }
}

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
  const caption = captions === 'off' ? '' : baseOf(captions)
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

export function admit(list, job) {
  const next = [...list.filter((other) => other.id !== job.id), job]
  const dropped = next.length > WAITING_MAX ? next.splice(0, next.length - WAITING_MAX) : []
  return { list: next, dropped }
}
