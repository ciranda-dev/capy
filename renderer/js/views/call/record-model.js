// Recording a call, the parts that need no page: the format MediaRecorder gets, where each tile
// goes on the recording's frame, the banner's words and the room rule's options. Pure, so
// test/call-record.js runs it; `t` is passed in.

export const MIMES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'audio/webm;codecs=opus'
]

export const RULES = ['everyone', 'admins', 'owner']

const GAP = 8

// The first of MIMES this computer records, or null
export function pickMime(isSupported) {
  return MIMES.find((mime) => isSupported(mime)) || null
}

// [{ main }] -> [{ x, y, w, h }] in the same order: a shared screen or PDF (main) takes the frame
// with everyone else in a column beside it, else a grid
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

// The banner over the call from its people ([{ me, recording, name }]), '' while nobody records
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

// What a worker's refusal ({ request, roomId }) does to this window's recording: 'start' when its
// start failed, 'end' when its end did (deleted meanwhile, say) or the discard of a start called
// off did, else null
export function refused(current, { request, roomId }) {
  if (!current || current.roomId !== roomId) return null
  if (request === 'recording-start' && !current.id) return 'start'
  if (request === 'recording-end' && current.id) return 'end'
  if (request === 'recording-discard' && current.id && current.cancelled) return 'end'
  return null
}

// The worker's 'recording-rule', each field as the window reads it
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

// Why the Record button is off for you under the room's rule
export function refusal(who, t) {
  return who === 'owner'
    ? t('Only the room’s owner can record its calls')
    : t('Only the room’s owner and admins can record its calls')
}
