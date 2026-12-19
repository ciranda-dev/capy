// The list of this account's devices as the worker last sent it: for Settings → Devices, Recovery words and Log
// out. Each device is read as the types it should be: a modified Capy of yours writes the list too, and one that
// isn't a device is a broken row
import * as bus from '../../bus.js'
import { attempt, listOf, numberOf, textOf } from '../../safe.js'
import { deviceLabel, isCode, labelPartsOf } from '../../device-label.js'

const MAX_DEVICES = 500 // a list longer than any account has is a peer's, not a person's

let devices = null // null until the worker says
const listeners = new Set()

bus.on('devices', (message) => {
  devices = listOf(message?.devices)
    .slice(0, MAX_DEVICES)
    .map((raw) => attempt(() => cleanDevice(raw), { broken: true }))
  for (const fn of listeners) attempt(() => fn(devices), null)
})

export function getDevices() {
  return devices
}

// fn(devices) at every new list; returns what stops it
export function onDevices(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function askDevices() {
  bus.send('get-devices')
}

// `name` is its label as this window says it (device-label.js: its type or the name you
// gave it, and its code), `code` and `nickname` what it's made of; `by`, the label of the device
// that added it
export function cleanDevice(raw) {
  if (!raw || typeof raw !== 'object') throw new TypeError('a device is not an object')
  const platform = textOf(raw.platform, 20)
  const code = isCode(raw.code) ? raw.code : ''
  const nickname = code ? textOf(raw.nickname, 40).trim() : ''
  const from = labelPartsOf(raw.byLabel)
  return {
    key: textOf(raw.key, 200),
    name: deviceLabel({ name: textOf(raw.name, 100), platform, code, nickname }),
    platform,
    code,
    nickname,
    at: numberOf(raw.at, null),
    seen: numberOf(raw.seen, null),
    opened: raw.opened === true,
    me: raw.me === true,
    // whether it keeps the 24 words (an older device does, by construction),
    // whether the words device linked it, who added it, whether it is a current device, and when
    // it said what it is
    words: raw.words !== false,
    linked: raw.linked === true,
    by: from ? deviceLabel(from) : raw.by ? textOf(raw.by, 100) : null,
    current: raw.current === true,
    since: numberOf(raw.since, null)
  }
}
