// The privacy screen: ana turns the eye in the sidebar on and what bruno and she said
// is blurred (the words, a photo and a video, the room list's name and last message, the
// names and the avatars' letters), every box keeps its size (the header's buttons and the
// line under the composer too), a hidden picture says what it is, and nothing is left in the
// accessibility tree or in a tooltip. The pointer on one message (a real mouse) shows that
// one until it leaves it; a video doesn't play and no photo opens full size; the eye again
// shows everything. Screenshots: privacy-off, privacy-on, privacy-hover, privacy-light and
// privacy-rail.
//
// It holds still: a long text, emoji, a link and a reply are in the room, and a probe
// reads every bubble on every frame from before the screen goes on until two more messages have
// been written with it on (the page draws the whole list again each time): no frame shows a
// real word, no bubble changes size and no decoy changes a letter.
//
// Faces: ana has a profile photo. With the screen on it is not drawn, in her chip in
// the sidebar or in the member list (a glow inside the ring of her look, the box and the online
// dot where they were), her name there is a blurred decoy and her avatar's label names nobody;
// the pointer (a real one) on her row shows her photo and her name until it leaves, nothing
// moving, and a click on it opens nothing big. Screenshots: privacy-faces, privacy-faces-hover.
//
// The leftovers, with the screen on (privacy/leftovers.js). Bruno's card: his name and his face's
// letter are decoys, the dialog says Hidden to a screen reader, the focus starts on Close, the
// pointer on its head shows it, a focus Capy puts on his face shows nothing and Shift+Tab onto it
// does. Settings → Profile: her name, #tag and key in the header are decoys, a status she types
// there too while "No status yet" stays, the fields and her photo in the five looks blur, and the
// pointer on the header shows it with the samples under it. The mention list: '@' opens it with
// its lit row shown, the arrows keep it so and Escape leaves nothing shown. A live call with
// bruno talking: the tiles' names are decoys and her photo a glow, her mic-off icon sharp and red
// beside her hidden name, his speaking border and level ring as they are, the pointer on his tile
// shows him, and the Insights rows, its Connection cards and the raised hands' rows hide and show
// as the tiles do. Screenshots: privacy-card, privacy-card-hover, privacy-profile,
// privacy-profile-hover, privacy-mention, privacy-call, privacy-call-hover.
const pair = require('../lib/pair')
const flows = require('../lib/flows')
const calls = require('../lib/calls')
const {
  ROOM,
  SECRET,
  SECOND,
  FROM_BRUNO,
  LONG,
  EMOJI,
  LINK,
  REPLY,
  TICKS,
  COMPOSER,
  THEIRS,
  PHOTO,
  VIDEO,
  MEETING,
  MEMBERS,
  ROW
} = require('./privacy/consts')
const {
  blurred,
  isShown,
  isBlurred,
  boxes,
  faces,
  startProbe,
  stopProbe
} = require('./privacy/page')
const { hover, sendBlind, scrollToEnd, backInRoom } = require('./privacy/steps')
const { meetingAndTask } = require('./privacy/schedule')
const { leftovers } = require('./privacy/leftovers')

module.exports = {
  order: 48,
  plan: [['a', 'b']],
  timeout: 720000,
  speech: { b: 'bruno' }, // bruno talks in the call, so his tile speaks
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      // a profile photo, so her face is a picture in her chip and in the member list
      await flows.openSettings(h, 'Profile')
      await h.pick([h.fixtures.file('jpeg')], 'input.profile-photo-input')
      await h.expect(
        () =>
          document
            .querySelector('.profile-hero__avatar img.avatar__photo')
            ?.src.startsWith('data:image/webp;base64,'),
        'her photo in the profile'
      )
      await h.click('Save changes')
      const saved = await h.waitMessage(
        'identity',
        (m) => m.me?.photo,
        30000,
        'her profile with its photo'
      )
      const NAME = saved.me.name
      await flows.backToRooms(h)
      await backInRoom(h)
      await h.expect(
        () => !!document.querySelector('#sidebar .side__me .avatar--photo'),
        'her photo in her chip'
      )
      await h.focus()
      await h.sendMessage(SECRET)
      await h.sendMessage(SECOND)
      await h.expectMessage(FROM_BRUNO, 120000)

      // A photo and a video in the room too
      await h.pick([h.fixtures.file('png')])
      await h.expect(
        () => document.querySelectorAll('.attach-tray__item').length === 1,
        'the photo waits in the tray'
      )
      await h.js((sel) => document.querySelector(sel).requestSubmit(), COMPOSER)
      await h.expect(
        () => !!document.querySelector('#pane-chat .files-cell:not(.files-cell--video)'),
        'the photo is in the room',
        60000
      )
      await pair.drop(h, '#pane-chat .chat-main', [h.fixtures.file('webm')])
      await h.expect(
        () => document.querySelectorAll('.attach-tray__item').length === 1,
        'the video waits in the tray'
      )
      await h.js((sel) => document.querySelector(sel).requestSubmit(), COMPOSER)
      await h.expect(
        () => !!document.querySelector('#pane-chat .files-cell--video'),
        'the video is in the room',
        60000
      )
      await h.sleep(1500) // the previews come over
      await scrollToEnd(h)
      await h.shot('privacy-off')

      // what a decoy has to hold still for: a long text, emoji, a link and a reply
      await h.sendMessage(LONG)
      await h.sendMessage(EMOJI)
      await h.sendMessage(LINK)
      await hover(h, THEIRS)
      await h.until(
        () => !!document.querySelector('.bubble-actions:not([hidden])'),
        'the toolbar on his message'
      )
      await h.click('Reply', { within: '#pane-chat .bubble-actions' })
      await h.sendMessage(REPLY)
      await scrollToEnd(h)
      await hover(h, '#pane-chat .composer__field')

      // Every box, before the screen goes on (the room settled at its end first)
      await h.expect(
        () => !document.querySelector('#pane-chat ol.messages > .typing'),
        'nobody is typing: that row comes and goes by itself'
      )
      await h.sleep(600)
      await scrollToEnd(h)
      await h.sleep(300)
      const SECRETS = [SECRET, SECOND, FROM_BRUNO, MEETING, ROOM(h), LONG, EMOJI, LINK, REPLY]
      const before = await h.js(boxes, SECRETS)
      const facesOff = await h.js(faces, null, NAME)
      h.check(
        facesOff.chip.drawn === 'visible' && facesOff.chip.named,
        'her photo and her name show in her chip with the screen off'
      )

      // The eye in the sidebar
      const eye = await h.js(() => {
        const button = document.querySelector('#sidebar [data-privacy="toggle"]')
        return { pressed: button.getAttribute('aria-pressed'), label: button.ariaLabel }
      })
      h.check(eye.pressed === 'false' && !!eye.label, 'the eye is a button, not pressed')
      await h.js(startProbe, SECRETS)
      await h.clickSelector('#sidebar [data-privacy="toggle"]')
      await h.expect(
        () => document.documentElement.classList.contains('privacy-on'),
        'the privacy screen is on'
      )
      await h.sleep(400) // the fade
      await scrollToEnd(h)
      await h.shot('privacy-on')
      await h.js(() => document.querySelector('#pane-chat .messages-wrap')?.scrollTo(0, 0))
      await h.sleep(300)
      await h.shot('privacy-top')
      await scrollToEnd(h)

      const after = await h.js(boxes, SECRETS)
      for (const what of Object.keys(before.boxes)) {
        h.check(
          before.boxes[what] &&
            after.boxes[what] &&
            before.boxes[what].x === after.boxes[what].x &&
            before.boxes[what].y === after.boxes[what].y &&
            before.boxes[what].w === after.boxes[what].w &&
            before.boxes[what].h === after.boxes[what].h,
          `the ${what} keeps its place and size (${JSON.stringify(before.boxes[what])} -> ${JSON.stringify(after.boxes[what])})`
        )
      }
      for (const what of ['theirs', 'mine', 'preview', 'name', 'who']) {
        h.check(blurred(after.filters[what]), `the ${what} is blurred`)
      }
      h.check(
        after.drawn.photo === 'hidden' && after.drawn.video === 'hidden',
        'the photo and the video are not drawn at all (a glow stands in)'
      )
      h.check(
        after.leaks.length === 0,
        `no real word is left in the page (found: ${after.leakAt.join('; ') || 'none'})`
      )
      h.check(
        after.decoyed >= 4 &&
          after.decoyText !== FROM_BRUNO &&
          after.decoyText.length === FROM_BRUNO.length,
        `a decoy of the same length stands in the bubble ("${after.decoyText}")`
      )
      h.check(after.pressed === 'true', 'the eye says it is pressed')
      h.check(after.note === 'Privacy mode on · hover a message to peek', 'the line says so')
      h.check(after.live === 'Privacy screen on', 'a screen reader is told it is on')
      h.check(
        after.veils.join() === 'Photo,Video',
        `the pictures say what they are (${after.veils.join()})`
      )
      h.check(
        after.cellLabels.every((label) => label === 'Hidden') && after.cellTitles === 0,
        'a picture has no file name in its label or tooltip'
      )
      h.check(after.select === 'none', 'the decoy can not be selected')

      // the page writes while the screen is on (a message each time draws the room's list
      // again), and nothing on screen moves: not a size, not a letter, not a real word
      for (const text of TICKS) {
        await sendBlind(h, text)
        await h.sleep(1200)
      }
      await h.sleep(1500)
      const probe = await h.js(stopProbe)
      h.check(probe.frames >= 20, `the probe saw ${probe.frames} frames`)
      h.check(
        probe.bubbles >= 7,
        `and it read ${probe.bubbles} bubbles: the long text, the emoji, the link and the reply too`
      )
      h.check(
        probe.sizes === 0,
        `no bubble changed size on any frame (${probe.sizes}: ${probe.sizeAt.join('; ') || 'none'})`
      )
      h.check(
        probe.letters === 0,
        `no decoy changed a letter on any frame (${probe.letters}: ${probe.letterAt.join('; ') || 'none'})`
      )
      h.check(probe.leaks === 0, `no frame showed a real word (${probe.leaks})`)
      h.check(probe.repaints > 0, `the page did draw the list again (${probe.repaints} writes)`)
      const both = await h.js(boxes, [...SECRETS, ...TICKS])
      h.check(
        both.leaks.length === 0,
        `and no word of the new messages is in the page (found: ${both.leakAt.join('; ') || 'none'})`
      )

      // The pointer, a real one, on the message shows it, until it leaves it
      await hover(h, THEIRS)
      await h.expect(isShown, 'the pointer shows the message', { args: [THEIRS] })
      h.check(
        (await h.js(boxes, SECRETS)).decoyText === FROM_BRUNO,
        'the real words are back in the bubble while the pointer is on it'
      )
      for (const what of Object.keys(before.boxes)) {
        const now = (await h.js(boxes, SECRETS)).boxes[what]
        h.check(
          now.w === before.boxes[what].w && now.h === before.boxes[what].h,
          `the ${what} is the size it was with the words shown`
        )
      }
      h.check((await h.js(boxes, SECRETS)).drawn.photo === 'hidden', 'the photo is still hidden')
      await h.shot('privacy-hover')
      await hover(h, '#pane-chat .composer__field')
      await h.expect(isBlurred, 'the pointer leaving blurs it again', { args: [THEIRS] })

      // And on a photo: only that one
      await hover(h, PHOTO)
      await h.expect(
        (sel) =>
          window.getComputedStyle(document.querySelector(sel + ' .files-cell__img')).visibility ===
          'visible',
        'the pointer shows the photo',
        { args: [PHOTO] }
      )
      h.check((await h.js(boxes, SECRETS)).drawn.video === 'hidden', 'the video is still hidden')

      // A video doesn't play while the screen is on, and no photo opens full size
      await pair.mouse(h, VIDEO, { what: 'the video to click' })
      await h.sleep(800)
      h.check(
        !(await h.js(() => !!document.querySelector('#pane-chat .files-cell--playing video'))),
        'the video does not play'
      )
      await pair.mouse(h, PHOTO, { what: 'the photo to click' })
      await h.sleep(500)
      h.check(!(await h.js(() => !!document.querySelector('.viewer'))), 'no viewer opens')
      await hover(h, '#pane-chat .composer__field')

      // her face, a picture: not drawn, a glow inside her look's ring, nothing moved,
      // her name a decoy, in her chip and in the member list
      await h.click('Members', { within: MEMBERS })
      await h.expect((sel) => !!document.querySelector(sel), 'her row in the member list', {
        args: [ROW]
      })
      await h.sleep(400)
      const faced = await h.js(faces, ROW, NAME)
      for (const [where, face] of [
        ['chip', faced.chip],
        ['row', faced.row]
      ]) {
        h.check(face.drawn === 'hidden', `her photo is not drawn in her ${where} (${face.drawn})`)
        h.check(face.glow, `a glow stands in its place in her ${where}`)
        h.check(
          !face.named && face.hidden && face.blurred,
          `her name in her ${where} is a blurred decoy ("${face.text}")`
        )
      }
      h.check(
        faced.chip.box === facesOff.chip.box && faced.chip.dot === facesOff.chip.dot,
        `her chip's face and its dot did not move (${facesOff.chip.box} ${facesOff.chip.dot} -> ${faced.chip.box} ${faced.chip.dot})`
      )
      h.check(faced.row.label === 'Hidden', `her avatar names nobody (${faced.row.label})`)
      h.check(faced.leak === false, 'her name is nowhere in the member list or her chip')
      await h.shot('privacy-faces')

      // The pointer on her row shows her photo and her name, in place, until it leaves
      await hover(h, ROW)
      await h.expect(
        (sel, name) => {
          const row = document.querySelector(sel)
          const img = row?.querySelector('.avatar--photo > .avatar__photo')
          return (
            !!img &&
            window.getComputedStyle(img).visibility === 'visible' &&
            row.querySelector('.member__name').textContent.includes(name)
          )
        },
        'the pointer shows her photo and her name',
        { args: [ROW, NAME] }
      )
      const peeked = await h.js(faces, ROW, NAME)
      h.check(
        peeked.row.box === faced.row.box && peeked.row.dot === faced.row.dot,
        `and nothing in the row moved (${faced.row.box} -> ${peeked.row.box})`
      )
      h.check(
        peeked.chip.drawn === 'hidden',
        'her chip is still hidden: only what the pointer is on'
      )
      await h.shot('privacy-faces-hover')
      await hover(h, '#pane-chat .composer__field')
      await h.expect(
        (sel) => {
          const img = document.querySelector(sel + ' .avatar--photo > .avatar__photo')
          return !!img && window.getComputedStyle(img).visibility === 'hidden'
        },
        'the pointer leaving hides her photo again',
        { args: [ROW] }
      )
      // A click on her photo shows it where it is: nothing opens big
      await pair.mouse(h, ROW + ' .avatar--photo', { what: 'her photo to click' })
      await h.sleep(500)
      h.check(
        !(await h.js(() => !!document.querySelector('.viewer'))),
        'her photo does not open big'
      )
      await hover(h, '#pane-chat .composer__field')
      await h.click('Members', { within: MEMBERS })
      await h.until(
        () => !document.querySelector('aside.members:not(.tasks):not(.ask):not([hidden])'),
        'the member list to close'
      )

      // Light, and the rail
      await h.js(() => document.documentElement.setAttribute('data-theme', 'light'))
      await h.sleep(400)
      await h.shot('privacy-light')
      await h.js(() => document.documentElement.setAttribute('data-theme', 'dark'))
      await h.js(() => document.querySelector('.side__toggle').click())
      await h.sleep(500)
      await h.shot('privacy-rail')
      await h.js(() => document.querySelector('.rail__btn:not(.rail__privacy)').click())
      await h.sleep(400)

      // The eye again: everything shows, and the page is as it was
      await h.clickSelector('#sidebar [data-privacy="toggle"]')
      await h.expect(
        () => !document.documentElement.classList.contains('privacy-on'),
        'the privacy screen is off'
      )
      await h.sleep(400)
      const again = await h.js(boxes, SECRETS)
      for (const what of ['theirs', 'mine', 'preview', 'name', 'who']) {
        h.check(!blurred(again.filters[what]), `the ${what} shows again`)
      }
      h.check(
        again.drawn.photo === 'visible' && again.drawn.video === 'visible',
        'the photo and the video are drawn again'
      )
      h.check(
        again.leaks.includes(SECRET) && again.leaks.includes(FROM_BRUNO) && again.decoyed === 0,
        'the real words are back, and no decoy is left'
      )
      h.check(
        again.cellLabels.every((label) => label !== 'Hidden'),
        'the labels are back'
      )
      const facesBack = await h.js(faces, null, NAME)
      h.check(
        facesBack.chip.drawn === 'visible' &&
          facesBack.chip.named &&
          !facesBack.chip.glow &&
          facesBack.chip.label !== 'Hidden',
        'her photo, her name and her avatar’s label are back in her chip'
      )
      h.check(again.live === 'Privacy screen off', 'a screen reader is told it is off')
      await meetingAndTask(h)

      await leftovers(h, NAME)

      await h.clickSelector('#sidebar [data-privacy="toggle"]')
      h.signal('done')
    },
    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.expectMessage(SECRET, 120000)
      await h.sendMessage(FROM_BRUNO)
      // he joins ana's call and talks, so her screen is seen in a live call
      await h.untilFile('call-on', 600000)
      await calls(h).joinFromHeader(60000)
      h.signal('b-in-call')
      await h.untilFile('done', 600000)
    }
  }
}
