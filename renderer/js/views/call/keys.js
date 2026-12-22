import * as events from '../../events.js'
import * as settings from '../../settings.js'
import { muteShortcut, talkKey, shortcutNames } from '../../keys.js'
import { toast } from '../../ui/toast.js'
import { t } from '../../i18n.js'
import { report } from '../../safe.js'
import { roomId } from '../call.js'
import { flipMic, holdToTalk } from './mic.js'

const bridge = window.bridge
let keys = { mute: 'off', talk: 'off' }
const told = new Set()

async function syncKeys() {
  if (!bridge?.callKeys) return
  const talking = settings.get('pushToTalk') === true
  const wanted = roomId ? { mute: muteShortcut(), talk: talking ? talkKey() : null } : null
  const next = await bridge.callKeys(wanted).catch((err) => {
    report(err)
    return null
  })
  if (!next) return
  keys = next
  const once = (what) => !told.has(what) && told.add(what)
  if (keys.mute === 'taken' && once('taken:' + muteShortcut())) {
    toast(
      t(
        'Another app uses {keys}, so the mute shortcut is off. Pick other keys in Settings → Audio & video.',
        {
          keys: shortcutNames(muteShortcut()).join(' ')
        }
      )
    )
  }
  if (keys.talk === 'window' && once('window')) {
    toast(t('Push to talk works only while Capy is in front on this computer.'))
  }
  if (keys.talk === 'permission' && once('permission')) {
    toast(
      t(
        'Push to talk works only while Capy is in front until you allow it in Settings → Audio & video.'
      )
    )
  }
}

export function mountKeys() {
  syncKeys()
  events.on('call-state', syncKeys)
  for (const key of ['muteShortcut', 'pushToTalk', 'talkKey']) settings.onChange(key, syncKeys)
  window.addEventListener('focus', () => {
    if (keys.talk === 'permission') syncKeys()
  })
  bridge?.onCallKey?.(({ action, down } = {}) => {
    if (action === 'mute') flipMic()
    if (action === 'talk') holdToTalk(down === true)
  })
  // also heard in the window, for when the global hook can't (no Accessibility, Wayland, no hook)
  const inWindow = (down) => (event) => {
    if (settings.get('pushToTalk') !== true) return
    if (event.code === talkKey()) holdToTalk(down)
  }
  document.addEventListener('keydown', inWindow(true))
  document.addEventListener('keyup', inWindow(false))
  window.addEventListener('blur', () => {
    if (keys.talk !== 'on') holdToTalk(false)
  })
}
