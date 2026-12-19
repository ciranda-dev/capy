// The call's Canvas: ana opens it and adds system design pieces (a load balancer, a service, a
// database) and arrows between them; bruno sees them live, and each sees the other's cursor. After
// the call the notes have a Canvas tab with the board, and after ana restarts the board is still in
// the room.
const ROOM = (h) => `Canvas ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const PIECES = [
  ['lb', 'Load balancer'],
  ['service', 'Service'],
  ['database', 'Database']
]

module.exports = {
  order: 60,
  plan: [['a', 'b'], ['a2']],
  timeout: 420000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')

      await openCanvas(h)
      for (const [kind, label] of PIECES) {
        const before = await count(h)
        await h.clickSelector(`.cv .cv__piece[data-kind="${kind}"]`)
        await h.until(
          (n) => Number(document.querySelector('.cv')?.dataset.count) > n,
          `the ${label} on the board`,
          {
            args: [before]
          }
        )
      }
      await arrow(h, 'Load balancer', 'Service')
      await arrow(h, 'Service', 'Database')
      const board = await boardOf(h)
      h.check(
        board.labels.join(',') === 'Database,Load balancer,Service' && board.arrows === 2,
        `added ${board.labels.join(', ')} and ${board.arrows} arrows`
      )
      h.signal('drawn')

      // Cursors: mine moves over the board until bruno saw it; then his shows here
      await moveUntil(h, 'b-saw-cursor')
      await h.expect(
        (name) =>
          [...document.querySelectorAll('.cv .cv__screen g.cv__cursor')].some((el) =>
            el.textContent.trim().startsWith(name)
          ),
        "bruno's cursor shows on my board",
        { args: [BRUNO(h)], ms: 30000 }
      )
      h.signal('a-saw-cursor')
      await h.untilFile('b-cursor-done')
      await h.leaveCall('End call for everyone')

      await canvasInNotes(h, 'the notes have a Canvas tab with the board')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 1 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      h.signal('b-in-call')
      await openCanvas(h)

      await h.untilFile('drawn')
      await h.expect(
        () => {
          const labels = [...document.querySelectorAll('.cv g.cv-el--component')].map((el) =>
            [...el.querySelectorAll('text tspan')]
              .map((t) => t.textContent)
              .join(' ')
              .trim()
          )
          return (
            ['Load balancer', 'Service', 'Database'].every((label) => labels.includes(label)) &&
            document.querySelectorAll('.cv g.cv-el--arrow').length === 2
          )
        },
        "ana's pieces and arrows show live on my board",
        30000
      )
      await h.expect(
        (name) =>
          [...document.querySelectorAll('.cv .cv__screen g.cv__cursor')].some((el) =>
            el.textContent.trim().startsWith(name)
          ),
        "ana's cursor shows on my board",
        { args: [ANA(h)], ms: 30000 }
      )
      h.signal('b-saw-cursor')
      await moveUntil(h, 'a-saw-cursor')
      h.signal('b-cursor-done')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        60000
      )
    },

    async a2(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      await canvasInNotes(h, 'after a restart the board is still in the room')
    }
  }
}

async function openCanvas(h) {
  await h.openShare('canvas')
  await h.expect(
    () => !!document.querySelector('#pane-call .call__canvas-main .cv svg.cv__svg'),
    'the Canvas opens'
  )
}

function count(h) {
  return h.js(() => Number(document.querySelector('.cv')?.dataset.count || 0))
}

// The pieces' labels (sorted) and the arrows on the open board
function boardOf(h, root = '.cv') {
  return h.js((sel) => {
    const labels = [...document.querySelectorAll(`${sel} g.cv-el--component`)].map((el) =>
      [...el.querySelectorAll('text tspan')]
        .map((t) => t.textContent)
        .join(' ')
        .trim()
    )
    labels.sort()
    return { labels, arrows: document.querySelectorAll(`${sel} g.cv-el--arrow`).length }
  }, root)
}

// The arrow tool, then a drag from one piece to another, as a pointer does
async function arrow(h, from, to) {
  const before = await count(h)
  await h.clickSelector('.cv .cv__btn--arrow')
  await h.js(
    (a, b) => {
      const piece = (label) =>
        [...document.querySelectorAll('.cv g.cv-el--component')].find(
          (el) =>
            [...el.querySelectorAll('text tspan')]
              .map((t) => t.textContent)
              .join(' ')
              .trim() === label
        )
      const center = (el) => {
        const r = el.getBoundingClientRect()
        return [r.left + r.width / 2, r.top + r.height / 2]
      }
      const svg = document.querySelector('.cv svg.cv__svg')
      const [x0, y0] = center(piece(a))
      const [x1, y1] = center(piece(b))
      const fire = (type, x, y, buttons) =>
        svg.dispatchEvent(
          new window.PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
            button: 0,
            buttons,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true
          })
        )
      fire('pointerdown', x0, y0, 1)
      for (let i = 1; i <= 8; i++) {
        fire('pointermove', x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8, 1)
      }
      fire('pointerup', x1, y1, 0)
    },
    from,
    to
  )
  await h.until(
    (n) => Number(document.querySelector('.cv')?.dataset.count) > n,
    `an arrow from ${from} to ${to}`,
    {
      args: [before]
    }
  )
}

// Moves this person's pointer around the board until the other role signals it saw it
async function moveUntil(h, name) {
  for (let i = 0; !h.hasFile(name); i++) {
    await h.js((step) => {
      const svg = document.querySelector('.cv svg.cv__svg')
      const r = svg.getBoundingClientRect()
      svg.dispatchEvent(
        new window.PointerEvent('pointermove', {
          bubbles: true,
          clientX: r.left + r.width * (0.3 + 0.05 * (step % 8)),
          clientY: r.top + r.height * 0.7,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true
        })
      )
    }, i)
    await h.sleep(200)
    if (i > 300) throw new Error(`the "${name}" signal never came`)
  }
}

// The room's call card → the notes → Canvas: the same pieces and arrows, read-only
async function canvasInNotes(h, what) {
  await h.clickSelector('#pane-chat li.call-card button.call-card__open', { timeout: 60000 })
  await h.until(
    () => document.getElementById('pane')?.dataset.pane === 'notes',
    'the notes to open'
  )
  await h.click('Canvas', { within: '#pane-notes .notes__tabs' })
  await h.until(
    () =>
      document.querySelectorAll('#pane-notes .notes-canvas .cv--read g.cv-el--arrow').length === 2,
    "the board in the notes' Canvas tab",
    30000
  )
  const board = await boardOf(h, '#pane-notes .notes-canvas .cv--read')
  h.check(
    board.labels.join(',') === 'Database,Load balancer,Service' && board.arrows === 2,
    `${what} (${board.labels.join(', ')}, ${board.arrows} arrows)`
  )
}
