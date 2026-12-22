import * as settings from './settings.js'
import { t } from './i18n.js'

const platform = window.bridge?.platform
const mac = platform === 'darwin'
export const MUTE = mac ? 'Control+Shift+M' : 'Control+Alt+Shift+M'
export const TALK = mac ? 'MetaRight' : 'ControlRight'
const SIDED = /^(Control|Alt|Shift|Meta)(Left|Right)$/
// Right Alt is AltGr, and ⌥ types characters on a Mac
const TALKS = /^(Control|Meta)Right$/
const FUNCTION = /^F([1-9]|1\d|2[0-4])$/
const NAMES = mac
  ? { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘', Meta: '⌘' }
  : {
      Control: 'Ctrl',
      Alt: 'Alt',
      Shift: 'Shift',
      Super: platform === 'win32' ? 'Win' : 'Super',
      Meta: platform === 'win32' ? 'Win' : 'Super'
    }

// '' is off; never set is this computer's default
export function muteShortcut() {
  const value = settings.get('muteShortcut')
  return typeof value === 'string' ? value : MUTE
}

export function talkKey() {
  return settings.get('talkKey') || TALK
}

export function shortcutNames(accelerator) {
  return accelerator.split('+').map((part) => NAMES[part] || part)
}

export function talkName(code) {
  const sided = SIDED.exec(code)
  if (!sided) return code
  const key = NAMES[sided[1]]
  return sided[2] === 'Right' ? t('Right {key}', { key }) : t('Left {key}', { key })
}

export function shortcutOf(event) {
  const code = String(event.code || '')
  const key =
    /^Key([A-Z])$/.exec(code)?.[1] ||
    /^Digit(\d)$/.exec(code)?.[1] ||
    (FUNCTION.test(code) ? code : null)
  if (!key) return null
  const parts = []
  if (event.ctrlKey) parts.push('Control')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  if (event.metaKey) parts.push(mac ? 'Command' : 'Super')
  // ⌥ or Alt with a letter types a character, and Ctrl or ⌘ alone is every app's copy or save
  const free = (event.ctrlKey || event.metaKey) && parts.length >= 2
  if (!free && !FUNCTION.test(code)) return null
  return [...parts, key].join('+')
}

export function talkKeyOf(event) {
  const code = String(event.code || '')
  return TALKS.test(code) || FUNCTION.test(code) ? code : null
}
