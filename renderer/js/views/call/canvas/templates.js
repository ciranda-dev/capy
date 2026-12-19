// The boards a canvas starts from, and the parts a model's answer becomes (a mind map, the
// stickies grouped by theme). No DOM: the templates take `t`, so the tests run it as it is.
import { FRAME_HEAD, RETRO } from './boards.js'

// The boards a canvas can start from, in the picker's order. Each is a list of elements made
// at an origin: { key, data } where a line's `start` and `end` name other keys
export function templates(t) {
  const list = [
    ['blank', t('Blank'), t('An empty board to draw on'), () => []],
    ['design', t('System design'), t('A problem, a timer and the pieces'), () => []],
    ['kanban', t('Kanban'), t('Backlog, Doing, Review, Done'), kanban],
    ['scrum', t('Scrum board'), t('Sprint goal, lanes and story points'), scrum],
    [
      'retro-ssc',
      t('Retro: Start, Stop, Continue'),
      t('Hidden notes until everyone is ready'),
      retroSsc
    ],
    [
      'retro-wta',
      t('Retro: Went well, To improve, Action items'),
      t('Hidden notes until everyone is ready'),
      retroWta
    ],
    ['brainstorm', t('Brainstorm'), t('A question and room for ideas'), brainstorm],
    ['mindmap', t('Mind map'), t('A main idea and its branches'), mindmap],
    ['timeline', t('Timeline'), t('Milestones along a line'), timeline],
    ['matrix', t('Priority matrix'), t('Impact against effort, 2×2'), matrix],
    ['swot', t('SWOT'), t('Strengths, weaknesses, opportunities, threats'), swot],
    ['flowchart', t('Flowchart'), t('Start, steps, a decision, end'), flowchart],
    ['storymap', t('User story map'), t('Activities, steps and releases'), storymap]
  ]
  return list.map(([id, label, hint, fn]) => ({
    id,
    label,
    hint,
    build: (origin) => fn(origin, t)
  }))
}

const LANE_W = 300
const LANE_H = 760
const GAP = 24

function lane(key, x, y, text, extra = {}) {
  return {
    key,
    data: {
      type: 'lane',
      x,
      y,
      w: LANE_W,
      h: LANE_H,
      z: -900,
      text,
      limit: 0,
      done: false,
      ...extra
    }
  }
}

function frame(key, x, y, w, h, text, stroke, extra = {}) {
  return {
    key,
    data: { type: 'frame', x, y, w, h, z: -1000, text, stroke, hint: '', width: 1.5, ...extra }
  }
}

function sticky(key, x, y, hint, stroke = 'honey', extra = {}) {
  return {
    key,
    data: {
      type: 'sticky',
      x,
      y,
      w: 190,
      h: 150,
      z: 1,
      stroke,
      fill: 'solid',
      width: 2.5,
      font: 16,
      text: '',
      hint,
      ...extra
    }
  }
}

function shape(key, type, x, y, w, h, text, stroke, extra = {}) {
  return {
    key,
    data: { type, x, y, w, h, z: 1, stroke, fill: 'soft', width: 2.5, font: 18, text, ...extra }
  }
}

function link(key, from, to, extra = {}) {
  return {
    key,
    data: {
      type: 'arrow',
      points: [],
      start: { id: from },
      end: { id: to },
      z: 0,
      stroke: 'gray',
      fill: 'none',
      width: 2.5,
      font: 14,
      text: '',
      ...extra
    }
  }
}

function kanban([x, y], t) {
  return [
    lane('backlog', x, y, t('Backlog')),
    lane('doing', x + (LANE_W + GAP), y, t('Doing'), { limit: 3 }),
    lane('review', x + (LANE_W + GAP) * 2, y, t('Review'), { limit: 2 }),
    lane('done', x + (LANE_W + GAP) * 3, y, t('Done'), { done: true })
  ]
}

function scrum([x, y], t) {
  const width = LANE_W * 4 + GAP * 3
  return [
    frame('goal-frame', x, y, width, 170, t('Sprint goal'), 'honey', { z: -1001 }),
    sticky('goal', x + 16, y + FRAME_HEAD - 8, t('What this sprint is for'), 'honey', {
      w: width - 32,
      h: 90,
      font: 18,
      goal: true
    }),
    lane('backlog', x, y + 200, t('Backlog'), { points: true }),
    lane('sprint', x + (LANE_W + GAP), y + 200, t('Sprint'), { points: true }),
    lane('progress', x + (LANE_W + GAP) * 2, y + 200, t('In progress'), { limit: 3, points: true }),
    lane('done', x + (LANE_W + GAP) * 3, y + 200, t('Done'), { done: true, points: true })
  ]
}

function retroSsc(origin, t) {
  return retro(origin, t, 'ssc')
}

function retroWta(origin, t) {
  return retro(origin, t, 'wta')
}

function retro([x, y], t, kind) {
  const columns =
    kind === 'ssc'
      ? [
          ['start', t('Start'), t('What should we begin doing?'), 'mint'],
          ['stop', t('Stop'), t('What should we stop doing?'), 'red'],
          ['continue', t('Continue'), t('What should we keep doing?'), 'sky']
        ]
      : [
          ['well', t('Went well'), t('What worked for us?'), 'mint'],
          ['improve', t('To improve'), t('What got in the way?'), 'honey'],
          ['actions', t('Action items'), t('What will we do next?'), 'sky']
        ]
  // three columns that fit the board's view together, notes stacked in each
  const w = 460
  const out = columns.map(([key, text, hint, stroke], i) =>
    frame(key, x + i * (w + GAP), y, w, 720, text, stroke, { hint, column: true })
  )
  out.push({
    key: RETRO,
    data: { type: 'retro', kind, revealed: false, countdown: null }
  })
  return out
}

function brainstorm([x, y], t) {
  return [
    sticky('question', x, y, t('The question we are answering'), 'lilac', {
      w: 1200,
      h: 110,
      font: 24
    }),
    frame('ideas', x, y + 140, 1200, 720, t('Ideas'), 'honey', {
      hint: t('One idea per sticky note'),
      column: true
    })
  ]
}

function mindmap([x, y], t) {
  const cx = x + 500
  const cy = y + 300
  const out = [
    shape('center', 'ellipse', cx - 120, cy - 60, 240, 120, '', 'lilac', {
      fill: 'solid',
      hint: t('Main idea'),
      font: 22
    })
  ]
  const spots = [
    [cx - 470, cy - 230],
    [cx + 270, cy - 230],
    [cx - 470, cy + 140],
    [cx + 270, cy + 140]
  ]
  spots.forEach(([bx, by], i) => {
    out.push(
      shape('branch' + i, 'rect', bx, by, 200, 90, '', ['mint', 'sky', 'honey', 'rose'][i], {
        hint: t('Branch')
      })
    )
    out.push(link('edge' + i, 'center', 'branch' + i, { type: 'line' }))
  })
  return out
}

function timeline([x, y], t) {
  const out = [
    {
      key: 'axis',
      data: {
        type: 'arrow',
        points: [
          [x, y + 220],
          [x + 1300, y + 220]
        ],
        start: null,
        end: null,
        z: 0,
        stroke: 'gray',
        fill: 'none',
        width: 4,
        font: 14,
        text: ''
      }
    }
  ]
  for (let i = 0; i < 5; i++) {
    const mx = x + 80 + i * 280
    out.push(shape('dot' + i, 'ellipse', mx - 14, y + 206, 28, 28, '', 'lilac', { fill: 'solid' }))
    out.push(sticky('milestone' + i, mx - 95, y, t('Milestone'), 'sky', { h: 170 }))
    out.push(sticky('date' + i, mx - 95, y + 260, t('When'), 'gray', { h: 70, font: 14 }))
  }
  return out
}

function quad([x, y], names, t, size = 560) {
  return names.map(([key, text, hint, stroke], i) =>
    frame(
      key,
      x + (i % 2) * (size + GAP),
      y + Math.floor(i / 2) * (size + GAP),
      size,
      size,
      text,
      stroke,
      {
        hint,
        column: true
      }
    )
  )
}

function matrix([x, y], t) {
  const out = quad(
    [x + 60, y + 40],
    [
      ['quick', t('Quick wins'), t('High impact, little effort'), 'mint'],
      ['big', t('Big projects'), t('High impact, a lot of effort'), 'sky'],
      ['fill', t('Fill-ins'), t('Low impact, little effort'), 'honey'],
      ['drop', t('Not worth it'), t('Low impact, a lot of effort'), 'red']
    ],
    t
  )
  out.push(
    shape('impact', 'text', x, y + 40, 40, 34, t('Impact ↑'), 'ink', { fill: 'none', font: 18 }),
    shape('effort', 'text', x + 60, y + 1210, 40, 34, t('Effort →'), 'ink', {
      fill: 'none',
      font: 18
    })
  )
  return out
}

function swot(origin, t) {
  return quad(
    origin,
    [
      ['strengths', t('Strengths'), t('What we do well'), 'mint'],
      ['weaknesses', t('Weaknesses'), t('Where we fall short'), 'red'],
      ['opportunities', t('Opportunities'), t('What we could use'), 'sky'],
      ['threats', t('Threats'), t('What could hurt us'), 'honey']
    ],
    t
  )
}

function flowchart([x, y], t) {
  return [
    shape('start', 'ellipse', x + 200, y, 200, 90, t('Start'), 'mint'),
    shape('step1', 'rect', x + 200, y + 170, 200, 96, t('Step'), 'sky'),
    shape('choice', 'diamond', x + 180, y + 350, 240, 150, t('Decision?'), 'honey'),
    shape('yes', 'rect', x - 60, y + 590, 200, 96, t('Yes: step'), 'sky'),
    shape('no', 'rect', x + 460, y + 590, 200, 96, t('No: step'), 'sky'),
    shape('end', 'ellipse', x + 200, y + 790, 200, 90, t('End'), 'rose'),
    link('a1', 'start', 'step1'),
    link('a2', 'step1', 'choice'),
    link('a3', 'choice', 'yes', { text: t('Yes') }),
    link('a4', 'choice', 'no', { text: t('No') }),
    link('a5', 'yes', 'end'),
    link('a6', 'no', 'end')
  ]
}

function storymap([x, y], t) {
  const width = 4 * 220 + 40
  const rows = [
    ['activities', t('Activities'), t('What people do, left to right'), 'lilac', 210],
    ['steps', t('Steps'), t('The steps of each activity'), 'sky', 210],
    ['release1', t('Release 1'), t('The stories that ship first'), 'mint', 260],
    ['release2', t('Release 2'), t('What comes next'), 'honey', 260]
  ]
  const out = []
  let top = y
  for (const [key, text, hint, stroke, h] of rows) {
    out.push(frame(key, x, top, width, h, text, stroke, { hint, column: true }))
    if (key === 'activities' || key === 'steps') {
      for (let i = 0; i < 4; i++) {
        out.push(
          sticky(
            key + i,
            x + 20 + i * 220,
            top + FRAME_HEAD - 8,
            key === 'activities' ? t('Activity') : t('Step'),
            stroke,
            {
              h: 120
            }
          )
        )
      }
    }
    top += h + GAP
  }
  return out
}

// A template's elements with their ids: `idFor(key)` names each one (and the lines' ends)
export function instantiate(parts, idFor) {
  return parts.map(({ key, data }) => {
    const out = { ...data }
    if (out.start?.id) out.start = { id: idFor(out.start.id) }
    if (out.end?.id) out.end = { id: idFor(out.end.id) }
    return { id: key === RETRO ? RETRO : idFor(key), data: out }
  })
}

// Where a template's elements reach, from its origin: { w, h }
export function extentOf(parts) {
  let w = 0
  let h = 0
  for (const { data } of parts) {
    if (Array.isArray(data.points) && data.points.length) {
      for (const [px, py] of data.points) {
        w = Math.max(w, px)
        h = Math.max(h, py)
      }
    } else if (Number.isFinite(data.x)) {
      w = Math.max(w, data.x + data.w)
      h = Math.max(h, data.y + data.h)
    }
  }
  return { w, h }
}

// ---- With a model

const BRANCH_COLORS = ['mint', 'sky', 'honey', 'rose', 'lilac', 'teal']

// A mind map the model made of a call ({ center, branches: [{ title, points }] }) as a
// template's parts at an origin: the center, its branches around it, their points beyond
export function mindmapParts({ center, branches }, [x, y]) {
  const cx = x + 700
  const cy = y + 520
  const parts = [
    {
      key: 'center',
      data: {
        type: 'ellipse',
        x: cx - 140,
        y: cy - 70,
        w: 280,
        h: 140,
        z: 1,
        stroke: 'lilac',
        fill: 'solid',
        width: 2.5,
        font: 22,
        text: center
      }
    }
  ]
  const n = Math.max(1, branches.length)
  branches.forEach((branch, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / n
    const bx = Math.round(cx + Math.cos(angle) * 380)
    const by = Math.round(cy + Math.sin(angle) * 300)
    const stroke = BRANCH_COLORS[i % BRANCH_COLORS.length]
    const key = 'b' + i
    parts.push({
      key,
      data: {
        type: 'rect',
        x: bx - 110,
        y: by - 40,
        w: 220,
        h: 80,
        z: 1,
        stroke,
        fill: 'soft',
        width: 2.5,
        font: 18,
        text: branch.title
      }
    })
    parts.push({
      key: 'e' + i,
      data: {
        type: 'line',
        points: [],
        start: { id: 'center' },
        end: { id: key },
        z: 0,
        stroke,
        fill: 'none',
        width: 2.5,
        font: 14,
        text: ''
      }
    })
    branch.points.forEach((point, j) => {
      const spread = (j - (branch.points.length - 1) / 2) * 0.32
      const px = Math.round(cx + Math.cos(angle + spread) * 700)
      const py = Math.round(cy + Math.sin(angle + spread) * 520)
      const pkey = key + 'p' + j
      parts.push({
        key: pkey,
        data: {
          type: 'rect',
          x: px - 90,
          y: py - 26,
          w: 180,
          h: 52,
          z: 1,
          stroke,
          fill: 'none',
          width: 1.5,
          font: 14,
          text: point
        }
      })
      parts.push({
        key: key + 'l' + j,
        data: {
          type: 'line',
          points: [],
          start: { id: key },
          end: { id: pkey },
          z: 0,
          stroke,
          fill: 'none',
          width: 1.5,
          font: 14,
          text: ''
        }
      })
    })
  })
  return parts
}

// Stickies grouped by theme ([{ theme, ids }]) as frames side by side from an origin, each
// note in a grid in its frame: { frames: [{ key, data }], places: [{ id, x, y }] }
export function themeLayout(groups, [x, y], { w = 190, h = 150, gap = 14, across = 3 } = {}) {
  const frames = []
  const places = []
  const width = across * (w + gap) + gap
  groups.forEach((group, i) => {
    const fx = x + i * (width + 24)
    const rows = Math.max(1, Math.ceil(group.ids.length / across))
    frames.push({
      key: 'theme' + i,
      data: {
        type: 'frame',
        x: fx,
        y,
        w: width,
        h: FRAME_HEAD + rows * (h + gap) + gap,
        z: -1000,
        text: group.theme,
        stroke: BRANCH_COLORS[i % BRANCH_COLORS.length],
        hint: '',
        width: 1.5,
        column: true
      }
    })
    group.ids.forEach((id, j) => {
      places.push({
        id,
        x: fx + gap + (j % across) * (w + gap),
        y: y + FRAME_HEAD + Math.floor(j / across) * (h + gap)
      })
    })
  })
  return { frames, places }
}
