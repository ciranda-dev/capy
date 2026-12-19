// Capy's own emoji: one capybara face in the logo's look (brand/), for each of the 30 ways to say something with
// it. Pure SVG strings, no imports: the picker, a message's text and a reaction all draw the same art from here,
// and nothing but its name ever travels.
const INK = 'stroke="#2a1850" stroke-width="1.6" fill="none" stroke-linecap="round"'
const SOFT_INK = 'stroke="#2a1850" stroke-width="1.1" fill="none" stroke-linecap="round"'
const BODY = '#c7a6ff'
const EAR = '#a77ef0'
const MUZZLE = '#e6d6ff'
const PINK = '#ff6b9d'
const BLUSH = '#ff8fb8'
const HONEY = '#ffc861'
const MINT = '#3ccf91'
const SKY = '#6cc4ff'
const WATER = '#c9e8ff'
const RED = '#e5484d'

import {
  BOOK,
  BULB,
  CAMERA,
  CLOCK,
  COIN,
  DROP,
  FEVER,
  LAPTOP,
  LENS,
  MEDAL,
  NOTE,
  OK_HAND,
  PHONE,
  PIZZA,
  QUESTION,
  ROCKET,
  SIGH,
  SNOW,
  hand,
  mitten,
  star,
  thumb
} from './stickers/parts.js'

export const SMILE = `<path d="M13.6 23.4q2.4 2 4.8 0" ${INK} />`
const FROWN = `<path d="M13.6 25q2.4-2 4.8 0" ${INK} />`
const FLAT = `<path d="M13.8 24h4.4" ${INK} />`
const SMIRK = `<path d="M13.2 23.4q3 .2 5 2.2" ${INK} />`
const OPEN = `<path d="M12.8 22.8h6.4a3.2 3.2 0 0 1-6.4 0z" fill="#2a1850" />`
const TONGUE = `<path d="M14.6 24.6h2.8q.4 2.2-1.4 2.2t-1.4-2.2z" fill="${BLUSH}" />`
const PUCKER = `<ellipse cx="16" cy="23.6" rx="1.6" ry="1.3" fill="${PINK}" />`
const WAIL = `<ellipse cx="16" cy="24.1" rx="2.2" ry="1.8" fill="#2a1850" />`
const ZZZ = `<path d="M24 2.2h3.4l-3.4 4h3.4" stroke="#9b7cf0" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round" /><path d="M28.4.9h2.2l-2.2 2.5h2.2" stroke="#9b7cf0" stroke-width="1.1" fill="none" stroke-linecap="round" stroke-linejoin="round" /><ellipse cx="16" cy="24.2" rx="1.3" ry="1" fill="#2a1850" />`

// A four-pointed star r wide from its centre (x, y), two decimals at most
export function sparkle(x, y, r, fill = HONEY) {
  const [a, b] = [r * 0.3, r * 0.7].map((n) => Math.round(n * 100) / 100)
  return `<path d="M${x} ${Math.round((y - r) * 100) / 100}l${a} ${b} ${b} ${a}-${b} ${a}-${a} ${b}-${a}-${b}-${b}-${a} ${b}-${a}z" fill="${fill}" />`
}

// A heart centred at (x, y), r from its middle to its top lobes
export function heart(x, y, r, fill = PINK) {
  const n = (value) => Math.round(value * 100) / 100
  return `<path d="M${n(x)} ${n(y + r * 0.75)}C${n(x - r * 1.5)} ${n(y - r * 0.2)} ${n(x - r * 1.2)} ${n(y - r * 1.4)} ${n(x)} ${n(y - r * 0.6)}C${n(x + r * 1.2)} ${n(y - r * 1.4)} ${n(x + r * 1.5)} ${n(y - r * 0.2)} ${n(x)} ${n(y + r * 0.75)}z" fill="${fill}" />`
}

// A tear, from (x, y) down 2.4·r
const tear = (x, y, r = 1) =>
  `<path d="M${x} ${y}q${1.4 * r} ${2 * r} 0 ${2.4 * r}q-${1.4 * r}-${0.4 * r} 0-${2.4 * r}z" fill="${SKY}" opacity=".9" />`

const EYES = {
  happy: `<path d="M10 15.5q1.5-1.3 3 0M19 15.5q1.5-1.3 3 0" ${INK} />`,
  open: '<circle cx="11.5" cy="15" r="1.6" fill="#2a1850" /><circle cx="20.5" cy="15" r="1.6" fill="#2a1850" />',
  shut: `<path d="M10 15.6h3M19 15.6h3" ${INK} />`,
  laugh: `<path d="M10 16.2l1.5-1.7 1.5 1.7M19 16.2l1.5-1.7 1.5 1.7" ${INK} stroke-linejoin="round" />`,
  wink: `<circle cx="11.5" cy="15" r="1.6" fill="#2a1850" /><path d="M19 15.6h3" ${INK} />`,
  half: `<path d="M9.4 13.8h4.2M18.4 13.8h4.2" ${INK} /><circle cx="11.5" cy="15.2" r="1.4" fill="#2a1850" /><circle cx="20.5" cy="15.2" r="1.4" fill="#2a1850" />`,
  heart: heart(11.5, 15, 2.1) + heart(20.5, 15, 2.1),
  sad: `<circle cx="11.5" cy="15.4" r="1.5" fill="#2a1850" /><circle cx="20.5" cy="15.4" r="1.5" fill="#2a1850" /><path d="M9.4 12.2q1.8-1.2 3.6-.2M22.6 12.2q-1.8-1.2-3.6-.2" ${INK} />`,
  cry: `<path d="M9.8 16.4l2.8-1.4-2.8-1.4M22.2 16.4l-2.8-1.4 2.8-1.4" ${INK} stroke-linejoin="round" />`,
  shock: `<path d="M9.4 11.2q2-1 3.8 0M18.8 11.2q2-1 3.8 0" ${INK} /><circle cx="11.5" cy="15" r="2.2" fill="#f4f1fa" stroke="#2a1850" stroke-width="1" /><circle cx="11.5" cy="15" r="1" fill="#2a1850" /><circle cx="20.5" cy="15" r="2.2" fill="#f4f1fa" stroke="#2a1850" stroke-width="1" /><circle cx="20.5" cy="15" r="1" fill="#2a1850" />`,
  up: '<circle cx="11.5" cy="14" r="1.5" fill="#2a1850" /><circle cx="20.5" cy="14" r="1.5" fill="#2a1850" />',
  angry: `<path d="M9.3 12.3l4 1.5M22.7 12.3l-4 1.5" ${INK} /><circle cx="11.5" cy="15.2" r="1.5" fill="#2a1850" /><circle cx="20.5" cy="15.2" r="1.5" fill="#2a1850" />`,
  cool: `<rect x="8" y="12.4" width="7" height="4.6" rx="1.8" fill="#2a1850" /><rect x="17" y="12.4" width="7" height="4.6" rx="1.8" fill="#2a1850" /><path d="M15 14.2h2" stroke="#2a1850" stroke-width="1.4" /><path d="M9.4 13.6l1.8-.4" stroke="${MUZZLE}" stroke-width=".8" stroke-linecap="round" />`
}

// The face every Capy emoji starts from: ears, head, muzzle, its eyes and what it does
export function capy(eyes, extra = '') {
  return (
    '<svg class="sticker__art" viewBox="0 0 32 32" aria-hidden="true">' +
    `<circle cx="9" cy="8" r="3.2" fill="${EAR}" /><circle cx="23" cy="8" r="3.2" fill="${EAR}" />` +
    `<rect x="4" y="7" width="24" height="21" rx="10" fill="${BODY}" />` +
    `<ellipse cx="16" cy="21.5" rx="7.5" ry="5" fill="${MUZZLE}" />` +
    EYES[eyes] +
    '<circle cx="14" cy="20.5" r="1" fill="#2a1850" /><circle cx="18" cy="20.5" r="1" fill="#2a1850" />' +
    extra +
    '</svg>'
  )
}

const CHEEKS = `<circle cx="8.4" cy="19.6" r="2.4" fill="${BLUSH}" opacity=".75" /><circle cx="23.6" cy="19.6" r="2.4" fill="${BLUSH}" opacity=".75" />`
const JOY_TEARS = `<path d="M7.2 15.6q-1.7 2.6 0 3.4q1.7-.8 0-3.4z" fill="${SKY}" /><path d="M24.8 15.6q-1.7 2.6 0 3.4q1.7-.8 0-3.4z" fill="${SKY}" />`
const CRY_STREAMS = `<path d="M10.8 17.8q-1.2 3 .2 5.4" stroke="${SKY}" stroke-width="1.6" fill="none" stroke-linecap="round" /><path d="M21.2 17.8q1.2 3-.2 5.4" stroke="${SKY}" stroke-width="1.6" fill="none" stroke-linecap="round" />`
const HEARTS = heart(5.6, 11, 2.2) + heart(26.4, 9, 2.6) + heart(27, 17, 1.5)
const HORNS = `<path d="M8.2 7.8L5.2 3l3.8 1.9z" fill="${RED}" stroke="#2a1850" stroke-width="1.1" stroke-linejoin="round" /><path d="M23.8 7.8L26.8 3l-3.8 1.9z" fill="${RED}" stroke="#2a1850" stroke-width="1.1" stroke-linejoin="round" />`
const ANGER = `<path d="M24.4 3l1.6 1.6M26 3l-1.6 1.6M27.6 1.8l1.3 1.3M28.9 1.8l-1.3 1.3" stroke="${RED}" stroke-width="1.1" stroke-linecap="round" />`
const SHOCK = `<path d="M27 1.6v4.4M27 8.2h.01" stroke="${HONEY}" stroke-width="2" stroke-linecap="round" />`
const THOUGHTS = `<circle cx="25.6" cy="6.2" r=".7" fill="#9b7cf0" /><circle cx="27.6" cy="4.2" r="1" fill="#9b7cf0" /><circle cx="29.2" cy="1.9" r="1.3" fill="#9b7cf0" />`
const THINK_HAND =
  mitten(
    '<rect x="19.8" y="23.4" width="8" height="5.4" rx="2.7" transform="rotate(-8 24 26)" />'
  ) + `<path d="M22.4 25.8h3.6" stroke="#2a1850" stroke-width=".9" stroke-linecap="round" />`
const FACEPALM =
  hand(18.8, 18, 6, 1.06, -1) +
  `<path d="M5.6 8.6l1.8-1.4M4.4 12l2.2-.4" stroke="#9b7cf0" stroke-width="1.1" stroke-linecap="round" />`
const SHRUG =
  hand(6, 21.4, -50, 0.6, -1) +
  hand(26, 21.4, 50, 0.6) +
  `<path d="M2 11.4q1.8-1 3.4.2M30 11.4q-1.8-1-3.4.2" stroke="#9b7cf0" stroke-width="1.1" fill="none" stroke-linecap="round" />`
const CLAP =
  hand(13.4, 27.4, 24, 0.72) +
  hand(18.6, 27.4, -24, 0.72, -1) +
  `<path d="M24 8.6l-1.2-2M27.6 9l1.4-1.8M30 12.4l1.8-.8" stroke="#9b7cf0" stroke-width="1.1" stroke-linecap="round" />`
const THUMB_UP = thumb()
const THUMB_DOWN = thumb(true)
const PRAY =
  mitten('<path d="M16 19.6c2.6 1.2 4.6 4.6 4.6 8.8h-9.2c0-4.2 2-7.6 4.6-8.8z" />') +
  `<path d="M16 22.4v6" stroke="#2a1850" stroke-width=".9" stroke-linecap="round" />`
const PARTY_HAT = `<path d="M16 .8l4.8 6.8h-9.6z" fill="${HONEY}" stroke="#2a1850" stroke-width="1.1" stroke-linejoin="round" /><circle cx="16" cy=".8" r="1.2" fill="${PINK}" /><path d="M13.2 4.4h5.6" stroke="${BLUSH}" stroke-width="1.1" stroke-linecap="round" /><circle cx="4.6" cy="5.4" r="1" fill="${MINT}" /><circle cx="27.4" cy="6.2" r="1.2" fill="${SKY}" /><path d="M4.2 11.4l1.6 1.6M28 12l-1.6 1.6" stroke="${HONEY}" stroke-width="1.1" stroke-linecap="round" />`
const COFFEE = `<path d="M24.6 19.6q-.9-1.1 0-2.2M27.4 19.6q-.9-1.1 0-2.2" stroke="#9b7cf0" stroke-width="1.1" fill="none" stroke-linecap="round" /><path d="M29.4 23.6h.7a1.6 1.6 0 0 1 0 3.2h-.7" stroke="#f4f1fa" stroke-width="1.3" fill="none" /><rect x="23" y="21.4" width="6.6" height="7.4" rx="1.6" fill="#f4f1fa" /><rect x="23" y="23" width="6.6" height="1.7" fill="#c48a5a" />`
const HOT_SPRING = `<rect x="11.4" y="4.2" width="9.2" height="3" rx="1.4" fill="${BLUSH}" stroke="#2a1850" stroke-width=".9" /><path d="M7 10q-1.6-2 0-3.8T7 2.4M25 10q1.6-2 0-3.8T25 2.4" stroke="${WATER}" stroke-width="1.2" fill="none" stroke-linecap="round" /><path d="M0 26.4q4-2.2 8 0t8 0 8 0 8 0V32H0z" fill="${SKY}" opacity=".82" /><path d="M0 26.4q4-2.2 8 0t8 0 8 0 8 0" stroke="${WATER}" stroke-width="1" fill="none" /><circle cx="6" cy="29.2" r=".9" fill="${WATER}" opacity=".8" /><circle cx="26" cy="29.4" r=".7" fill="${WATER}" opacity=".8" />`
const MUTE = `<rect x="23.6" y="17.6" width="3.6" height="5.8" rx="1.8" fill="#f4f1fa" stroke="#2a1850" stroke-width="1.1" /><path d="M22.4 21.6a3.2 3.2 0 0 0 6 0M25.4 24.8v2.2" ${SOFT_INK} /><path d="M22.2 16.2l6.8 8.8" stroke="${RED}" stroke-width="1.8" stroke-linecap="round" />`
const BRB = `<circle cx="27.4" cy="3.6" r="3.4" fill="#f4f1fa" stroke="#2a1850" stroke-width="1.1" /><path d="M27.4 1.4v2.4l1.6 1.1" stroke="#2a1850" stroke-width="1.1" fill="none" stroke-linecap="round" stroke-linejoin="round" />`
const HI =
  hand(26.6, 19.4, 14, 0.74) +
  `<path d="M30 9.4q1.6.6 2 2.2M28 8.6q2.6.3 3.8 2.5" stroke="#9b7cf0" stroke-width="1" fill="none" stroke-linecap="round" />`
const BYE =
  hand(26.6, 19.4, -14, 0.74, -1) +
  `<path d="M30.6 12.6q1.2.9 1.2 2.6M2.4 12.6q-1.2.9-1.2 2.6" stroke="#9b7cf0" stroke-width="1" fill="none" stroke-linecap="round" />` +
  heart(5.4, 8.6, 1.5)

// A finger over the lips, for the quiet one
const SHH =
  mitten(
    '<rect x="21" y="26.4" width="8.6" height="6.4" rx="3" transform="rotate(-24 25 29)" /><rect x="17.6" y="21.4" width="2.6" height="9" rx="1.3" transform="rotate(-38 19 26)" />'
  ) +
  `<path d="M22.4 6.2q2.8 1 3.2 3.6" stroke="#9b7cf0" stroke-width="1" fill="none" stroke-linecap="round" />`

const CHEER_FISTS =
  mitten(
    '<rect x="1.8" y="9.6" width="5.2" height="5.8" rx="2.4" /><rect x="25" y="9.6" width="5.2" height="5.8" rx="2.4" />'
  ) +
  `<path d="M3 12.2h2.6M3 14h2.6M26.6 12.2h2.6M26.6 14h2.6" stroke="#2a1850" stroke-width=".8" stroke-linecap="round" />` +
  `<path d="M2.4 6.8l-.8-2M5.2 6.4l.6-2M29.6 6.8l.8-2M26.8 6.4l-.6-2" stroke="#9b7cf0" stroke-width="1.1" stroke-linecap="round" />`

const ART = {
  laugh: capy('laugh', OPEN + sparkle(27.2, 4.6, 2.2) + sparkle(4.8, 4.2, 1.6)),
  'laugh-cry': capy('laugh', OPEN + JOY_TEARS + tear(5.2, 11.2, 1.2) + tear(26.8, 10.4, 1.2)),
  love: capy('heart', SMILE + HEARTS),
  kiss: capy(
    'shut',
    PUCKER +
      heart(26.4, 9.6, 2.8) +
      `<path d="M28.6 15.2q1.2.6 1.6 1.8M28.2 18q1.2.6 1.6 1.8" stroke="${PINK}" stroke-width="1.1" fill="none" stroke-linecap="round" />`
  ),
  wink: capy('wink', SMILE + sparkle(27, 4.6, 2.6) + sparkle(4.8, 6, 1.5)),
  smirk: capy('half', SMIRK + `<path d="M18.6 11.2q2.2-.8 3.8.4" ${SOFT_INK} />`),
  blush: capy('happy', SMILE + CHEEKS + heart(6.2, 11.4, 1.5) + heart(26, 10.8, 1.5)),
  hot: capy(
    'half',
    OPEN +
      TONGUE +
      tear(26.4, 10, 1.3) +
      `<path d="M5.2 5.4q1.4-1.2.2-2.6M8 4.4q1.2-.9.2-2.2" ${SOFT_INK} />`
  ),
  devil: capy('half', HORNS + SMIRK),
  angry: capy('angry', FROWN + ANGER),
  sad: capy('sad', FROWN + tear(9.6, 18.4, 1.1)),
  cry: capy('cry', WAIL + CRY_STREAMS + tear(8.8, 21.8, 1) + tear(23.2, 21.8, 1)),
  shock: capy('shock', `<ellipse cx="16" cy="23.8" rx="1.7" ry="2" fill="#2a1850" />` + SHOCK),
  think: capy('up', FLAT + THINK_HAND + THOUGHTS),
  facepalm: capy('shut', FLAT + FACEPALM),
  shrug: capy(
    'open',
    FLAT + SHRUG + `<path d="M9.4 11.6q1.8-.8 3.4 0M19.2 11.6q1.8-.8 3.4 0" ${SOFT_INK} />`
  ),
  sleepy: capy('shut', ZZZ),
  cool: capy('cool', SMILE + sparkle(27, 4.2, 2.2) + sparkle(4.6, 4.6, 1.4)),
  party: capy('happy', OPEN + TONGUE + PARTY_HAT),
  clap: capy('happy', OPEN + CLAP + sparkle(27, 4.2, 1.8)),
  'thumbs-up': capy('happy', SMILE + THUMB_UP),
  'thumbs-down': capy('half', `<path d="M13.6 25q2.4-1.8 4.8 0" ${INK} />` + THUMB_DOWN),
  ok: capy('happy', SMILE + OK_HAND + sparkle(5, 5, 1.6)),
  pray: capy('shut', SMILE + PRAY + sparkle(6, 5, 1.6) + sparkle(26, 4.4, 2)),
  hi: capy('happy', SMILE + HI + sparkle(5, 5, 1.6)),
  bye: capy('shut', SMILE + BYE),
  coffee: capy('happy', SMILE + COFFEE),
  'hot-spring': capy('happy', SMILE + HOT_SPRING),
  mute: capy('open', FLAT + MUTE),
  brb: capy('open', SMILE + BRB),
  // The everyday ones: what a room says in a day
  eat: capy('happy', SMILE + PIZZA),
  read: capy('half', FLAT + BOOK),
  code: capy('half', FLAT + LAPTOP),
  music: capy('happy', SMILE + NOTE),
  rain: capy('sad', FLAT + DROP),
  snow: capy('shut', FLAT + SNOW),
  star: capy('open', FLAT + star(26.4, 5.4, 3) + star(5.4, 4.4, 2)),
  question: capy('open', FLAT + QUESTION),
  rocket: capy('happy', SMILE + ROCKET),
  clock: capy('half', FLAT + CLOCK),
  medal: capy('happy', SMILE + MEDAL),
  money: capy('happy', SMILE + COIN),
  idea: capy('up', FLAT + BULB),
  shh: capy('shut', FLAT + SHH),
  sigh: capy('half', FLAT + SIGH),
  phone: capy('happy', SMILE + PHONE),
  camera: capy('happy', SMILE + CAMERA),
  sick: capy('sad', FROWN + FEVER),
  focus: capy('half', FLAT + LENS),
  cheer: capy('laugh', OPEN + CHEER_FISTS + sparkle(16, 3.2, 1.8))
}

export const CAPY_ART = ART
export const CAPY_ART_IDS = Object.keys(ART)
