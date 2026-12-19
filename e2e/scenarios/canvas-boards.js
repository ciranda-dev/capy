/* global cardOf, laneOf, voteOf, fire, centerOf, press */
// The canvas's boards, with two apps in one call. A retro: ana picks Start / Stop / Continue from
// the picker that an empty board opens with, and each writes a note that only they see (the other's
// chip counts it); ready from both shows every note on both boards at once, each in its column.
// Dots: ana gives bruno's note two, bruno sees the count. Ana's note becomes a task. Then a Kanban
// next to it: ana adds a card in Backlog that becomes a task and drags it to Done (bruno sees it
// there, and the task done), bruno puts four cards in Doing, past its limit of 3 (red on both), and
// when bruno opens the task again in the room's Tasks the card leaves Done on ana's board.
const ROOM = (h) => `Boards ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

module.exports = {
  order: 61,
  plan: [['a', 'b']],
  timeout: 480000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')
      h.win.show()
      h.win.focus()
      await h.sleep(300)

      await openCanvas(h)
      await h.expect(
        () => !document.querySelector('.cv .cv-picker')?.hidden,
        'an empty board opens with the template picker'
      )
      await h.shot('picker')
      await h.clickSelector('.cv .cv-picker__card[data-template="retro-ssc"]')
      await h.expect(
        () =>
          document.querySelector('.cv')?.dataset.template === 'retro-ssc' &&
          !document.querySelector('.cv .cv-retro')?.hidden &&
          document.querySelectorAll('.cv .cv__elements g.cv-el--frame').length === 3,
        'the retro board: three columns and the round over them'
      )
      h.signal('retro')

      await addNote(h, 'Start', 'Pair on reviews')
      await h.untilFile('b-wrote')
      await h.expect(
        (bruno) => {
          const chip = [...document.querySelectorAll('.cv .cv-retro__person')].find((el) =>
            el.textContent.includes(bruno)
          )
          return (
            chip?.querySelector('.cv-retro__count')?.textContent.trim() === '1' &&
            stickies().length === 1
          )
          function stickies() {
            return document.querySelectorAll('.cv .cv__elements g.cv-el--sticky')
          }
        },
        "bruno's chip counts his note, and only mine is on my board",
        { args: [BRUNO(h)], ms: 30000 }
      )
      await h.shot('retro-hidden')
      await h.clickSelector('.cv .cv-retro__ready')
      h.signal('a-ready')
      await revealed(h)
      await h.expect(
        () => document.querySelector('.cv .cv-retro')?.dataset.revealed === 'true',
        'the round says the notes are showing'
      )
      h.signal('a-revealed')

      // Two dots on bruno's note
      await h.untilFile('b-revealed')
      for (let i = 0; i < 2; i++) await voteOn(h, 'Too many meetings')
      await h.expect((text) => voteOf(text)?.dataset.count === '2', 'my two dots on his note', {
        args: ['Too many meetings'],
        ms: 15000
      })
      h.signal('a-voted')
      await h.shot('retro-votes')

      // My note becomes a task of the room
      await select(h, 'g.cv-el--sticky', 'Pair on reviews')
      await h.clickSelector('.cv .cv__style .cv__make-task')
      await h.expect(
        () =>
          [...document.querySelectorAll('.cv .cv__elements g.cv-el--sticky')].some(
            (el) => el.dataset.task && el.textContent.includes('Task')
          ),
        'my note is a task now (its badge)'
      )
      h.signal('a-task')

      // A Kanban next to the retro
      await h.clickSelector('.cv .cv__templates')
      await h.clickSelector('.cv .cv-picker__card[data-template="kanban"]')
      await h.expect(
        () => document.querySelectorAll('.cv .cv__elements g.cv-el--lane').length === 4,
        'a Kanban next to the retro: four lanes'
      )
      await addCard(h, 'Backlog', 'Ship the retro')
      await select(h, 'g.cv-el--card', 'Ship the retro')
      await h.clickSelector('.cv .cv__style .cv__make-task')
      await h.expect(() => !!cardOf('Ship the retro')?.dataset.task, 'the card is a task')
      await dragCardTo(h, 'Ship the retro', 'Done')
      await h.expect(
        () => cardOf('Ship the retro')?.dataset.lane === 'Done',
        'the card is in Done on my board'
      )
      h.signal('a-done')

      await h.untilFile('b-wip')
      await h.expect(
        () => !!laneOf('Doing')?.querySelector('.cv-lane__count.is-over'),
        "Doing goes red past its limit on my board too (bruno's four cards)",
        30000
      )
      await h.shot('kanban')

      // bruno opened the task again in the room's Tasks: the card leaves Done here
      await h.untilFile('b-reopened')
      await h.expect(
        () => {
          const lane = cardOf('Ship the retro')?.dataset.lane
          return !!lane && lane !== 'Done'
        },
        'the task opened again moves its card out of Done',
        30000
      )
      h.signal('a-finished')
      await h.untilFile('b-finished')
      await h.leaveCall('End call for everyone')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 1 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      h.signal('b-in-call')
      await h.untilFile('retro')
      await openCanvas(h)
      await h.expect(
        () =>
          document.querySelector('.cv')?.dataset.template === 'retro-ssc' &&
          !document.querySelector('.cv .cv-retro')?.hidden,
        "ana's retro on my board, with its round",
        30000
      )
      await addNote(h, 'Stop', 'Too many meetings')
      h.signal('b-wrote')
      await h.untilFile('a-ready')
      h.check(
        (await h.js(
          () => document.querySelectorAll('.cv .cv__elements g.cv-el--sticky').length
        )) === 1,
        "ana is ready, and her note still isn't on my board"
      )
      await h.clickSelector('.cv .cv__btn--select')
      await h.clickSelector('.cv .cv-retro__ready')
      await revealed(h)
      h.signal('b-revealed')

      await h.untilFile('a-voted')
      await h.expect((text) => voteOf(text)?.dataset.count === '2', "ana's two dots on my note", {
        args: ['Too many meetings'],
        ms: 30000
      })
      await h.untilFile('a-task')
      await h.expect(
        () =>
          [...document.querySelectorAll('.cv .cv__elements g.cv-el--sticky')].some(
            (el) => el.dataset.task
          ),
        "ana's note shows as a task here too"
      )

      await h.untilFile('a-done')
      await h.expect(
        () => {
          const card = cardOf('Ship the retro')
          return card?.dataset.lane === 'Done' && card.textContent.includes('✓')
        },
        "ana's card in Done on my board, its task done",
        30000
      )
      for (let i = 1; i <= 4; i++) await addCard(h, 'Doing', 'Doing ' + i)
      await h.expect(
        () => !!laneOf('Doing')?.querySelector('.cv-lane__count.is-over'),
        'four cards in Doing, past its limit of 3: red'
      )
      h.signal('b-wip')

      // The card's task, opened again from the room's Tasks
      const taskId = await h.js(() => cardOf('Ship the retro')?.dataset.task)
      await h.openRoom(ROOM(h))
      await h.openPanel('Tasks', 'aside.tasks')
      await h.until(
        (id) => {
          const toggle = document.querySelector('#pane-chat aside.tasks .tasks__done-toggle')
          if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click()
          const box = document.querySelector(
            `#pane-chat aside.tasks .task[data-id="${id}"] [aria-checked="true"]`
          )
          box?.click()
          return !!box
        },
        'the done task, to open it again',
        { args: [taskId], ms: 30000 }
      )
      h.signal('b-reopened')
      await h.untilFile('a-finished')
      h.signal('b-finished')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        60000
      )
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

// Every page function below runs in the window; these are put there once per call
const PAGE = `
  window.cardOf = (text) => [...document.querySelectorAll('.cv .cv__elements g.cv-el--card')].find((el) => el.textContent.includes(text))
  window.laneOf = (name) => [...document.querySelectorAll('.cv .cv__elements g.cv-el--lane')].find((el) => el.querySelector('text')?.textContent === name)
  window.voteOf = (text) => {
    const sticky = [...document.querySelectorAll('.cv .cv__elements g.cv-el--sticky')].find((el) => el.textContent.includes(text))
    return sticky && document.querySelector('.cv [data-vote="' + sticky.dataset.id + '"]')
  }
  window.fire = (target, type, x, y, buttons, extra = {}) => target.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons,
    pointerId: 1, pointerType: 'mouse', isPrimary: true, ...extra
  }))
  window.centerOf = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }
  window.press = (el) => { const [x, y] = centerOf(el); fire(el, 'pointerdown', x, y, 1); fire(el, 'pointerup', x, y, 0) }
  true
`

async function page(h) {
  await h.js(PAGE)
}

// A note in a column, from its "+ Note"
async function addNote(h, column, text) {
  await page(h)
  await h.until(
    (name) => {
      const frame = [...document.querySelectorAll('.cv .cv__elements g.cv-el--frame')].find(
        (el) => el.querySelector('text')?.textContent === name
      )
      const add = frame?.querySelector('[data-act="add-note"]')
      if (!add) return false
      press(add)
      return true
    },
    `the ${column} column's + Note`,
    { args: [column] }
  )
  await typeInEditor(h, text)
}

async function typeInEditor(h, text) {
  await h.until(() => document.activeElement?.classList.contains('cv__editor'), 'the text box')
  await h.type('.cv .cv__editor', text)
  await h.key('.cv .cv__editor', 'Escape')
  await h.until(() => !document.querySelector('.cv .cv__editor'), 'the text box to close')
}

async function revealed(h) {
  await h.expect(
    (texts) =>
      texts.every((text) =>
        [...document.querySelectorAll('.cv .cv__elements g.cv-el--sticky')].some((el) =>
          el.textContent.includes(text)
        )
      ),
    'both notes show on my board once everyone is ready',
    { args: [['Pair on reviews', 'Too many meetings']], ms: 30000 }
  )
}

async function voteOn(h, text) {
  await page(h)
  const before = Number(await h.js((t) => voteOf(t)?.dataset.mine || 0, text))
  await h.js((t) => press(voteOf(t)), text)
  await h.until((t, n) => Number(voteOf(t)?.dataset.mine || 0) > n, 'my dot on the note', {
    args: [text, before]
  })
}

// A click on an element of the board (its group's middle), which selects it
async function select(h, selector, text) {
  await page(h)
  await h.until(
    (sel, t) => {
      const el = [...document.querySelectorAll('.cv ' + sel)].find((node) =>
        node.textContent.includes(t)
      )
      if (!el) return false
      const [x, y] = centerOf(el)
      const svg = document.querySelector('.cv svg.cv__svg')
      fire(el, 'pointerdown', x, y, 1)
      fire(svg, 'pointerup', x, y, 0)
      return !document.querySelector('.cv .cv__style')?.hidden
    },
    `the ${text} selected`,
    { args: [selector, text] }
  )
}

async function addCard(h, laneName, text) {
  await page(h)
  await h.until(
    (name) => {
      const add = laneOf(name)?.querySelector('[data-act="add-card"]')
      if (!add) return false
      press(add)
      return true
    },
    `${laneName}'s + Add a card`,
    { args: [laneName] }
  )
  await typeInEditor(h, text)
  await h.until((t) => !!cardOf(t), `the card ${text}`, { args: [text] })
}

async function dragCardTo(h, text, laneName) {
  await page(h)
  await h.js(
    (t, name) => {
      const card = cardOf(t)
      const lane = laneOf(name)
      const svg = document.querySelector('.cv svg.cv__svg')
      const [x0, y0] = centerOf(card)
      const r = lane.getBoundingClientRect()
      const x1 = r.left + r.width / 2
      const y1 = r.top + r.height * 0.4
      fire(card, 'pointerdown', x0, y0, 1)
      for (let i = 1; i <= 10; i++) {
        fire(svg, 'pointermove', x0 + ((x1 - x0) * i) / 10, y0 + ((y1 - y0) * i) / 10, 1)
      }
      fire(svg, 'pointerup', x1, y1, 0)
    },
    text,
    laneName
  )
}
