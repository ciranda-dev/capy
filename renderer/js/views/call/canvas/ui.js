// The board's icons, its tools and their keys, and the small DOM helpers every part of it uses
import { svg } from './draw.js'
import { t, liveWords } from '../../../i18n.js'

export const ICONS = {
  select: 'M5 3l14 8-6.5 1.6L9 19 5 3z',
  hand: 'M8 11V5.5a1.5 1.5 0 0 1 3 0V10m0-5.5a1.5 1.5 0 0 1 3 0V10m0-4a1.5 1.5 0 0 1 3 0v7.5c0 4-2.6 6.5-6.5 6.5-2.8 0-4.4-1.3-5.8-3.7l-2.2-3.9a1.4 1.4 0 0 1 2.4-1.5L8 13',
  rect: 'M5 6h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z',
  ellipse: 'M12 19c4.4 0 8-3.1 8-7s-3.6-7-8-7-8 3.1-8 7 3.6 7 8 7z',
  diamond: 'M12 3l9 9-9 9-9-9z',
  arrow: 'M5 19L19 5M10 5h9v9',
  line: 'M5 19L19 5',
  text: 'M5 7V5h14v2M12 5v14M9 19h6',
  sticky: 'M5 4h14v10l-6 6H5zM13 20v-6h6',
  pen: 'M4 20l4-1 11-11-3-3L5 16l-1 4zM14 6l3 3',
  eraser:
    'M8 20h12M5.5 13.5l7-7a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L12 19H8.5l-3-3a1.8 1.8 0 0 1 0-2.5z',
  pieces: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  frame: 'M7 3v18M17 3v18M3 7h18M3 17h18',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  copy: 'M8 8h11v11H8zM5 16V5h11',
  front: 'M12 19V5M6 11l6-6 6 6',
  back: 'M12 5v14M6 13l6 6 6-6',
  play: 'M8 5v14l11-7z',
  pause: 'M8 5v14M16 5v14',
  reset: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
  chevron: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  card: 'M4 5h16v14H4zM7 9h10M7 13h6',
  templates: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  vote: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  unlock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 6.8-1.2',
  grid: 'M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16',
  group: 'M3 3h8v8H3zM13 13h8v8h-8zM11 7h4v6',
  task: 'M5 12l4 4 10-10',
  laser: 'M4 20l7-7M13 11l1.5-1.5M16 8l4-4M14 4h6v6',
  follow: 'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  present: 'M3 4h18v12H3zM8 20h8M12 16v4',
  minimize: 'M6 7l6 6 6-6M5 19h14',
  next: 'M9 6l6 6-6 6',
  prev: 'M15 6l-6 6 6 6',
  stamp:
    'M12 3a4 4 0 0 0-2 7.5V13H6a2 2 0 0 0-2 2v2h16v-2a2 2 0 0 0-2-2h-4v-2.5A4 4 0 0 0 12 3zM5 21h14',
  comment: 'M4 5h16v11H9l-5 4V5z',
  dots: 'M5 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M10.8 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M16.6 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0',
  magic:
    'M12 3l1.8 4.6L18.5 9l-4.7 1.6L12 15l-1.8-4.4L5.5 9l4.7-1.4zM19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8zM5 16l.6 1.4 1.4.6-1.4.6L5 20l-.6-1.4L3 18l1.4-.6z'
}

export const TOOLS = liveWords(() => [
  ['select', t('Select'), 'V'],
  ['hand', t('Hand'), 'H'],
  ['rect', t('Rectangle'), 'R'],
  ['ellipse', t('Ellipse'), 'O'],
  ['diamond', t('Diamond'), 'D'],
  ['arrow', t('Arrow'), 'A'],
  ['line', t('Line'), 'L'],
  ['text', t('Text'), 'T'],
  ['sticky', t('Sticky note'), 'N'],
  ['card', t('Card'), 'C'],
  ['frame', t('Frame'), 'F'],
  ['pen', t('Pen'), 'P'],
  ['stamp', t('Stamp'), 'S'],
  ['laser', t('Laser pointer'), 'K'],
  ['eraser', t('Eraser'), 'E']
])
export const KEYS = Object.fromEntries(TOOLS.map(([tool, , key]) => [key.toLowerCase(), tool]))
// The bar's everyday tools; the rest are in More tools, whose slot shows the one in use, so
// the bar never grows. Every letter works whichever it is in
export const MAIN_TOOLS = new Set(['select', 'hand', 'rect', 'arrow', 'text', 'sticky', 'pen'])

export function el(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

export function iconSvg(d) {
  // .icon too: inside a button of the standard the icon takes its size (buttons-btn.css)
  const node = svg('svg', { class: 'cv__icon icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' })
  node.append(
    svg('path', {
      d,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round'
    })
  )
  return node
}

// The board's icon buttons: small and quiet in its bars and panels; md for a lone one
export function iconButton(name, label, d, { size = 'sm' } = {}) {
  const button = el(
    'button',
    'btn btn--icon btn--quiet' + (size === 'sm' ? ' btn--sm' : '') + ' cv__btn cv__btn--' + name
  )
  button.type = 'button'
  button.title = label
  button.setAttribute('aria-label', label)
  button.append(iconSvg(d))
  return button
}
