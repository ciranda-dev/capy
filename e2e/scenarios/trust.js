// Identity and trust: ana uploads a profile photo (cut to a small square WebP) and bruno sees it on
// her avatars; Settings → Privacy has no safety codes, Verify contacts or blocking; ana's invite QR
// code is read back from the screen's pixels to the invite; a block her worker holds (set over the
// pipe, as an older app did from Settings) still does what it did: his message is hidden on her
// side (the sidebar's preview too), he is removed from her room and his app says so, with no call,
// video, meeting or task buttons, and his worker goes on. Bruno's words restored on a new device
// (bfresh, while his first device stays online so the restore finds it) get the room's "The room
// refused this invite", from the room his account brings over and from a join by invite. After both
// restart, the block still holds.
const flows = require('../lib/flows')
const { readQr } = require('../lib/qr')

const ROOM = (h) => `Trust ${h.tag}`
const HELLO = 'Hello from Ana, before the invite'
const B_HI = 'Hi Ana, Bruno here'
const AFTER = 'Ana again, after the block'
const REFUSED = 'The room refused this invite'

module.exports = {
  order: 40,
  plan: [
    ['a', 'b', 'bfresh'],
    ['a-again', 'b-again']
  ],
  timeout: 480000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      const me = await h.waitMessage('identity', (m) => m.me?.name)
      h.signal('a-key', me.me.key)
      await h.createRoom(ROOM(h))
      await h.sendMessage(HELLO)

      // A photo: any picture, cut to the middle square, at most 512 px, a WebP of at most 32 KB
      await flows.openSettings(h, 'Profile')
      await h.pick([h.fixtures.file('jpeg')], 'input.profile-photo-input')
      await h.until(
        () =>
          document
            .querySelector('.profile-hero__avatar img.avatar__photo')
            ?.src.startsWith('data:image/webp;base64,'),
        'the new photo in the profile'
      )
      // The look shows with a photo: a ring of it around the photo, and each look's option is
      // the photo inside that colour
      await h.expect(
        () =>
          parseFloat(
            window.getComputedStyle(
              document.querySelector('.profile-hero__avatar img.avatar__photo')
            ).paddingTop
          ) > 0 &&
          [...document.querySelectorAll('.profile-look')].every((el) =>
            el.querySelector('img.profile-look__photo')?.src.startsWith('data:image/webp;base64,')
          ),
        'the photo sits in a ring of the look, and each look shows it'
      )
      await h.click('Save changes')
      const saved = await h.waitMessage(
        'identity',
        (m) => m.me?.photo,
        30000,
        'the profile with its photo'
      )
      const photo = saved.me.photo
      const bytes = Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64')
      h.check(
        bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP',
        'the photo is a WebP'
      )
      h.check(bytes.byteLength <= 32 * 1024, `the photo is small (${bytes.byteLength} bytes)`)
      const [width, height] = await h.js(async (url) => {
        const img = new window.Image()
        img.src = url
        await img.decode()
        return [img.naturalWidth, img.naturalHeight]
      }, photo)
      h.check(width === 512 && height === 512, `the photo is a 512 px square (${width}×${height})`)
      h.signal('a-photo', photo)
      await flows.backToRooms(h)
      await h.shareInvite(ROOM(h))

      await h.expectMessage(B_HI, 180000)
      const bKey = await h.untilFile('b-key')

      // no safety codes, Verify contacts or blocking in Settings → Privacy
      await noTrustPanel(h)

      // The invite's QR code, read back from the screen's pixels
      await flows.backToRooms(h)
      await h.openRoom(ROOM(h))
      const invite = await h.inviteOf(ROOM(h))
      await h.clickSelector('#pane-chat .invite__more')
      await h.click('Show QR code', { within: '.menu' })
      await h.until(() => {
        const dialog = document.querySelector('dialog.trust-modal[open]')
        const svg = dialog?.querySelector('svg.trust-qr__code')
        return svg && dialog.getAnimations({ subtree: true }).length === 0
      }, 'the QR code to draw')
      const qr = await readQr(h.win, 'dialog.trust-modal svg.trust-qr__code')
      h.log(
        `QR code: version ${qr.version}, level ${qr.level}, mask ${qr.mask}, ${qr.corrected} codewords corrected`
      )
      h.check(qr.text === invite, "the QR code on screen reads back to the room's invite")
      h.check(
        (await h.js(() => document.querySelector('.trust-qr__full')?.textContent)) === invite,
        'the invite under it (Show) is the same'
      )
      await h.click('Close', { within: 'dialog.trust-modal' })

      // bruno has said hi; ana's worker blocks him (no screen does: this is a block it already
      // holds, as an older app's Settings set it)
      await h.untilFile('b-ready')
      await flows.ask(h, 'set-contact', { key: bKey, blocked: true }, 'contacts', (m) =>
        m.contacts.some((c) => c.key === bKey && c.blocked)
      )
      h.check(true, 'bruno blocked in the contacts')
      await h.openRoom(ROOM(h))
      await blockHolds(h, bKey)
      await h.sendMessage(AFTER)
      h.signal('blocked')

      await h.untilFile('bfresh-done', 420000)
    },

    async b(h) {
      const words = await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      h.signal('b-words', words.join(' '))
      const me = await h.waitMessage('identity', (m) => m.me?.name)
      h.signal('b-key', me.me.key)
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      await h.expectMessage(HELLO)

      // ana's photo, on her message's avatar and in the member list
      const aKey = await h.untilFile('a-key')
      const photo = await h.untilFile('a-photo')
      await h.expect(
        (key, url) =>
          [...document.querySelectorAll(`#pane-chat ol.messages .avatar[data-key="${key}"]`)].some(
            (el) => el.querySelector('img.avatar__photo')?.src === url
          ),
        "ana's photo on her message",
        { args: [aKey, photo], ms: 60000 }
      )
      await h.click('Members', { within: '#pane-chat .chat-header__actions' })
      await h.expect(
        (key, url) => {
          const panel = document.querySelector('aside.members:not(.tasks):not(.ask)')
          const img = panel?.querySelector(`.avatar[data-key="${key}"] img.avatar__photo`)
          return !panel.hidden && img?.src === url && img.naturalWidth === 512
        },
        "ana's photo in the member list",
        { args: [aKey, photo] }
      )
      await h.click('Members', { within: '#pane-chat .chat-header__actions' })
      await h.sendMessage(B_HI)
      h.signal('b-ready')

      // ana blocked him: he's out of her room, which he can still read
      await h.untilFile('blocked', 240000)
      await h.focus() // read receipts go out from a focused window
      await removedHolds(h, 120000)
      await flows.alive(h, 'the worker goes on after the removal')
      h.signal('b-removed')

      // His first device stays online until his words on a new one are done
      await h.untilFile('bfresh-done', 360000)
      await flows.alive(h, 'the worker is still running at the end')
    },

    // bruno's words on a new device: it finds his first one and gets his rooms, and ana's says no
    // to it
    async bfresh(h) {
      await h.booted()
      const words = (await h.untilFile('b-words')).split(' ')
      await h.untilFile('b-removed', 420000)
      const where = await flows.restore(h, words)
      h.check(where === 'pairing', 'the restore looks for his other devices first')
      await flows.enterRestored(h)
      h.check(true, "bruno's first device let this one in")

      // The room his account brings over refuses this device
      const room = await h.waitMessage(
        'rooms',
        (m) => m.rooms.some((r) => r.name === ROOM(h) && r.refused),
        180000,
        'the room to refuse this device'
      )
      const entry = room.rooms.find((r) => r.name === ROOM(h))
      h.check(entry.refused === REFUSED, `the room says "${entry.refused}"`)
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#sidebar button.room-row')].some(
            (el) =>
              el.querySelector('.room-row__name')?.textContent.trim() === name &&
              el.querySelector('.room-row__preview')?.textContent.trim() ===
                'Didn’t let this device in'
          ),
        'the sidebar says the room didn’t let this device in',
        { args: [ROOM(h)] }
      )
      await h.openRoom(ROOM(h))
      await h.expect(() => {
        const input = document.querySelector('#pane-chat textarea.composer__input')
        return input?.disabled && input.placeholder === 'This room didn’t let this device in'
      }, 'its composer is shut')

      // And a join by invite gets the same answer
      const invite = await h.untilFile('invite')
      const from = h.worker.messages.length
      await h.newRoomMenu('Join a room')
      await h.type('#join-invite', invite.trim())
      await h.clickSelector('.modal-dialog button[type=submit]')
      const error = await h.poll(
        () =>
          h.worker.messages
            .slice(from)
            .find((m) => m.type === 'error' && m.request === 'join-room'),
        'the answer to the join',
        180000
      )
      h.check(error.message === REFUSED, `the join gets "${error.message}"`)
      await h.expect(
        (text) => document.querySelector('.modal-dialog .modal__hint')?.textContent.includes(text),
        'the join dialog says the room refused this invite',
        { args: [REFUSED] }
      )
      h.signal('bfresh-done')
    },

    async 'a-again'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.openRoom(ROOM(h))
      const bKey = await h.untilFile('b-key')
      await h.expectMessage(AFTER, 60000)
      await blockHolds(h, bKey)
      const contacts = await flows.ask(h, 'get-contacts', {}, 'contacts')
      h.check(
        contacts.contacts.some((c) => c.key === bKey && c.blocked),
        'bruno is still blocked after the restart'
      )
      h.signal('a-again-ready')
      await h.untilFile('b-again-done', 240000)
    },

    async 'b-again'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in')
      await h.untilFile('a-again-ready', 120000)
      await h.openRoom(ROOM(h))
      await h.focus()
      await removedHolds(h, 60000)
      await flows.alive(h, 'the worker runs after the restart')
      h.signal('b-again-done')
    }
  }
}

// Settings → Privacy & security: no Trust panel, nothing that shows a safety code or blocks
async function noTrustPanel(h) {
  await flows.openSettings(h, 'Privacy & security')
  await h.until(() => document.body.textContent.includes('Link previews'), 'the Privacy pane')
  const found = await h.js(() => {
    const text = document.body.textContent
    return [
      document.querySelector('.set-trust') && '.set-trust',
      document.querySelector('.trust-code') && '.trust-code',
      document.querySelector('.trust-verify') && '.trust-verify',
      document.querySelector('.trust-block') && '.trust-block',
      text.includes('Verify contacts') && 'Verify contacts',
      text.includes('Safety codes') && 'Safety codes',
      text.includes('Blocked people') && 'Blocked people'
    ].filter(Boolean)
  })
  h.check(
    found.length === 0,
    'no safety codes or blocking in Privacy' + (found.length ? ` (${found})` : '')
  )
}

// On ana's side: bruno's message isn't in her room nor in its preview, and the room's owner
// (her) keeps him out
async function blockHolds(h, bKey) {
  await h.expect(
    (text, hello) => {
      const texts = [...document.querySelectorAll('#pane-chat ol.messages .bubble__text')].map(
        (el) => el.textContent.trim()
      )
      return texts.includes(hello) && !texts.includes(text)
    },
    "bruno's message is hidden in the room",
    { args: [B_HI, HELLO] }
  )
  await h.expect(
    (text, name) => {
      const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
        (el) => el.querySelector('.room-row__name')?.textContent.trim() === name
      )
      const preview = row?.querySelector('.room-row__preview')?.textContent || ''
      return row && !preview.includes(text) && !preview.includes('Bruno')
    },
    "the sidebar's preview doesn't show it",
    { args: [B_HI, ROOM(h)] }
  )
  await h.poll(
    () =>
      [...h.worker.messages]
        .reverse()
        .find((m) => m.type === 'members' && m.members.some((x) => x.key === bKey))
        ?.members.find((x) => x.key === bKey)?.banned,
    'bruno to be out of the room',
    60000
  )
  h.check(true, 'bruno is removed from the room')
}

// On bruno's side: the room says its owner removed him, and has no composer and no call, video,
// meeting or task buttons
async function removedHolds(h, ms) {
  await h.waitMessage(
    'rooms',
    (m) => m.rooms.some((r) => r.name === ROOM(h) && r.banned),
    ms,
    'the room to say he was removed'
  )
  await h.expect(
    () => {
      const note = document.querySelector('#pane-chat .removed-note')
      return note && !note.hidden && note.getClientRects().length > 0
    },
    'the "removed" note shows',
    ms
  )
  const shown = await h.js(() => {
    const visible = (el) => !!el && !el.hidden && el.getClientRects().length > 0
    const actions = document.querySelector('#pane-chat .chat-header__actions')
    const byLabel = (label) =>
      [...actions.querySelectorAll('button')].filter((b) =>
        (b.getAttribute('aria-label') || '').startsWith(label)
      )
    return {
      composer: visible(document.querySelector('#pane-chat form.composer')),
      call: byLabel('Start voice call').some(visible),
      join: visible(actions.querySelector('.join-call')),
      video: byLabel('Start video call').some(visible),
      meeting: byLabel('Schedule a meeting').some(visible),
      tasks: byLabel('Tasks').some(visible),
      invite: visible(actions.querySelector('.invite'))
    }
  })
  h.check(!shown.composer, 'no composer')
  h.check(!shown.call && !shown.join, 'no call button')
  h.check(!shown.video, 'no video button')
  h.check(!shown.meeting, 'no meeting button')
  h.check(!shown.tasks, 'no tasks button')
  h.check(!shown.invite, 'no invite to share')
}
