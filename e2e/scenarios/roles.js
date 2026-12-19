// Roles and Keet parity for deleting: ana owns the room and makes bruno a moderator (cris stays a
// member). Cris's card says Member with one Change role menu (Make admin, Make moderator; a real
// Escape closes the menu alone), Can post with Mute, Remove from room and Close at its end, and no
// #tag, safety code or Block; bruno's role goes through the same menu. Bruno deletes one of cris's
// messages and everyone sees "Message deleted"; ana takes bruno's role back and his next delete is
// refused (the menu doesn't offer it, and the worker refuses it on the pipe). Bruno frees up space
// on his device for a photo of cris's and one of his own; after a restart both stay removed and
// nothing fetches them, until he downloads his own again from ana.
const ROOM = (h) => `Roles ${h.tag}`
const FIRST = 'Cris here, this one goes'
const SECOND = 'Cris again, this one stays'
const CRIS_PHOTO = (h) => `Photo from cris ${h.tag}`
const BRUNO_PHOTO = (h) => `Photo from bruno ${h.tag}`
const WORKER = '/workers/main.js'
const CARD = 'dialog.trust-modal--person[open]' // a person's card

module.exports = {
  order: 90,
  plan: [
    ['a', 'b', 'c'],
    ['a-again', 'b-again']
  ],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      const roomId = await roomIdOf(h)
      await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.length === 3,
        240000,
        'bruno and cris in the members list'
      )
      await h.untilFile('cris-sent')

      // cris is a member: ana may make cris either (two changes: one Change role menu), mute
      // him or remove him, and does nothing
      await openCard(h, `Cris ${h.tag}`)
      await h.expect(rowTitleIs, 'cris’s card says Member', { args: ['role', 'Member'] })
      const card = await h.js(cardState)
      h.check(
        card.roleActions.join() === 'Change role',
        'two changes are one Change role button, never three'
      )
      // (and the Report row, as moderation's card says it)
      h.check(
        card.rows.join() === 'role,post,report',
        `the rows: role, posting and Report (${card.rows})`
      )
      h.check(
        card.post === 'Can post' && card.postActions.join() === 'Mute',
        'cris can post, with Mute beside it'
      )
      h.check(card.foot.join() === 'Remove from room,Close', 'Remove from room apart, then Close')
      h.check(
        card.trust.length === 0,
        'no #tag, safety code, Verify or Block on the card' +
          (card.trust.length ? ` (${card.trust})` : '')
      )
      await h.click('Change role', { within: CARD })
      h.check(
        (await h.js(cardState)).menu.join() === 'Make admin,Make moderator',
        'its menu offers Make admin and Make moderator'
      )
      // Escape closes the menu alone, the card stays (a real key, as a person presses it)
      await realKey(h, 'Escape')
      h.check(
        await h.js(
          (sel) => !document.querySelector('.trust-person__menu') && !!document.querySelector(sel),
          CARD
        ),
        'Escape closes the menu, not the card'
      )
      await h.click('Close', { within: CARD })

      // ana makes bruno a moderator from his card
      await openCard(h, `Bruno ${h.tag}`)
      await chooseRole(h, 'Make moderator')
      await h.expect(rowTitleIs, 'bruno’s card says Moderator', { args: ['role', 'Moderator'] })
      await h.click('Close', { within: CARD })
      await h.expect(badgeIs, 'the members list shows bruno’s moderator badge', {
        args: [`Bruno ${h.tag}`, 'moderator']
      })
      h.check(
        await h.js((name) => {
          const row = [...document.querySelectorAll('.members__list li.member')].find((li) =>
            li.querySelector('.member__name')?.textContent.includes(name)
          )
          return !!row && !row.querySelector('.member__role')
        }, `Cris ${h.tag}`),
        'cris has no role badge'
      )
      h.signal('moderator')

      // bruno deleted cris's first message: it shows as deleted here too
      const deleted = await h.untilFile('deleted', 180000)
      await h.expect(goneShows, 'ana sees “Message deleted” for cris’s message', {
        args: [deleted],
        ms: 60000
      })

      // ana takes bruno's role back
      await openCard(h, `Bruno ${h.tag}`)
      await chooseRole(h, 'Remove role')
      await h.expect(rowTitleIs, 'bruno’s card says Member again', { args: ['role', 'Member'] })
      await h.click('Close', { within: CARD })
      await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.some((x) => x.name === `Bruno ${h.tag}` && !x.role),
        30000,
        'bruno without a role'
      )
      h.signal('role-removed')

      await h.untilFile('refused', 180000)
      await h.expectMessage(SECOND, 30000)
      h.check(await h.js(goneShows, deleted), 'and only the first one is deleted')

      // Both photos load here in full, so ana's device has them for bruno later
      await h.untilFile('photos-sent', 180000)
      for (const caption of [CRIS_PHOTO(h), BRUNO_PHOTO(h)]) {
        await h.expect(photoLoaded, `ana sees “${caption}” in full`, {
          args: [caption],
          ms: 120000
        })
      }
      h.signal('a-has-photos')
      await h.untilFile('b-done', 240000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite', 240000), ROOM(h))
      const roomId = await roomIdOf(h)
      await h.untilFile('moderator', 240000)
      await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.some((x) => x.me && x.role === 'moderator'),
        60000,
        'bruno’s list says he moderates'
      )
      h.check(true, 'bruno is a moderator')

      // bruno deletes cris's first message, from the bubble's More menu
      await h.expectMessage(FIRST, 60000)
      const id = await bubbleId(h, FIRST)
      await openMore(h, FIRST)
      await h.click('Delete for everyone', { within: '.menu' })
      await h.expect(
        () => /anyone’s message/.test(document.querySelector('.modal-dialog')?.textContent),
        'the confirm says a moderator can delete anyone’s message'
      )
      await h.click('Delete for everyone', { within: '.modal-dialog' })
      await h.expect(goneShows, 'bruno sees “Message deleted”', { args: [id], ms: 60000 })
      h.signal('deleted', id)

      // His role taken back: the menu no longer offers it, and the worker refuses it
      await h.untilFile('role-removed', 180000)
      await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.some((x) => x.me && x.role === null),
        60000,
        'bruno’s list says he has no role'
      )
      const second = await bubbleId(h, SECOND)
      await hover(h, SECOND)
      // More always has Pin: what it must not have is Delete for everyone
      await h.expect(() => {
        const button = document.querySelector(
          '#pane-chat .bubble-actions button[aria-label="More"]'
        )
        if (!button || button.hidden) return false
        button.click()
        const menu = document.querySelector('.menu')
        if (!menu) return false
        const rows = [...menu.querySelectorAll('.menu__label')].map((el) => el.textContent)
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
        return !rows.includes('Delete for everyone')
      }, 'cris’s message offers bruno no Delete for everyone')
      const from = h.worker.messages.length
      await h.js(
        (worker, message) => window.bridge.writeWorkerIPC(worker, JSON.stringify(message)),
        WORKER,
        { type: 'delete-message', roomId, messageId: second }
      )
      const refused = await h.poll(
        () =>
          h.worker.messages
            .slice(from)
            .find((m) => m.type === 'error' && m.request === 'delete-message'),
        'the worker’s answer to a delete sent on the pipe',
        30000
      )
      h.check(
        /Only its author/.test(refused.message),
        'his next delete is refused: ' + refused.message
      )
      h.signal('refused')

      // A photo of his own; cris's is in the room already
      await sendPhoto(h, BRUNO_PHOTO(h))
      await h.expect(photoLoaded, 'cris’s photo shows in full here', {
        args: [CRIS_PHOTO(h)],
        ms: 120000
      })
      h.signal('photos-sent')
      await h.untilFile('a-has-photos', 240000)

      // Free up space on this device: cris's photo, then his own (with its warning)
      await openMore(h, CRIS_PHOTO(h))
      await h.click('Free up space on this device', { within: '.menu' })
      await h.click('Free up space', { within: '.modal-dialog' })
      await h.expect(removedShows, 'cris’s photo says it was removed to free up space', {
        args: [CRIS_PHOTO(h)]
      })
      await openMore(h, BRUNO_PHOTO(h))
      await h.click('Free up space on this device', { within: '.menu' })
      await h.expect(
        () =>
          /can’t get it from you while it’s removed/.test(
            document.querySelector('.modal-dialog')?.textContent
          ),
        'freeing up his own photo warns that nobody can get it from him meanwhile'
      )
      await h.click('Free up space', { within: '.modal-dialog' })
      await h.expect(removedShows, 'his own photo says it was removed too', {
        args: [BRUNO_PHOTO(h)]
      })
      for (const caption of [CRIS_PHOTO(h), BRUNO_PHOTO(h)]) {
        const space = await fileSpace(h, roomId, await bubbleId(h, caption))
        h.check(space.blocks === 0, `nothing of “${caption}” is left on this device`)
      }
      h.signal('b-done')
    },

    async c(h) {
      await h.signUp(`Cris ${h.tag}`, { look: 3 })
      await h.joinRoom(await h.untilFile('invite', 240000), ROOM(h))
      await h.sendMessage(FIRST)
      await h.sendMessage(SECOND)
      await sendPhoto(h, CRIS_PHOTO(h))
      h.signal('cris-sent')
      const deleted = await h.untilFile('deleted', 240000)
      await h.expect(goneShows, 'cris sees “Message deleted” for her own message', {
        args: [deleted],
        ms: 60000
      })
      await h.untilFile('b-done', 300000)
    },

    async 'a-again'(h) {
      h.check((await h.booted()) === 'main', 'ana opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      h.signal('a-online')
      await h.untilFile('b-again-done', 300000)
    },

    async 'b-again'(h) {
      h.check((await h.booted()) === 'main', 'bruno opens signed in')
      await h.roomOpen(ROOM(h), 60000)
      const roomId = await roomIdOf(h)
      for (const caption of [CRIS_PHOTO(h), BRUNO_PHOTO(h)]) {
        await h.expect(removedShows, `after a restart “${caption}” is still removed`, {
          args: [caption],
          ms: 60000
        })
      }
      await h.sleep(5000) // a while for anything to fetch them, which nothing may
      const ids = []
      for (const caption of [CRIS_PHOTO(h), BRUNO_PHOTO(h)]) {
        const id = await bubbleId(h, caption)
        ids.push(id)
        h.check(!(await h.js(photoLoaded, caption)), `“${caption}” isn’t loaded`)
        h.check((await fileSpace(h, roomId, id)).blocks === 0, `nor fetched again`)
      }
      h.check(
        !h.worker.messages.some((m) => m.type === 'files' && ids.includes(m.messageId)),
        'the window asked for no links to them'
      )

      // Download again, from ana, who has it
      await h.untilFile('a-online', 240000)
      await h.waitMessage(
        'peers',
        (m) => m.roomId === roomId && m.count > 0,
        180000,
        'someone online in the room'
      )
      const own = BRUNO_PHOTO(h)
      let back = false
      for (let i = 0; i < 6 && !back; i++) {
        await h.until(
          (caption) => {
            const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
              (el) => el.querySelector('.bubble__text')?.textContent.trim() === caption
            )
            const button = bubble?.querySelector('.files__removed .files__again')
            if (!button || button.disabled) return false
            button.click()
            return true
          },
          'the Download again button',
          { args: [own], ms: 30000 }
        )
        back = await h
          .until(
            (caption) => {
              const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
                (el) => el.querySelector('.bubble__text')?.textContent.trim() === caption
              )
              if (!bubble) return null
              if (!bubble.querySelector('.files__removed')) return 'back'
              const text = bubble.querySelector('.files__removed')?.textContent || ''
              // what the note says when nothing came: Download again once more
              return /Nothing came in 10 s/.test(text) ? 'nobody' : null
            },
            'the download to end',
            { args: [own], ms: 60000 }
          )
          .then((state) => state === 'back')
      }
      h.check(back, 'Download again brought his own photo back')
      await h.expect(photoLoaded, 'and it shows in full', { args: [own], ms: 60000 })
      const space = await fileSpace(h, roomId, ids[1])
      h.check(space.blocks > 0 && space.blocks === space.length, 'all of it is on this device')
      h.check(await h.js(removedShows, CRIS_PHOTO(h)), 'cris’s photo stays removed')
      h.signal('b-again-done')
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

// Opens the members panel and someone's card (once the card before it is gone: a <dialog>
// closes a moment after Close, and a click meanwhile would land in it)
async function openCard(h, name) {
  await h.until(() => !document.querySelector('dialog.trust-modal'), 'no card open')
  await h.js(() => {
    const panel = document.querySelector('.members__list')
    if (panel && panel.getClientRects().length > 0) return
    document.querySelector('#pane-chat button[aria-label="Members"]')?.click()
  })
  await h.until(
    (who) => {
      const row = [...document.querySelectorAll('.members__list li.member--opens')].find((li) =>
        li.querySelector('.member__name')?.textContent.includes(who)
      )
      row?.click()
      return !!row
    },
    `${name}’s row in the members list`,
    { args: [name] }
  )
  await h.until(
    (who) =>
      document
        .querySelector('dialog.trust-modal--person[open] .trust-person__who')
        ?.textContent.includes(who),
    `${name}’s card`,
    { args: [name] }
  )
}

// A role change from the open card: the verb is its button when it's the only change, else an
// item of the Change role menu
async function chooseRole(h, verb) {
  const menu = await h.js((sel) => !!document.querySelector(sel), `${CARD} .trust-person__change`)
  if (menu) {
    await h.click('Change role', { within: CARD })
    await h.click(verb, { within: `${CARD} .trust-person__menu` })
  } else {
    await h.click(verb, { within: `${CARD} .trust-person__row--role` })
  }
}

// A real key press, as a person's (sendInputEvent), not an event made in the page
async function realKey(h, keyCode) {
  const contents = h.win.webContents
  contents.sendInputEvent({ type: 'keyDown', keyCode })
  contents.sendInputEvent({ type: 'keyUp', keyCode })
  await h.sleep(250)
}

// In the page: what the open card shows, row by row
function cardState() {
  const card = document.querySelector('dialog.trust-modal--person[open]')
  const texts = (selector) =>
    [...(card?.querySelectorAll(selector) || [])].map((node) => node.textContent.trim())
  return {
    rows: [...(card?.querySelectorAll('.trust-person__row') || [])].map((row) => row.dataset.row),
    role: texts('.trust-person__row--role .trust-person__title')[0],
    roleActions: texts('.trust-person__row--role .trust-person__actions > button'),
    post: texts('.trust-person__row--post .trust-person__title')[0],
    postActions: texts('.trust-person__row--post .trust-person__actions > button'),
    menu: texts('.trust-person__menu .menu__item'),
    foot: texts('.trust-person__foot button'),
    // what the card leaves to Settings → Privacy, which it doesn't build at all
    trust: [
      '.copy-btn',
      '.mono',
      '.trust-verify',
      '.trust-block',
      '.trust-code',
      '.member__verified'
    ].filter((selector) => card?.querySelector(selector))
  }
}

// In the page: the open card's row of this kind has this title
function rowTitleIs(kind, want) {
  return (
    document.querySelector(
      `dialog.trust-modal--person[open] .trust-person__row--${kind} .trust-person__title`
    )?.textContent === want
  )
}

// In the page: the role badge on someone's row in the members list
// In the page: this member's row in the list has this role's badge
function badgeIs(name, role) {
  const row = [...document.querySelectorAll('.members__list li.member')].find((li) =>
    li.querySelector('.member__name')?.textContent.includes(name)
  )
  return row?.querySelector('.member__role')?.textContent === role
}

async function bubbleId(h, text) {
  return await h.until(
    (want) =>
      [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
        (el) => el.querySelector('.bubble__text')?.textContent.trim() === want
      )?.dataset.id,
    `the bubble of “${text}”`,
    { args: [text] }
  )
}

async function hover(h, text) {
  await h.until(
    (want) => {
      const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
        (el) => el.querySelector('.bubble__text')?.textContent.trim() === want
      )
      if (!bubble) return false
      bubble.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      return true
    },
    `hovering “${text}”`,
    { args: [text] }
  )
}

// The More menu of a bubble, from its hover toolbar
async function openMore(h, text) {
  await h.until(
    (want) => {
      const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
        (el) => el.querySelector('.bubble__text')?.textContent.trim() === want
      )
      if (!bubble) return false
      bubble.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      const button = document.querySelector('#pane-chat .bubble-actions button[aria-label="More"]')
      if (!button || button.hidden) return false
      button.click()
      return !!document.querySelector('.menu')
    },
    `the More menu of “${text}”`,
    { args: [text] }
  )
}

// In the page: a deleted message's bubble
function goneShows(id) {
  const bubble = document.querySelector(`#pane-chat .bubble[data-id="${id}"]`)
  return !!bubble && /Message deleted/.test(bubble.querySelector('.bubble__gone')?.textContent)
}

// In the page: the photo with this caption loaded in full from the blob server
function photoLoaded(caption) {
  const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === caption
  )
  const img = bubble?.querySelector('img.files-cell__img:not(.is-preview)')
  return !!img && img.src.startsWith('http://127.0.0.1') && img.naturalWidth > 0
}

// In the page: the photo with this caption says it was removed from this device
function removedShows(caption) {
  const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === caption
  )
  const note = bubble?.querySelector('.files__removed')
  // with what the disk got back once the worker said it
  return !!note && /Removed from this device( to free up space| · .+ freed)/.test(note.textContent)
}

// Sends the fixture photo from the composer's attach button, with a caption
async function sendPhoto(h, caption) {
  await h.pick(h.fixtures.file('png'))
  await h.until(
    () => !document.querySelector('#pane-chat .attach-tray')?.hidden,
    'the photo in the tray'
  )
  await h.type('#pane-chat form.composer textarea.composer__input', caption)
  await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
  await h.expect(photoLoaded, `“${caption}” is in the room`, { args: [caption], ms: 120000 })
}

// How much of a message's files this device holds, asked of the worker on the pipe
async function fileSpace(h, roomId, messageId) {
  const from = h.worker.messages.length
  await h.js(
    (worker, message) => window.bridge.writeWorkerIPC(worker, JSON.stringify(message)),
    WORKER,
    { type: 'get-file-space', roomId, messageId }
  )
  return await h.poll(
    () =>
      h.worker.messages
        .slice(from)
        .find((m) => m.type === 'file-space' && m.messageId === messageId),
    'the file space of ' + messageId,
    30000
  )
}
