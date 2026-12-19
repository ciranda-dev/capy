// The canvas's pieces: what an element is, the colours it can take, the system design components, and the geometry
// the board needs (bounds, hit tests, where an arrow meets a shape). An element is plain data, the same that goes over
// presence and into the room:
// { type, x, y, w, h, z, stroke, fill, width, font, text, kind, points, start, end }
import { t, liveWords } from '../../../i18n.js'
import { META } from './boards.js'

// Colours by name, so a board looks the same on every screen and in an exported image.
// The first five are the avatars' looks, so a person's cursor matches their colour
export const COLORS = {
  ink: '#ece9f7',
  lilac: '#c7a6ff',
  mint: '#7fd8b4',
  honey: '#f2c47a',
  sky: '#8cc8ff',
  rose: '#ff9ec4',
  teal: '#6fdcd6',
  red: '#ff8f8f',
  gray: '#8e88a8'
}
export const LOOK_COLORS = ['lilac', 'mint', 'honey', 'sky', 'rose']
export const STROKES = Object.keys(COLORS)
export const FILLS = ['none', 'soft', 'solid']
export const WIDTHS = [1.5, 2.5, 4]
export const FONTS = [14, 18, 24, 32]
export const INK_ON_SOLID = '#1a1030' // text on a solid fill or a sticky note
export const BOARD_BG = '#0a0912'
export const FONT_FAMILY = "Figtree, -apple-system, 'Helvetica Neue', Arial, sans-serif"

// Elements that aren't drawn on the board but kept with it: the interview's problem and timer
export const PROBLEM = 'problem'
export const TIMER = 'timer'

// System design pieces, grouped as the palette shows them, peer-to-peer first. Each is a card
// with an icon (24×24 strokes, the app's icon style) and a label you can rename
export const GROUPS = liveWords(() => [
  { id: 'p2p-net', label: t('P2P network'), color: 'teal' },
  { id: 'p2p-data', label: t('P2P data'), color: 'mint' },
  { id: 'edge', label: t('Clients & edge'), color: 'sky' },
  { id: 'compute', label: t('Compute'), color: 'lilac' },
  { id: 'data', label: t('Data'), color: 'mint' },
  { id: 'messaging', label: t('Messaging'), color: 'honey' },
  { id: 'external', label: t('Other'), color: 'rose' }
])

export const COMPONENTS = liveWords(() => [
  // Peer to peer: who connects, how they find and reach each other
  {
    kind: 'peer',
    label: t('Peer'),
    group: 'p2p-net',
    icon: 'M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 22a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6.4 6.4l4 4M17.6 6.4l-4 4M12 14.5V18'
  },
  {
    kind: 'swarm',
    label: t('Swarm'),
    group: 'p2p-net',
    icon: 'M5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM5 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 5h10M7 19h10M5 7v10M19 7v10M6.5 6.5l11 11M17.5 6.5l-11 11'
  },
  {
    kind: 'dht',
    label: t('DHT'),
    group: 'p2p-net',
    icon: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 5.80a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM18.93 9.80a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM18.93 17.80a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM12 21.80a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM5.07 17.80a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM5.07 9.80a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z'
  },
  {
    kind: 'bootstrap',
    label: t('Bootstrap node'),
    group: 'p2p-net',
    icon: 'M5 21V4M5 4h12l-2.5 4L17 12H5M19 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'
  },
  {
    kind: 'topic',
    label: t('Topic'),
    group: 'p2p-net',
    icon: 'M5 9h15M4 15h15M10 3 8 21M16 3l-2 18'
  },
  {
    kind: 'nat',
    label: t('NAT / firewall'),
    group: 'p2p-net',
    icon: 'M3 5h18v14H3zM3 9.7h18M3 14.3h18M8 5v4.7M16 5v4.7M12 9.7v4.6M8 14.3V19M16 14.3V19'
  },
  {
    kind: 'holepunch',
    label: t('Hole punch'),
    group: 'p2p-net',
    icon: 'M10 3v6M10 15v6M14 3v6M14 15v6M2 12h18M16.5 8.5 20 12l-3.5 3.5'
  },
  {
    kind: 'relay',
    label: t('Relay'),
    group: 'p2p-net',
    icon: 'M4 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM20 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 12h3M15 12h3'
  },
  {
    kind: 'blind-peer',
    label: t('Blind peer'),
    group: 'p2p-net',
    icon: 'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM3 3l18 18'
  },
  {
    kind: 'seeder',
    label: t('Seeder'),
    group: 'p2p-net',
    icon: 'M12 22V12M12 12c0-4.5-3.5-7-8-7 0 4.5 3.5 7 8 7zM12 12c0-3.5 3-6 8-6 0 3.5-3 6-8 6z'
  },
  // Peer to peer: what replicates between them
  {
    kind: 'hypercore',
    label: t('Hypercore'),
    group: 'p2p-data',
    icon: 'M2 8h4.5v8H2zM8.5 8H13v8H8.5zM15 8h4.5v8H15zM21.5 12h.01'
  },
  {
    kind: 'hyperbee',
    label: t('Hyperbee'),
    group: 'p2p-data',
    icon: 'M9 3h6v4H9zM3 15h6v4H3zM15 15h6v4h-6zM12 7v4M6 15v-4h12v4'
  },
  {
    kind: 'autobase',
    label: t('Autobase'),
    group: 'p2p-data',
    icon: 'M3 5h5M3 12h5M3 19h5M8 5c4 0 4 7 8 7M8 19c4 0 4-7 8-7M8 12h8M16 9.5h5v5h-5z'
  },
  {
    kind: 'hyperdrive',
    label: t('Hyperdrive'),
    group: 'p2p-data',
    icon: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zM9 13.5h6'
  },
  {
    kind: 'keypair',
    label: t('Keypair'),
    group: 'p2p-data',
    icon: 'M7.5 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 12h9M18 12v3M21 12v3'
  },
  {
    kind: 'secret-stream',
    label: t('Encrypted stream'),
    group: 'p2p-data',
    icon: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M2 15.5h2M20 15.5h2'
  },
  // Client-server pieces
  {
    kind: 'client',
    label: t('Client'),
    group: 'edge',
    icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5'
  },
  {
    kind: 'mobile',
    label: t('Mobile app'),
    group: 'edge',
    icon: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2'
  },
  {
    kind: 'web',
    label: t('Web app'),
    group: 'edge',
    icon: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 9h18M6.5 6.5h.01M9 6.5h.01'
  },
  {
    kind: 'dns',
    label: t('DNS'),
    group: 'edge',
    icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9M12 3C9.5 5.6 8.3 8.6 8.3 12s1.2 6.4 3.7 9'
  },
  {
    kind: 'cdn',
    label: t('CDN'),
    group: 'edge',
    icon: 'M7 19h10.5a4.5 4.5 0 0 0 .6-8.96A6.5 6.5 0 0 0 5.6 9.2 5 5 0 0 0 7 19z'
  },
  {
    kind: 'lb',
    label: t('Load balancer'),
    group: 'edge',
    icon: 'M12 3v6M12 9l-7 6M12 9l7 6M12 9v6M3 15h4v5H3zM10 15h4v5h-4zM17 15h4v5h-4z'
  },
  {
    kind: 'gateway',
    label: t('API gateway'),
    group: 'edge',
    icon: 'M3 20V9.5L12 4l9 5.5V20M8 20v-6h8v6M3 20h18'
  },
  {
    kind: 'auth',
    label: t('Auth'),
    group: 'edge',
    icon: 'M8 19a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM11.2 11.3 20 2.5M16.5 6l3 3M14 8.5l2 2'
  },
  {
    kind: 'service',
    label: t('Service'),
    group: 'compute',
    icon: 'M5 4h14a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 19 11H5a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 5 4zM5 13h14a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 5 13zM7.5 7.5h.01M7.5 16.5h.01'
  },
  {
    kind: 'worker',
    label: t('Worker'),
    group: 'compute',
    icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1'
  },
  {
    kind: 'database',
    label: t('Database'),
    group: 'data',
    icon: 'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'
  },
  { kind: 'cache', label: t('Cache'), group: 'data', icon: 'M13 2 4 14h7l-1 8 9-12h-7l1-8z' },
  {
    kind: 'storage',
    label: t('Object storage'),
    group: 'data',
    icon: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6l2 13c.3 1.7 2.9 3 6 3s5.7-1.3 6-3l2-13'
  },
  {
    kind: 'search',
    label: t('Search index'),
    group: 'data',
    icon: 'M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM21 21l-5.2-5.2'
  },
  {
    kind: 'warehouse',
    label: t('Data warehouse'),
    group: 'data',
    icon: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5'
  },
  {
    kind: 'queue',
    label: t('Queue'),
    group: 'messaging',
    icon: 'M4 7h16a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 20 17H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 7zM8 7v10M12.5 7v10M17 7v10'
  },
  {
    kind: 'stream',
    label: t('Stream'),
    group: 'messaging',
    icon: 'M2 8c2.5-3 5-3 7.5 0s5 3 7.5 0 3.5-2 5-1M2 16c2.5-3 5-3 7.5 0s5 3 7.5 0 3.5-2 5-1'
  },
  {
    kind: 'external',
    label: t('Third-party API'),
    group: 'external',
    icon: 'M9 2v6M15 2v6M6.5 8h11v4a5.5 5.5 0 0 1-11 0V8zM12 17.5V22'
  }
])

export const COMPONENT_BY_KIND = liveWords(
  () => new Map(COMPONENTS.map((item) => [item.kind, item]))
)

export function colorOf(name) {
  // a peer's '__proto__' or 'constructor' is no colour of ours
  return (typeof name === 'string' && Object.hasOwn(COLORS, name) && COLORS[name]) || COLORS.ink
}

export function groupOf(kind) {
  const group = COMPONENT_BY_KIND.get(kind)?.group
  return GROUPS.find((item) => item.id === group) || GROUPS[1]
}

// A fresh element id, unique enough across everyone drawing at once
export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

const SHAPES = new Set([
  'rect',
  'ellipse',
  'diamond',
  'component',
  'sticky',
  'text',
  'card',
  'frame',
  'lane',
  'stamp'
])
export const BINDABLE = new Set([
  'rect',
  'ellipse',
  'diamond',
  'component',
  'sticky',
  'text',
  'card'
])
export const LINES = new Set(['arrow', 'line'])
// A frame or a lane is picked by its title row or its edge, so a click inside it reaches what it holds or starts a
// marquee
export const HOLDERS = new Set(['frame', 'lane'])
export const HOLDER_HEAD = 56

// What a new element of each type looks like before it's drawn bigger
export function defaults(type, extra = {}) {
  const base = { type, z: 0, stroke: 'ink', fill: 'none', width: 2.5, font: 18, text: '' }
  switch (type) {
    case 'rect':
    case 'ellipse':
    case 'diamond':
      return { ...base, w: 160, h: 96, ...extra }
    case 'sticky':
      return { ...base, w: 190, h: 150, fill: 'solid', stroke: 'honey', font: 16, ...extra }
    case 'text':
      return { ...base, w: 40, h: 34, font: 24, ...extra }
    case 'component': {
      const item = COMPONENT_BY_KIND.get(extra.kind) || COMPONENTS[0]
      return {
        ...base,
        w: 184,
        h: 64,
        stroke: groupOf(item.kind).color,
        fill: 'soft',
        font: 16,
        text: item.label,
        kind: item.kind,
        ...extra
      }
    }
    case 'card':
      return {
        ...base,
        w: 268,
        h: 64,
        font: 14,
        owner: '',
        due: '',
        labels: [],
        checklist: [],
        points: null,
        task: '',
        ...extra
      }
    case 'frame':
      return { ...base, w: 640, h: 480, z: -1000, stroke: 'lilac', width: 1.5, hint: '', ...extra }
    case 'lane':
      return { ...base, w: 300, h: 760, z: -900, limit: 0, done: false, ...extra }
    case 'stamp':
      return { ...base, w: 56, h: 56, kind: 'yes', ...extra }
    case 'arrow':
    case 'line':
      return { ...base, points: [], start: null, end: null, font: 14, ...extra }
    case 'pen':
      return { ...base, points: [], width: 2.5, ...extra }
    default:
      return { ...base, ...extra }
  }
}

// { x, y, w, h } with w and h positive
export function boundsOf(data) {
  if (LINES.has(data.type) || data.type === 'pen') {
    const points = data.points || []
    if (points.length === 0) return { x: 0, y: 0, w: 0, h: 0 }
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const [x, y] of points) {
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
  }
  const x = Math.min(data.x, data.x + data.w)
  const y = Math.min(data.y, data.y + data.h)
  return { x, y, w: Math.abs(data.w), h: Math.abs(data.h) }
}

export function centerOf(data) {
  const box = boundsOf(data)
  return [box.x + box.w / 2, box.y + box.h / 2]
}

export function normalize(data) {
  if (!SHAPES.has(data.type)) return data
  const box = boundsOf(data)
  return { ...data, x: box.x, y: box.y, w: box.w, h: box.h }
}

// Whether a point (world units) touches the element, within `tolerance`
export function hits(data, [px, py], tolerance, all) {
  if (data.type === 'pen') return nearPolyline(data.points || [], px, py, tolerance + data.width)
  if (LINES.has(data.type)) {
    return nearPolyline(lineEnds(data, all), px, py, tolerance + data.width)
  }
  const box = boundsOf(data)
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const hw = box.w / 2 + tolerance
  const hh = box.h / 2 + tolerance
  if (data.type === 'ellipse') {
    return ((px - cx) / hw) ** 2 + ((py - cy) / hh) ** 2 <= 1
  }
  if (data.type === 'diamond') return Math.abs(px - cx) / hw + Math.abs(py - cy) / hh <= 1
  if (HOLDERS.has(data.type)) {
    const inBox = Math.abs(px - cx) <= hw && Math.abs(py - cy) <= hh
    const head = py >= box.y - tolerance && py <= box.y + HOLDER_HEAD
    const edge =
      Math.abs(px - cx) >= box.w / 2 - tolerance || Math.abs(py - cy) >= box.h / 2 - tolerance
    return inBox && (head || edge)
  }
  return Math.abs(px - cx) <= hw && Math.abs(py - cy) <= hh
}

// Whether the element lies inside a box (marquee selection)
export function inside(data, box, all) {
  const own = LINES.has(data.type) ? boundsOfPoints(lineEnds(data, all)) : boundsOf(data)
  return (
    own.x >= box.x &&
    own.y >= box.y &&
    own.x + own.w <= box.x + box.w &&
    own.y + own.h <= box.y + box.h
  )
}

function boundsOfPoints(points) {
  return boundsOf({ type: 'pen', points })
}

function nearPolyline(points, px, py, tolerance) {
  for (let i = 1; i < points.length; i++) {
    if (distanceToSegment(px, py, points[i - 1], points[i]) <= tolerance) return true
  }
  return points.length === 1 && Math.hypot(px - points[0][0], py - points[0][1]) <= tolerance
}

function distanceToSegment(px, py, [x1, y1], [x2, y2]) {
  const dx = x2 - x1
  const dy = y2 - y1
  const length = dx * dx + dy * dy
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / length))
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
}

// Where a line from the shape's centre toward `to` leaves the shape, a little outside it
export function edgePoint(data, [tx, ty], gap = 6) {
  const box = boundsOf(data)
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const dx = tx - cx
  const dy = ty - cy
  if (dx === 0 && dy === 0) return [cx, cy]
  const hw = box.w / 2
  const hh = box.h / 2
  let scale
  if (data.type === 'ellipse') {
    scale = 1 / Math.sqrt((dx / hw) ** 2 + (dy / hh) ** 2)
  } else if (data.type === 'diamond') {
    scale = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
  } else {
    scale = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9))
  }
  const length = Math.hypot(dx, dy)
  const out = scale + gap / length
  return [cx + dx * out, cy + dy * out]
}

// An arrow's two ends as drawn: a bound end sits on its shape's edge, aimed at the other end
export function lineEnds(data, all) {
  const points = data.points || []
  const startShape = data.start && all?.get(data.start.id)
  const endShape = data.end && all?.get(data.end.id)
  const startRef = startShape ? centerOf(startShape) : points[0] || [0, 0]
  const endRef = endShape ? centerOf(endShape) : points[points.length - 1] || [0, 0]
  const start = startShape ? edgePoint(startShape, endRef) : startRef
  const end = endShape ? edgePoint(endShape, startRef) : endRef
  return [start, end]
}

// The topmost bindable shape under a point, for an arrow's end
export function shapeAt(point, ordered, tolerance, skip = null) {
  for (let i = ordered.length - 1; i >= 0; i--) {
    const { id, data } = ordered[i]
    if (id === skip || !BINDABLE.has(data.type)) continue
    if (hits(data, point, tolerance)) return id
  }
  return null
}

// The arrowhead at `end`, coming from `from`: a small filled triangle
export function arrowHead(from, end, width) {
  const angle = Math.atan2(end[1] - from[1], end[0] - from[0])
  const size = 10 + width * 2
  const spread = Math.PI / 7
  const left = [end[0] - size * Math.cos(angle - spread), end[1] - size * Math.sin(angle - spread)]
  const right = [end[0] - size * Math.cos(angle + spread), end[1] - size * Math.sin(angle + spread)]
  return [end, left, right]
}

// A freehand stroke as a smooth path: quadratic curves through the midpoints
export function penPath(points) {
  if (points.length === 0) return ''
  if (points.length < 3) return 'M' + points.map(([x, y]) => x + ' ' + y).join(' L')
  let d = 'M' + points[0][0] + ' ' + points[0][1]
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i]
    const [nx, ny] = points[i + 1]
    d += ` Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`
  }
  const last = points[points.length - 1]
  return d + ` L${last[0]} ${last[1]}`
}

let measurer = null

export function textWidth(text, font, weight = 500) {
  if (!measurer) measurer = document.createElement('canvas').getContext('2d')
  measurer.font = `${weight} ${font}px ${FONT_FAMILY}`
  return measurer.measureText(text).width
}

// Lines of text wrapped to a width (words kept whole where they fit)
export function wrap(text, font, maxWidth, weight = 500) {
  const lines = []
  for (const paragraph of String(text || '').split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue
      const next = line ? line + ' ' + word : word
      if (line && textWidth(next, font, weight) > maxWidth) {
        lines.push(line)
        line = word
      } else {
        line = next
      }
    }
    lines.push(line)
  }
  return lines
}

// How tall a card is: its labels, its title's lines, and a row for what it carries
export function cardHeight(data) {
  const lines = Math.min(6, wrap(data.text || ' ', 14, (data.w || 268) - 28, 600).length)
  let h = 14 + lines * 19 + 12
  if ((data.labels || []).length) h += 14
  const meta = data.owner || data.due || (data.checklist || []).length || data.task
  if (meta || Number.isSafeInteger(data.points)) h += 30
  return Math.max(56, Math.ceil(h))
}

// How big free text is: as wide as its longest line, as tall as its lines
export function textBox(text, font) {
  const lines = String(text || '').split('\n')
  const width = Math.max(...lines.map((line) => textWidth(line || ' ', font)), font)
  return { w: Math.ceil(width + 8), h: Math.ceil(lines.length * font * 1.3 + 8) }
}

// An element as it arrives from someone else (presence, the room, a saved board) has any shape
// a modified app or a bug gives it. cleanElement(data, id) is the element this board can draw,
// hit and export, or null when it is none (not an object, a type this app doesn't know). Only
// what is wrong is changed: numbers that aren't finite or are out of reach, text past its
// length, lists that aren't lists, an arrow's end that names itself. A valid element comes back
// as it was, the same object
const KNOWN = new Set([...SHAPES, ...LINES, 'pen', ...META])
const FAR = 1e6 // world units an element may sit from the middle
const BIG = 1e5 // world units an element may measure
const MAX_POINTS = 2000
const MAX_TEXT = 4000
const MAX_ID = 200
const MAX_AT = 8.64e15 // the latest time a Date can hold

function finite(value, min, max, fallback) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}

function capped(value, max) {
  if (typeof value !== 'string') return ''
  return value.length > max ? value.slice(0, max) : value
}

function pointOk(point) {
  return (
    Array.isArray(point) &&
    point.length >= 2 &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1]) &&
    Math.abs(point[0]) <= FAR &&
    Math.abs(point[1]) <= FAR
  )
}

function pointsOf(value) {
  if (!Array.isArray(value)) return []
  if (value.length <= MAX_POINTS && value.every(pointOk)) return value
  const out = []
  for (const point of value) {
    if (out.length >= MAX_POINTS) break
    if (Array.isArray(point) && typeof point[0] === 'number' && typeof point[1] === 'number') {
      const x = finite(point[0], -FAR, FAR, NaN)
      const y = finite(point[1], -FAR, FAR, NaN)
      if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y])
    }
  }
  return out
}

// An arrow's end: { id } of another element, or null
function endOf(value, id) {
  if (value === null || value === undefined) return value
  if (typeof value !== 'object' || typeof value.id !== 'string' || !value.id) return null
  if (value.id === id || value.id.length > MAX_ID) return null // bound to itself
  return value
}

function labelsOf(value) {
  if (!Array.isArray(value)) return []
  const ok = (name) => typeof name === 'string' && name.length <= 40
  if (value.length <= 20 && value.every(ok)) return value
  return value.filter(ok).slice(0, 20)
}

function checklistOf(value) {
  if (!Array.isArray(value)) return []
  const ok = (item) =>
    !!item && typeof item === 'object' && typeof item.text === 'string' && item.text.length <= 140
  if (value.length <= 50 && value.every(ok)) return value
  const out = []
  for (const item of value) {
    if (out.length >= 50) break
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    out.push(ok(item) ? item : { ...item, text: capped(item.text, 140) })
  }
  return out
}

// A retro's countdown: { ms, running, elapsedMs }, or null
function countdownOf(value) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'object' || !Number.isSafeInteger(value.ms)) return null
  const ms = Math.min(86400000, Math.max(0, value.ms))
  const elapsedMs = finite(value.elapsedMs, 0, 86400000, 0)
  if (ms === value.ms && elapsedMs === (value.elapsedMs ?? 0)) return value
  return { ...value, ms, elapsedMs }
}

export function cleanElement(data, id = null) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  if (typeof data.type !== 'string' || !KNOWN.has(data.type)) return null
  let out = data
  const set = (key, value) => {
    if (Object.is(out[key], value)) return
    if (out === data) out = { ...data }
    out[key] = value
  }
  const type = data.type
  if (data.text !== undefined) set('text', capped(data.text, type === 'comment' ? 1000 : MAX_TEXT))
  if (META.has(type)) {
    if (type === 'problem') set('text', capped(data.text, 2000))
    if (type === 'timer') set('elapsedMs', finite(data.elapsedMs, 0, 1e10, 0))
    if (type === 'retro') set('countdown', countdownOf(data.countdown))
    if (type === 'board' && data.template !== undefined) set('template', capped(data.template, 40))
    // what a comment, a reaction or a dot is on: an element's id, nothing else
    const on = type === 'react' ? data.target : data.on
    if (
      ['comment', 'react', 'vote'].includes(type) &&
      (typeof on !== 'string' || on.length > MAX_ID)
    ) {
      return null
    }
    if (type === 'comment') {
      if (data.made !== undefined) set('made', finite(data.made, 0, MAX_AT, 0))
    }
    return out
  }
  if (SHAPES.has(type)) {
    set('x', finite(data.x, -FAR, FAR, 0))
    set('y', finite(data.y, -FAR, FAR, 0))
    set('w', finite(data.w, -BIG, BIG, 0))
    set('h', finite(data.h, -BIG, BIG, 0))
  }
  if (type === 'text') set('text', capped(data.text, MAX_TEXT))
  if (data.z !== undefined) set('z', finite(data.z, -1e9, 1e9, 0))
  if (data.width !== undefined || LINES.has(type) || type === 'pen') {
    set('width', finite(data.width, 0, 64, 2.5))
  }
  if (data.font !== undefined) set('font', finite(data.font, 4, 200, 18))
  if (data.hint !== undefined) set('hint', capped(data.hint, 300))
  if (data.stroke !== undefined && typeof data.stroke !== 'string') set('stroke', 'ink')
  if (data.kind !== undefined) set('kind', capped(data.kind, 40))
  if (data.group !== undefined && data.group !== null) set('group', capped(data.group, 64))
  if (data.task !== undefined) set('task', capped(data.task, MAX_ID))
  if (data.owner !== undefined) set('owner', capped(data.owner, MAX_ID))
  if (data.due !== undefined) set('due', capped(data.due, 32))
  if (data.labels !== undefined) set('labels', labelsOf(data.labels))
  if (data.checklist !== undefined) set('checklist', checklistOf(data.checklist))
  if (type === 'card' && data.points !== undefined && data.points !== null) {
    const ok = Number.isSafeInteger(data.points) && data.points >= 0 && data.points <= 999
    if (!ok) set('points', null)
  }
  if (type === 'lane' && data.limit !== undefined) {
    set('limit', Number.isSafeInteger(data.limit) ? Math.min(99, Math.max(0, data.limit)) : 0)
  }
  if (LINES.has(type) || type === 'pen') set('points', pointsOf(data.points))
  if (LINES.has(type)) {
    if (data.start !== undefined) set('start', endOf(data.start, id))
    if (data.end !== undefined) set('end', endOf(data.end, id))
  }
  return out
}

// An element's id and time as they arrive: a string of a sane length, and a time a Date holds
export function cleanId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= MAX_ID ? id : null
}

export function cleanAt(at) {
  return finite(at, 0, MAX_AT, 0)
}

// Someone's cursor over presence: { x, y, sel, laser, lead } with x and y finite (or gone),
// sel a short list of ids, lead a view of the board { x, y, w, h } (or gone); null for none
export function cleanCursor(cursor) {
  if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) return null
  const out = { ...cursor }
  const x = finite(cursor.x, -FAR, FAR, NaN)
  const y = finite(cursor.y, -FAR, FAR, NaN)
  if (Number.isFinite(x) && Number.isFinite(y)) {
    out.x = x
    out.y = y
  } else {
    delete out.x
    delete out.y
    delete out.laser
  }
  const sel = Array.isArray(cursor.sel) ? cursor.sel : []
  out.sel = sel.filter((one) => typeof one === 'string' && one.length <= MAX_ID).slice(0, 100)
  const lead = cursor.lead
  delete out.lead
  if (lead && typeof lead === 'object') {
    const area = {
      x: finite(lead.x, -FAR, FAR, NaN),
      y: finite(lead.y, -FAR, FAR, NaN),
      w: finite(lead.w, 0, 2 * FAR, NaN),
      h: finite(lead.h, 0, 2 * FAR, NaN)
    }
    if (Object.values(area).every(Number.isFinite) && area.w > 0 && area.h > 0) out.lead = area
  }
  return out
}
