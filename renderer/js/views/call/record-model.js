export const MIMES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'audio/webm;codecs=opus'
]

const SILENT = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8']

export const RULES = ['everyone', 'admins', 'owner']

const GAP = 8

export function pickMime(isSupported) {
  return MIMES.find((mime) => isSupported(mime)) || null
}

export function takeMime(isSupported, { video, audio }) {
  const wanted = video && audio ? MIMES.slice(0, 2) : video ? SILENT : audio ? MIMES.slice(2) : []
  return wanted.find((mime) => isSupported(mime)) || null
}

export function isTake(recording) {
  return recording?.source === 'camera' || recording?.source === 'screen'
}

export function layoutTiles(tiles, width, height) {
  const main = tiles.findIndex((tile) => tile.main)
  const frame = { x: 0, y: 0, w: width, h: height }
  if (main === -1 || tiles.length === 1) return cells(tiles.length, frame)
  const side = Math.round(width / 4)
  const strip = cells(tiles.length - 1, { x: width - side, y: 0, w: side, h: height }, 1)
  const big = { x: 0, y: 0, w: width - side - GAP, h: height }
  return tiles.map((tile, i) => (i === main ? big : strip[i < main ? i : i - 1]))
}

function cells(count, box, cols = Math.ceil(Math.sqrt(count))) {
  const rows = Math.ceil(count / cols)
  const w = (box.w - GAP * (cols - 1)) / cols
  const h = (box.h - GAP * (rows - 1)) / rows
  return Array.from({ length: count }, (_, i) => ({
    x: box.x + (i % cols) * (w + GAP),
    y: box.y + Math.floor(i / cols) * (h + GAP),
    w,
    h
  }))
}

export function recordingNote(people, t) {
  const me = people.some((person) => person.me && person.recording)
  const names = people
    .filter((person) => !person.me && person.recording)
    .map((person) => person.name)
  if (names.length === 0) return me ? t('You’re recording') : ''
  const list = names.join(', ')
  if (me) return t('You and {names} are recording', { names: list })
  return names.length === 1
    ? t('{name} is recording', { name: list })
    : t('{names} are recording', { names: list })
}

export function refused(current, { request, roomId, id, source }) {
  if (!current || current.roomId !== roomId) return null
  if (request === 'recording-start') return !current.id && !isTake({ source }) ? 'start' : null
  if (!current.id || id !== current.id) return null
  if (request === 'recording-end') return 'end'
  if (request === 'recording-discard' && current.cancelled) return 'end'
  return null
}

export function studioNote(people, t) {
  const me = people.some((person) => person.me && person.studio)
  const names = people.filter((person) => !person.me && person.studio).map((person) => person.name)
  if (names.length === 0) return me ? t('You’re recording in studio mode') : ''
  const list = names.join(', ')
  if (me) return t('You and {names} are recording in studio mode', { names: list })
  return names.length === 1
    ? t('{name} is recording in studio mode', { name: list })
    : t('{names} are recording in studio mode', { names: list })
}

export function callNote(people, t) {
  const others = people.map((person) => (person.studio ? { ...person, recording: false } : person))
  return [studioNote(people, t), recordingNote(others, t)].filter(Boolean).join(' · ')
}

export function ruleOf(message) {
  return {
    who: RULES.includes(message?.who) ? message.who : 'everyone',
    mayRecord: message?.mayRecord === true,
    mayChange: message?.mayChange === true
  }
}

export function ruleOptions(t) {
  return [
    { value: 'everyone', label: t('Everyone') },
    { value: 'admins', label: t('Owner and admins') },
    { value: 'owner', label: t('Only the owner') }
  ]
}

export function refusal(who, t) {
  return who === 'owner'
    ? t('Only the room’s owner can record its calls')
    : t('Only the room’s owner and admins can record its calls')
}
