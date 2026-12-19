// What the rest of the system hears from the chat: native notifications for messages you
// aren't looking at, and the 'app-state' summary the menu bar and the Dock show.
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
// still loaded here, so every module loads in the order it did
import './files.js'
import { chirp } from '../../media/tones.js'
import { textOf } from './filewords.js'

const bridge = window.bridge
const MENTION_GAP = 10 * 1000 // ms between notifications of mentions in one muted room
let stateTimer = null
const mentioned = new Map() // room id -> when a muted room's mention last notified

// A message from someone else, in a room you're not looking at (or the window is in the back).
// One that mentions you notifies even when the room is muted or All messages is off, while
// Mentions is on, one every few seconds at most; never in a secure room, whose notifications
// never say who, where or what. Do not disturb silences everything
export function notify(room, message) {
  if (!bridge.notify || message.mine || room.name === null || settings.get('dnd')) return
  if (message.left) return // someone left: a line in the room, no news
  if (message.renamed !== undefined) return // the room renamed: its list says so
  if (message.pictured !== undefined) return // its picture changed: likewise
  if (message.asking !== undefined) return // Ask to join turned on or off: likewise
  if (message.recordingRule !== undefined) return // who can record calls: likewise
  const mention = !!message.mentionsMe && !room.secure && settings.get('mentions') !== false
  const quiet = isMuted(room) || settings.get('notifications') === false
  if (quiet && !(mention && mentionAllowed(room))) return
  const onScreen = chat.current === room && router.currentView() === 'main' && document.hasFocus()
  if (onScreen) return
  const author = authorOf(room, message)
  // the privacy screen is on: the notification says only that there's a message
  if (privacy.on()) {
    const title = message.poll && !room.secure ? t('New poll') : t('New message')
    bridge.notify({ roomId: room.id, title, body: '', silent: true })
    if (settings.get('sound') !== false) chirp()
    return
  }
  // A secure room's says nothing of who, where or what
  const secret = !!room.secure
  // A poll says who started it and asks its question (none in a secure room)
  if (!secret && typeof message.poll?.question === 'string') {
    bridge.notify({
      roomId: room.id,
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
    title: secret ? 'Capy' : who + ' · ' + room.name,
    body: secret
      ? t('New message in a secure room')
      : settings.get('previews') === false
        ? t('New message')
        : textOf(message),
    silent: true // Capy's own chirp instead of the system's sound, on the speaker you picked
  })
  if (settings.get('sound') !== false) chirp()
}

function mentionAllowed(room) {
  const now = Date.now()
  if (now - (mentioned.get(room.id) || 0) < MENTION_GAP) return false
  mentioned.set(room.id, now)
  return true
}

// Debounced: many messages at once make one update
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
    unread: roomOrder(listedRooms()) // as the sidebar lists them
      .filter((room) => !isMuted(room))
      .map((room) => ({
        roomId: room.id,
        // a secure room is never named there; the popover hides the others' names behind
        // the privacy screen itself, as the sidebar does, and the pointer or an arrow shows one
        name: room.secure ? t('Secure room') : room.name,
        look: roomLook(room),
        count: unreadCount(room)
      }))
      .filter((entry) => entry.count > 0),
    currentRoomId: current ? current.id : null,
    currentInvite: current ? current.invite : null,
    dnd: !!settings.get('dnd'),
    status: status.current(), // your status, for the menu bar
    privacy: privacy.on(), // the privacy screen, for the menu bar too
    rooms: rooms.size
  })
}
