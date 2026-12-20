const ROOM = (h) => `Shares ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const CRIS = (h) => `Cris ${h.tag}`
const MAIN = '#pane-call .call__pinned .call__main'

module.exports = {
  order: 51,
  plan: [['a', 'b', 'c']],
  timeout: 600000,
  speech: false,
  roles: {
    async a(h) {
      h.fakeScreen()
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-joined', 240000)
      await h.untilFile('c-joined', 240000)
      const roomId = await roomIdOf(h)
      await h.waitMessage(
        'members',
        (m) => m.roomId === roomId && m.members.filter((one) => one.online).length === 3,
        240000,
        'bruno and cris online'
      )
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')
      await h.untilFile('c-in-call')

      await share(h)
      h.signal('a-sharing')
      await h.untilFile('b-sharing')
      const seen = await h.expect(sharesOnStage, 'both screens on ana’s stage', { ms: 60000 })
      h.check(seen.mine.stop && !seen.theirs.stop, 'a Stop button on her own share only')
      await h.shot('a-two-shares')
      h.signal('a-saw-two')

      await h.untilFile('b-stopped')
      await h.expect(
        () => document.querySelectorAll('#pane-call .call__tile--screen').length === 1,
        'bruno stopped: only her own share is left',
        60000
      )
      await h.untilFile('c-done', 240000)
      await h.leaveCall('End call for everyone')
    },

    async b(h) {
      h.fakeScreen()
      await h.signUp(BRUNO(h), { look: 4 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('b-joined')
      await h.untilFile('calling', 240000)
      await h.answerRing()
      h.signal('b-in-call')

      await h.untilFile('a-sharing')
      await h.expect(
        (sel) => !!document.querySelector(sel + ' .call__tile--screen'),
        'ana’s screen takes the stage',
        { args: [MAIN], ms: 60000 }
      )
      await share(h)
      await h.expect(sharesOnStage, 'his share joins hers on the stage', { ms: 60000 })
      h.signal('b-sharing')
      await h.untilFile('c-saw-two', 240000)
      await h.untilFile('a-saw-two', 240000)
      await h.clickSelector('#pane-call .call__tile--screen .call__stop-share')
      await h.expect(
        (name) => {
          const tiles = [...document.querySelectorAll('#pane-call .call__tile--screen')]
          return (
            tiles.length === 1 &&
            tiles[0].querySelector('.call__name--screen')?.textContent.includes(name) &&
            !tiles[0].querySelector('.call__stop-share')
          )
        },
        'he stops his own: ana’s goes on, with no Stop for him',
        { args: [ANA(h)] }
      )
      h.signal('b-stopped')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        240000
      )
    },

    async c(h) {
      await h.signUp(CRIS(h), { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('c-joined')
      await h.untilFile('calling', 240000)
      await h.answerRing()
      h.signal('c-in-call')

      await h.untilFile('b-sharing', 240000)
      const seen = await h.expect(sharesOnStage, 'both screens on cris’s stage', { ms: 60000 })
      h.check(!seen.mine.stop && !seen.theirs.stop, 'no Stop on a share that is not his')
      h.check(
        seen.main.includes(BRUNO(h)) && seen.beside.includes(ANA(h)),
        `the newer share is the main one, the other beside it (${seen.main} | ${seen.beside})`
      )
      h.check(seen.strip === 3, `the people stay in the strip (${seen.strip} tiles)`)
      await h.poll(
        () =>
          h.js(() =>
            [...document.querySelectorAll('#pane-call .call__tile--screen canvas')].every(
              (canvas) => canvas.width !== 300
            )
          ),
        'frames from both screens',
        30000
      )
      h.check(true, 'frames come from both screens')
      const chips = await h.js(() =>
        [...document.querySelectorAll('#pane-call .call__header .shelf-share')].map(
          (chip) => chip.getAttribute('aria-pressed') === 'true'
        )
      )
      h.check(chips.length === 2 && chips.every(Boolean), 'a chip for each share, both lit')
      await h.shot('c-two-shares')
      await look(h, { theme: 'light' })
      await h.shot('c-two-shares-light')
      await look(h, { theme: 'dark' })
      await look(h, { language: 'ar' })
      await h.until(() => document.documentElement.dir === 'rtl', 'right to left')
      await h.shot('c-two-shares-ar')
      await look(h, { language: 'en' })
      await h.until(() => document.documentElement.dir === 'ltr', 'left to right')
      const size = h.win.getContentSize()
      h.win.setContentSize(860, 620)
      await h.sleep(800)
      await h.shot('c-two-shares-small')
      h.win.setContentSize(size[0], size[1])
      await h.sleep(800)

      await h.clickSelector(`${MAIN} .call__tile--screen:not(:first-child) .call__beside`)
      await h.expect(
        () =>
          !document.querySelector('#pane-call .call__pinned--beside') &&
          document.querySelectorAll('#pane-call .call__main .call__tile--screen').length === 1,
        'back to the strip: one share on the stage'
      )
      await h.shot('c-back-to-strip')
      h.signal('c-saw-two')

      await h.untilFile('b-stopped', 240000)
      await h.expect(
        (name) => {
          const tiles = [...document.querySelectorAll('#pane-call .call__tile--screen')]
          return (
            tiles.length === 1 &&
            !!tiles[0].closest('.call__main') &&
            tiles[0].querySelector('.call__name--screen')?.textContent.includes(name)
          )
        },
        'bruno stopped: ana’s share alone on the stage',
        { args: [ANA(h)], ms: 60000 }
      )
      await h.shot('c-one-left')
      h.signal('c-done')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        240000
      )
    }
  }
}

async function share(h) {
  await h.openShare('screen')
  await h.expect(
    () => !!document.querySelector('.screen-pick button.screen-pick__item[role=option]'),
    'the picker lists a screen'
  )
  await h.click('Share', { within: '.screen-pick' })
  await h.expect(
    () =>
      [...document.querySelectorAll('#pane-call .call__tile--screen')].some((tile) =>
        tile.querySelector('.call__stop-share')
      ),
    'my share has a tile of its own'
  )
}

function sharesOnStage() {
  const main = document.querySelector('#pane-call .call__pinned--beside .call__main')
  const tiles = main ? [...main.querySelectorAll(':scope > .call__tile--screen')] : []
  if (tiles.length !== 2) return null
  if (tiles.some((tile) => !tile.querySelector('canvas, video'))) return null
  const of = (tile) => ({
    name: tile.querySelector('.call__name--screen')?.textContent || '',
    stop: !!tile.querySelector('.call__stop-share')
  })
  const [first, second] = tiles.map(of)
  const mine = first.stop ? first : second
  return {
    main: first.name,
    beside: second.name,
    mine,
    theirs: mine === first ? second : first,
    strip: document.querySelectorAll('#pane-call .call__strip .call__tile[data-tile^="person:"]')
      .length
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

async function look(h, { language, theme }) {
  await h.js(
    async (code, shade) => {
      const settings = await import('./js/settings.js')
      if (code) settings.set('language', code)
      if (shade) {
        settings.set('theme', shade)
        window.dispatchEvent(new Event('capy:look'))
      }
    },
    language || null,
    theme || null
  )
  await h.sleep(500)
}
