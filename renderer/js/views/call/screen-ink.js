import * as bus from '../../bus.js'
import { getMe } from '../../me.js'
import { listOf, safely } from '../../safe.js'
import { t } from '../../i18n.js'
import { svg } from './canvas/draw.js'
import { applyInk, createInk, inkNow } from './ink-model.js'
import { drawOn, inkColor, inkTools, paintInk } from './ink.js'
import { el, render, roomId } from '../call.js'
import { who } from './people.js'

const bridge = window.bridge
const screens = new Map()
let tool = null
let keep = false
let overlay = false
let frame = 0

export function mountInk() {
  bus.on(
    'screen-ink',
    safely(({ roomId: id, from, ink }) => {
      if (id !== roomId || !screens.has(ink?.screen)) return
      apply(from, ink)
      toOverlay(from, ink)
    })
  )
  bus.on('call', ({ roomId: id, people }) => {
    if (id !== roomId) return
    const sharing = new Set(
      listOf(people)
        .filter((person) => person?.screen)
        .map((p) => p.key)
    )
    for (const key of screens.keys()) {
      if (!sharing.has(key) && key !== getMe()?.key) screens.delete(key)
    }
    if (tool && screens.size === 0) use(null)
  })
  bridge.onInkDrawn?.(
    safely((ink) => {
      const me = getMe()
      if (!roomId || !me || ink?.screen !== me.key) return
      apply(me.key, ink)
      bus.send('screen-ink', { roomId, ink })
    })
  )
  bridge.onInkTool?.(
    safely((state) => {
      tool = state?.tool ?? null
      keep = state?.keep === true
      render()
    })
  )
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !tool || !drawable()) return
      event.stopPropagation()
      use(null)
    },
    true
  )
}

export function inkOver(card, key, picture) {
  const screen = screenOf(key)
  screen.picture = picture
  screen.layer.style.transform = picture.style.transform
  screen.layer.classList.toggle('is-drawing', tool !== null)
  card.append(screen.layer, tools(key))
  schedule()
}

export function followZoom(card, picture) {
  const layer = card.querySelector(':scope > .call__ink')
  if (layer) layer.style.transform = picture.style.transform
}

export async function inkShared(stream, still) {
  const me = getMe()
  const track = stream.getVideoTracks()[0]
  const { displaySurface: surface, width, height } = track?.getSettings?.() || {}
  if (!me) return
  screenOf(me.key)
  use(null)
  const setup = { me: me.key, color: colorOf(me.key), tool, keep }
  const shown = (await bridge.inkOpen?.({ surface, width, height, setup })) === true
  if (shown && !still()) bridge.inkClose()
  overlay = shown && still()
}

export function inkStopped() {
  if (overlay) bridge.inkClose()
  overlay = false
  const me = getMe()
  if (me) screens.delete(me.key)
}

export function resetInk() {
  inkStopped()
  screens.clear()
  tool = null
  keep = false
}

function drawable() {
  return [...screens.values()].some((screen) => screen.layer.isConnected)
}

function screenOf(key) {
  let screen = screens.get(key)
  if (screen) return screen
  const layer = svg('svg', { class: 'call__ink', preserveAspectRatio: 'xMidYMid meet' })
  screen = { state: createInk(), layer, picture: null }
  drawOn(layer, {
    size: () => sizeOf(screen.picture),
    tool: () => tool,
    keep: () => keep,
    screen: () => key,
    onInk: (ink) => draw(ink)
  })
  screens.set(key, screen)
  return screen
}

function draw(ink) {
  const me = getMe()
  if (!roomId || !me) return
  apply(me.key, ink)
  bus.send('screen-ink', { roomId, ink })
  toOverlay(me.key, ink)
}

function toOverlay(from, ink) {
  if (overlay && ink.screen === getMe()?.key) bridge.inkPaint({ from, ink, color: colorOf(from) })
}

function apply(from, ink) {
  const screen = screens.get(ink.screen)
  if (!screen) return
  applyInk(screen.state, from, ink)
  schedule()
}

function use(next, { kept = keep } = {}) {
  tool = next
  keep = kept
  if (overlay) bridge.inkTool({ tool, keep })
  render()
}

function tools(key) {
  const bar = el('div', 'call__ink-tools')
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', t('Draw on the screen'))
  bar.append(
    ...inkTools({
      tool,
      keep,
      sharer: key === getMe()?.key,
      onTool: safely((next) => use(next)),
      onKeep: safely(() => use(tool, { kept: !keep })),
      onClear: safely(() => draw({ screen: key, kind: 'clear' }))
    })
  )
  return bar
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(safely(paint))
}

function paint() {
  frame = 0
  let moving = false
  for (const screen of screens.values()) {
    const view = inkNow(screen.state)
    moving = moving || view.moving
    const size = sizeOf(screen.picture)
    if (screen.layer.isConnected && size) paintInk(screen.layer, view, { colorOf, size })
  }
  if (moving) schedule()
}

function sizeOf(picture) {
  const w = picture?.videoWidth || picture?.width || 0
  const h = picture?.videoHeight || picture?.height || 0
  return w && h ? [w, h] : null
}

function colorOf(key) {
  return inkColor(who(roomId, key)?.look)
}
