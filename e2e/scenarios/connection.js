// the call's connection, in the lobby and in the call's Insights tab. Ana opens the lobby alone:
// "Your connection" is there above the devices; with nobody of the room online there is nothing to
// test a call with, so it says Not tested and what the network itself knows, with an empty Details
// line, and Test measures again in place ("Testing…", the button keeps its size). She starts the
// call alone: her card says "You", the dashed slot holds the place of the others and the footer is
// at the bottom. Bruno comes in (his lobby runs the test that looks like a call with Ana, who is
// online: a level, and Details with what it counted): both Insights tabs show two cards, each with
// a signal, a level and one plain line; nothing moves from one reading to the next. Neither card
// shows a number: no Delay, Loss, Route or Video, and no minute of delay. Screenshots of both, to
// be set beside the maintainer's mockups.
const ROOM = (h) => `Link ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`

// What the lobby's card shows now
function lobbyCard() {
  const card = document.querySelector('.lobby__side .conn-lobby')
  if (!card) return null
  const side = document.querySelector('.lobby__side')
  const button = card.querySelector('.conn-lobby__test')
  const rect = (el) => {
    const r = el.getBoundingClientRect()
    return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) }
  }
  const children = [...side.children]
  return {
    level: card.dataset.level,
    source: card.dataset.source,
    word: card.querySelector('.conn-lobby__word').textContent,
    measured: card.querySelector('.conn-lobby__measured').textContent,
    // nothing numeric is on the card: no tiles, no delay
    numbers: card.querySelectorAll('.conn-tile, .conn-spark').length,
    text: card.textContent,
    line: card.querySelector('.conn-lobby__line').textContent,
    details: card.querySelector('.conn-lobby__facts')?.textContent || '',
    detailsShown: !card.querySelector('.conn-lobby__details')?.classList.contains('is-empty'),
    test: button.textContent.replace(/\s+/g, ' ').trim(),
    testing: button.disabled,
    button: rect(button),
    card: rect(card),
    // The card sits right after the join button and before the devices
    order:
      children.indexOf(card) === children.indexOf(side.querySelector('.lobby__join')) + 1 &&
      children.indexOf(side.querySelector('.lobby__devices')) === children.indexOf(card) + 1
  }
}

// The Connection cards of the call's panel
function cards() {
  const section = document.querySelector('.call-ins .conn')
  if (!section) return null
  return {
    label: section.querySelector('.call-ins__label')?.textContent.trim(),
    cards: [...section.querySelectorAll('.conn-card')].map((card) => {
      const r = card.getBoundingClientRect()
      return {
        name: card.querySelector('.conn-card__name').textContent.trim(),
        level: card.dataset.level,
        word: card.querySelector('.conn-pill').textContent.trim(),
        numbers: card.querySelectorAll('.conn-tile, .conn-spark, .conn-card__ms').length,
        text: card.textContent,
        line: card.querySelector('.conn-card__line').textContent,
        lit: card.querySelectorAll('.conn-bars i.is-lit').length,
        top: Math.round(r.top - section.getBoundingClientRect().top),
        h: Math.round(r.height)
      }
    }),
    slot: section.querySelector('.conn-slot')?.textContent.trim() || null,
    slotHeight: Math.round(
      section.querySelector('.conn-slot')?.getBoundingClientRect().height || 0
    ),
    foot: document.querySelector('.call-ins__foot')?.textContent.trim() || null,
    footBottom: Math.round(
      document.querySelector('.call-ins__foot')?.getBoundingClientRect().bottom || 0
    ),
    panelBottom: Math.round(
      document.querySelector('.call-ins')?.getBoundingClientRect().bottom || 0
    )
  }
}

// Page code, as strings the harness runs in the window: a reader, and a reader that waits
const LOBBY = `(${lobbyCard})()`
const CARDS = `(${cards})()`
const lobbyWhen = (test) => `(() => { const c = ${LOBBY}; return c && (${test})(c) ? c : null })()`
const cardsWhen = (test) => `(() => { const c = ${CARDS}; return c && (${test})(c) ? c : null })()`
// a test that measured nothing has no level: it is over once it says where it measured
const measured = (c) => c.source !== '' && !c.testing

module.exports = {
  order: 31,
  plan: [['a', 'b']],
  timeout: 480000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      h.win.setContentSize(1200, 800) // the size of the maintainer's mockups
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))

      // The lobby, alone: no one of the room is online, so it measures the network
      await h.clickSelector('#pane-chat .chat-header [aria-label="Start voice call"]')
      await h.until(() => !!document.querySelector('.lobby__join'), 'the lobby')
      const first = await h.until(
        lobbyWhen(measured),
        "the lobby's connection to be measured",
        60000
      )
      h.check(first.order, 'the connection card sits between Start call and the devices')
      h.check(first.source === 'none', 'alone, nobody to test a call with (16v)')
      h.check(
        first.level === 'none' && first.word === 'Not tested',
        `so no level it didn’t measure (${first.word})`
      )
      h.check(
        first.numbers === 0 && !/Delay|Loss|Route|\d+ ms/.test(first.text),
        'and no Delay, Loss or Route on the lobby card'
      )
      h.check(!first.detailsShown && first.details === '', 'the Details line is empty')
      h.check(first.line.length > 10, `and a line on what it means (${first.line})`)

      // Test measures again in place: "Testing…", the same size
      await h.js(() => document.querySelector('.conn-lobby__test').click())
      const during = await h.js(LOBBY)
      h.check(during.testing && during.test.includes('Testing'), 'Test says Testing… while it runs')
      h.check(
        during.button.w === first.button.w && during.button.h === first.button.h,
        `the button keeps its size (${first.button.w}×${first.button.h} → ${during.button.w}×${during.button.h})`
      )
      h.check(during.card.h === first.card.h, 'and the card keeps its height')
      const again = await h.until(
        lobbyWhen((c) => !c.testing),
        'the test to end',
        60000
      )
      h.check(
        again.card.h === first.card.h && again.button.w === first.button.w,
        'nothing moved after the test'
      )
      await h.sleep(300)
      await h.shot('lobby')

      // The call, alone: your own card, the slot and the footer
      await h.clickSelector('.lobby__join')
      await h.inCall()
      h.signal('go')
      // The first card's place from here on, with how many cards there are and whether the talk
      // share has its bar yet: it must not move when someone starts to talk
      await h.js(() => {
        window.__places = []
        setInterval(() => {
          const ins = document.querySelector('.call-ins')
          const first = document.querySelector('.call-ins .conn-card')
          if (!ins || !first) return
          window.__places.push({
            n: document.querySelectorAll('.call-ins .conn-card').length,
            bar: !!document.querySelector('.call-ins .call-ins__bar'),
            top: Math.round(
              first.getBoundingClientRect().top - ins.getBoundingClientRect().top + ins.scrollTop
            )
          })
        }, 250)
      })
      const alone = await h.until(
        cardsWhen((c) => c.cards.length === 1 && c.cards[0].word !== 'Checking'),
        'your own card, measured',
        90000
      )
      h.check(alone.label === 'Connection', 'the Connection section is in the Insights tab')
      h.check(alone.cards[0].name === 'You', 'your card says You')
      // Bruno isn't in the room yet (he joins on 'go'), so nobody is online to test with; were
      // he quicker, his test would give a level
      h.check(
        ['Not tested', 'Good', 'So-so', 'Poor'].includes(alone.cards[0].word),
        `with the test's word (${alone.cards[0].word})`
      )
      h.check(
        alone.cards[0].numbers === 0 && !/Delay|Loss|Route|Video|\d+ ms/.test(alone.cards[0].text),
        'and no Delay, Loss, Route, Video or minute of delay on it'
      )
      h.check(
        alone.slot === 'Others show up here when they join.',
        'the dashed slot holds the place of the others'
      )
      h.check(
        alone.foot ===
          'Measured on each device and kept in the room: everyone in it can see these numbers.',
        'the footer is there'
      )
      h.check(
        alone.panelBottom - alone.footBottom <= 30,
        `and pinned to the bottom of the panel (${alone.panelBottom - alone.footBottom}px from it)`
      )
      await h.shot('alone')

      // Bruno comes in: the slot goes, his card comes
      await h.untilFile('b-in-call')
      const both = await h.until(
        cardsWhen((c) => c.cards.length === 2 && c.cards.every((card) => card.level !== 'none')),
        'both cards, with a level',
        120000
      )
      h.check(both.slot === null, 'the slot is gone when someone joins')
      h.check(both.cards[0].name === 'You', 'yours is first')
      h.check(both.cards[1].name.startsWith('Bruno'), `then bruno's (${both.cards[1].name})`)
      h.check(
        both.cards.every(
          (card) => card.numbers === 0 && !/Delay|Loss|Route|\d+ ms/.test(card.text)
        ),
        'no card shows a delay, a loss or a route'
      )
      await h.expect(
        () =>
          document.querySelectorAll('.conn-card')[1]?.querySelectorAll('.conn-bars i.is-lit')
            .length > 0,
        'the bars of his card are lit once his frames arrive',
        { ms: 30000 }
      )
      h.check(both.cards[1].line.length > 10, `and a line (${both.cards[1].line})`)
      h.check(both.cards[0].top === alone.cards[0].top, 'your card did not move when he came in')
      h.check(both.cards[0].h === alone.cards[0].h, 'and kept its height')

      // Nothing moves from one reading to the next
      const before = await h.js(CARDS)
      await h.sleep(6000)
      const after = await h.js(CARDS)
      h.check(
        before.cards.every(
          (card, i) => card.top === after.cards[i].top && card.h === after.cards[i].h
        ),
        'the cards keep their place in the section and their height over six seconds'
      )
      h.check(before.slotHeight === after.slotHeight, 'and nothing else of the section changed')

      // His camera on: still no Video on his card
      await h.untilFile('b-camera-on')
      await h.sleep(1500)
      const withVideo = await h.js(CARDS)
      h.check(
        withVideo.cards.every((card) => !/Video|\d+p\b/.test(card.text)),
        "bruno's camera adds no Video number to the cards"
      )

      await h.sleep(500)
      await h.shot('call')
      const places = await h.js(() => window.__places)
      const tops = {}
      for (const place of places) (tops[place.n] ||= new Set()).add(place.top)
      h.check(
        Object.values(tops).every((set) => set.size === 1),
        `the first card never moved with the same people in the call (${JSON.stringify(
          Object.fromEntries(Object.entries(tops).map(([n, set]) => [n, [...set]]))
        )})`
      )
      h.check(
        places.some((place) => place.bar) && places.some((place) => !place.bar),
        'and the samples cover the talk share before and after someone talked'
      )
      h.signal('a-shot')
      await h.untilFile('b-done')
      await h.leaveCall('End call for everyone')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 2 })
      h.win.setContentSize(1200, 800)
      await h.untilFile('go')
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined')
      await h.until(() => document.querySelector('.ring')?.hidden === false, 'the ring', 60000)
      await h.clickSelector('.ring .ring__btn--join')
      await h.until(() => !!document.querySelector('.lobby__join'), 'the lobby')
      // Ana is online in the room: the lobby measures the people of the room
      const lobby = await h.until(
        lobbyWhen(measured),
        "the lobby's connection to be measured",
        60000
      )
      h.check(lobby.source === 'peers', `with ana online, it tested with her (${lobby.source})`)
      h.check(
        ['good', 'fair', 'poor'].includes(lobby.level),
        `and says a level (${lobby.word}: ${lobby.line})`
      )
      h.check(lobby.numbers === 0, 'and no tiles on the card')
      h.check(
        lobby.detailsShown && /^Loss [\d.]+% · /.test(lobby.details),
        `the Details line has what it counted (${lobby.details})`
      )
      await h.sleep(300)
      await h.shot('lobby-room')
      await h.clickSelector('.lobby__join')
      await h.inCall()
      h.signal('b-in-call')

      const both = await h.until(
        cardsWhen((c) => c.cards.length === 2 && c.cards.every((card) => card.level !== 'none')),
        'both cards, with a level',
        120000
      )
      h.check(both.cards[0].name === 'You' && both.cards[1].name.startsWith('Ana'), 'two cards')
      h.check(both.slot === null, 'no slot with someone else in')

      await h.clickSelector('#pane-call .call__camera[aria-label="Turn on camera"]')
      await h.poll(async () => (await h.tile(BRUNO(h)))?.video, 'my own video tile', 30000)
      await h.sleep(1500)
      h.check(
        await h.js(() =>
          [...document.querySelectorAll('.conn-card')].every(
            (card) => !/Video|\d+p\b/.test(card.textContent)
          )
        ),
        'my camera adds no Video number to my card'
      )
      h.signal('b-camera-on')
      await h.untilFile('a-shot')
      await h.sleep(500)
      await h.shot('call')
      h.signal('b-done')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        60000
      )
    }
  }
}
