// In the call: ana (the room's owner) and bruno in a call with the speech files as their
// microphones. The side panel's Messages both ways, with the unread dot, and the same messages in
// the room's own view; a reaction each way; bruno's hand first in line (he sees it in his call's
// header and on the Reactions button), lowered by ana; ana mutes bruno (he's told, and unmutes
// himself) and takes him out of the call (he's told he can join the next one, ana once he's out;
// joining that call again is refused, and once ana has left it and started a new one he's back in
// that); captions of both speakers on both apps, and on bruno's, with "Translate captions to"
// Português, ana's English in Portuguese (QVAC's Bergamot model, on this computer)
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const pair = require('../lib/pair')
const ROOM = (h) => `In call ${h.tag}`
const FROM_BRUNO = 'Bruno here, from the call panel'
const FROM_ANA = 'Ana answering from the call panel'
const FILE_NAME = 'dataset.bin'
// The room header's Call pill while a call is on in the room: green, Join call
const JOIN = '#pane-chat .chat-header button.join-call:not([hidden])'

module.exports = {
  order: 30,
  plan: [['a', 'b']],
  timeout: 900000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-ready', 300000)
      await h.expect(
        () =>
          /2 members/.test(document.querySelector('#pane-chat .chat-header__meta')?.textContent),
        'bruno is in the room'
      )

      // A file in the room, to see how the call's Messages shows one
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-incall-'))
      fs.writeFileSync(path.join(dir, FILE_NAME), crypto.randomBytes(64 * 1024))
      await pair.drop(h, '#pane-chat .chat-main', [path.join(dir, FILE_NAME)])
      await h.expect(
        () => document.querySelectorAll('.attach-tray__item').length === 1,
        'the file waits in the tray'
      )
      await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-chat .bubble[data-id]')].some((el) =>
            el.textContent.includes(name)
          ),
        'my file is in the room',
        { ms: 60000, args: [FILE_NAME] }
      )
      fs.rmSync(dir, { recursive: true, force: true })

      await call.record()
      await call.start()
      await call.openMore('captions')
      h.check((await call.menuState('more', 'captions')).on, 'captions are on')
      h.signal('a-calling')
      await call.untilTiles(2, 'bruno in the call', 120000)
      h.check(true, 'bruno joined the call')

      // Messages: bruno's comes while the panel shows Insights, so a dot says so
      await h.untilFile('b-sent')
      await h.expect(
        () =>
          document.querySelector('#pane .call__panel-btn')?.classList.contains('has-dot') &&
          document
            .querySelector('#pane [data-panel-tab="messages"]')
            ?.classList.contains('has-dot'),
        'an unread dot on Messages',
        60000
      )
      await call.tab('messages')
      await expectPanelMessage(h, FROM_BRUNO, "bruno's message in the call's Messages")
      await h.expect(
        () => !document.querySelector('#pane .call__panel-btn')?.classList.contains('has-dot'),
        'the dot goes once Messages shows'
      )
      await h.shot('call-messages-fresh')
      await sendInPanel(h, FROM_ANA)
      await h.shot('call-messages')
      // The same, in the light theme, right to left, and with a draft of three lines
      await h.js(() => (document.documentElement.dataset.theme = 'light'))
      await h.sleep(400)
      await h.shot('call-messages-light')
      await h.js(() => document.documentElement.setAttribute('dir', 'rtl'))
      await h.sleep(400)
      await h.shot('call-messages-rtl')
      await h.js(() => {
        const input = document.querySelector('#pane .call-msgs__input')
        input.value = 'One\nTwo\nThree'
        input.dispatchEvent(new Event('input'))
      })
      await h.sleep(400)
      await h.shot('call-messages-draft')
      await h.js(() => {
        const input = document.querySelector('#pane .call-msgs__input')
        input.value = ''
        input.dispatchEvent(new Event('input'))
        document.documentElement.setAttribute('dir', 'ltr')
        document.documentElement.dataset.theme = 'dark'
      })
      h.signal('a-sent')
      await inRoomView(h, call)

      // Reactions: bruno's 🎉 floats up here, then ana's 👏 goes to him
      await h.untilFile('b-msgs-done')
      h.signal('a-watching')
      await h.untilFile('b-reacted')
      await h.expect(
        () => (window.__e2e.floats || []).some((f) => f.emoji === '🎉' && /Bruno/.test(f.who)),
        "bruno's 🎉 floats up from his tile",
        30000
      )
      await h.untilFile('b-watching')
      await react(h, '👏')
      h.signal('a-reacted')

      // Raised hands: bruno's is first in line, rings here, and ana lowers it as the owner
      await h.listenTones()
      const handSince = Date.now()
      await h.untilFile('b-hand')
      await h.expect(
        () => {
          const rows = [...document.querySelectorAll('#pane .call-hands__row')]
          return (
            rows.length === 1 &&
            rows[0].querySelector('.call-hands__n')?.textContent === '1' &&
            /Bruno/.test(rows[0].querySelector('.call-hands__name')?.textContent)
          )
        },
        "bruno's hand is first in line",
        30000
      )
      await bells(h, handSince, "bruno's hand rings here: the hand-up bells")
      await h.expect(
        () =>
          [...document.querySelectorAll('#pane .call__tile[data-tile^="person:"]')]
            .find((el) => /Bruno/.test(el.querySelector('.call__name')?.textContent))
            ?.querySelector('.call__hand')
            ?.getAttribute('aria-label') === 'Hand raised, 1st in line',
        'his tile says 1st in line'
      )
      await h.clickSelector('#pane .call-hands__row .call-hands__lower')
      await h.expect(
        () => !document.querySelector('#pane .call-hands'),
        'ana lowered his hand: nobody in line'
      )
      h.signal('a-lowered')

      // Mute: bruno is muted (and told); nothing of his voice comes until he unmutes
      await h.untilFile('b-hand-done')
      await call.ownerAction('Bruno', 'Mute')
      await h.untilFile('b-muted')
      const before = h.worker.counts.audio || 0
      await h.sleep(2500)
      const muted = (h.worker.counts.audio || 0) - before
      h.check(muted < 15, `no voice from bruno while he's muted (${muted} frames in 2.5 s)`)
      h.signal('a-heard-silence')
      await h.untilFile('b-unmuted')
      const unmutedAt = h.worker.counts.audio || 0
      await h.poll(
        () => (h.worker.counts.audio || 0) - unmutedAt > 50,
        "bruno's voice again once he unmuted"
      )
      h.check(true, "bruno's voice comes again once he unmuted")

      // Remove from call: bruno is out of this call, here once his tile goes, and a join of
      // it is refused; the next call is a new one, which he joins
      await call.ownerAction('Bruno', 'Remove from call')
      await call.untilTiles(1, 'bruno out of the call', 30000)
      h.check(true, 'bruno is out of the call')
      await call.expectToast(
        'Bruno.* is out of this call\\. They can join the next one',
        'told that bruno is out, and can join the next call'
      )
      h.signal('b-out-seen')
      await h.untilFile('b-refused', 180000)
      await h.sleep(2000)
      h.check((await call.tiles()) === 1, 'his join of this call let nothing in: still alone')
      // This call ends with ana's leaving it (nobody else is in it); she starts the next one
      await h.leaveCall()
      await h.untilFile('b-saw-end', 120000)
      await call.start()
      h.signal('a-calling-again')
      await h.untilFile('b-back', 180000)
      await call.untilTiles(2, 'bruno back in the new call', 60000)
      h.check(true, 'bruno is back, in the next call')

      // Captions: both speakers, here
      await expectCaption(h, /Ana .*\(you\)/, 'my own sentences are captioned', 300000)
      await expectCaption(h, /^Bruno/, "bruno's sentences are captioned here", 300000)
      h.signal('a-done')
      await h.untilFile('b-done', 600000)
    },

    async b(h) {
      const call = require('../lib/calls')(h)
      const settings = require('../lib/settings')(h)
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))

      // Captions on this app come in Portuguese
      await settings.open('Notes & AI')
      await settings.select('Translate captions to', 'pt')
      h.check((await settings.stored()).captionLanguage === 'pt', 'translate captions to Português')
      await settings.close()
      await h.roomOpen(ROOM(h))
      await call.record()
      h.signal('b-ready')

      await h.untilFile('a-calling', 180000)
      await h.expect(
        (name) => {
          const ring = document.querySelector('.ring:not([hidden])')
          return ring && ring.textContent.includes(name) && !!ring.querySelector('.ring__btn--join')
        },
        "ana's call rings here, with Join",
        { ms: 60000, args: [`Ana ${h.tag}`] }
      )
      await call.joinFromRing()
      await call.openMore('captions')
      await call.untilTiles(2, 'ana and me in the call')
      h.check(true, 'joined the call from the ring')
      h.check(
        (await h.js(() => document.querySelectorAll('#pane .call__more').length)) === 0,
        "no owner's menu here: the room is ana's"
      )

      // Messages: send from the panel, then back to Insights to see the dot for ana's answer
      await call.tab('messages')
      await sendInPanel(h, FROM_BRUNO)
      await call.tab('insights')
      h.signal('b-sent')
      await h.untilFile('a-sent')
      await h.expect(
        () =>
          document
            .querySelector('#pane [data-panel-tab="messages"]')
            ?.classList.contains('has-dot'),
        "a dot on the Messages tab for ana's answer",
        60000
      )
      await call.tab('messages')
      await expectPanelMessage(h, FROM_ANA, "ana's answer in the call's Messages")
      await inRoomView(h, call)
      h.signal('b-msgs-done')

      // Reactions
      await h.untilFile('a-watching')
      await react(h, '🎉')
      h.signal('b-reacted')
      h.signal('b-watching')
      await h.untilFile('a-reacted')
      await h.expect(
        () => (window.__e2e.floats || []).some((f) => f.emoji === '👏' && /Ana/.test(f.who)),
        "ana's 👏 floats up here",
        30000
      )

      // Raise my hand (I hear it too); ana lowers it
      await h.listenTones()
      const handSince = Date.now()
      await h.clickSelector('#pane .call__react')
      await h.clickSelector('.call-react .call-react__hand')
      await h.expect(
        () => document.querySelector('#pane .call__react')?.classList.contains('is-on'),
        'my hand is up'
      )
      // 13: where I see my own hand: the header's chip with my place and Lower, and the button
      const mine = await h.expect(() => {
        const chip = document.querySelector('#pane .call__header .call-myhand')
        if (!chip) return null
        return {
          label: chip.getAttribute('aria-label'),
          lower: !!chip.querySelector('.call-myhand__lower'),
          badge: document.querySelector('#pane .call__react .call__badge')?.textContent
        }
      }, 'my raised hand shows in my call’s header')
      h.check(
        /Your hand is up · 1st in line/.test(mine.label) && mine.lower && mine.badge === '1',
        `it says my place, with Lower and the badge: "${mine.label}"`
      )
      await bells(h, handSince, 'my hand rings for me too')
      h.signal('b-hand')
      await h.untilFile('a-lowered')
      await call.expectToast('lowered your hand', 'told that ana lowered my hand')
      await h.expect(
        () =>
          !document.querySelector('#pane .call__react')?.classList.contains('is-on') &&
          !document.querySelector('#pane .call__header .call-myhand'),
        'my hand is down, and its chip gone'
      )
      h.signal('b-hand-done')

      // Muted by ana: told, then I unmute
      await call.expectToast('muted you', 'told that ana muted me', 60000)
      await h.expect(
        () => document.querySelector('#pane .call__mic')?.getAttribute('aria-label') === 'Unmute',
        'my mic is muted'
      )
      h.signal('b-muted')
      await h.untilFile('a-heard-silence')
      await h.clickSelector('#pane .call__mic')
      await h.expect(
        () => document.querySelector('#pane .call__mic')?.getAttribute('aria-label') === 'Mute',
        'unmuted myself'
      )
      h.signal('b-unmuted')

      // Taken out of the call: told that the next one is mine to join, and back to the room
      // with its Join
      await call.expectToast(
        'Ana.* took you out of this call\\. You can join the next one',
        'told that ana took me out, and that I can join the next call',
        60000
      )
      await h.expect(
        (join) =>
          document.getElementById('pane')?.dataset.pane === 'chat' &&
          !!document.querySelector(join),
        "out of the call, the room's Join shows",
        { args: [JOIN] }
      )
      // Joining that same call again is refused, with the reason, and leaves me in the room
      await h.untilFile('b-out-seen')
      await h.clickSelector(JOIN)
      await call.lobbyReady()
      await h.clickSelector('#pane .lobby__join')
      await call.expectToast(
        'You were taken out of this call\\. You can join the next one',
        'joining the same call again is refused: taken out of it',
        60000
      )
      await h.expect(
        (join) =>
          document.getElementById('pane')?.dataset.pane === 'chat' &&
          !document.querySelector('#call-dock:not([hidden])') &&
          !!document.querySelector(join),
        'and I stay in the room, out of the call (no dock), its Join still there',
        { args: [JOIN] }
      )
      h.signal('b-refused')
      // Ana leaves it, so it is over; the next call she starts is a new one, which I join
      await h.expect(
        (join) => !document.querySelector(join),
        'the call is over: no Join in the room’s header',
        {
          args: [JOIN],
          ms: 120000
        }
      )
      h.signal('b-saw-end')
      await h.untilFile('a-calling-again', 180000)
      await call.joinFromHeader(60000)
      await call.untilTiles(2, 'in the new call with ana')
      h.check(true, 'joined the next call after being taken out of the last one')
      h.signal('b-back')

      // Captions: both speakers here, and ana's English in Portuguese
      await expectCaption(h, /Bruno .*\(you\)/, 'my own sentences are captioned', 300000)
      await expectCaption(h, /^Ana/, "ana's sentences are captioned here", 300000)
      const line = await h.expect(
        () =>
          (window.__e2e.captions || []).find(
            (c) => /^Ana/.test(c.who) && c.translated && c.said && c.text !== c.said
          ),
        "ana's caption is translated",
        300000
      )
      h.log(`said: "${line.said}" → shown: "${line.text}"`)
      h.check(
        /(^|\s)(de|da|do|e|o|é|à|na|no|por|com|para|que|não|uma|um|os|as|em|nós|você|vamos|obrigad[oa])(\s|[,.]|$)/i.test(
          line.text
        ),
        "ana's English caption shows in Portuguese"
      )
      h.signal('b-done')
      await h.untilFile('a-done', 600000)
    }
  }
}

// Sends from the call panel's Messages composer
async function sendInPanel(h, text) {
  await h.type('#pane .call-msgs__input', text)
  await h.js(() => document.querySelector('#pane .call-msgs__composer').requestSubmit())
  await expectPanelMessage(h, text, `my "${text}" in the call's Messages`)
}

function expectPanelMessage(h, text, what) {
  return h.expect(
    (want) =>
      [...document.querySelectorAll('#pane .call-msgs__list .call-msg__text')].some(
        (el) => el.textContent.trim() === want
      ),
    what,
    { ms: 60000, args: [text] }
  )
}

// The room's own view has both messages; then back to the call from the sidebar's dock
async function inRoomView(h, call) {
  await h.clickSelector('#pane .call-msgs__open')
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'the room view')
  for (const text of [FROM_BRUNO, FROM_ANA]) await h.expectMessage(text, 30000)
  await h.expect(
    () => !!document.querySelector('#call-dock:not([hidden]) .call-dock__back'),
    'the call goes on in the sidebar'
  )
  await h.clickSelector('#call-dock .call-dock__back')
  await call.inCall()
}

// A reaction from the bar above the reactions button; the bar closes after
async function react(h, emoji) {
  await h.clickSelector('#pane .call__react')
  await h.until(
    (want) => {
      const button = [...document.querySelectorAll('.call-react .call-react__emoji')].find(
        (el) => el.textContent === want
      )
      button?.click()
      return !!button
    },
    `the ${emoji} reaction`,
    { args: [emoji] }
  )
  await h.key('.call-react', 'Escape')
  h.check(true, `sent ${emoji}`)
}

// A caption line by whose it is (the name over it), recorded since call.record()
function expectCaption(h, who, what, ms) {
  return h.expect(
    (src) => (window.__e2e.captions || []).some((c) => new RegExp(src).test(c.who) && c.text),
    what,
    { ms, args: [who.source] }
  )
}

// The hand-up bells (media/tones.js: C6 then E6) played since `since`
async function bells(h, since, what) {
  await h.poll(
    async () => {
      const heard = (await h.tones(since)).map((tone) => tone.hz)
      return heard.includes(1047) && heard.includes(1319)
    },
    what,
    10000
  )
  h.check(true, what)
}
