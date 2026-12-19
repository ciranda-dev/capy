// The test release's screens: the same app with css/simple.css on (simple: true), so what it hides
// stays hidden. ana and bruno share a room and chat, then ana takes a screenshot of the room, its
// members and bruno's card, every Settings tab and the call's lobby, and checks that none of the
// hidden parts shows. The invite's caret stays (a phone joins by scanning the QR code): its menu
// holds Copy invite link and Show QR code, the code (the capybara in its middle) reads back to the
// room's invite, and Show gives the whole invite with nothing moving; a secure room's pill is Copy
// invite alone
const { openSettings, backToRooms } = require('../lib/flows')
const { readQr } = require('../lib/qr')

const ROOM = (h) => `Screens ${h.tag}`
const HELLO = 'Hi Ana, here for the screenshots'

// What the test release keeps off the screens (css/simple.css)
const HIDDEN = [
  '.member__tag',
  '.profile-hero__tag',
  '.profile-key-pill',
  '.profile-name-tag',
  '.picker__tab--gifs',
  '.invite-menu__copy',
  '.invite--secure .invite__more',
  '.profile-keycard .profile-key'
]

module.exports = {
  order: 98,
  simple: true,
  plan: [['a', 'b']],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      await h.booted()
      await h.until(() => document.querySelector('.ob-card'), 'the first step')
      await new Promise((resolve) => setTimeout(resolve, 600)) // its entrance animation
      await h.shot('onboarding')
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-joined', 240000)
      await h.expectMessage(HELLO, 120000)
      await h.shot('room')
      await inviteQr(h)

      await h.clickSelector('#pane-chat [aria-label="Members"]')
      await h.until(() => document.querySelector('.member--opens'), "bruno's row")
      await h.shot('members')
      await shown(h, 'the room')
      await h.clickSelector('.member--opens')
      await h.until(() => document.querySelector('dialog.trust-modal--person[open]'), 'his card')
      await h.shot('person')
      await shown(h, "bruno's card")
      await h.click('Close', { within: 'dialog.trust-modal--person' })
      await h.until(
        () => !document.querySelector('dialog.trust-modal--person'),
        'the card to close'
      )

      await openSettings(h, 'Profile')
      // every tab of the menu; the Log out row at its bottom opens no page but a confirm, shot
      // after them
      const tabs = await h.js(() =>
        [...document.querySelectorAll('.set-nav')]
          .filter((row) => !row.hidden && !row.closest('.set-side__out'))
          .map((row) => row.querySelector('.set-nav__name').textContent.trim())
      )
      for (const tab of tabs) {
        await openSettings(h, tab)
        await h.until(() => document.querySelector('#view-settings .set-card'), tab + ' drawn')
        await new Promise((resolve) => setTimeout(resolve, 800)) // its entrance animation
        await h.shot('settings-' + tab.toLowerCase().replace(/[^a-z0-9]+/g, '-'))
        await shown(h, 'Settings → ' + tab)
        if (tab === 'Notifications') {
          await h.click('Hear it') // Capy's chirp plays, with no error in the page
          h.check(true, 'the chirp plays from Settings')
        }
      }
      // the Log out row's confirm, then Cancel: nothing is logged out
      await h.clickSelector('.set-side__out .set-nav')
      await h.until(() => document.querySelector('dialog.set-modal[open]'), 'the log out’s confirm')
      await new Promise((resolve) => setTimeout(resolve, 400)) // its entrance animation
      await h.shot('settings-log-out')
      await shown(h, 'Settings → Log out')
      await h.click('Cancel', { within: 'dialog.set-modal' })
      await h.until(() => !document.querySelector('dialog.set-modal'), 'the confirm to close')
      await backToRooms(h)

      await h.clickSelector('#pane-chat [aria-label="Start voice call"]')
      await h.until(() => document.querySelector('.lobby'), 'the lobby')
      await h.shot('lobby')

      // The quit screen, as main asks for it on quit
      await h.js(() => {
        const splash = document.getElementById('splash')
        splash.classList.remove('splash--hidden')
        splash.classList.add('splash--closing')
      })
      await new Promise((resolve) => setTimeout(resolve, 600))
      await h.shot('closing')

      // A secure room's invite has no QR code: its pill is Copy invite alone (last, since a
      // secure room on screen keeps every window out of screenshots)
      await h.js(() => {
        const splash = document.getElementById('splash')
        splash.classList.remove('splash--closing')
        splash.classList.add('splash--hidden')
      })
      await h.newRoomMenu('Create a secure room')
      await h.until(() => !!document.getElementById('create-capacity'), 'the secure room dialog')
      await h.type('#create-name', `Secure ${h.tag}`)
      await h.clickSelector('.modal-dialog button[type=submit].btn--primary')
      await h.roomOpen(`Secure ${h.tag}`)
      await h.expect(() => {
        const shows = (el) => !!el && el.getClientRects().length > 0
        const invite = document.querySelector('#pane-chat .invite')
        return (
          invite.classList.contains('invite--secure') &&
          shows(invite.querySelector('.invite__copy')) &&
          !shows(invite.querySelector('.invite__more'))
        )
      }, "the secure room's pill is Copy invite alone")
      await shown(h, 'the secure room')
      h.signal('a-done')
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      const invite = await h.untilFile('invite')
      await h.joinRoom(invite, ROOM(h))
      h.signal('b-joined')
      await h.sendMessage(HELLO)
      await h.untilFile('a-done', 240000)
    }
  }
}

// The invite's caret opens a menu of Copy invite link and Show QR code, and the code on screen
// reads back to the room's invite (what a phone's B2 scanner reads); the header holds, the caret
// included
async function inviteQr(h) {
  const invite = await h.inviteOf(ROOM(h))
  const pill = () => {
    const rect = document.querySelector('#pane-chat .invite').getBoundingClientRect()
    const header = document.querySelector('#pane-chat .chat-header')
    return {
      at: [rect.left, rect.top, rect.width, rect.height].map(Math.round).join(','),
      caret: document.querySelector('#pane-chat .invite__more').getClientRects().length > 0,
      fits: header.scrollWidth <= header.clientWidth
    }
  }
  const before = await h.js(pill)
  h.check(before.caret, "the invite's caret shows in an open room")
  h.check(before.fits, 'the header holds with it')
  await h.clickSelector('#pane-chat .invite__more')
  await h.until(() => document.querySelector('.menu .invite-menu__qr'), 'the invite menu')
  const rows = await h.js(() =>
    [...document.querySelectorAll('.menu .menu__item')]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => el.textContent.trim())
  )
  h.check(
    rows.join(', ') === 'Copy invite link, Show QR code',
    `the invite menu holds Copy invite link and Show QR code (${rows.join(', ')})`
  )
  await h.shot('invite-menu')
  await shown(h, 'the invite menu')
  h.check((await h.js(pill)).at === before.at, 'the pill stays where it was')
  await h.click('Show QR code', { within: '.menu' })
  await h.until(() => {
    const dialog = document.querySelector('dialog.trust-modal[open]')
    const svg = dialog?.querySelector('svg.trust-qr__code')
    return svg && dialog.getAnimations({ subtree: true }).length === 0
  }, 'the QR code to draw')
  const qr = await readQr(h.win, 'dialog.trust-modal svg.trust-qr__code')
  h.log(
    `QR code: version ${qr.version}, level ${qr.level}, ${qr.size} modules, ${qr.corrected} codewords corrected`
  )
  h.check(qr.text === invite, "the QR code on screen reads back to the room's invite")
  // the capybara on its 9×9 knockout, which the code's error correction covers
  h.check(
    await h.js(
      () => !!document.querySelector('dialog.trust-modal .trust-qr__code .trust-qr__mark')
    ),
    'the capybara sits in the middle of the code'
  )
  h.check(
    await h.js(() => document.activeElement?.classList.contains('trust-qr__copy')),
    'Copy invite has the focus'
  )
  await h.shot('invite-qr')
  await shown(h, 'the QR code')
  // Show: the whole invite over the code; Escape puts it away, the dialog stays, nothing moves
  const boxes = () =>
    ['.trust-qr__card', '.trust-qr__invite', '.trust-qr__show', '.trust-qr__copy']
      .map((selector) => {
        const r = document.querySelector('dialog.trust-modal ' + selector).getBoundingClientRect()
        return [r.left, r.top, r.width, r.height].map(Math.round).join(',')
      })
      .join(' ')
  const closed = await h.js(boxes)
  await h.clickSelector('dialog.trust-modal .trust-qr__show')
  await h.until(
    () => document.querySelector('.trust-qr__full')?.matches(':popover-open'),
    'the whole invite'
  )
  h.check(
    (await h.js(() => document.querySelector('.trust-qr__full').textContent)) === invite,
    'Show gives the whole invite'
  )
  h.check(
    await h.js(
      () => document.querySelector('.trust-qr__show').getAttribute('aria-expanded') === 'true'
    ),
    'Show says it is open'
  )
  h.check((await h.js(boxes)) === closed, 'nothing in the dialog moves for it')
  await h.shot('invite-qr-shown')
  // a real Escape, as a person presses it (a popover takes no synthetic key)
  h.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
  h.win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
  await h.until(
    () =>
      !document.querySelector('.trust-qr__full').matches(':popover-open') &&
      !!document.querySelector('dialog.trust-modal[open]'),
    'Escape to put the invite away, the dialog still open'
  )
  h.check((await h.js(boxes)) === closed, 'and nothing moved')
  await h.click('Close', { within: 'dialog.trust-modal' })
  await h.until(() => !document.querySelector('dialog.trust-modal[open]'), 'the QR code to close')
}

// None of the test release's hidden parts takes room on the screen
async function shown(h, where) {
  const visible = await h.js(
    (selectors) =>
      selectors.filter((selector) =>
        [...document.querySelectorAll(selector)].some((el) => el.getClientRects().length > 0)
      ),
    HIDDEN
  )
  h.check(
    visible.length === 0,
    `${where}: nothing hidden shows` + (visible.length ? ' (' + visible.join(', ') + ')' : '')
  )
}
