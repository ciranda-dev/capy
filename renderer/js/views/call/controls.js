import * as bus from '../../bus.js'
import * as settings from '../../settings.js'
import { getMe } from '../../me.js'
import { icon } from '../../ui/icons.js'
import { showTip } from '../../ui/soon.js'
import { toast } from '../../ui/toast.js'
import { showMenu, closeMenu } from '../chat/popups.js'
import { listDevices, chosen, choose, cameraOf } from '../../media/devices.js'
import * as backdrop from '../../media/backdrop.js'
import { openPopover as openBackdrop } from '../../ui/backdrop.js'
import { chime, applySpeaker } from '../../media/tones.js'
import { revealFold } from './agenda.js'
import { markButton } from './marks.js'
import { canReact, openReactions } from './reactions.js'
import { secureOf } from '../chat/secure.js'
import { attempt, report } from '../../safe.js'
import { t, rtl, lang } from '../../i18n.js'
import { startRecording, stopRecording, recordingIn, ruleFor } from './record.js'
import { callNote, refusal } from './record-model.js'
import { studioIn, studioHost, startStudio, stopStudio, joinStudio, leaveStudio } from './studio.js'
import { roomId, leave, floats, el, BAR_BUTTON, render, root, deck } from '../call.js'
import {
  cameraButton,
  screenStream,
  toggleScreen,
  camera,
  switchCamera,
  audioOnly,
  setAudioOnly,
  AUDIO_ONLY_TIP,
  soundOffered,
  soundPaused,
  sharingSound,
  soundStream,
  pauseSound
} from './camera.js'
import { canvasOpen, canvasActivity, toggleCanvas } from './canvas-notes.js'
import { announce } from './guests.js'
import { micButton, player, soundPlayer, mic, switchMic } from './mic.js'
import {
  calls,
  amOwner,
  removing,
  myHand,
  tileOf,
  nameOf,
  hands,
  callMoment,
  rooms,
  people
} from './people.js'
import { showTab } from './side-panel.js'
import { onPanelScroll } from './transcript.js'

let backdropPopover = null
export const recorders = new Set()
let studioAsk = null
const studioDeclined = new Set()
export let closeReactions = null

export function hangUp(anchor) {
  const others = (calls.get(roomId) || []).filter((person) => !person.me)
  if (!amOwner() || others.length === 0) return leave()
  const id = roomId
  showMenu(
    anchor,
    [
      { label: t('Leave call'), run: () => leave() },
      { label: endLabel(id), danger: true, run: () => endForEveryone(id) }
    ],
    { above: true }
  )
}

function endLabel(id) {
  return secureOf(id) ? t('End call and erase the room') : t('End call for everyone')
}

function endForEveryone(id) {
  bus.send('end-call', { roomId: id })
  leave({ tell: false, toChat: true })
}

export function ownerMenu(anchor, person, label) {
  const id = roomId
  const control = (action, done) => {
    bus.send('call-control', { roomId: id, key: person.key, action })
    if (action === 'remove') removing.set(id + ' ' + person.key, label)
    else toast(done)
  }
  const items = [
    {
      label: t('Mute'),
      run: () => control('mute', t('Asked {name}’s Capy to mute them', { name: label }))
    }
  ]
  if (person.handAt !== null && person.handAt !== undefined) {
    items.push({
      label: t('Lower hand'),
      run: () => control('lower', t('Asked {name}’s Capy to lower their hand', { name: label }))
    })
  }
  items.push({ label: t('Remove from call'), danger: true, run: () => control('remove') })
  const menu = showMenu(anchor, items)
  const box = anchor.getBoundingClientRect()
  const edge = rtl ? box.left : box.right - menu.offsetWidth
  menu.style.left = Math.max(8, Math.min(edge, window.innerWidth - menu.offsetWidth - 8)) + 'px'
  menu.style.top = Math.min(box.bottom + 6, window.innerHeight - menu.offsetHeight - 8) + 'px'
}

export function setHand(up) {
  if (!roomId) return
  bus.send('hand', { roomId, up })
}

function toggleReactions(button) {
  if (closeReactions) {
    closeReactions()
    return
  }
  const id = roomId
  closeReactions = openReactions(button, {
    hand: myHand(),
    onReact(emoji) {
      if (!canReact()) return false
      bus.send('react', { roomId: id, emoji })
      const me = getMe()
      if (me) floats.float(tileOf(me.key), emoji, t('You'))
      return true
    },
    onHand: (up) => setHand(up),
    onClose: () => {
      closeReactions = null
    }
  })
}

export function syncRecorders(list) {
  // one key per activity, so recording on top of telling voices apart is told too
  const keys = list.flatMap((person) =>
    ['recording', 'studio', 'voices']
      .filter((activity) => person[activity])
      .map((activity) => person.key + ':' + activity)
  )
  const started = keys.some((key) => !recorders.has(key))
  recorders.clear()
  for (const key of keys) recorders.add(key)
  if (!started) return
  chime('record')
  announce(recordingBanner())
}

export function recordingBanner() {
  const people = (calls.get(roomId) || []).map((person) => ({
    me: person.me,
    recording: person.recording,
    studio: person.studio,
    voices: person.voices,
    name: person.me ? '' : nameOf(person.key)
  }))
  return callNote(people, t, lang)
}

export function syncStudio(list) {
  if (secureOf(roomId)) return
  const hosts = list.filter((person) => person.studio && !person.me).map((person) => person.key)
  for (const key of studioDeclined) if (!hosts.includes(key)) studioDeclined.delete(key)
  const host = studioHost()
  if (host && host !== getMe()?.key && !hosts.includes(host)) leaveStudio()
  if (studioAsk && !hosts.includes(studioAsk)) studioAsk = null
  if (!studioAsk && !studioHost()) studioAsk = hosts.find((key) => !studioDeclined.has(key)) || null
}

export function forgetStudioAsks() {
  studioAsk = null
  studioDeclined.clear()
}

export function studioNote() {
  if (!studioAsk) return null
  const host = studioAsk
  const name = nameOf(host)
  const note = el('div', 'call__note call__note--studio')
  note.setAttribute('role', 'alert')
  const text = el('span', 'call__note-text')
  text.append(
    el('strong', 'call__note-title', t('{name} started a studio recording', { name })),
    el(
      'span',
      '',
      t(
        'Your camera and microphone are recorded on this computer at full quality, and each recording is sent to {name} as soon as it ends.',
        { name }
      )
    )
  )
  const yes = el('button', 'btn btn--sm btn--primary call__note-btn', t('Record my side'))
  yes.type = 'button'
  yes.addEventListener('click', () => {
    studioAsk = null
    joinStudio(roomId, host)
  })
  const no = el('button', 'btn btn--sm btn--quiet call__note-btn', t('Not now'))
  no.type = 'button'
  no.addEventListener('click', () => {
    studioDeclined.add(host)
    studioAsk = null
    render()
  })
  note.append(icon('record'), text, yes, no)
  return note
}

function reactButton() {
  const up = myHand()
  const button = el('button', BAR_BUTTON + ' call__react' + (up ? ' is-on' : ''))
  const mine = up ? hands().find((person) => person.me) : null
  if (mine) {
    const badge = el('span', 'btn__badge call__badge', String(mine.n))
    badge.setAttribute('aria-hidden', 'true')
    button.append(badge)
  }
  button.type = 'button'
  button.setAttribute(
    'aria-label',
    up ? t('Reactions (your hand is up)') : t('Reactions and raise hand')
  )
  button.setAttribute('aria-haspopup', 'menu')
  button.setAttribute('aria-expanded', 'false')
  button.title = t('Reactions and raise hand')
  button.append(icon(up ? 'hand' : 'smilePlus'))
  button.addEventListener('click', () => toggleReactions(button))
  return button
}

export function controlsBar() {
  const controls = el('div', 'call__controls')
  const end = el(
    'button',
    'btn btn--icon btn--round btn--xl btn--hangup btn--wide call__control call__leave'
  )
  end.type = 'button'
  end.setAttribute('aria-label', t('Leave call'))
  end.title = t('Leave call')
  end.append(icon('phoneOff'))
  end.addEventListener('click', () => hangUp(end))
  const micControl = withDevices(micButton(), 'mic')
  const cameraControl = withDevices(cameraButton(), 'camera')
  if (secureOf(roomId)) {
    controls.append(micControl, cameraControl, reactButton(), moreButton(), end)
  } else {
    controls.append(
      micControl,
      cameraControl,
      shareButton(),
      ...[attempt(recordControl, null)].filter(Boolean),
      reactButton(),
      markButton('decision', { roomId, moment: callMoment, onChange: render }),
      markButton('task', { roomId, moment: callMoment, onChange: render }),
      moreButton(),
      end
    )
  }
  return controls
}

function moreButton() {
  const button = el('button', BAR_BUTTON + ' call__overflow')
  button.type = 'button'
  button.setAttribute('aria-label', t('More in the call'))
  button.title = t('More in the call')
  button.setAttribute('aria-haspopup', 'menu')
  button.append(icon('more'))
  button.addEventListener('click', () => moreMenu(button))
  return button
}

function moreMenu(anchor) {
  const id = roomId
  const items = []
  if (!secureOf(id)) {
    const on = settings.get('captions') === true
    items.push({
      label: t('Captions'),
      icon: 'captions',
      checked: on,
      className: 'call-more__captions',
      ariaLabel: on ? t('Turn off captions') : t('Turn on captions'),
      run: () => settings.set('captions', !on)
    })
  }
  if (!secureOf(id)) {
    items.push({
      label: t('Breakout rooms'),
      icon: 'users',
      className: 'call-more__breakout',
      run: () => {
        showTab('agenda')
        attempt(() => revealFold(id, 'breakout'))
        const panel = root.querySelector('.call-ins')
        if (panel) onPanelScroll(panel)
      }
    })
  }
  const host = studioHost()
  const asking = secureOf(id) ? null : people().find((person) => person.studio && !person.me)
  if (host && host !== getMe()?.key) {
    items.push({
      label: t('Stop recording my side'),
      icon: 'stop',
      run: () => {
        studioDeclined.add(host)
        leaveStudio()
      }
    })
  } else if (!host && asking) {
    items.push({
      label: t('Record my side for {name}', { name: nameOf(asking.key) }),
      icon: 'record',
      run: () => {
        studioAsk = null
        joinStudio(id, asking.key)
      }
    })
  }
  const audio = audioOnly()
  items.push({
    label: t('Audio only'),
    icon: 'videoOff',
    checked: audio,
    className: 'call-more__audio',
    ariaLabel: audio
      ? t('Turn off audio only')
      : t('Turn on audio only: no video goes out or comes in'),
    run: () => setAudioOnly(!audio)
  })
  items.push({
    label: t('Microphone, camera and speaker'),
    icon: 'settings',
    className: 'call-more__devices',
    run: () => {
      setTimeout(() => devicesMenu(anchor), 0)
    }
  })
  const others = (calls.get(id) || []).filter((person) => !person.me)
  if (amOwner() && others.length > 0) {
    items.push({ separator: true })
    items.push({ label: endLabel(id), danger: true, run: () => endForEveryone(id) })
  }
  showMenu(anchor, items, { above: true })
}

function recordButton() {
  const rule = ruleFor(roomId)
  if (!rule) return null
  const state = recordingIn(roomId)
  const label = state ? t('Stop recording') : t('Record the call')
  const button = el(
    'button',
    BAR_BUTTON + ' call__record' + (state && state !== 'on' ? ' is-busy' : '')
  )
  button.type = 'button'
  button.setAttribute('aria-pressed', String(!!state))
  button.setAttribute('aria-label', label)
  button.title = label
  button.append(icon(state ? 'stop' : 'record'))
  const why = !state && !rule.mayRecord ? refusal(rule.who, t) : null
  if (why) {
    button.setAttribute('aria-disabled', 'true')
    button.title = why
  }
  button.addEventListener('click', () => {
    if (why) return showTip(button, why)
    if (state) return stopRecording()
    startRecording({
      roomId,
      name: recordingName(),
      scene: recordScene,
      voices: () => [
        player?.tap(),
        soundPlayer?.tap(),
        soundPaused ? null : soundStream,
        mic && !mic.muted ? mic.stream : null
      ]
    })
  })
  return button
}

function recordControl() {
  const button = recordButton()
  if (!button) return null
  const rule = ruleFor(roomId)
  const hosting = studioIn(roomId)
  const why = !hosting && !recordingIn(roomId) && !rule.mayRecord ? refusal(rule.who, t) : null
  const wrap = el('span', 'btn-corner call__split')
  const caret = el('button', 'btn-corner__caret call__caret call__caret--record')
  caret.type = 'button'
  const label = t('Recording options')
  caret.setAttribute('aria-label', label)
  caret.title = why || label
  caret.setAttribute('aria-haspopup', 'menu')
  if (why) caret.setAttribute('aria-disabled', 'true')
  caret.append(icon('chevronDown'))
  caret.addEventListener('click', () => (why ? showTip(caret, why) : recordMenu(caret, button)))
  wrap.append(button, caret)
  return wrap
}

function recordMenu(anchor, button) {
  const recording = !!recordingIn(roomId)
  const hosting = studioIn(roomId)
  showMenu(
    anchor,
    [
      {
        label: recording ? t('Stop recording') : t('Record the call'),
        icon: recording ? 'stop' : 'record',
        on: recording,
        className: 'call-record__call',
        run: () => button.click()
      },
      {
        label: hosting ? t('Stop the studio recording') : t('Studio recording'),
        icon: 'video',
        on: !!hosting,
        className: 'call-record__studio',
        run: () => (hosting ? stopStudio(roomId) : startStudio(roomId))
      }
    ],
    { above: true }
  )
}

export function recordingName(suffix = '') {
  const now = new Date()
  const two = (n) => String(n).padStart(2, '0')
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
  const time = `${two(now.getHours())}.${two(now.getMinutes())}`
  return `${rooms.get(roomId)?.name || 'Capy'} ${day} ${time}${suffix}.webm`
}

function recordScene() {
  return [...root.querySelectorAll('.call__tile')].map((card) => ({
    picture: card.querySelector('.call__video, .deck__page'),
    name: card.querySelector('.call__name-text')?.textContent || '',
    main: card.classList.contains('call__tile--main'),
    whole: card.classList.contains('call__tile--screen')
  }))
}

function shareButton() {
  const on = !!screenStream || deck.presenting || canvasOpen
  const button = el('button', BAR_BUTTON + ' call__share' + (canvasActivity ? ' has-activity' : ''))
  button.type = 'button'
  button.setAttribute('aria-pressed', String(on))
  button.setAttribute('aria-label', t('Share'))
  button.title = t('Share')
  button.setAttribute('aria-haspopup', 'menu')
  button.append(icon('screenShare'))
  button.addEventListener('click', () => shareMenu(button))
  return button
}

function shareMenu(anchor) {
  const sharing = !!screenStream
  const presenting = deck.presenting
  showMenu(
    anchor,
    [
      {
        label: sharing ? t('Stop sharing your screen') : t('Share your screen'),
        icon: 'screenShare',
        on: sharing,
        className: 'call-share__screen',
        run: () => {
          if (audioOnly() && !sharing) showTip(anchor, AUDIO_ONLY_TIP())
          else toggleScreen(anchor)
        }
      },
      soundItem(sharing),
      {
        label: presenting ? t('Stop presenting the PDF') : t('Present a PDF'),
        icon: 'document',
        on: presenting,
        className: 'call-share__pdf',
        run: () => {
          if (deck.presenting) deck.stop()
          else deck.present(anchor, { tip: showTip })
        }
      },
      {
        label: canvasOpen ? t('Close the canvas') : t('Open the shared canvas'),
        icon: 'canvas',
        on: canvasOpen,
        hint: canvasOpen ? 'Esc' : null,
        className: 'call-share__canvas',
        run: () => toggleCanvas()
      }
    ],
    { above: true }
  )
}

function soundItem(sharing) {
  if (sharing ? !sharingSound() : !soundOffered) return null
  const checked = sharing ? !soundPaused : settings.get('shareSound') === true
  return {
    label: t('Share sound'),
    icon: 'volume',
    checked,
    on: checked,
    className: 'call-share__sound',
    run: () => (sharing ? pauseSound(checked) : settings.set('shareSound', !checked))
  }
}

function withDevices(button, kind) {
  const wrap = el('span', 'btn-corner call__split')
  const caret = el('button', 'btn-corner__caret call__caret call__caret--' + kind)
  caret.type = 'button'
  const label = kind === 'mic' ? t('Choose a microphone and speaker') : t('Choose a camera')
  caret.setAttribute('aria-label', label)
  caret.title = label
  caret.setAttribute('aria-haspopup', 'menu')
  caret.append(icon('chevronDown'))
  caret.addEventListener('click', () =>
    devicesMenu(caret, kind === 'mic' ? ['audioinput', 'audiooutput'] : ['videoinput'])
  )
  wrap.append(button, caret)
  return wrap
}

async function devicesMenu(anchor, kinds = ['audioinput', 'videoinput', 'audiooutput']) {
  closeMenu()
  let lists = null
  try {
    lists = await listDevices()
  } catch (err) {
    report(err)
    toast(t("Couldn't list the devices."))
    return
  }
  const menu = el('div', 'menu call-devices')
  menu.setAttribute('role', 'menu')
  for (const [kind, title] of [
    ['audioinput', t('Microphone')],
    ['videoinput', t('Camera')],
    ['audiooutput', t('Speaker')]
  ]) {
    if (!kinds.includes(kind)) continue
    if (lists[kind].length === 0) {
      if (kinds.length === 1) {
        menu.append(el('p', 'menu__heading call-devices__title', title))
        menu.append(
          el(
            'p',
            'menu__note call-devices__empty',
            kind === 'videoinput' ? t('No camera found') : t('No microphone found')
          )
        )
      }
      continue
    }
    menu.append(el('p', 'menu__heading call-devices__title', title))
    const inUse = kind === 'videoinput' ? cameraOf(camera) : ''
    const current = chosen(kind) || inUse || lists[kind][0].id
    for (const device of lists[kind]) {
      const item = el('button', 'menu__item call-devices__item')
      item.type = 'button'
      item.setAttribute('role', 'menuitemradio')
      item.setAttribute('aria-checked', String(device.id === current))
      item.append(menuTick(), el('span', 'menu__label', device.label))
      item.addEventListener('click', () => {
        close()
        pickDevice(kind, device.id)
      })
      menu.append(item)
    }
  }
  if (kinds.includes('videoinput')) backgroundRows(menu, anchor, () => close())
  document.body.append(menu)
  const box = anchor.getBoundingClientRect()
  const left = box.left + box.width / 2 - menu.offsetWidth / 2
  menu.style.left = Math.max(8, Math.min(left, window.innerWidth - menu.offsetWidth - 8)) + 'px'
  menu.style.top = Math.max(8, box.top - menu.offsetHeight - 10) + 'px'
  ;(menu.querySelector('[aria-checked="true"]') || menu.querySelector('.menu__item'))?.focus()

  const onKey = (event) => {
    if (event.key !== 'Escape') return
    close()
    anchor.focus()
  }
  const onClick = (event) => {
    if (!menu.contains(event.target)) close()
  }
  let closed = false
  function close() {
    closed = true
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('click', onClick)
    menu.remove()
  }
  document.addEventListener('keydown', onKey)
  setTimeout(() => {
    if (!closed) document.addEventListener('click', onClick)
  }, 0)
}

function backgroundRows(menu, anchor, close) {
  const current = backdrop.current()
  const missing = backdrop.unavailable()
  menu.append(el('div', 'menu__sep'), el('p', 'menu__heading call-devices__title', t('Background')))
  const pictureLabel = current.image.startsWith('own:')
    ? t('Picture')
    : t('Picture · {name}', { name: backdrop.pictureName(current.image) })
  for (const [next, label] of [
    [{ mode: 'off' }, t('Off')],
    [{ mode: 'blur', strength: 'light' }, t('Light blur')],
    [{ mode: 'blur', strength: 'strong' }, t('Strong blur')],
    [{ mode: 'image' }, pictureLabel]
  ]) {
    const checked =
      current.mode === next.mode && (next.mode !== 'blur' || current.strength === next.strength)
    const item = el('button', 'menu__item call-backdrop__item')
    item.type = 'button'
    item.setAttribute('role', 'menuitemradio')
    item.setAttribute('aria-checked', String(checked))
    if (missing && next.mode !== 'off') item.setAttribute('aria-disabled', 'true')
    item.append(menuTick(), el('span', 'menu__label', label))
    item.addEventListener('click', () => {
      if (item.getAttribute('aria-disabled') === 'true') return
      close()
      backdrop.forgetVerdict(next.mode === 'image' ? 'image' : 'blur')
      backdrop.save(next)
    })
    menu.append(item)
  }
  if (missing) {
    menu.append(
      el(
        'p',
        'menu__note',
        t('Not available on this computer: Capy can’t use its graphics for this (no WebGL2).')
      )
    )
    return
  }
  const choose = el('button', 'menu__item call-backdrop__item')
  choose.type = 'button'
  choose.setAttribute('role', 'menuitem')
  choose.append(el('span', 'menu__tick'), el('span', 'menu__label', t('Choose a picture…')))
  choose.addEventListener('click', () => {
    close()
    backdropPopover?.close()
    const control = root.querySelector('.call__camera') || anchor
    backdropPopover = openBackdrop(control, {
      secure: !!secureOf(roomId),
      cameraOn: () => !!camera,
      osBlur: () => backdrop.systemBlur(camera)
    })
  })
  menu.append(choose)
}

function menuTick() {
  const tick = el('span', 'menu__tick')
  tick.append(icon('check'))
  return tick
}

function pickDevice(kind, id) {
  choose(kind, id)
  if (kind === 'audioinput') switchMic().catch(report)
  if (kind === 'videoinput') switchCamera().catch(report)
  if (kind === 'audiooutput') {
    Promise.resolve(player?.useSpeaker()).catch(report)
    Promise.resolve(soundPlayer?.useSpeaker()).catch(report)
    Promise.resolve(applySpeaker()).catch(report)
  }
}
