// Capy's own flows, built on the page helpers: signing up, rooms, invites and messages
const PRIMARY = '#view-onboarding .actions--wizard .btn--primary'

function createCapy(h) {
  const { js, until, expect, click, clickSelector, type, check } = h

  // Waits for the boot overlay to go and says which view the app opened on: 'onboarding' or
  // 'main'
  function booted(ms = 60000) {
    return until(
      () => {
        const view = document.getElementById('app')?.dataset.view
        const splash = document.getElementById('splash')
        const gone = !splash || splash.classList.contains('splash--hidden')
        return gone && (view === 'onboarding' || view === 'main') ? view : null
      },
      'the app to boot',
      ms
    )
  }

  // The onboarding's step, by its stepper ("Step 2 of 2 · Your name")
  async function step(text, ms = 30000) {
    await until(
      (want) =>
        document.querySelector('#view-onboarding .ob-stepper__count')?.textContent.includes(want),
      `the onboarding step "${text}"`,
      { ms, args: [text] }
    )
  }

  async function primary(ms = 30000) {
    await clickSelector(PRIMARY, { timeout: ms })
  }

  // The whole first run: the first screen (its language select), Get started, a name and a look,
  // Enter Capy, then the guided tour clicked through to its end. On the way it checks the first
  // screen says nothing of the words and nothing shows them. `onName()` runs on the name step,
  // before Enter Capy. Resolves with the 24 words, read from the worker as Settings → Recovery
  // words asks for them (the window shows them only there), for the scenarios that type them on
  // another device
  async function signUp(name, { look = 0, onName = null } = {}) {
    const view = await booted()
    if (view !== 'onboarding') throw new Error('signUp: the app opened signed in')
    await until(
      () =>
        JSON.stringify(
          document
            .querySelector('#view-onboarding .ob-lang [role="combobox"]')
            ?.options?.map((option) => option.value)
        ) === JSON.stringify(['en', 'pt-BR', 'es', 'ar']),
      'the language select on the first screen'
    )
    await click('Get started', { within: '#view-onboarding' })
    await step('Step 2 of 2')
    check(
      await js(
        () =>
          !document.querySelector('#view-onboarding .ob-words, #view-onboarding .ob-reveal') &&
          ![...document.querySelectorAll('#view-onboarding .ob-card button')].some((el) =>
            ['Copy words', 'Save as a text file', 'Hold to reveal'].includes(el.textContent.trim())
          )
      ),
      'the first run shows no words and offers nothing to copy or save'
    )
    await type('#ob-nick', name)
    await js((i) => document.querySelectorAll('.ob-looks button.ob-look')[i]?.click(), look)
    if (onName) await onName()
    await primary()
    await tour()
    await until(() => document.getElementById('app').dataset.view === 'main', 'the rooms screen')
    check(true, `signed up as ${name}`)
    return wordsOf()
  }

  // The 24 words of whoever is signed in, as the worker gives them to Settings → Recovery words:
  // asked in the window, on its own pipe (the harness's copy of the worker's messages hides them),
  // without showing them, so the reminders' path stays as it is
  async function wordsOf() {
    const words = await js(async () => {
      const bus = await import('./js/bus.js')
      const reply = bus.once('words')
      bus.send('get-words')
      const message = await reply
      return Array.isArray(message.words) ? message.words : null
    })
    if (!Array.isArray(words) || words.length !== 24) {
      throw new Error('signUp: the worker gave no words')
    }
    return words
  }

  // The first screen's language, as a person picks it: its select opens and `code`'s option is
  // clicked, again until the box says it (a box still switching, or drawn again, waits). Another
  // language applies in place: the page stays, and a caller waits for <html lang> to say the new
  // one
  async function pickLanguage(code, ms = 30000) {
    await until(
      (want) => {
        const box = document.querySelector('#view-onboarding .ob-lang [role="combobox"]')
        if (!box || box.disabled) return false
        if (box.getAttribute('aria-expanded') !== 'true') box.click()
        const list = document.getElementById(box.getAttribute('aria-controls') || '')
        const row = [...(list?.querySelectorAll('[role="option"]') || [])].find(
          (option) => option.dataset.value === want
        )
        if (!row) return false
        row.click()
        return box.value === want
      },
      `the first screen's select to take ${code}`,
      { ms, every: 150, args: [code] }
    )
  }

  // The guided tour after the first run, clicked through step by step to "Finish tour"
  async function tour() {
    // Quietly: a device that already took the tour (a restore, words typed again) has none
    let shown = false
    for (let waited = 0; !shown && waited < 5000; waited += 250) {
      shown = await js(() => !!document.querySelector('.tour'))
      if (!shown) await new Promise((resolve) => setTimeout(resolve, 250))
    }
    if (!shown) return false
    for (let i = 0; i < 12; i++) {
      const left = await js(() => {
        const tour = document.querySelector('.tour:not(.is-leaving)')
        if (!tour) return false
        tour.querySelector('.tour__card .btn--primary')?.click()
        return true
      })
      if (!left) break
      await h.sleep(400)
    }
    await until(() => !document.querySelector('.tour'), 'the tour to end', 5000)
    return true
  }

  // Opens the + menu's item: 'Create a room', 'Create a secure room' or 'Join a room'
  async function newRoomMenu(item) {
    await js(() =>
      (
        document.querySelector('#sidebar .side__new') || document.querySelector('.rail__new')
      ).click()
    )
    await click(item, { within: '.menu' })
  }

  // Creates a room (not a secure one) and waits for it to open
  async function createRoom(name) {
    await newRoomMenu('Create a room')
    await type('#create-name', name)
    await clickSelector('.modal-dialog button[type=submit].btn--primary')
    await roomOpen(name)
    check(true, `created the room ${name}`)
  }

  async function roomOpen(name, ms = 30000) {
    await until(
      (want) =>
        document.getElementById('pane-chat')?.dataset.state === 'room' &&
        document.querySelector('#pane-chat .chat-header__name')?.textContent.trim() === want,
      `the room ${name} to open`,
      { ms, args: [name] }
    )
  }

  // The room's invite, from the worker's `rooms` list
  async function inviteOf(name) {
    const message = await h.waitMessage(
      'rooms',
      (m) => m.rooms.some((room) => room.name === name && room.invite),
      30000,
      `the invite of ${name}`
    )
    return message.rooms.find((room) => room.name === name && room.invite).invite
  }

  // Writes the room's invite to <shared>/<file> for another role
  async function shareInvite(name, file = 'invite') {
    h.signal(file, await inviteOf(name))
  }

  // Pastes an invite into "Join a room" and waits until a member let this device in and the
  // room opened
  async function joinRoom(invite, name, ms = 180000) {
    await newRoomMenu('Join a room')
    await type('#join-invite', invite.trim())
    await clickSelector('.modal-dialog button[type=submit]')
    await roomOpen(name, ms)
    check(true, `joined the room ${name}`)
  }

  // Opens a room from the sidebar (the full list, even while the rail shows)
  async function openRoom(name) {
    await until(
      (want) => {
        const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
          (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
        )
        row?.click()
        return !!row
      },
      `the room ${name} in the sidebar`,
      { args: [name] }
    )
    await roomOpen(name)
  }

  // Sends a text message from the room's composer
  async function sendMessage(text) {
    await type('#pane-chat form.composer textarea.composer__input', text)
    await js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
    await untilMessage(text, `my message "${text}" in the room`)
  }

  // Waits for a message with exactly this text in the open room
  function untilMessage(text, what = `the message "${text}"`, ms = 60000) {
    return until(hasMessage, what, { ms, args: [text] })
  }

  // untilMessage() that prints `PASS the message "…" shows`
  function expectMessage(text, ms = 60000) {
    return expect(hasMessage, `the message "${text}" shows`, { ms, args: [text] })
  }

  // Bubble texts in the open room, oldest first
  function messageTexts() {
    return js(() =>
      [...document.querySelectorAll('#pane-chat ol.messages .bubble__text')].map((el) =>
        el.textContent.trim()
      )
    )
  }

  // Calls. In the call: the call's pane is up, past the lobby, with this person's tile
  function inCall(ms = 30000) {
    return until(
      () =>
        document.getElementById('pane')?.dataset.pane === 'call' &&
        !document.querySelector('.lobby__join') &&
        !!document.querySelector('#pane-call .call__tile.is-me'),
      'to be in the call',
      ms
    )
  }

  // The lobby's Start call / Join call, with the camera on or off when `camera` says so
  async function lobbyJoin({ camera = null } = {}) {
    await until(() => !!document.querySelector('.lobby__join'), 'the lobby')
    if (camera !== null) {
      await js((on) => {
        const toggle = document.querySelectorAll('.lobby__bar .lobby__toggle')[1]
        if (toggle && toggle.classList.contains('is-muted') === on) toggle.click()
      }, camera)
    }
    await clickSelector('.lobby__join')
    await inCall()
  }

  // The open room's header action whose label (or aria-label) starts with `label`, in any
  // language: a button of its own, else a row of the Room menu (Tasks, Decisions, Meetings,
  // and Search or Members once the header put them there), else a row of the Call pill's caret
  // (Start video call, Schedule a meeting).
  async function header(label, ms = 15000) {
    await until(
      (want) => {
        const norm = (s) => (s || '').replace(/\s+/g, ' ').trim()
        const visible = (el) => !!el && !el.hidden && el.getClientRects().length > 0
        const actions = document.querySelector('#pane-chat .chat-header__actions')
        if (!actions) return false
        const direct = [
          ...actions.querySelectorAll('button:not(.chat-header__room):not(.call-pill__more)')
        ].find((el) => visible(el) && norm(el.getAttribute('aria-label')).startsWith(want))
        if (direct) {
          direct.click()
          return true
        }
        for (const opener of ['.chat-header__room', '.call-pill__more']) {
          const button = actions.querySelector(opener)
          if (!visible(button)) continue
          button.click()
          const menu = document.querySelector('.menu')
          const row =
            menu &&
            [...menu.querySelectorAll('.menu__item')].find(
              (el) =>
                norm(el.querySelector('.menu__label')?.textContent) === want ||
                norm(el.getAttribute('aria-label')).startsWith(want)
            )
          if (row) {
            row.click()
            return true
          }
          window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
        }
        return false
      },
      `the header's ${label}`,
      { ms, args: [label] }
    )
  }

  // A side panel of the room (Tasks, Decisions, Meetings, Search and ask, Members) open: opened
  // from the header when it isn't already. `aside` is the panel's selector
  async function openPanel(label, aside) {
    const open = () =>
      js((sel) => {
        const el = document.querySelector(`#pane-chat ${sel}`)
        return !!el && !el.hidden
      }, aside)
    if (!(await open())) await header(label)
    await until(
      (sel) => {
        const el = document.querySelector(`#pane-chat ${sel}`)
        return !!el && !el.hidden
      },
      `the ${label} panel`,
      { args: [aside] }
    )
  }

  // The open room's call (voice, or video with the camera on: the Call pill's caret), through
  // the lobby
  async function startCall({ video = false } = {}) {
    if (video) await header('Start video call')
    else await clickSelector('#pane-chat .chat-header [aria-label="Start voice call"]')
    await lobbyJoin()
  }

  // The open room's "Join call" in its header, through the lobby
  async function joinCall(opts) {
    await clickSelector('#pane-chat .chat-header button.join-call')
    await lobbyJoin(opts)
  }

  // Waits for an incoming call to ring and answers it with Join, through the lobby
  async function answerRing(opts, ms = 60000) {
    await until(() => document.querySelector('.ring')?.hidden === false, 'the ring', ms)
    await clickSelector('.ring .ring__btn--join')
    await lobbyJoin(opts)
  }

  // Hangs up. The room's owner gets a menu while others are in the call: `choice` is its
  // 'Leave call' or 'End call for everyone'
  async function leaveCall(choice = 'Leave call') {
    await clickSelector('#pane-call .call__leave')
    const menu = await until(
      () =>
        document.querySelector('.menu [role=menuitem]')
          ? 'menu'
          : document.getElementById('pane')?.dataset.pane !== 'call' && 'left',
      'the call to end or its menu',
      10000
    )
    if (menu === 'menu') await click(choice, { within: '.menu' })
    await until(
      () => document.getElementById('pane')?.dataset.pane !== 'call',
      'to be out of the call'
    )
  }

  // The call bar's menus: Share holds the screen, the PDF and the canvas; More holds
  // captions, the devices and the owner's end for everyone. `item` is the row's class
  // ('screen', 'pdf', 'canvas' / 'captions', 'devices'); the menu opens over the bar
  async function openShare(item) {
    await clickSelector('#pane-call .call__share')
    await clickSelector(`.menu .call-share__${item}`)
  }

  async function openMore(item) {
    await clickSelector('#pane-call .call__overflow')
    await clickSelector(`.menu .call-more__${item}`)
  }

  // Whether a row of the Share or More menu is on (its state, read from a menu opened and closed)
  async function menuState(which, item) {
    await clickSelector(`#pane-call .call__${which === 'more' ? 'overflow' : which}`)
    await until((sel) => !!document.querySelector(sel), `the ${which} menu`, {
      args: [`.menu .call-${which}__${item}`]
    })
    const state = await js((sel) => {
      const row = document.querySelector(sel)
      const on =
        row.getAttribute('aria-checked') === 'true' || row.getAttribute('aria-current') === 'true'
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      return { on, label: row.getAttribute('aria-label') || row.textContent.trim() }
    }, `.menu .call-${which}__${item}`)
    return state
  }

  // The call's side panel on a tab: the header's panel button opens the panel when it is
  // shut, a tab of the row is clicked, and one of More's (Polls, Insights, Ask) is picked from
  // More's menu
  async function panelTab(id) {
    if (!(await js(() => !!document.querySelector('#pane-call .call-ins__tabs')))) {
      await clickSelector('#pane-call .call__panel-btn')
      await until(() => !!document.querySelector('#pane-call .call-ins__tabs'), "the call's panel")
    }
    const where = await js((want) => {
      const el = document.querySelector(`#pane-call .call-ins__tabs [data-panel-tab="${want}"]`)
      if (!el) return 'more'
      if (el.classList.contains('call-ins__more')) return 'on'
      el.click()
      return 'row'
    }, id)
    if (where === 'more') {
      await clickSelector('#pane-call .call-ins__more')
      await clickSelector(`.menu .call-tab__${id}`)
    }
    await until(
      (want) =>
        document
          .querySelector(`#pane-call .call-ins__tabs [data-panel-tab="${want}"]`)
          ?.getAttribute('aria-selected') === 'true',
      `the ${id} tab`,
      { args: [id] }
    )
  }

  // One of the Agenda tab's folded cards open: 'round' or 'breakout'
  async function openFold(kind) {
    await until(
      (sel) => {
        const fold = document.querySelector(sel)
        if (!fold) return false
        if (!fold.classList.contains('is-open')) fold.querySelector('.disclosure__summary').click()
        return fold.classList.contains('is-open')
      },
      `the ${kind} card open`,
      { args: [`#pane-call .agenda-fold--${kind}`] }
    )
  }

  // The call tile of the person whose name starts with `name` (yours ends "(you)"): what it
  // shows, or null
  function tile(name) {
    return js((want) => {
      const el = [
        ...document.querySelectorAll('#pane-call .call__tile[data-tile^="person:"]')
      ].find((t) => t.querySelector('.call__name')?.textContent.trim().startsWith(want))
      if (!el) return null
      return {
        me: el.classList.contains('is-me'),
        speaking: el.classList.contains('is-speaking'),
        calling: el.classList.contains('is-calling'),
        video: el.classList.contains('has-video'),
        quality: el.querySelector('.call__signal')?.dataset.level || null,
        level: Number(el.style.getPropertyValue('--level') || 0)
      }
    }, name)
  }

  // Records each tone the page starts (an oscillator's frequency and when): the ring, the
  // ringback, the chimes. tones(since) reads them back
  function listenTones() {
    return js(() => {
      if (window.__tones) return true
      window.__tones = []
      const start = window.AudioScheduledSourceNode.prototype.start
      window.AudioScheduledSourceNode.prototype.start = function (...args) {
        window.__tones.push({ hz: Math.round(this.frequency?.value || 0), at: Date.now() })
        return start.apply(this, args)
      }
      return true
    })
  }

  function tones(since = 0) {
    return js((t) => (window.__tones || []).filter((tone) => tone.at >= t), since)
  }

  return {
    booted,
    signUp,
    pickLanguage,
    tour,
    newRoomMenu,
    createRoom,
    roomOpen,
    inviteOf,
    shareInvite,
    joinRoom,
    openRoom,
    sendMessage,
    untilMessage,
    messageTexts,
    expectMessage,
    inCall,
    lobbyJoin,
    header,
    openPanel,
    startCall,
    joinCall,
    answerRing,
    leaveCall,
    openShare,
    openMore,
    panelTab,
    openFold,
    menuState,
    tile,
    listenTones,
    tones
  }
}

// In the page: the open room shows a message with exactly this text
function hasMessage(want) {
  return [...document.querySelectorAll('#pane-chat ol.messages .bubble__text')].some(
    (el) => el.textContent.trim() === want
  )
}

module.exports = { createCapy }
