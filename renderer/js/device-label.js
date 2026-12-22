import { t } from './i18n.js'

const TYPES = {
  darwin: 'Mac',
  win32: 'Windows',
  linux: 'Linux',
  ios: 'iPhone',
  android: 'Android',
  watchos: 'Watch'
}
const CODE = /^[ybndrfg8ejkmcpqxot1uwisza345h769]{6}$/
const MAX = 40

export function isCode(code) {
  return typeof code === 'string' && CODE.test(code)
}

export function isWatch(platform) {
  return typeof platform === 'string' && platform.startsWith('watchos')
}

export function typeName(platform) {
  const id = typeof platform === 'string' ? platform : ''
  if (id.startsWith('ios')) return TYPES.ios
  if (isWatch(id)) return TYPES.watchos
  return Object.prototype.hasOwnProperty.call(TYPES, id) ? TYPES[id] : t('Device')
}

function textIn(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function deviceLabel(device) {
  const nickname = textIn(device?.nickname, MAX)
  if (isCode(device?.code)) return (nickname || typeName(device.platform)) + ' · ' + device.code
  return textIn(device?.name, 100) || t('Unnamed device')
}

export function labelPartsOf(raw) {
  if (!raw || typeof raw !== 'object' || !isCode(raw.code)) return null
  return {
    platform: textIn(raw.platform, 20),
    code: raw.code,
    nickname: textIn(raw.nickname, MAX)
  }
}
