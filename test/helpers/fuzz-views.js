const { ME, BO, ROOM, CALL, who, el } = require('./fuzz-frames.js')

async function drawEverything(app, mods) {
  const { state, chat } = mods
  const room = state.rooms.get(ROOM)
  const draws = [
    () => chat.messages.render('keep'),
    () => chat.sidebar.renderSidebar(),
    () => chat.members.renderMembers(room),
    () => chat.tasks.renderTasks(room),
    () => chat.pins.renderPins(room),
    () => chat.thread.renderThread(room),
    () => chat.header.renderHeader(room),
    () => chat.filesPanel.renderFilesPanel(room),
    () => chat.filesPage.renderFilesPage(room),
    () => chat.decisions.renderDecisions(room),
    () => chat.insights.renderInsights(room),
    () => chat.flooding.renderFlooding(room)
  ]
  const thrown = []
  for (const draw of draws) {
    try {
      draw()
    } catch (err) {
      thrown.push(err)
    }
  }
  await app.settle(2)
  return thrown
}

async function modules(app) {
  const load = (file) => app.load(file)
  return {
    state: await load('js/views/chat/state.js'),
    chat: {
      messages: await load('js/views/chat/messages.js'),
      sidebar: await load('js/views/chat/sidebar.js'),
      members: await load('js/views/chat/members.js'),
      tasks: await load('js/views/chat/tasks.js'),
      pins: await load('js/views/chat/pins.js'),
      thread: await load('js/views/chat/thread.js'),
      header: await load('js/views/chat/header.js'),
      filesPanel: await load('js/views/chat/filespanel.js'),
      filesPage: await load('js/views/chat/filespage.js'),
      popups: await load('js/views/chat/popups.js'),
      modal: await load('js/views/chat/modal.js'),
      decisions: await load('js/views/chat/decisions.js'),
      insights: await load('js/views/chat/insights.js'),
      reactions: await load('js/views/chat/reactions.js'),
      linkpreview: await load('js/views/chat/linkpreview.js'),
      flooding: await load('js/views/chat/flooding.js')
    },
    call: {
      insights: await load('js/views/call/insights.js'),
      found: await load('js/views/call/found-cards.js'),
      connection: await load('js/views/call/connection.js'),
      captions: await load('js/views/call/captions.js'),
      polls: await load('js/views/call/polls.js'),
      questions: await load('js/views/call/questions.js'),
      round: await load('js/views/call/round.js'),
      breakout: await load('js/views/call/breakout.js'),
      agenda: await load('js/views/call/agenda.js'),
      deck: await load('js/views/call/deck.js'),
      board: await load('js/views/call/canvas/board.js'),
      canvas: await load('js/views/call/canvas/session.js')
    },
    events: await load('js/events.js'),
    router: await load('js/router.js'),
    schedule: {
      card: await load('js/views/schedule/card.js'),
      checkin: await load('js/views/schedule/checkin.js'),
      dailyAi: await load('js/views/schedule/daily-ai.js'),
      editor: await load('js/views/schedule/editor.js')
    },
    trust: await load('js/ui/trust.js')
  }
}

const SETTINGS = ['devices', 'network', 'privacy', 'notes', 'about', 'profile', 'media']

const PANELS = {
  polls: (m) => {
    const content = el()
    m.call.polls.renderPolls(content, { roomId: ROOM, callId: CALL, who, people: () => [ME, BO] })
    return content
  },
  questions: (m) => {
    const content = el()
    m.call.questions.renderQuestions(content, {
      roomId: ROOM,
      callId: CALL,
      who,
      people: () => [ME, BO]
    })
    return content
  },
  notesQuestions: (m) => {
    const content = el()
    content.append(m.call.questions.questionsTab(ROOM, CALL, { who, jump: () => {} }))
    return content
  },
  round: (m) =>
    m.call.round.roundCard({ roomId: ROOM, who, meeting: { id: 'm1', date: '2026-10-23' } }),
  breakout: (m) => m.call.breakout.breakoutCard({ roomId: ROOM, who }),
  agenda: (m) => {
    const content = el()
    m.call.agenda.renderAgenda(content, { roomId: ROOM, callId: CALL, who })
    m.call.agenda.tickAgenda(content, CALL)
    return content
  }
}

module.exports = { drawEverything, modules, SETTINGS, PANELS }
