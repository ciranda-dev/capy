const fs = require('fs')
const { file } = require('../fixtures/paths')

const ROOM = (h) => `Present ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const PAGES = 8

const colour = (i) =>
  [(i * 37) % 100, (i * 71) % 100, (i * 53) % 100].map((n) => Math.round((0.15 + n / 160) * 255))

function look() {
  const tile = document.querySelector('#pane-call .call__tile--deck')
  const img = tile?.querySelector('.deck__page')
  if (!img || !img.getAttribute('src') || !img.naturalWidth) return null
  const canvas = document.createElement('canvas')
  canvas.width = 16
  canvas.height = 16
  const context = canvas.getContext('2d')
  context.drawImage(img, 8, 8, 40, 40, 0, 0, 16, 16)
  const px = context.getImageData(0, 0, 16, 16).data
  let r = 0
  let g = 0
  let b = 0
  for (let i = 0; i < px.length; i += 4) {
    r += px[i]
    g += px[i + 1]
    b += px[i + 2]
  }
  const n = px.length / 4
  const text = (selector) => tile.querySelector(selector)?.textContent.trim().replace(/\s+/g, ' ')
  return {
    page: Number(img.dataset.page),
    w: img.naturalWidth,
    h: img.naturalHeight,
    rgb: [Math.round(r / n), Math.round(g / n), Math.round(b / n)],
    count: text('.deck__count'),
    follow: tile.querySelector('.deck__follow')?.getAttribute('aria-label'),
    away: tile.querySelector('.deck__follow')?.classList.contains('is-away'),
    title: text('.deck__title-text'),
    loading: tile.querySelector('.deck')?.classList.contains('is-loading')
  }
}

function boxes() {
  const tile = document.querySelector('#pane-call .call__tile--deck')
  if (!tile) return null
  const box = (selector) => {
    const r = tile.querySelector(selector)?.getBoundingClientRect()
    return r ? [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(',') : null
  }
  return [
    '.deck__stage',
    '.deck__bar',
    '.deck__nav[data-act=prev]',
    '.deck__count',
    '.deck__nav[data-act=next]',
    '.deck__follow',
    '.deck__title'
  ].map(box)
}

const near = (rgb, page) => colour(page).every((c, i) => Math.abs(c - rgb[i]) <= 14)

async function onPage(h, page, extra = null, label = '') {
  const seen = await h.poll(
    async () => {
      const now = await h.js(look)
      return now &&
        now.page === page &&
        near(now.rgb, page) &&
        !now.loading &&
        (!extra || extra(now))
        ? now
        : null
    },
    `page ${page} on the stage ${label}`.trim(),
    60000
  )
  return seen
}

module.exports = {
  order: 52,
  plan: [['a', 'b']],
  timeout: 420000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')
      h.fakeOpenDialog(file('deck'))
      h.check(fs.existsSync(file('deck')), 'the deck fixture is there')

      h.win.show()
      await h.openShare('pdf')
      const first = await onPage(h, 1, (now) => /presenting/.test(now.title), 'for ana')
      h.check(first.count === `1 / ${PAGES}`, `my bar says ${first.count}`)
      h.check(
        first.follow === 'Others follow you unless they look away',
        'it says the others follow me'
      )
      h.check(
        first.w <= 1920 && first.h <= 1920 && first.w > 600,
        `a real picture (${first.w}x${first.h})`
      )
      h.check(
        await h.js(
          () =>
            document.querySelector('#pane-call .call__share')?.getAttribute('aria-pressed') ===
            'true'
        ),
        'the Share button is on'
      )
      const rest = await h.js(boxes)
      await h.shot('presenting')
      h.signal('presenting')

      await h.untilFile('b-saw-1')
      await h.clickSelector('#pane-call .deck__nav[data-act=next]')
      await onPage(h, 2, (now) => now.count === `2 / ${PAGES}`, 'after Next')
      h.signal('turned-2')
      await h.untilFile('b-ahead')
      await h.clickSelector('#pane-call .deck__nav[data-act=next]')
      await onPage(h, 3, null, 'after Next again')
      h.signal('turned-3')
      await h.untilFile('b-back')
      await h.js(() => document.querySelector('#pane-call .deck').focus())
      await h.key('#pane-call .deck', 'End')
      const last = await onPage(h, PAGES, (now) => now.count === `${PAGES} / ${PAGES}`, 'after End')
      h.check(
        await h.js(() => document.querySelector('#pane-call .deck__nav[data-act=next]').disabled),
        'Next is off on the last page'
      )
      h.signal('turned-last')
      const after = await h.js(boxes)
      h.check(
        JSON.stringify(after) === JSON.stringify(rest),
        `the tile's boxes did not move: ${last.count}`
      )

      const size = h.win.getSize()
      h.win.setSize(1500, 950)
      await h.sleep(600)
      await h.shot('wide')
      h.win.setSize(size[0], size[1])
      await h.sleep(400)

      await h.untilFile('b-presenting')
      await h.expect(
        (name) =>
          /presenting/.test(document.querySelector('#pane-call .deck__title-text')?.textContent) ===
            false &&
          document.querySelector('#pane-call .deck__title-text')?.textContent.includes(name),
        "bruno's deck took the place of mine",
        { args: [BRUNO(h)], ms: 60000 }
      )
      h.check(
        await h.js(
          () =>
            document.querySelector('#pane-call .call__share')?.getAttribute('aria-pressed') !==
            'true'
        ),
        'my Share button is off again'
      )
      await onPage(h, 1, (now) => /^Following Bruno/.test(now.follow), "on bruno's page 1")
      h.signal('a-saw-takeover')
      await h.untilFile('b-stopped')
      await h.expect(
        () => !document.querySelector('#pane-call .call__tile--deck'),
        'the tile goes when he stops'
      )
      h.signal('a-done')
      await h.leaveCall('End call for everyone')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 4 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      h.signal('b-in-call')
      await h.untilFile('presenting')

      await h.expect(
        () => !!document.querySelector('#pane-call .call__pinned .call__main .call__tile--deck'),
        "ana's presentation takes the stage in a tile of its own",
        { ms: 60000 }
      )
      const first = await onPage(h, 1, (now) => /^Following Ana/.test(now.follow), 'for bruno')
      h.check(first.count === `1 / ${PAGES}`, `I see ${first.count}`)
      h.check(first.title.startsWith(ANA(h)), `named for ana (${first.title})`)
      h.check(first.away === false, 'I am following')
      const rest = await h.js(boxes)
      await h.shot('following')
      h.signal('b-saw-1')

      await h.untilFile('turned-2')
      await onPage(h, 2, (now) => now.follow.startsWith('Following Ana'), 'following her')

      await h.clickSelector('#pane-call .deck__nav[data-act=next]')
      await h.clickSelector('#pane-call .deck__nav[data-act=next]')
      const ahead = await onPage(h, 4, (now) => now.away, 'looking ahead')
      h.check(ahead.follow === `Back to ${ANA(h)}’s page · 2`, `the way back says ${ahead.follow}`)
      await h.shot('looking-ahead')
      h.signal('b-ahead')
      await h.untilFile('turned-3')
      const stays = await h.poll(
        async () => {
          const now = await h.js(look)
          return now && /· 3/.test(now.follow) ? now : null
        },
        'her page 3 on my way back',
        30000
      )
      h.check(stays.page === 4 && stays.away, 'my page stays on 4 while she moves on')
      await h.clickSelector('#pane-call .deck__follow.is-away')
      await onPage(h, 3, (now) => now.follow.startsWith('Following Ana'), 'back with her')
      h.signal('b-back')

      await h.untilFile('turned-last')
      await onPage(h, PAGES, (now) => now.count === `${PAGES} / ${PAGES}`, 'on the last page')
      const after = await h.js(boxes)
      h.check(
        JSON.stringify(after) === JSON.stringify(rest),
        "the tile's boxes did not move between pages"
      )

      h.fakeOpenDialog(file('deck'))
      h.win.show()
      await h.openShare('pdf')
      await onPage(h, 1, (now) => /presenting/.test(now.title), 'for me')
      h.signal('b-presenting')
      await h.untilFile('a-saw-takeover')
      h.check(
        (await h.menuState('share', 'pdf')).label === 'Stop presenting the PDF',
        'the Share menu says Stop presenting the PDF'
      )
      await h.openShare('pdf')
      await h.expect(
        () => !document.querySelector('#pane-call .call__tile--deck'),
        'my tile goes when I stop'
      )
      h.signal('b-stopped')
      await h.untilFile('a-done')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        60000
      )
    }
  }
}
