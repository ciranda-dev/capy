import * as bus from '../../bus.js'
import { attempt, listOf, numberOf, textOf } from '../../safe.js'
import { deviceLabel, isCode, labelPartsOf } from '../../device-label.js'

const MAX_DEVICES = 500

let devices = null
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

export function onDevices(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function askDevices() {
  bus.send('get-devices')
}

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
    words: raw.words !== false,
    linked: raw.linked === true,
    by: from ? deviceLabel(from) : raw.by ? textOf(raw.by, 100) : null,
    current: raw.current === true,
    since: numberOf(raw.since, null)
  }
}
