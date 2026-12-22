const { file } = require('../fixtures/paths')

const ROOM = (h) => `Slides ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const DWELL = 3000

function deckPage() {
  const img = document.querySelector('#pane-call .call__tile--deck .deck__page')
  return img?.getAttribute('src') && img.naturalWidth ? Number(img.dataset.page) : 0
}

function slideRows() {
  return [...document.querySelectorAll('#pane-notes .notes-mark--slide')].map((row) => ({
    kind: row.querySelector('.notes-mark__kind')?.textContent,
    by: row.querySelector('.notes-mark__by')?.textContent,
    width: row.querySelector('.notes-slide__picture')?.naturalWidth || 0
  }))
}

async function onPage(h, page, what) {
  await h.poll(async () => (await h.js(deckPage)) === page, what, 30000)
}

module.exports = {
  order: 202,
  plan: [['a', 'b']],
  timeout: 420000,
  fakeQvac: true,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')
      h.fakeOpenDialog(file('deck'))
      h.win.show()
      await h.openShare('pdf')
      await onPage(h, 1, 'page 1 on the stage')
      await h.sleep(DWELL + 1500)
      await h.clickSelector('#pane-call .deck__nav[data-act=next]')
      await h.clickSelector('#pane-call .deck__nav[data-act=next]')
      await onPage(h, 3, 'page 3, page 2 passed through at once')
      await h.sleep(DWELL + 1500)
      const call = h.worker.messages.filter((m) => m.type === 'call' && m.callId).at(-1)
      const kept = await h.poll(
        async () => {
          const notes = await h.js(
            async (roomId, callId) => {
              const { request } = await import('./js/request.js')
              return request('get-notes', { roomId, callId }, 'notes', (m) => m.callId === callId)
            },
            call.roomId,
            call.callId
          )
          return notes.slides?.length === 3 ? notes.slides : null
        },
        'the two pages Ana stayed on and Bruno’s screen are kept',
        60000
      )
      const pages = kept.map((slide) => slide.page).sort()
      h.check(pages.join(',') === '0,1,3', 'page 2, turned past at once, is no slide: ' + pages)
      const pictures = await h.js(
        async (roomId, callId) => {
          const { request } = await import('./js/request.js')
          const answer = await request(
            'get-slide-pictures',
            { roomId, callId },
            'slide-pictures',
            (m) => m.callId === callId
          )
          return answer.pictures.filter((one) => one.picture.startsWith('data:image/jpeg;base64,'))
        },
        call.roomId,
        call.callId
      )
      h.check(pictures.length === 3, 'each with its picture')
      const deck = kept.filter((slide) => slide.page > 0)
      h.check(deck[0].startMs < deck[1].startMs, 'at the moments they were shown')
      h.signal('presented')
      await h.untilFile('b-ready')
      await h.leaveCall()
      await h.js(
        async (roomId, callId) => {
          const events = await import('./js/events.js')
          events.emit('open-notes', { roomId, callId, tab: 'transcript' })
        },
        call.roomId,
        call.callId
      )
      const rows = await h.poll(
        async () => {
          const shown = await h.js(slideRows)
          return shown.length === 3 && shown.every((row) => row.width > 0) ? shown : null
        },
        'the slides in the transcript, with their pictures',
        60000
      )
      const said = rows.map((row) => row.kind + ' ' + row.by).join(' | ')
      h.check(said.includes(`Page 1 shown by ${ANA(h)}`), 'each says its page and who showed it')
      h.check(said.includes(`Page 3 shown by ${ANA(h)}`), said)
      h.check(said.includes(`Shared screen shown by ${BRUNO(h)}`), 'and Bruno’s screen')
      await h.shot('transcript-slides')
      h.signal('a-done')
      await h.untilFile('b-done')
    },
    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      h.signal('b-in-call')
      h.fakeScreen()
      await h.openShare('screen')
      await h.click('Share', { within: '.screen-pick' })
      await h.until(
        () => !!document.querySelector('#pane-call .call__share[aria-pressed="true"]'),
        'sharing'
      )
      await h.sleep(9000)
      await h.untilFile('presented')
      h.signal('b-ready')
      await h.leaveCall()
      h.signal('b-done')
      await h.untilFile('a-done')
    }
  }
}
