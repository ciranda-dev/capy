import * as events from '../../events.js'
import * as router from '../../router.js'
import * as settings from '../../settings.js'
import { startMic } from '../../media/mic.js'
import { toast } from '../../ui/toast.js'
import { mountRing, lobbyOpened } from './ring.js'
import { fullOf, fullText } from './limit.js'
import { openLobby, MIC_ERRORS } from './lobby.js'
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

export let lobby = null
let droppingIn = null

export function mountJoin() {
  mountRing({
    join: (id) => prepare(id),
    who,
    roomName: (id) => rooms.get(id)?.name || t('A room'),
    lobby: (id) => lobby?.roomId === id,
    joinMode: (id) => joinMode(id)
  })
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

export function prepare(id, { camera: withCamera, meeting = null, huddle = false } = {}) {
  if (roomId === id) return show()
  if (droppingIn === id) return
  if (secureOf(id) && othersIn(id).length === 0 && !someoneElseOnline(members.get(id) || [])) {
    toast(startAloneNote())
    return
  }
  const full = fullOf(id)
  if (full) return toast(fullText(full))
  closeLobby()
  if (huddle && !roomId && joinMode(id).mode === 'join') return dropIn(id)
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
      const full = fullOf(id)
      if (full) return toast(fullText(full))
      closeLobby({ handedOver: true })
      open(id, media, meeting)
    },
    onCancel() {
      closeLobby()
      if (roomId) return show()
      events.emit('sidebar', { restore: true })
      router.setPane('chat')
    }
  })
  lobby = { roomId: id, handle }
  lobbyOpened(id)
  router.setPane('call')
  events.emit('sidebar', { collapsed: true, temporary: true })
}

// no lobby, so the mic choice the lobby last saved
async function dropIn(id) {
  droppingIn = id
  let mic = null
  try {
    if (settings.get('joinWithMic') !== false) mic = await startMic(() => {})
  } catch (err) {
    toast(MIC_ERRORS[err.name] || t("Couldn't open the microphone."))
  } finally {
    droppingIn = null
  }
  const full = fullOf(id)
  if (roomId !== null || full || lobby || joinMode(id).mode !== 'join') {
    mic?.stop()
    if (roomId === id) return show()
    if (full) toast(fullText(full))
    return
  }
  open(id, { mic, audioOnly: settings.get('audioOnly') === true }, null, { huddle: true })
}

export function closeLobby(options) {
  if (!lobby) return
  lobby.handle.close(options)
  lobby = null
  setShown('lobby', null)
}
