// Before joining: the lobby in the call's pane, the ring and Ask to join
import * as events from '../../events.js'
import * as router from '../../router.js'
import { toast } from '../../ui/toast.js'
import { mountRing, lobbyOpened } from './ring.js'
import { fullOf, fullText } from './limit.js'
import { openLobby } from './lobby.js'
import { secureOf, setShown, someoneElseOnline, startAloneNote } from '../chat/secure.js'
import { t } from '../../i18n.js'
import {
  mountAsks,
  onAsks,
  myAsk,
  unlinkedSince,
  ask as sendAsk,
  joinMode,
  cancelAsk
} from './asks.js'
import { roomId, scheduleRender, show, root, open } from '../call.js'
import { announce } from './guests.js'
import { who, rooms, devices, holdsYou, othersIn, members, hostsOf } from './people.js'

export let lobby = null // before joining: { roomId, handle }

export function mountJoin() {
  mountRing({
    join: (id) => prepare(id),
    who,
    roomName: (id) => rooms.get(id)?.name || t('A room'),
    lobby: (id) => lobby?.roomId === id, // no ring over a call whose lobby is open
    joinMode: (id) => joinMode(id)
  })
  // Ask to join: who asks (to the owner and the admins), and where your own ask stands
  mountAsks({
    inCall: (id) => id === roomId || (devices.get(id) || []).length > 0,
    who,
    roomName: (id) => rooms.get(id)?.name || t('A room'),
    announce,
    holds: (id) => holdsYou(id)
  })
  onAsks(({ roomId: id, kind }) => {
    if (kind === 'mine' && lobby?.roomId === id) lobby.handle?.answered(myAsk(id) || {})
    if (kind === 'asks' && lobby?.roomId === id) lobby.handle?.update(othersIn(id))
    if (id === roomId) scheduleRender()
  })
}

// The call you're in, if any, goes on behind the lobby until you join this one
export function prepare(id, { camera: withCamera, meeting = null } = {}) {
  if (roomId === id) return show()
  // every way to start a call comes through here: a secure room's isn't started alone
  if (secureOf(id) && othersIn(id).length === 0 && !someoneElseOnline(members.get(id) || [])) {
    toast(startAloneNote())
    return
  }
  const full = fullOf(id)
  if (full) return toast(fullText(full))
  closeLobby()
  const secure = secureOf(id)
  setShown('lobby', id)
  const handle = openLobby(root, {
    room: rooms.get(id) || {},
    people: othersIn(id),
    camera: withCamera,
    meeting,
    secure,
    members: () => (members.get(id) || []).filter((person) => !person.me),
    asking: secure
      ? null
      : {
          on: () => rooms.get(id)?.askToJoin === true,
          applies: () => holdsYou(id),
          deniedFor: () => joinMode(id).left,
          hosts: () => hostsOf(id),
          heard: () => myAsk(id)?.heard === true,
          asked: () => myAsk(id)?.asking ?? null,
          unlinkedSince: () => unlinkedSince(id),
          send: () => sendAsk(id),
          cancel: () => cancelAsk(id)
        },
    onJoin(media) {
      const full = fullOf(id) // it filled up while you were in the lobby
      if (full) return toast(fullText(full))
      closeLobby({ handedOver: true })
      open(id, media, meeting)
    },
    onCancel() {
      closeLobby()
      if (roomId) return show() // back to the call you're in
      events.emit('sidebar', { restore: true })
      router.setPane('chat')
    }
  })
  lobby = { roomId: id, handle }
  lobbyOpened(id) // the call rings no more here
  router.setPane('call')
  events.emit('sidebar', { collapsed: true, temporary: true })
}

export function closeLobby(options) {
  if (!lobby) return
  lobby.handle.close(options)
  lobby = null
  setShown('lobby', null)
}
