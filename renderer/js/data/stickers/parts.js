// The pieces sticker art shares: the ink and colours of Capy's look (brand/ and
// renderer/css/tokens.css) and the small drawings that sit around a face. The face itself is
// data/capy-art.js's `capy`; a pack puts the two together.
export const INK = 'stroke="#2a1850" stroke-width="1.6" fill="none" stroke-linecap="round"'
export const SOFT_INK = 'stroke="#2a1850" stroke-width="1.1" fill="none" stroke-linecap="round"'
export const PINK = '#ff6b9d'
export const BLUSH = '#ff8fb8'
export const HONEY = '#ffc861'
export const MINT = '#3ccf91'
export const SKY = '#6cc4ff'
export const PURPLE = '#9b7cf0'
export const WATER = '#c9e8ff'
export const RED = '#e5484d'
// A device's body: dark enough to be a device on the light face, and still seen on a dark theme
const DEEP = '#5a3fa8'

export const FROWN = `<path d="M13.6 25q2.4-2 4.8 0" ${INK} />`
export const FLAT = `<path d="M13.8 24h4.4" ${INK} />`
export const SMIRK = `<path d="M13.2 23.4q3 .2 5 2.2" ${INK} />`
export const OPEN = `<path d="M12.8 22.8h6.4a3.2 3.2 0 0 1-6.4 0z" fill="#2a1850" />`
export const PUCKER = `<ellipse cx="16" cy="23.6" rx="1.6" ry="1.3" fill="${PINK}" />`
export const WAVY = `<path d="M13.2 24.4q1.4 1.2 2.8 0t2.8 0" stroke="#2a1850" stroke-width="1.3" fill="none" stroke-linecap="round" />`

// A tear, from (x, y) down 2.4·r
export const tear = (x, y, r = 1) =>
  `<path d="M${x} ${y}q${1.4 * r} ${2 * r} 0 ${2.4 * r}q-${1.4 * r}-${0.4 * r} 0-${2.4 * r}z" fill="${SKY}" opacity=".9" />`

export const ZZZ = `<path d="M24 2.2h3.4l-3.4 4h3.4" stroke="${PURPLE}" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round" /><path d="M28.4 0.9h2.2l-2.2 2.5h2.2" stroke="${PURPLE}" stroke-width="1.1" fill="none" stroke-linecap="round" stroke-linejoin="round" /><ellipse cx="16" cy="24.2" rx="1.3" ry="1" fill="#2a1850" />`

export const SUN =
  `<circle cx="26.6" cy="4.6" r="2.4" fill="${HONEY}" />` +
  `<path d="M26.6 0.8v1.1M26.6 7.3v1.1M22.8 4.6h1.1M29.3 4.6h1.1M24 2l.8.8M28.4 6.4l.8.8M29.2 2l-.8.8M24.8 6.4l-.8.8" stroke="${HONEY}" stroke-width="1" stroke-linecap="round" />`

export const MOON = `<path d="M5.6 1.8a3.4 3.4 0 1 0 3.6 5.6A4 4 0 0 1 5.6 1.8z" fill="${HONEY}" />`

export const SPEED = `<path d="M1 12.4h3.2M0.4 16h4.2M1 19.6h3.2" stroke="${PURPLE}" stroke-width="1.2" stroke-linecap="round" /><circle cx="3" cy="23.2" r="1.1" fill="${WATER}" /><circle cx="6" cy="25.2" r=".7" fill="${WATER}" />`

export const PLATE =
  `<circle cx="26.6" cy="23.4" r="4.1" fill="#f4f1fa" stroke="#2a1850" stroke-width="1.1" />` +
  `<circle cx="26.6" cy="23.4" r="2.4" fill="none" stroke="${BLUSH}" stroke-width=".9" />` +
  `<path d="M22.6 20.2v3M21.8 20.2v1.6a.8.8 0 0 0 1.6 0v-1.6" stroke="${PURPLE}" stroke-width="1" stroke-linecap="round" />` +
  `<path d="M26.6 17.8q-1-1.1 0-2.2t0-2.2M29.2 18.2q-1-1.1 0-2.2" stroke="${PURPLE}" stroke-width="1" fill="none" stroke-linecap="round" />`

export const PIZZA =
  `<path d="M21 19.8h9.6L25.8 31z" fill="${HONEY}" stroke="#2a1850" stroke-width="1.1" stroke-linejoin="round" />` +
  `<rect x="20.4" y="18.4" width="10.8" height="2.6" rx="1.3" fill="#e0a458" stroke="#2a1850" stroke-width="1.1" />` +
  `<circle cx="24.6" cy="23.4" r="1.3" fill="${RED}" /><circle cx="27.6" cy="24.2" r="1.1" fill="${RED}" /><circle cx="25.9" cy="27.2" r=".9" fill="${RED}" />`

// A star, centred at (x, y), r from its middle to a point
export const star = (x, y, r, fill = HONEY) => {
  const n = (value) => Math.round(value * 100) / 100
  return `<path d="M${n(x)} ${n(y - r)}l${n(r * 0.28)} ${n(r * 0.62)} ${n(r * 0.67)} ${n(r * 0.1)}-${n(r * 0.49)} ${n(r * 0.46)} ${n(r * 0.16)} ${n(r * 0.67)}-${n(r * 0.62)}-${n(r * 0.35)}-${n(r * 0.62)} ${n(r * 0.35)} ${n(r * 0.16)}-${n(r * 0.67)}-${n(r * 0.49)}-${n(r * 0.46)} ${n(r * 0.67)}-${n(r * 0.1)}z" fill="${fill}" />`
}

export const MIC =
  `<rect x="23.6" y="17.6" width="3.6" height="5.8" rx="1.8" fill="#f4f1fa" stroke="#2a1850" stroke-width="1.1" />` +
  `<path d="M22.4 21.6a3.2 3.2 0 0 0 6 0M25.4 24.8v2.2" ${SOFT_INK} />` +
  `<path d="M22.2 16.2l6.8 8.8" stroke="${RED}" stroke-width="1.8" stroke-linecap="round" />`

export const SOUND = `<path d="M28.8 13.6q1.8 2.6 0 5.2M30.2 11.8q2.8 4.2 0 8.8" stroke="${PURPLE}" stroke-width="1.2" fill="none" stroke-linecap="round" />`
export const QUESTION = `<path d="M5.2 3.2a2 2 0 1 1 3.2 1.7q-1.2.8-1.2 2.1" stroke="${PURPLE}" stroke-width="1.3" fill="none" stroke-linecap="round" /><circle cx="7.2" cy="9.6" r=".9" fill="${PURPLE}" />`

export const ROCKET =
  `<path d="M24.8 8.2c3-3 5.4-3.4 6.4-3.4.2 1-.2 3.4-3.2 6.4l-3.4 3.4-3.2-3.2z" fill="#f4f1fa" stroke="#2a1850" stroke-width="1.1" stroke-linejoin="round" />` +
  `<circle cx="27.4" cy="5.4" r="1" fill="${SKY}" stroke="#2a1850" stroke-width=".7" />` +
  `<path d="M24.2 11.4l-2 .4.4-2M23.6 7.4l-1.2-1.2M26.6 10.4l1.2 1.2" stroke="${RED}" stroke-width="1.2" stroke-linecap="round" />`

export const CLOCK =
  `<circle cx="26.4" cy="4.8" r="3.1" fill="#f4f1fa" stroke="#2a1850" stroke-width="1.1" />` +
  `<path d="M26.4 2.8v2.2l1.5 1" stroke="#2a1850" stroke-width="1" fill="none" stroke-linecap="round" stroke-linejoin="round" />` +
  `<path d="M23.8 1.4l-1-.9M29 1.4l1-.9" stroke="${PURPLE}" stroke-width="1.1" stroke-linecap="round" />`

export const MEDAL =
  `<path d="M24.4 17.2l1.8 4.2 1.6-2.4 2.6.6-1.8-4.2z" fill="${RED}" />` +
  `<circle cx="27.4" cy="23.2" r="3.2" fill="${HONEY}" stroke="#2a1850" stroke-width="1.1" />` +
  `${star(27.4, 23.2, 2)}`

export const ONSEN =
  `<path d="M0 26.4q4-2 8 0t8 0 8 0 8 0V32H0z" fill="${SKY}" opacity=".82" />` +
  `<path d="M0 26.4q4-2 8 0t8 0 8 0 8 0" stroke="${WATER}" stroke-width="1" fill="none" />` +
  `<path d="M7 10q-1.6-2 0-3.8T7 2.4M25 10q1.6-2 0-3.8T25 2.4" stroke="${WATER}" stroke-width="1.2" fill="none" stroke-linecap="round" />` +
  `<rect x="11.4" y="4.2" width="9.2" height="3" rx="1.4" fill="${BLUSH}" stroke="#2a1850" stroke-width=".9" />`

export const ANGER = `<path d="M24.4 3l1.6 1.6M26 3l-1.6 1.6M27.6 1.8l1.3 1.3M28.9 1.8l-1.3 1.3" stroke="${RED}" stroke-width="1.1" stroke-linecap="round" />`

export const LAPTOP =
  `<rect x="1.8" y="19.6" width="12.6" height="8.8" rx="1.4" fill="${DEEP}" stroke="#2a1850" stroke-width="1.1" />` +
  `<rect x="3.4" y="21.2" width="9.8" height="5.4" rx=".8" fill="${WATER}" />` +
  `<path d="M.9 29.2h14.4" stroke="#2a1850" stroke-width="1.3" stroke-linecap="round" />`

export const PHONE =
  `<rect x="25.2" y="18.4" width="5.8" height="9.8" rx="1.6" fill="${DEEP}" stroke="#2a1850" stroke-width="1.1" />` +
  `<rect x="26.4" y="19.8" width="3.8" height="5.4" rx=".6" fill="${WATER}" />` +
  `<circle cx="28.3" cy="26.8" r=".7" fill="${WATER}" />`

export const LENS =
  `<circle cx="6.4" cy="6.4" r="4.4" fill="${WATER}" stroke="#2a1850" stroke-width="1.2" />` +
  `<path d="M9.8 9.8l4.4 4.4" stroke="#2a1850" stroke-width="1.6" stroke-linecap="round" />`

// Hands. Capy's paw is a pale mitten with one ink outline all round it (the shapes are drawn
// twice: fat in ink, then in the paw's colour on top), so fingers read as one shape, however small
export const HAND = '#f1e8ff'
export const mitten = (shapes) =>
  `<g fill="#2a1850" stroke="#2a1850" stroke-width="2.4" stroke-linejoin="round">${shapes}</g><g fill="${HAND}">${shapes}</g>`

// An open hand, palm to you, its palm's centre at (x, y), turned and sized as told; flip -1
// for the other hand (the thumb on the right)
export const hand = (x, y, turn = 0, size = 1, flip = 1) =>
  `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${size * flip} ${size})">` +
  mitten(
    '<rect x="-3.9" y="-8.6" width="1.9" height="7" rx=".95" /><rect x="-1.7" y="-9.6" width="1.9" height="8" rx=".95" />' +
      '<rect x=".5" y="-8.8" width="1.9" height="7.4" rx=".95" /><rect x="2.7" y="-7.4" width="1.9" height="6" rx=".95" />' +
      '<rect x="-3.9" y="-3.4" width="8.5" height="8.2" rx="3" /><rect x="-7" y="-1.6" width="2.4" height="5.6" rx="1.2" transform="rotate(-30 -5.8 2)" />'
  ) +
  '</g>'

// A fist with its thumb up; `down` turns it over and takes it up the cheek
export const thumb = (down = false) =>
  `<g${down ? ' transform="translate(0 42) scale(1 -1)"' : ''}><g transform="translate(30 29) scale(.9) translate(-30 -29)">` +
  mitten(
    '<rect x="21.4" y="11.6" width="5.6" height="10" rx="2.8" /><rect x="19.4" y="19" width="11" height="10" rx="3.8" />'
  ) +
  `<path d="M27.2 22.6h2.6M27.2 25.4h2.6" stroke="#2a1850" stroke-width=".9" stroke-linecap="round" /></g></g>`

export const OK_HAND =
  `<g transform="translate(-1.8 0)">` +
  mitten(
    '<rect x="25.2" y="12.6" width="2.2" height="7" rx="1.1" transform="rotate(-10 26.3 19)" /><rect x="27.4" y="12.8" width="2.2" height="7" rx="1.1" transform="rotate(6 28.5 19)" /><rect x="29.2" y="15" width="2" height="6" rx="1" transform="rotate(20 30.2 20)" />' +
      '<rect x="19.6" y="18.4" width="10.8" height="10.6" rx="4.4" />'
  ) +
  `<circle cx="24.6" cy="23.2" r="2.3" fill="#e6d6ff" stroke="#2a1850" stroke-width="1.1" /></g>`

export const SIGH = `<path d="M3.6 6.4q4-1.6 8 .2" stroke="${PURPLE}" stroke-width="1.2" fill="none" stroke-linecap="round" />`

export const BOOK =
  `<path d="M1.6 22.2q6-1.8 12.8 0v8q-6.8-1.8-12.8 0z" fill="${HONEY}" stroke="#2a1850" stroke-width="1.1" stroke-linejoin="round" />` +
  `<path d="M14.4 22.2q6-1.8 12.8 0v8q-6.8-1.8-12.8 0z" fill="#f4f1fa" stroke="#2a1850" stroke-width="1.1" stroke-linejoin="round" />`

export const NOTE =
  `<path d="M11.6 5.8v11.6a2.8 2.4 0 1 1-1.7-2.3V5.8z" fill="#2a1850" />` +
  `<path d="M11.6 5.8l6.2-1.7v9.9" stroke="#2a1850" stroke-width="1.3" fill="none" stroke-linecap="round" />`

export const BULB =
  `<path d="M16.4 1.8a5.8 5.8 0 0 1 3.3 10.6c-.9.7-1.3 1.5-1.3 2.4v.7h-4v-.7c0-.9-.4-1.7-1.3-2.4a5.8 5.8 0 0 1 3.3-10.6z" fill="${HONEY}" stroke="#2a1850" stroke-width="1.1" stroke-linejoin="round" />` +
  `<path d="M14.4 18.4h4M15 20.6h2.8" stroke="#2a1850" stroke-width="1.1" stroke-linecap="round" />`

export const DROP = `<path d="M6 4.6c2.2 2.8 3.2 4.4 3.2 5.6a3.2 3.2 0 0 1-6.4 0c0-1.2 1-2.8 3.2-5.6z" fill="${SKY}" />`

export const SNOW = `<path d="M5.4 2.6v9.6M1.2 5.2l8.4 5.4M9.6 5.2l-8.4 5.4" stroke="${WATER}" stroke-width="1.3" stroke-linecap="round" />`

export const COIN =
  `<circle cx="6" cy="6" r="4.6" fill="${HONEY}" stroke="#2a1850" stroke-width="1.1" />` +
  `<path d="M7.5 4.7C7.3 3.5 4.5 3.4 4.5 5S7.5 5.6 7.5 7.3C7.5 9 4.6 8.9 4.4 7.5M6 2.8v1M6 9.2v1" stroke="#2a1850" stroke-width=".95" fill="none" stroke-linecap="round" />`

export const FEVER =
  `<rect x="25.6" y="1.6" width="2.8" height="8.4" rx="1.4" fill="#f4f1fa" stroke="#2a1850" stroke-width="1.1" />` +
  `<circle cx="27" cy="11" r="2.2" fill="${RED}" stroke="#2a1850" stroke-width="1" />`

export const CAMERA =
  `<rect x="22.4" y="4.4" width="9" height="6.4" rx="1.6" fill="${DEEP}" stroke="#2a1850" stroke-width="1.1" />` +
  `<circle cx="26.9" cy="7.6" r="2.2" fill="${WATER}" />` +
  `<path d="M24.4 4.4l1-1.6h3l1 1.6" fill="${DEEP}" stroke="#2a1850" stroke-width="1" stroke-linejoin="round" />`

export const FORK =
  `<path d="M3.4 21.6v-6.4a1.2 1.2 0 0 1 2.4 0v6.4M4.6 21.6v-6.4a1.2 1.2 0 0 1 2.4 0v6.4M5.8 21.6v6.8" stroke="#2a1850" stroke-width="1.1" fill="none" stroke-linecap="round" />` +
  `<path d="M1.4 28.4h9" stroke="#2a1850" stroke-width="1.1" stroke-linecap="round" />`
