// The functions that draw peer data, called straight with one record each by the renderer fuzz
// (test/renderer-fuzz.js). `draw(mods, value)` returns what the function returned and the
// container it drew into, if any
const { ME, BO, ROOM, CALL, NOW, who, el, messageOf } = require('./fuzz-frames.js')

const DIRECT = {
  'call insights': {
    good: {
      ms: 60000,
      people: [
        {
          key: ME,
          talkMs: 30000,
          share: 0.5,
          interruptions: 1,
          interrupted: 0,
          speaking: true,
          here: true
        },
        { key: BO, talkMs: 30000, share: 0.5, interruptions: 0, interrupted: 1, here: true }
      ],
      you: {
        words: 100,
        repetitions: [{ text: 'so', count: 2 }],
        fillers: { um: 2 },
        pauses: [{ ms: 3000 }],
        counts: { repetitions: 1, fillers: 2, pauses: 1 },
        pace: { wpm: 120, level: 'ok' }
      }
    },
    draw: (m, value) => {
      const panel = el()
      m.call.insights.renderInsights(panel, value, who, null)
      return { panel }
    }
  },
  'speaking view': {
    good: {
      words: 100,
      repetitions: [{ text: 'so', count: 2 }],
      fillers: { um: 2 },
      pauses: [{ ms: 3000 }],
      counts: { repetitions: 1, fillers: 2, pauses: 1 },
      pace: { wpm: 120, level: 'ok' }
    },
    draw: (m, value) => ({ node: m.call.insights.speakingView(value) })
  },
  'finding card': {
    good: {
      id: 'f1',
      kind: 'task',
      text: 'Write it',
      owner: 'Bo',
      due: '2026-10-30',
      quote: 'I will write it',
      name: 'Bo',
      momentMs: 60000,
      status: 'new'
    },
    draw: (m, value) => ({ node: m.call.found.findingCard(value, { add() {}, dismiss() {} }) })
  },
  'question card': {
    good: {
      question: 'Who owns it?',
      quote: 'who owns it',
      name: 'Bo',
      momentMs: 1000,
      status: 'new'
    },
    draw: (m, value) => ({
      node: m.call.found.questionCard(value, { task() {}, keep: null, dismiss() {} })
    })
  },
  'connection cards': {
    good: [
      {
        key: BO,
        label: 'Bo',
        name: 'Bo',
        look: 2,
        reading: { level: 'good', rtt: 40, lost: 0, reasons: [] }
      }
    ],
    draw: (m, value) => {
      const section = m.call.connection.createSection()
      section.update(value)
      return { panel: section.element }
    }
  },
  captions: {
    good: { key: BO, id: 's1', text: 'Hello all', lang: 'en' },
    draw: (m, value) => {
      const captions = m.call.captions.createCaptions({ who })
      captions.setOn(true)
      captions.add(value)
      return {}
    }
  },
  'poll result': {
    good: {
      id: 'p1',
      kind: 'poll',
      question: 'Lunch?',
      options: ['Yes', 'No'],
      anon: false,
      starter: ME,
      momentMs: 1000,
      tally: [1, 1],
      votes: [{ key: ME, v: 0 }]
    },
    draw: (m, value) => ({ node: m.call.polls.pollResultCard(value, who) })
  },
  'link card': {
    good: { url: 'https://example.com', title: 'Example', description: 'A page', siteName: 'ex' },
    draw: (m, value) => ({ node: m.chat.linkpreview.linkCard(value) })
  },
  'reaction row': {
    good: { id: messageOf(1).id, text: 'x', at: NOW },
    draw: (m, value, mods) => ({
      maybe: m.chat.reactions.reactionRow(mods.state.rooms.get(ROOM), value)
    })
  },
  'meeting card': {
    good: {
      from: ME,
      at: NOW,
      meeting: { id: 'm1', action: 'scheduled', occurrence: '2026-10-23' }
    },
    draw: (m, value) => ({ node: m.schedule.card.meetingCard(ROOM, value) })
  },
  'qr code': {
    good: { size: 21, rows: ['1'.repeat(21)] },
    draw: (m, value) => {
      m.trust.qrSvg(value)
      return {}
    }
  },
  'canvas elements': {
    good: [
      { id: 'n2', data: { type: 'sticky', x: 0, y: 0, w: 100, h: 60, text: 'Note' }, at: NOW },
      { id: 'f2', data: { type: 'frame', x: -50, y: -50, w: 400, h: 300, text: 'Frame' }, at: NOW },
      { id: 'c2', data: { type: 'comment', on: 'n2', text: 'Nice', made: NOW }, at: NOW },
      {
        id: 'retro',
        data: { type: 'retro', kind: 'ssc', revealed: false, countdown: null },
        at: NOW
      }
    ],
    draw: (m, value, mods) => {
      const board = boardOf(mods)
      board.load(value)
      board.cursor(BO, { x: 5, y: 5, sel: ['n2'], lead: { x: 0, y: 0, w: 100, h: 100 } })
      const live = attemptRead(() => value[0].data) // a Proxy's read throws in the test, not the board
      board.applyRemote(BO, [{ id: 'live', data: live, at: NOW }])
      return {} // what it drew is checked after each seed: drawing waits for the next frame
    }
  },
  'check-in reader': {
    good: { roomId: ROOM, meetingId: 'm1', occurrence: '2026-10-23', title: 'Standup' },
    draw: (m, value) => ({ node: m.schedule.checkin.reader(value, { inCall: true }) })
  },
  menu: {
    good: [
      { label: 'Copy', icon: 'copy', run() {} },
      { label: 'Delete', icon: 'x', danger: true, run() {} }
    ],
    draw: (m, value) => {
      const anchor = el()
      document.body.append(anchor)
      const menu = m.chat.popups.showMenu(anchor, value, { x: 10, y: 10 })
      m.chat.popups.closeMenu()
      anchor.remove()
      return { node: menu }
    }
  },
  'meeting editor': {
    good: {
      id: 'm1',
      title: 'Standup',
      date: '2026-10-23',
      time: '09:00',
      tz: 'UTC',
      minutes: 15,
      template: 'standup',
      description: 'Daily',
      repeat: { freq: 'daily', days: [], until: null },
      agenda: [{ id: 'a1', title: 'News', minutes: 5, owner: ME, notes: '' }]
    },
    draw: (m, value) => {
      m.schedule.editor.openEditor({ roomId: ROOM, meeting: value, item: null })
      return modalCheck()
    }
  },
  'a dialog': {
    good: { label: 'Hello', text: 'Some words' },
    draw: (m, value) => {
      const modal = new m.chat.modal.Modal({ label: attemptRead(() => value.label) })
      modal.open(() => {
        const body = document.createElement('p')
        body.textContent = value.text.slice(0, 50)
        return body
      })
      return modalCheck()
    }
  },
  deck: {
    good: {
      roomId: ROOM,
      deck: { deck: 'd1', by: BO, name: 'Slides', pages: 3, page: 1, mine: false }
    },
    draw: (m, value) => {
      const deck = m.call.deck.createDeck({ roomId: () => ROOM, who, changed() {} })
      deck.handle('deck', value)
      return { node: deck.element(1) }
    }
  }
}

// A read of a hostile value the test itself makes (not the code under test)
function attemptRead(read) {
  try {
    return read()
  } catch {
    return undefined
  }
}

// One board for the whole run, its elements loaded again and again
let board = null
function boardOf(mods) {
  if (!board) {
    board = mods.call.board.createBoard({
      me: { key: ME, name: 'Ana', look: 1 },
      boardId: CALL,
      who,
      people: () => [ME, BO],
      members: () => []
    })
    document.body.append(board.element)
  }
  return board
}

// A dialog that opened is never an empty veil, and Escape always takes it away
function modalCheck() {
  const overlay = document.querySelector('.modal-overlay')
  if (!overlay) return {}
  const dialog = overlay.querySelector('.modal-dialog')
  if (!dialog || dialog.childNodes.length === 0) throw new Error('an empty dialog is up')
  const escape = new Event('doc:keydown')
  escape.key = 'Escape'
  document.documentElement.dispatchEvent(escape)
  if (document.querySelector('.modal-overlay')) throw new Error('Escape left a dialog up')
  return {}
}

module.exports = { DIRECT, boardOf, liveBoard: () => board }
