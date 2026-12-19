// GIFs: ana sends three GIFs, one chosen in the composer's GIF tab, one dropped on the room and one
// sent again from Recent. Bruno gets each byte for byte, animated (WebCodecs' ImageDecoder counts
// its frames, and two captures 300 ms apart differ), with a GIF badge, and the room list says "🎞️
// GIF". With Settings → Privacy → Link previews off, a link in a message gets no preview and no <a>
// (its http(s) address is a link the browser opens, and "www.example.org" with no scheme stays
// text). Neither app makes a web request: every request a window makes is logged from the main
// process (session.webRequest), and the app's processes are sampled with lsof, where the only TCP
// is to 127.0.0.1 (the blob server).
const fs = require('fs')
const crypto = require('crypto')
const { execFile } = require('child_process')
const pair = require('../lib/pair')

const ROOM = (h) => `GIFs ${h.tag}`
const LINK = 'The notes are at https://example.com/capy/notes?id=42 and www.example.org'
const GIF_INPUT = '#pane-chat .picker input[type=file][accept]'
const CELLS = '#pane-chat .bubble--files[data-id] .files-cell--gif'

module.exports = {
  order: 35,
  plan: [['a', 'b']],
  timeout: 360000,
  speech: false,
  roles: {
    async a(h) {
      const net = watchNetwork(h)
      await pair.host(h, ROOM(h))
      await h.focus()

      // 1: chosen in the GIF tab
      await openGifTab(h)
      await h.expect(
        () =>
          /GIFs from your computer/.test(document.querySelector('#pane-chat .picker').textContent),
        'the GIF tab offers GIFs from this computer (no search on the web)'
      )
      await h.pick(h.fixtures.file('gif'), GIF_INPUT)
      await gifsHere(h, 1, 'the GIF chosen in the tab is in the room')
      h.check(
        await h.js(() => document.querySelector('#pane-chat .picker').hidden),
        'the tab closes once it goes'
      )

      // 2: dropped on the room
      await pair.drop(h, '#pane-chat .chat-main', [h.fixtures.file('gif2')])
      await h.until(
        () => document.querySelectorAll('.attach-tray__item').length === 1,
        'the dropped GIF in the tray'
      )
      await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
      await gifsHere(h, 2, 'the dropped GIF is in the room')

      // 3: again, from Recent (both are there, the newest first)
      await openGifTab(h)
      const recent = await h.expect(() => {
        const tiles = [...document.querySelectorAll('#pane-chat .picker .gif-tile')]
        return tiles.length === 2 ? tiles.map((tile) => tile.title) : null
      }, 'Recent offers the two GIFs sent from here')
      h.check(recent.join() === 'dots.gif,capy.gif', `newest first (${recent.join(', ')})`)
      await h.expect(
        () =>
          [...document.querySelectorAll('#pane-chat .picker .gif-tile img')].every(
            (img) => img.src.startsWith('http://127.0.0.1:') && img.naturalWidth > 0
          ),
        'Recent shows them from the room, moving'
      )
      await h.click('Send capy.gif', { within: '#pane-chat .picker' })
      await gifsHere(h, 3, 'the GIF sent again from Recent is in the room')
      h.signal('gifs')

      await h.untilFile('gifs-ok', 180000)
      // with the switch off, nothing is fetched for the link (the lsof check below)
      const settings = require('../lib/settings')(h)
      await settings.open('Privacy & security')
      await h.until(() => {
        const toggle = document.querySelector(
          '.set-main button[role="switch"][aria-label="Link previews"]'
        )
        if (toggle?.getAttribute('aria-checked') === 'true') toggle.click()
        return toggle?.getAttribute('aria-checked') === 'false'
      }, 'Link previews turned off')
      await settings.close()
      await h.sendMessage(LINK)
      h.signal('link')
      await h.untilFile('b-done', 120000)
      await net.check()
    },

    async b(h) {
      const net = watchNetwork(h)
      await pair.guest(h, ROOM(h))
      await h.untilFile('gifs', 240000)
      await h.focus()
      await h.expect(
        (sel) => {
          const cells = [...document.querySelectorAll(sel)]
          return (
            cells.length === 3 &&
            cells.every((cell) => {
              const img = cell.querySelector('img')
              return img.src.startsWith('http://127.0.0.1:') && img.naturalWidth > 0
            })
          )
        },
        "ana's three GIFs show, loaded from the room",
        { ms: 120000, args: [CELLS] }
      )
      const names = await h.js(
        (sel) => [...document.querySelectorAll(sel)].map((cell) => cell.title),
        CELLS
      )
      const want = ['gif', 'gif2', 'gif'].map((name) =>
        sha256(fs.readFileSync(h.fixtures.file(name)))
      )
      for (let i = 0; i < 3; i++) {
        const got = await h.js(
          async (sel, n) => {
            const img = document.querySelectorAll(sel)[n].querySelector('img')
            const data = await (await fetch(img.src)).arrayBuffer()
            const digest = await window.crypto.subtle.digest('SHA-256', data)
            const decoder = new window.ImageDecoder({ data, type: 'image/gif' })
            await decoder.tracks.ready
            await decoder.completed
            return {
              sha: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''),
              frames: decoder.tracks.selectedTrack.frameCount,
              badge: document.querySelectorAll(sel)[n].querySelector('.files-cell__gif')
                ?.textContent
            }
          },
          CELLS,
          i
        )
        h.check(got.sha === want[i], `${names[i]} (#${i + 1}) arrived byte for byte (sha256)`)
        h.check(got.frames > 1, `#${i + 1} is animated (${got.frames} frames)`)
        h.check(got.badge === 'GIF', `#${i + 1} has the GIF badge`)
        const moving = await moves(h, i)
        h.check(moving, `#${i + 1} moves on screen (two captures 300 ms apart differ)`)
      }
      await h.expect(
        (name, who) => {
          const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
            (el) => el.querySelector('.room-row__name')?.textContent.trim() === name
          )
          return row?.querySelector('.room-row__preview')?.textContent.trim() === who + ': 🎞️ GIF'
        },
        'the room list says "Ana: 🎞️ GIF"',
        { args: [ROOM(h), `Ana ${h.tag}`] }
      )
      h.signal('gifs-ok')

      await h.untilFile('link')
      await h.expectMessage(LINK, 60000)
      const bubble = await h.js((text) => {
        const el = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
          (b) => b.querySelector('.bubble__text')?.textContent.trim() === text
        )
        return {
          anchors: el.querySelectorAll('a').length,
          media: el.querySelectorAll('img, iframe, video, .link-preview, [class*=preview]').length,
          links: [...el.querySelectorAll('[role="link"]')].map((link) => link.dataset.link),
          parts: [...el.children].map((child) => child.className)
        }
      }, LINK)
      h.check(
        bubble.anchors === 0 && bubble.media === 0,
        `the link gets no anchor and no preview (${bubble.parts.join(', ')})`
      )
      h.check(
        bubble.links.length === 1 && bubble.links[0] === 'https://example.com/capy/notes?id=42',
        `only the https address is a link to open in the browser (${bubble.links.join(', ')})`
      )
      h.signal('b-done')
      await net.check()
    }
  }
}

async function openGifTab(h) {
  await h.until(
    () => {
      const picker = document.querySelector('#pane-chat .picker')
      if (!picker.hidden && picker.dataset.tab === 'GIFs') return true
      // the picker's GIFs tab: the emoji button opens the picker, then the tab
      if (picker.hidden) document.querySelector('#pane-chat form.composer .composer__emoji').click()
      else document.querySelector('#pane-chat .picker .picker__tab--gifs')?.click()
      return false
    },
    'the GIF tab',
    { every: 500 }
  )
}

// `count` GIF messages of mine in the room, each with its GIF loaded
async function gifsHere(h, count, what) {
  await h.expect(
    (sel, n) => {
      const cells = [...document.querySelectorAll(sel)]
      return cells.length === n && cells.every((cell) => cell.querySelector('img').naturalWidth > 0)
    },
    what,
    { ms: 60000, args: [CELLS, count] }
  )
}

// Two captures of the GIF's cell, 300 ms apart, differ
async function moves(h, index) {
  const rect = await h.js(
    (sel, n) => {
      const cell = document.querySelectorAll(sel)[n]
      cell.scrollIntoView({ block: 'center' })
      const r = cell.querySelector('img').getBoundingClientRect()
      return {
        x: Math.ceil(r.left),
        y: Math.ceil(r.top),
        width: Math.floor(r.width),
        height: Math.floor(r.height)
      }
    },
    CELLS,
    index
  )
  for (let attempt = 0; attempt < 5; attempt++) {
    const one = (await h.win.webContents.capturePage(rect)).toBitmap()
    await h.sleep(300)
    const two = (await h.win.webContents.capturePage(rect)).toBitmap()
    if (one.length > 0 && !one.equals(two)) return true
  }
  return false
}

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex')
}

// Every request this app's windows make (session.webRequest, from the main process), and the
// TCP sockets of its processes (lsof, every 1.5 s): check() passes when the only requests are
// the app's own files, what it makes in memory and the blob server, and the only TCP is to
// 127.0.0.1
function watchNetwork(h) {
  const requests = []
  const sockets = new Set()
  const ses = h.win.webContents.session
  const note = (details) => requests.push(details.url)
  ses.webRequest.onCompleted(note)
  ses.webRequest.onErrorOccurred(note)
  ses.webRequest.onBeforeRedirect(note)
  let samples = 0
  const timer = setInterval(() => {
    sample((lines) => {
      samples++
      for (const line of lines) sockets.add(line)
    })
  }, 1500)
  return {
    async check() {
      clearInterval(timer)
      await h.poll(() => samples >= 3, 'three lsof samples', 15000)
      const local = /^(file|data|blob|devtools|chrome-extension):|^http:\/\/127\.0\.0\.1:\d+\//
      const web = requests.filter((url) => !local.test(url))
      h.check(
        requests.length > 0 && web.length === 0,
        `no web requests: ${requests.length} requests, all local` +
          (web.length ? ` (but ${web.join(', ')})` : '')
      )
      const tcp = [...sockets]
      const away = tcp.filter((name) => !isLocal(name))
      h.check(
        tcp.length > 0 && away.length === 0,
        `the only TCP is to 127.0.0.1 (${samples} lsof samples, ${tcp.length} sockets)` +
          (away.length ? `: but ${away.join(', ')}` : '')
      )
    }
  }
}

// lsof's TCP names of this process and every process under it ("127.0.0.1:1->127.0.0.1:2")
function sample(done) {
  execFile('ps', ['-A', '-o', 'pid=,ppid='], (err, out) => {
    if (err) return
    const children = new Map()
    for (const line of out.trim().split('\n')) {
      const [pid, ppid] = line.trim().split(/\s+/).map(Number)
      if (!children.has(ppid)) children.set(ppid, [])
      children.get(ppid).push(pid)
    }
    const tree = [process.pid]
    for (let i = 0; i < tree.length; i++) tree.push(...(children.get(tree[i]) || []))
    execFile('lsof', ['-nP', '-a', '-p', tree.join(','), '-iTCP', '-Fn'], (e, text) => {
      // exit 1 when nothing matched: no TCP at that moment
      const names = String(text || '')
        .split('\n')
        .filter((line) => line.startsWith('n'))
        .map((line) => line.slice(1))
      done(names)
    })
  })
}

// Every end of the socket is 127.0.0.1
function isLocal(name) {
  return name.split('->').every((end) => /^127\.0\.0\.1:\d+$/.test(end))
}
