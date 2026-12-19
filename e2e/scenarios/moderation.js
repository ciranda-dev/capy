// Muting, removing and leaving, with the test release's stylesheet on (simple: true), so the new
// controls are checked as people get them. Ana owns the room; bruno and cris joined. Cris's card
// shows Remove from room and Close, and no #tag, safety code or Block. Cris writes first; ana mutes
// him from his card's posting row, which asks first (a mute deletes all he wrote in the room for
// everyone): Cancel sends nothing, "Mute and delete" mutes him, and his earlier message says
// "Message deleted" on all three apps. Cris's composer goes, a note says why, and a post he sends
// on the pipe anyway is refused with the sentence the view shows; ana unmutes him and he writes
// again (his earlier message stays deleted). Ana removes cris (the confirm says he can't come back,
// even with the invite): his room says he was removed, he sees nobody online and can't open what
// ana writes after (it reaches him sealed); he leaves the room, and the invite no longer lets him
// in. Bruno leaves from the room's menu: the room is gone from his list, and ana sees "Bruno …
// left" and no Bruno in Members. Ana, the last one running the room, is warned before she'd leave,
// and stays.
const ROOM = (h) => `Moderation ${h.tag}`
const MUTED = 'You’re muted in this room'
const BACK = 'Cris writes again'
const EARLY = 'Cris before the mute'
const AFTER = 'Only for the people in the room'
const WORKER = '/workers/main.js'
const CARD = 'dialog.trust-modal--person[open]' // a person's card

module.exports = {
  order: 95,
  simple: true,
  plan: [['a', 'b', 'c']],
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
        (m) => m.roomId === roomId && m.members.length === 3,
        240000,
        'bruno and cris in the members list'
      )

      // Cris wrote before the mute (its id is the same on every device)
      const early = await h.untilFile('c-wrote', 240000)
      await h.expectMessage(EARLY, 120000)

      // Mute cris from his card
      await openCard(h, `Cris ${h.tag}`)
      // the card: its role, posting and Report rows, Remove from room apart and Close at the end,
      // and none of the #tag and its copy, the safety code, Verify or Block (it doesn't build them)
      const card = await h.js(cardShows)
      h.check(
        card.rows.join() === 'role,post,report',
        `the rows: role, posting and Report (${card.rows})`
      )
      h.check(
        card.foot.join() === 'Remove from room,Close',
        `Remove from room apart, Close at the end (${card.foot})`
      )
      h.check(
        card.trust.length === 0,
        'no #tag, safety code, Verify or Block on the card' +
          (card.trust.length ? ` (${card.trust})` : '')
      )
      // Mute asks first: it deletes all he wrote here, for everyone. Cancel sends nothing
      const asking = h.worker.messages.length
      await h.click('Mute', { within: `${CARD} .trust-person__row--post` })
      const confirm = await h.expect(muteConfirm, 'Mute asks first', { args: [`Cris ${h.tag}`] })
      h.log('the mute confirm: ' + JSON.stringify(confirm))
      await h.shot('mute-confirm')
      h.check(
        confirm.title ===
          `Mute Cris ${h.tag} and delete all their messages in this room for everyone?`,
        'it says the mute deletes all his messages in this room, for everyone'
      )
      h.check(
        confirm.lines.join('|') ===
          'This can’t be undone.|People who already saved a copy outside Capy keep it.',
        'that it can’t be undone and that a copy saved outside Capy stays'
      )
      h.check(
        confirm.buttons.join() === 'Cancel,Mute and delete' && confirm.focused === 'Cancel',
        `Cancel first and focused, Mute and delete last (${confirm.buttons}, ${confirm.focused})`
      )
      h.check(confirm.danger, 'Mute and delete is the danger button')
      await h.click('Cancel', { within: 'dialog.trust-modal--confirm' })
      await h.until(
        () => !document.querySelector('dialog.trust-modal--confirm[open]'),
        'the confirm closes'
      )
      await h.sleep(2000)
      h.check(
        (await h.js(cardOffers, 'Mute')) &&
          !h.worker.messages
            .slice(asking)
            .some(
              (m) =>
                m.type === 'members' &&
                m.roomId === roomId &&
                m.members.some((x) => x.name === `Cris ${h.tag}` && x.muted)
            ) &&
          (await h.js(hasText, EARLY)),
        'Cancel mutes nothing and deletes nothing'
      )
      await h.click('Mute', { within: `${CARD} .trust-person__row--post` })
      await h.expect(muteConfirm, 'Mute asks again', { args: [`Cris ${h.tag}`] })
      await h.click('Mute and delete', { within: 'dialog.trust-modal--confirm' })
      await h.expect(cardOffers, 'cris’s card offers Unmute', { args: ['Unmute'] })
      await h.click('Close', { within: 'dialog.trust-modal--person' })
      await h.expect(badgeIs, 'the members list says cris is muted', {
        args: [`Cris ${h.tag}`, 'member__muted']
      })
      await h.expect(goneShows, 'cris’s earlier message says “Message deleted” for ana', {
        args: [early],
        ms: 60000
      })
      h.check(!(await h.js(hasText, EARLY)), 'and its text is gone from her screen')
      h.signal('muted')

      await h.untilFile('c-saw-mute', 180000)
      await openCard(h, `Cris ${h.tag}`)
      const unmuting = h.worker.messages.length
      await h.click('Unmute', { within: `${CARD} .trust-person__row--post` })
      await since(h, unmuting, 'members', 'cris unmuted', (m) =>
        m.members.some((x) => x.name === `Cris ${h.tag}` && !x.muted)
      )
      await h.click('Close', { within: 'dialog.trust-modal--person' })
      h.signal('unmuted')
      await h.expectMessage(BACK, 120000)
      h.check(
        (await h.js(goneShows, early)) && !(await h.js(hasText, EARLY)),
        'the unmute brings back nothing: his earlier message stays deleted'
      )

      // Remove cris, through the confirm
      await openCard(h, `Cris ${h.tag}`)
      await h.click('Remove from room', { within: `${CARD} .trust-person__foot` })
      await h.expect(
        () =>
          /can’t come back, even with the invite/.test(
            document.querySelector('dialog.trust-modal--confirm[open]')?.textContent
          ),
        'the confirm says he can’t come back, even with the invite'
      )
      await h.click('Remove from room', { within: 'dialog.trust-modal--confirm' })
      await h.expect(cardOffers, 'his card offers Let back in', { args: ['Let back in'] })
      await h.click('Close', { within: 'dialog.trust-modal--person' })
      await h.expect(badgeIs, 'the members list says cris was removed', {
        args: [`Cris ${h.tag}`, 'member__blocked']
      })
      h.signal('removed')
      await h.untilFile('c-out-seen', 180000)
      await h.sendMessage(AFTER)
      h.signal('after-sent')

      // Bruno leaves: the history says so, and Members lists him no more
      await h.untilFile('b-left', 240000)
      await h.expect(
        (name) =>
          [...document.querySelectorAll('#pane-chat .left-divider')].some((li) =>
            li.textContent.includes(`${name} left`)
          ),
        'the room says bruno left',
        { args: [`Bruno ${h.tag}`], ms: 120000 }
      )
      await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.some((x) => x.name === `Bruno ${h.tag}` && x.left),
        60000,
        'bruno marked as gone'
      )
      await openMembers(h)
      await h.expect(
        (name) =>
          ![...document.querySelectorAll('.members__list .member__name')].some((el) =>
            el.textContent.includes(name)
          ),
        'Members lists no Bruno',
        { args: [`Bruno ${h.tag}`] }
      )

      // Ana runs the room alone now: leaving warns her, and she stays
      await openRoomMenu(h, ROOM(h))
      await h.click('Leave room', { within: '.menu' })
      await h.expect(
        () => !!document.querySelector('.modal-dialog .modal__note--warning'),
        'the last one running the room is warned'
      )
      await h.click('Cancel', { within: '.modal-dialog' })
      await h.roomOpen(ROOM(h))
      h.signal('a-done')
      await h.untilFile('c-done', 420000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite', 240000), ROOM(h))
      const roomId = await roomIdOf(h)
      const early = await h.untilFile('c-wrote', 240000)
      await h.expectMessage(EARLY, 120000)
      await h.untilFile('muted', 240000)
      await h.expect(goneShows, 'cris’s earlier message says “Message deleted” for bruno', {
        args: [early],
        ms: 60000
      })
      h.check(!(await h.js(hasText, EARLY)), 'and its text is gone from his screen')
      await h.expectMessage(BACK, 240000)
      await h.untilFile('after-sent', 300000)
      await h.expectMessage(AFTER, 120000)

      // Leave from the room's menu, through the confirm
      await openRoomMenu(h, ROOM(h))
      await h.click('Leave room', { within: '.menu' })
      await h.expect(
        () =>
          /The others see that you left/.test(document.querySelector('.modal-dialog')?.textContent),
        'the confirm says what leaving does'
      )
      h.check(
        !(await h.js(() => !!document.querySelector('.modal-dialog .modal__note--warning'))),
        'a member who runs nothing isn’t warned'
      )
      const from = h.worker.messages.length
      await h.click('Leave room', { within: '.modal-dialog' })
      await h.poll(
        () =>
          h.worker.messages.slice(from).find((m) => m.type === 'room-left' && m.roomId === roomId),
        'the worker says the room is gone',
        60000
      )
      await h.expect(
        (name) =>
          ![...document.querySelectorAll('#sidebar .room-row__name')].some(
            (el) => el.textContent.trim() === name
          ),
        'the room is gone from the sidebar',
        { args: [ROOM(h)] }
      )
      await since(h, from, 'rooms', 'the worker’s list without it', (m) =>
        m.rooms.every((room) => room.id !== roomId)
      )
      h.check(true, 'and from the worker’s list')
      h.signal('b-left')
      await h.untilFile('a-done', 420000)
    },

    async c(h) {
      await h.signUp(`Cris ${h.tag}`, { look: 3 })
      const invite = await h.untilFile('invite', 240000)
      await h.joinRoom(invite, ROOM(h))
      const roomId = await roomIdOf(h)

      // He writes before anyone mutes him
      await h.sendMessage(EARLY)
      const early = await h.until(
        (text) =>
          [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
            (el) => el.querySelector('.bubble__text')?.textContent.trim() === text
          )?.dataset.id,
        'the id of his message',
        { args: [EARLY] }
      )
      h.signal('c-wrote', early)

      // Muted: what he wrote is deleted, no composer, a note says why, and the worker refuses a
      // post sent anyway
      await h.untilFile('muted', 240000)
      await h.expect(goneShows, 'his own earlier message says “Message deleted” here too', {
        args: [early],
        ms: 60000
      })
      await h.expect(
        () =>
          !document.querySelector('#pane-chat .muted-note')?.hidden &&
          document.querySelector('#pane-chat form.composer')?.hidden,
        'cris’s composer is gone and the note says he’s muted',
        { ms: 60000 }
      )
      h.check(
        /You’re muted in this room/.test(
          await h.js(() => document.querySelector('#pane-chat .muted-note')?.textContent)
        ),
        'the note says so in words'
      )
      const from = h.worker.messages.length
      await h.js(
        (worker, message) => window.bridge.writeWorkerIPC(worker, JSON.stringify(message)),
        WORKER,
        { type: 'add-message', roomId, text: 'muted anyway' }
      )
      const refused = await h.poll(
        () =>
          h.worker.messages
            .slice(from)
            .find((m) => m.type === 'error' && m.request === 'add-message'),
        'the worker’s answer to a post while muted',
        30000
      )
      h.check(refused.message === MUTED, 'refused: ' + refused.message)
      h.signal('c-saw-mute')

      // Unmuted: he writes again
      await h.untilFile('unmuted', 240000)
      await h.expect(
        () => !document.querySelector('#pane-chat form.composer')?.hidden,
        'the composer is back',
        { ms: 60000 }
      )
      await h.sendMessage(BACK)

      // Removed: the room says so, nobody is online for him, and the invite doesn't let him in
      await h.untilFile('removed', 240000)
      await h.expect(
        () => !document.querySelector('#pane-chat .removed-note')?.hidden,
        'cris’s room says he was removed',
        { ms: 60000 }
      )
      // (the room's newest list: the one that says so may have come before he looked)
      await h.poll(
        () => newest(h, 'members', roomId)?.members.every((x) => x.me || !x.online),
        'nobody online for him',
        120000
      )
      h.signal('c-out-seen')

      // What ana writes after that reaches him sealed, and never opens here
      await h.untilFile('after-sent', 240000)
      await h.expect(
        () => /Waiting for this message/.test(document.querySelector('#pane-chat')?.textContent),
        'ana’s new message reaches him, sealed',
        { ms: 120000 }
      )
      await h.sleep(10000)
      h.check(!(await h.js(hasText, AFTER)), 'he can’t read what was written after')

      // He leaves the room that keeps him out, and the invite doesn't let him in again
      const leaving = h.worker.messages.length
      await openRoomMenu(h, ROOM(h))
      await h.click('Leave room', { within: '.menu' })
      await h.click('Leave room', { within: '.modal-dialog' })
      await h.poll(
        () =>
          h.worker.messages
            .slice(leaving)
            .find((m) => m.type === 'room-left' && m.roomId === roomId),
        'the room he left is gone',
        60000
      )
      const asked = h.worker.messages.length
      await h.js(
        (worker, message) => window.bridge.writeWorkerIPC(worker, JSON.stringify(message)),
        WORKER,
        { type: 'join-room', invite }
      )
      const answer = await h.poll(
        () =>
          h.worker.messages
            .slice(asked)
            .find((m) => m.type === 'error' && m.request === 'join-room'),
        'the answer to joining again with the invite',
        180000
      )
      h.check(
        /refused this invite/.test(answer.message),
        'the invite is refused: ' + answer.message
      )
      h.signal('c-done')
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

// The first worker message of `type` from the `from`th on that passes `pred`
function since(h, from, type, what, pred, ms = 60000) {
  return h.poll(
    () => h.worker.messages.slice(from).find((m) => m.type === type && pred(m)),
    what,
    ms
  )
}

// The newest worker message of `type` for a room
function newest(h, type, roomId) {
  return [...h.worker.messages].reverse().find((m) => m.type === type && m.roomId === roomId)
}

// In the page: what the open card shows (only what takes room on the screen): its rows and its
// footer's buttons, and whether it built any of what it leaves to Settings → Privacy
function cardShows() {
  const card = document.querySelector('dialog.trust-modal--person[open]')
  const shown = (selector) =>
    [...(card?.querySelectorAll(selector) || [])].filter((el) => el.getClientRects().length > 0)
  return {
    rows: shown('.trust-person__row').map((row) => row.dataset.row),
    foot: shown('.trust-person__foot button').map((button) => button.textContent.trim()),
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

// In the page: the mute's confirm, once open: its title, lines, buttons in order, the focused one,
// and whether the act is the danger button
function muteConfirm(name) {
  const dialog = document.querySelector('dialog.trust-modal--confirm[open]')
  if (!dialog || !dialog.querySelector('.set-modal__title')?.textContent.includes(name)) return null
  const buttons = [...dialog.querySelectorAll('.trust-modal__actions button')]
  return {
    title: dialog.querySelector('.set-modal__title').textContent.trim(),
    lines: [...dialog.querySelectorAll('.set-modal__sub')].map((p) => p.textContent.trim()),
    buttons: buttons.map((button) => button.textContent.trim()),
    focused: document.activeElement?.textContent.trim(),
    danger: !!buttons.at(-1)?.classList.contains('btn--danger')
  }
}

// In the page: a deleted message's bubble
function goneShows(id) {
  const bubble = document.querySelector(`#pane-chat .bubble[data-id="${id}"]`)
  return !!bubble && /Message deleted/.test(bubble.querySelector('.bubble__gone')?.textContent)
}

// In the page: the open card's room actions include this one
function cardOffers(label) {
  return [...document.querySelectorAll('dialog.trust-modal--person .trust-person__actions button')]
    .map((button) => button.textContent)
    .includes(label)
}

async function openMembers(h) {
  await h.js(() => {
    const panel = document.querySelector('.members__list')
    if (panel && panel.getClientRects().length > 0) return
    document.querySelector('#pane-chat button[aria-label="Members"]')?.click()
  })
}

// Opens the members panel and someone's card (once the card before it is gone: a <dialog>
// closes a moment after Close, and a click meanwhile would land in it)
async function openCard(h, name) {
  await h.until(() => !document.querySelector('dialog.trust-modal'), 'no card open')
  await openMembers(h)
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
  await h.until(() => {
    const section = document.querySelector(
      'dialog.trust-modal--person[open] .trust-person__row--post'
    )
    return !!section && !section.hidden && section.getClientRects().length > 0
  }, `${name}’s card, with what ana may do in the room`)
}

// The room's right-click menu in the sidebar
async function openRoomMenu(h, name) {
  await h.until(
    (want) => {
      const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
        (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
      )
      if (!row) return false
      const box = row.getBoundingClientRect()
      row.dispatchEvent(
        new window.MouseEvent('contextmenu', {
          bubbles: true,
          clientX: box.left + 20,
          clientY: box.top + 10
        })
      )
      return !!document.querySelector('.menu')
    },
    `the menu of ${name}`,
    { args: [name] }
  )
}

// In the page: this member's row in the list has a badge with this class
function badgeIs(name, kind) {
  const row = [...document.querySelectorAll('.members__list li.member')].find((li) =>
    li.querySelector('.member__name')?.textContent.includes(name)
  )
  const badge = row?.querySelector('.' + kind)
  return !!badge && badge.getClientRects().length > 0
}

// In the page: a bubble with exactly this text in the open room
function hasText(text) {
  return [...document.querySelectorAll('#pane-chat .bubble__text')].some(
    (el) => el.textContent.trim() === text
  )
}
