import * as settings from './settings.js'
import { here as translationModels } from './nmt-models.js'
import { MODELS, KEYS, ROOM, knows, tooBig, sizeOf } from './ai-models.js'
import { lastKnownStatus, status } from './ai.js'

export function downloaded(kind) {
  const list = lastKnownStatus()?.[kind]?.downloaded
  return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []
}

export function picked(kind) {
  const list = MODELS[kind] || []
  const here = downloaded(kind)
  const stored = settings.get(KEYS[kind])
  const kept = list.find((model) => model.id === stored && here.includes(model.id))
  if (kept) return kept
  const byDefault = list.find((model) => model.default && here.includes(model.id))
  if (byDefault) return byDefault
  return list.find((model) => here.includes(model.id)) || null
}

export function used(kind) {
  const model = picked(kind)
  if (kind !== 'asr' || knows(model, settings.get('speechLanguage'))) return model
  const here = downloaded(kind)
  const whispers = MODELS.asr.filter((entry) => !entry.languages && here.includes(entry.id))
  return whispers.find((entry) => entry.default) || whispers[0] || model
}

export function hasModel(kind) {
  return !!picked(kind)
}

export function noModel(kind) {
  return !!lastKnownStatus() && !hasModel(kind)
}

export async function ready(kind) {
  if (hasModel(kind)) return true
  if (lastKnownStatus()) return false
  try {
    await status()
  } catch {}
  return hasModel(kind)
}

export function modelOf(kind) {
  const list = MODELS[kind]
  const id = settings.get(KEYS[kind])
  return (
    used(kind) ||
    list.find((model) => model.id === id) ||
    list.find((model) => model.default) ||
    list[0]
  )
}

export function fitOf(id) {
  return lastKnownStatus()?.fit?.[id] ?? null
}

export function modelIds() {
  return [...MODELS.asr, ...MODELS.llm].map((model) => model.id).concat(translationModels())
}

export function roomFits() {
  const model = MODELS.asr.find((entry) => entry.id === ROOM.model)
  if (!knows(model, settings.get('speechLanguage'))) return false
  const fit = fitOf(ROOM.model)
  if (fit && fit.verdict !== 'unknown') return fit.verdict !== 'too-large'
  const memory = lastKnownStatus()?.memory
  return Number.isFinite(memory) && !tooBig({ memory: ROOM.memory }, memory)
}

export function roomDownload() {
  const here = downloaded('asr')
  const model = MODELS.asr.find((entry) => entry.id === ROOM.model)
  return (
    (here.includes(ROOM.model) ? 0 : sizeOf(model)) +
    (here.includes(ROOM.diarizer) ? 0 : ROOM.diarizerSize)
  )
}

export function inCallWeight(model = picked('llm')) {
  if (!model) return null
  const fit = fitOf(model.id)
  if (fit && fit.verdict !== 'unknown') {
    if (fit.verdict === 'too-large') return 'free'
    return fit.verdict === 'tight' && fit.beside === 'asr' ? 'beside' : null
  }
  return tooBig(model, lastKnownStatus()?.memory) ? 'half' : null
}
