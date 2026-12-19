// What every screen calls one of your devices (the worker's devices.deviceLabel, put together
// here so its words are the window's): its type and a short code from its writer key in the
// account, "Mac · i1hp55", or the name you gave it in Settings → Devices and the code, "Work
// laptop · i1hp55". Never the computer's or the phone's own name, which says whose it is. The
// types are products' names, written the same in every language; only one of no type Capy knows
// is t('Device'). The worker sends { name, platform, code, nickname }: `name` is its label as the
// worker wrote it, shown only when it gives no code (an older worker)
import { t } from './i18n.js'

const TYPES = { darwin: 'Mac', win32: 'Windows', linux: 'Linux', ios: 'iPhone', android: 'Android' }
const CODE = /^[ybndrfg8ejkmcpqxot1uwisza345h769]{6}$/ // z32, as the worker cuts it
const MAX = 40 // characters of a name you give a device (limits.TEXT.deviceName)

export function isCode(code) {
  return typeof code === 'string' && CODE.test(code)
}

// "Mac", "iPhone" (its simulator too), "Windows", "Linux", "Android", else t('Device')
export function typeName(platform) {
  const id = typeof platform === 'string' ? platform : ''
  if (id.startsWith('ios')) return TYPES.ios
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

// What a device's label is made of, as the worker sends it beside a label ({ platform, code,
// nickname }), read as the types it should be; null for what isn't one
export function labelPartsOf(raw) {
  if (!raw || typeof raw !== 'object' || !isCode(raw.code)) return null
  return {
    platform: textIn(raw.platform, 20),
    code: raw.code,
    nickname: textIn(raw.nickname, MAX)
  }
}
