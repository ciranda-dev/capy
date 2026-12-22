import * as events from '../../events.js'
import * as settings from '../../settings.js'
import * as router from '../../router.js'
import * as status from '../../status.js'
import * as privacy from '../../privacy.js'
import { getMe } from '../../me.js'
import { t } from '../../i18n.js'
import {
  chat,
  rooms,
  listedRooms,
  roomOrder,
  roomLook,
  unreadCount,
  isMuted,
  peersOnline,
  authorOf
} from './state.js'
import './files.js'
import { chirp } from '../../media/tones.js'
import { textOf } from './filewords.js'

const bridge = window.bridge
const MENTION_GAP = 10 * 1000
let stateTimer = null
const mentioned = new Map()

export function notify(room, message) {
  if (!bridge.notify || message.mine || room.name === null || settings.get('dnd')) return
  if (message.left || message.joined || message.removed) return
  if (message.renamed !== undefined) return
  if (message.pictured !== undefined) return
  if (message.asking !== undefined) return
  if (message.recordingRule !== undefined) return
  if (message.comment) return
  const mention = !!message.mentionsMe && !room.secure && settings.get('mentions') !== false
  const quiet = isMuted(room) || settings.get('notifications') === false
  if (quiet && !(mention && mentionAllowed(room))) return
  const onScreen = chat.current === room && router.currentView() === 'main' && document.hasFocus()
  if (onScreen) return
  const author = authorOf(room, message)
  if (privacy.on()) {
    const title = message.poll && !room.secure ? t('New poll') : t('New message')
    bridge.notify({ roomId: room.id, until: message.id, title, body: '', silent: true })
    if (settings.get('sound') !== false) chirp()
    return
  }
  const secret = !!room.secure
  if (!secret && typeof message.poll?.question === 'string') {
    bridge.notify({
      roomId: room.id,
      until: message.id,
      title: t('{name} started a poll', { name: author.name || t('Someone') }) + ' · ' + room.name,
      body: settings.get('previews') === false ? t('New poll') : message.poll.question,
      silent: true
    })
    if (settings.get('sound') !== false) chirp()
    return
  }
  const who = mention
    ? t('{name} mentioned you', { name: author.name || t('Someone') })
    : author.name || t('Someone')
  bridge.notify({
    roomId: room.id,
    until: message.id,
    title: secret ? 'Capy' : who + ' · ' + room.name,
    body: secret
      ? t('New message in a secure room')
      : settings.get('previews') === false
        ? t('New message')
        : textOf(message),
    silent: true
  })
  if (settings.get('sound') !== false) chirp()
}

function mentionAllowed(room) {
  const now = performance.now()
  if (now - (mentioned.get(room.id) ?? -Infinity) < MENTION_GAP) return false
  mentioned.set(room.id, now)
  return true
}

export function publishState() {
  clearTimeout(stateTimer)
  stateTimer = setTimeout(sendState, 250)
}

function sendState() {
  const me = getMe()
  const peers = peersOnline()
  const current = chat.current
  events.emit('app-state', {
    me: me ? { name: me.name, tag: me.tag, look: me.look } : null,
    peers,
    connected: peers > 0,
    unread: roomOrder(listedRooms())
      .filter((room) => !isMuted(room))
      .map((room) => ({
        roomId: room.id,
        name: room.secure ? t('Secure room') : room.name,
        look: roomLook(room),
        count: unreadCount(room)
      }))
      .filter((entry) => entry.count > 0),
    currentRoomId: current ? current.id : null,
    currentInvite: current ? current.invite : null,
    dnd: !!settings.get('dnd'),
    status: status.current(),
    privacy: privacy.on(),
    rooms: rooms.size
  })
}
