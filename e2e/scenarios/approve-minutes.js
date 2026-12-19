// Approving the minutes: ana and bruno are in a room; ana holds a short call and shares its minutes
// with the room (the worker's own set-minutes, as the window sends them after a call: no model runs
// here). Bruno opens the call's notes from its card: the Minutes tab says they are the room's,
// written by the AI on ana's computer, and the Approve block is under them. Approve opens the
// confirm with the whole text, Cancel focused and Approve on once it was read; Approve sends the
// digest the minutes came with, and the block says "You approved". Ana sees "Approved by Bruno" in
// her notes and "Minutes approved by Bruno" on the call's card in the room, and her Markdown export
// names him after the AI's note, with the digest whole.
const fs = require('fs')
const path = require('path')
const { dialog } = require('electron')

const ROOM = (h) => `Approvals ${h.tag}`
const WORKER = '/workers/main.js'
const MINUTES = {
  title: 'Release planning',
  summary: 'The team agreed to ship the beta on Friday.',
  topics: [{ title: 'Beta', summary: 'It ships on Friday.' }],
  decisions: ['Ship the beta on Friday'],
  actionItems: [{ owner: 'Ana', task: 'Write the release notes', due: 'Thursday' }],
  openQuestions: [],
  nextSteps: ['Send the invites']
}

module.exports = {
  order: 136,
  simple: true,
  plan: [['a', 'b']],
  timeout: 600000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      const roomId = await roomIdOf(h)
      await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.length === 2,
        240000,
        'bruno in the members list'
      )
      await h.js(async () => {
        const settings = await import('./js/settings.js')
        settings.set('transcribe', false)
        settings.set('autoMinutes', false)
      })
      // A short call, and its minutes shared with the room
      await send(h, 'join-call', { roomId })
      const callId = await liveCallId(h, roomId)
      await h.sleep(1500)
      await send(h, 'leave-call', { roomId })
      await send(h, 'set-minutes', { roomId, callId, minutes: MINUTES, model: 'e2e' })
      await h.waitMessage(
        'calls',
        (m) => m.roomId === roomId && m.calls.some((c) => c.id === callId && c.minutes),
        120000,
        'the call’s minutes in the room'
      )
      h.signal('minutes', callId)

      await h.untilFile('b-approved', 300000)
      // The call's card (its recap: ana was in the call) says who approved, under who came
      const line = await h.expect(
        () => document.querySelector('#pane-chat .recap-card__approved')?.textContent,
        'the call’s card says who approved',
        { ms: 120000 }
      )
      h.check(line === `Minutes approved by Bruno ${h.tag}`, 'the card: ' + line)

      // Her notes: Approved by Bruno, and her own Approve
      await h.js(
        (id, room) =>
          import('./js/events.js').then((e) => e.emit('open-notes', { roomId: room, callId: id })),
        callId,
        roomId
      )
      await h.expect(
        (name) =>
          document.querySelector('.notes-approve__names')?.textContent === `Approved by ${name}`,
        'ana’s notes say bruno approved them',
        { args: [`Bruno ${h.tag}`], ms: 120000 }
      )
      h.check(
        await h.js(() => !!document.querySelector('.notes-approve__btn')),
        'and she may approve them too'
      )

      // The Markdown export names him, after the AI's note, with the digest
      const saved = path.join(h.work, 'saved-a', 'notes.md')
      fs.mkdirSync(path.dirname(saved), { recursive: true })
      const show = dialog.showSaveDialog
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: saved })
      try {
        await h.clickSelector('.notes__export')
        await h.click('Save as Markdown…', { within: '.menu' })
        await h.poll(
          () => fs.statSync(saved, { throwIfNoEntry: false })?.size > 0,
          'the Markdown file',
          60000
        )
      } finally {
        dialog.showSaveDialog = show
      }
      const md = fs.readFileSync(saved, 'utf8')
      h.check(md.includes(`> ✓ Approved by Bruno ${h.tag}`), 'the export says who approved')
      h.check(
        /> Minutes digest \(BLAKE2b-256 of the room’s minutes record\): `[0-9a-f]{64}`/.test(md),
        'with the digest whole'
      )
      h.check(md.indexOf('> ✦') < md.indexOf('> ✓'), 'right after the AI’s note')
      fs.rmSync(path.dirname(saved), { recursive: true, force: true })
      h.signal('a-done')
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite', 240000), ROOM(h))
      const roomId = await roomIdOf(h)
      const callId = await h.untilFile('minutes', 300000)
      await h.waitMessage(
        'calls',
        (m) => m.roomId === roomId && m.calls.some((c) => c.id === callId && c.minutes),
        120000,
        'the minutes reach bruno'
      )
      await h.js(
        (id, room) =>
          import('./js/events.js').then((e) => e.emit('open-notes', { roomId: room, callId: id })),
        callId,
        roomId
      )
      const source = await h.expect(
        () => document.querySelector('.notes-source')?.textContent,
        'the Minutes tab says whose minutes they are',
        { ms: 120000 }
      )
      h.check(
        source.includes(`AI on Ana ${h.tag}’s computer`) && source.includes('The room’s minutes'),
        'the room’s, by ana’s AI: ' + source
      )
      await h.expect(
        () =>
          document.querySelector('.notes-approve__who')?.textContent ===
          'Nobody approved these minutes yet',
        'nobody approved them yet'
      )
      await h.clickSelector('.notes-approve__btn')
      const shown = await h.expect(() => {
        const box = document.querySelector('.modal-dialog.approve-dialog')
        if (!box) return null
        return {
          text: box.querySelector('.approve-dialog__text')?.textContent || '',
          focused: document.activeElement?.textContent || '',
          digest: box.querySelector('.approve-dialog__digest-value')?.textContent || ''
        }
      }, 'the confirm shows the whole text')
      h.check(
        shown.text.includes(MINUTES.summary) && shown.text.includes(MINUTES.decisions[0]),
        'the minutes, whole'
      )
      h.check(shown.focused === 'Cancel', 'Cancel has the focus: ' + shown.focused)
      h.check(/^[0-9a-f]{8}…[0-9a-f]{4}$/.test(shown.digest), 'the digest, short: ' + shown.digest)
      // read to its end: Approve is on
      await h.js(() => {
        const box = document.querySelector('.approve-dialog__text')
        box.scrollTop = box.scrollHeight
        box.dispatchEvent(new Event('scroll'))
      })
      await h.until(
        () =>
          document.querySelector('.approve-dialog__approve')?.getAttribute('aria-disabled') ===
          null,
        'Approve on once read'
      )
      const from = h.worker.messages.length
      await h.clickSelector('.approve-dialog__approve')
      await since(h, from, 'approvals', 'bruno’s approval in the room', (m) =>
        Object.values(m.approvals || {}).some((a) => a.by.length > 0)
      )
      await h.until(() => !document.querySelector('.approve-dialog'), 'the confirm closes')
      await h.expect(
        () =>
          /You approved/.test(document.querySelector('.notes-approve__mine')?.textContent || ''),
        'the block says “You approved”',
        { ms: 60000 }
      )
      h.check(
        !(await h.js(() => !!document.querySelector('.notes-approve__btn'))),
        'nothing to take back'
      )
      h.signal('b-approved')
      await h.untilFile('a-done', 300000)
    }
  }
}

async function roomIdOf(h) {
  const message = await h.waitMessage(
    'rooms',
    (m) => m.rooms.some((room) => room.name === ROOM(h)),
    60000,
    'the room in the list'
  )
  return message.rooms.find((room) => room.name === ROOM(h)).id
}

// The id of the call this device is in
function liveCallId(h, roomId) {
  return h.poll(
    () => {
      const found = h.worker.messages.filter(
        (m) => m.type === 'call' && m.roomId === roomId && m.callId && m.people?.some((p) => p.me)
      )
      return found.length ? found[found.length - 1].callId : false
    },
    'the call you are in',
    120000
  )
}

function send(h, type, payload) {
  return h.js(
    (worker, message) => window.bridge.writeWorkerIPC(worker, JSON.stringify(message)),
    WORKER,
    { type, ...payload }
  )
}

function since(h, from, type, what, pred = () => true, ms = 60000) {
  return h.poll(
    () => h.worker.messages.slice(from).find((m) => m.type === type && pred(m)),
    what,
    ms
  )
}
