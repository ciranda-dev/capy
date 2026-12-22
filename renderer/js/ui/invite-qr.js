import * as bus from '../bus.js'
import { t, lang, isolate } from '../i18n.js'
import { icon } from './icons.js'
import { fitLabel } from './fit.js'
import { avatar, lookOf, initialOf } from './avatar.js'
import { attempt, listOf, numberOf, report, safely, textOf, within } from '../safe.js'
import { modal, button, el } from './trust-modal.js'
import { groupOf, sharedOf } from '../groups.js'

const SVG = 'http://www.w3.org/2000/svg'

const QUIET = 4

const MAX_QR = 177

export async function showInviteQr(room) {
  const name = textOf(room?.name, 200)
  const dialog = modal(
    t('Invite to {name}', { name }),
    [
      t(
        'Just an invite: whoever has it gets in as soon as a member’s Capy is online. Nobody is asked.'
      )
    ],
    'trust-modal--qr',
    null
  )
  dialog.actions.classList.add('actions--fill')
  const frame = el('div', 'trust-qr')
  const face = el('div', 'trust-qr__room')
  face.append(
    avatar({
      photo: room?.photo ?? null,
      name,
      look: lookOf(name || textOf(room?.id, 100)),
      zoom: true,
      kind: 'room'
    })
  )
  const group = groupOf(room?.id)
  const shared = sharedOf(room?.id)
  const host = textOf(shared?.host, 100)
  const guests = listOf(shared?.guests)
    .map((guest) => textOf(guest, 100))
    .filter(Boolean)
  if (host && guests.length > 0) {
    const names = {
      host: isolate(host),
      guests: new Intl.ListFormat(lang).format(guests.map(isolate))
    }
    const tag = el('span', 'org-tag org-tag--shared')
    tag.title = t('A room of {host}, shared with {guests}', names)
    const marks = el('span', 'org-tag__marks')
    marks.setAttribute('aria-hidden', 'true')
    marks.append(
      el('span', 'org-tag__mark', initialOf(host)),
      ...guests.map((guest) => el('span', 'org-tag__mark org-tag__mark--guest', initialOf(guest)))
    )
    tag.append(marks, el('span', 'org-tag__name', t('Room of {host}, shared with {guests}', names)))
    face.append(tag)
  } else if (group) {
    const tag = el('span', 'org-tag')
    tag.title = t('A room of {name}', { name: group.name })
    const mark = el('span', 'org-tag__mark', initialOf(group.name))
    mark.setAttribute('aria-hidden', 'true')
    tag.append(mark, el('span', 'org-tag__name', t('Room of {name}', { name: group.name })))
    face.append(tag)
  }
  dialog.dialog.prepend(face)
  dialog.body.append(frame)
  dialog.open()
  try {
    await drawQr(room, dialog, frame)
  } catch (err) {
    report(err)
    frame.replaceChildren(failed(() => attempt(() => showQrAgain(room, dialog, frame))))
  }
}

function showQrAgain(room, dialog, frame) {
  return drawQr(room, dialog, frame).catch((err) => {
    report(err)
    frame.replaceChildren(failed(() => showQrAgain(room, dialog, frame)))
  })
}

function failed(retry) {
  const again = button(t('Try again'), 'btn')
  again.addEventListener('click', safely(retry))
  const box = el('div', 'trust-qr__wait')
  box.append(el('p', '', t('Something went wrong. Try again.')), again)
  return box
}

async function drawQr(room, dialog, frame) {
  frame.replaceChildren(el('p', 'trust-qr__wait', t('Drawing the code…')))
  const answered = Promise.race([
    bus.once('invite-qr', (message) => message?.roomId === room.id),
    bus.once('error', (message) => message?.request === 'get-invite-qr')
  ])
  bus.send('get-invite-qr', { roomId: room.id })
  const answer = await within(answered, 20000, 'The invite code did not come')
  if (answer?.type === 'error') {
    frame.replaceChildren(el('p', 'trust-qr__wait', t(textOf(answer.message, 300))))
    return
  }
  const invite = textOf(answer?.invite, 4000)
  const code = qrSvg(answer)
  code.setAttribute('aria-label', t('QR code of the invite'))
  attempt(() => qrMark(code, numberOf(answer?.size, 0)), null)
  const card = el('div', 'trust-qr__card')
  card.dir = 'ltr'
  card.append(code)
  const hint = el('p', 'trust-qr__hint', t('Scan with another device, or copy the invite'))
  const copyLabel = fitLabel([t('Copy invite'), t('Copied'), t("Couldn't copy")])
  const copy = button('', 'btn btn--primary trust-qr__copy')
  copy.setAttribute('aria-live', 'polite')
  const icons = el('span', 'trust-qr__icons')
  icons.setAttribute('aria-hidden', 'true')
  icons.append(icon('link'), icon('check'))
  copy.append(icons, copyLabel.element)
  let copiedTimer = null
  copy.addEventListener(
    'click',
    safely(async () => {
      let ok = true
      try {
        await navigator.clipboard.writeText(invite)
      } catch {
        ok = false
      }
      clearTimeout(copiedTimer)
      copy.classList.toggle('is-copied', ok)
      copyLabel.show(ok ? t('Copied') : t("Couldn't copy"))
      copiedTimer = setTimeout(
        safely(() => {
          copy.classList.remove('is-copied')
          copyLabel.show(t('Copy invite'))
        }),
        1600
      )
    })
  )
  frame.replaceChildren(card, hint, inviteChip(invite))
  dialog.actions.querySelector('.trust-qr__copy')?.remove()
  dialog.actions.prepend(copy)
  const active = document.activeElement
  if (!active || active === document.body || active.classList.contains('set-modal__close')) {
    copy.focus()
  }
}

export function inviteChip(invite, label = t('Invite')) {
  const chip = el('div', 'trust-qr__invite')
  const groups = (text) => text.match(/.{1,4}/g) || []
  const spans = (text) => groups(text).map((group) => el('span', 'g', group))
  const short = el('code', 'trust-qr__text mono')
  if (invite.length > 16) {
    short.append(...spans(invite.slice(0, 8)), el('span', 'dots', '…'), ...spans(invite.slice(-8)))
  } else {
    short.append(...spans(invite))
  }
  const full = el('div', 'trust-qr__full mono')
  full.id = 'trust-qr-full-' + Math.random().toString(36).slice(2)
  full.setAttribute('popover', 'auto')
  full.setAttribute('role', 'region')
  full.setAttribute('aria-label', label)
  full.append(...spans(invite))
  const showLabel = fitLabel([t('Show'), t('Hide')])
  const show = button('', 'btn btn--sm btn--quiet trust-qr__show')
  show.append(showLabel.element)
  show.setAttribute('popovertarget', full.id)
  show.setAttribute('aria-expanded', 'false')
  full.addEventListener(
    'toggle',
    safely((event) => {
      const open = event.newState === 'open'
      show.setAttribute('aria-expanded', String(open))
      showLabel.show(open ? t('Hide') : t('Show'))
    })
  )
  chip.append(short, show, full)
  return chip
}

const MARK = 9

const CAPY_MARK =
  '<circle cx="120" cy="112" r="30" fill="url(#GRAD)"/><circle cx="280" cy="112" r="30" fill="url(#GRAD)"/>' +
  '<rect x="80" y="92" width="240" height="250" rx="110" fill="url(#GRAD)"/>' +
  '<ellipse cx="200" cy="266" rx="96" ry="64" fill="#FFFFFF" fill-opacity="0.18"/>' +
  '<path d="M134 176 Q150 158 166 176" fill="none" stroke="#17111F" stroke-width="8" stroke-linecap="round"/>' +
  '<path d="M234 176 Q250 158 266 176" fill="none" stroke="#17111F" stroke-width="8" stroke-linecap="round"/>' +
  '<ellipse cx="124" cy="214" rx="17" ry="10" fill="#A855F7" fill-opacity="0.7"/>' +
  '<ellipse cx="276" cy="214" rx="17" ry="10" fill="#A855F7" fill-opacity="0.7"/>' +
  '<ellipse cx="200" cy="240" rx="38" ry="20" fill="#17111F"/>' +
  '<ellipse cx="188" cy="234" rx="8" ry="4" fill="#FFFFFF" fill-opacity="0.3"/>' +
  '<path d="M200 260 V270 M200 270 Q190 282 179 275 M200 270 Q210 282 221 275" fill="none" stroke="#17111F" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'

export function qrMark(svg, size) {
  if (!Number.isInteger(size) || size < 41 || size % 2 === 0) return
  const start = QUIET + (size - MARK) / 2
  const id = 'capy-qr-grad-' + Math.random().toString(36).slice(2)
  const template = document.createElement('template')
  template.innerHTML =
    `<svg xmlns="${SVG}"><g class="trust-qr__mark" shape-rendering="auto">` +
    `<rect x="${start}" y="${start}" width="${MARK}" height="${MARK}" rx="1.6" fill="#ffffff"/>` +
    `<g transform="translate(${start + 1} ${start + 1}) scale(${7 / 400})">` +
    `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E9D5FF"/>` +
    `<stop offset="0.55" stop-color="#C084FC"/><stop offset="1" stop-color="#7C3AED"/></linearGradient></defs>` +
    CAPY_MARK.replaceAll('GRAD', id) +
    '</g></g></svg>'
  svg.append(template.content.firstElementChild.firstElementChild)
}

export function qrSvg(qr) {
  try {
    return qrOf(qr)
  } catch (err) {
    report(err)
    return qrOf(null)
  }
}

function qrOf(qr) {
  const rows = listOf(qr?.rows)
    .slice(0, MAX_QR)
    .map((row) => (typeof row === 'string' ? row.slice(0, MAX_QR) : ''))
  const size = Math.min(MAX_QR, Math.max(0, Math.floor(numberOf(qr?.size, rows.length))))
  const total = size + QUIET * 2
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', `0 0 ${total} ${total}`)
  svg.setAttribute('shape-rendering', 'crispEdges')
  svg.setAttribute('class', 'trust-qr__code')
  svg.setAttribute('role', 'img')
  const light = document.createElementNS(SVG, 'rect')
  light.setAttribute('width', String(total))
  light.setAttribute('height', String(total))
  light.setAttribute('fill', '#ffffff')
  let d = ''
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '1') d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`
    }
  })
  const dark = document.createElementNS(SVG, 'path')
  dark.setAttribute('d', d)
  dark.setAttribute('fill', '#0a0912')
  svg.append(light, dark)
  return svg
}
