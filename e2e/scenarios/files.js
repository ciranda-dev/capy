// Photos, videos and files: ana picks a PNG, a JPEG and a PDF with a caption; bruno sees the photos
// inline (the preview first, then the full photo), opens the viewer, sees the PDF as a card and
// saves it (the saved file is the original, byte for byte). Ana pastes an image and drops two
// videos (WebM and MP4) on the room, and bruno plays them in place. Both restart and everything is
// still there.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { clipboard, ClipboardItem, nativeImage } = require('electron')
const pair = require('../lib/pair')

const ROOM = (h) => `Files ${h.tag}`
const CAPTION = 'The beach photos and the notes'
const COMPOSER = '#pane-chat form.composer'
const INPUT = COMPOSER + ' textarea.composer__input'

module.exports = {
  order: 30,
  plan: [
    ['a', 'b'],
    ['a-again', 'b-again']
  ],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      await pair.host(h, ROOM(h))
      await h.focus()
      await install(h)
      await h.untilFile('b-watching', 240000) // bruno records each photo's src from the start

      // Attach asks what: photos and videos (a picker for those alone), any file or a poll, then,
      // after a line, Code block (the code-blocks scenario's). Picking opens the system's file
      // dialog, so the files go straight to the any-file input below
      await h.click('Attach', { within: COMPOSER })
      await h.expect(
        (sel) => {
          const rows = [...document.querySelectorAll('.menu .menu__item')].map((el) =>
            el.textContent.trim()
          )
          return (
            rows[0] === 'Photos and videos' &&
            rows[1] === 'File' &&
            rows[2] === 'Poll' &&
            rows.length === 4 &&
            rows[3].startsWith('Code block') &&
            !!document.querySelector('.menu .menu__sep') &&
            !!document.querySelector(sel + ' input[type=file][accept="image/*,video/*"]')
          )
        },
        'Attach offers photos and videos, a file or a poll (then Code block)',
        { args: [COMPOSER] }
      )
      await h.key('.menu', 'Escape')
      await h.until(() => !document.querySelector('.menu'), 'the attach menu to close')

      // Picked: two photos and a PDF, with a caption
      await h.pick([h.fixtures.file('png'), h.fixtures.file('jpeg'), h.fixtures.file('pdf')])
      await h.expect(
        () => document.querySelectorAll('.attach-tray__item').length === 3,
        'the three picked files wait in the tray'
      )
      await h.type(INPUT, CAPTION)
      await h.js((sel) => document.querySelector(sel).requestSubmit(), COMPOSER)
      await h.expect(
        (caption) => !!window.sentBubble(caption, 3),
        'my photos and file are in the room with their caption',
        { ms: 60000, args: [CAPTION] }
      )
      h.signal('picked')

      // Pasted: an image from the clipboard (it has no path, so it goes in pieces)
      const png = nativeImage.createFromPath(h.fixtures.file('png')).toPNG()
      await clipboard.write([
        new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })
      ])
      await h.focus() // a paste goes to the front window
      await h.js((sel) => document.querySelector(sel).focus(), INPUT)
      h.win.webContents.paste()
      await h.expect(
        () =>
          [...document.querySelectorAll('.attach-tray__name')].some((el) =>
            el.textContent.startsWith('Pasted image')
          ),
        'a pasted image goes in the tray'
      )
      await h.js((sel) => document.querySelector(sel).requestSubmit(), COMPOSER)
      await h.expect(
        () =>
          [...document.querySelectorAll('#pane-chat .bubble--files[data-id] .files-cell')].some(
            (el) => el.title.startsWith('Pasted image')
          ),
        'the pasted image is in the room'
      )

      // Dropped on the room: two videos, by their paths
      await pair.drop(h, '#pane-chat .chat-main', [h.fixtures.file('webm'), h.fixtures.file('mp4')])
      await h.expect(
        () => document.querySelectorAll('.attach-tray__item').length === 2,
        'the two dropped videos wait in the tray'
      )
      await h.js((sel) => document.querySelector(sel).requestSubmit(), COMPOSER)
      await h.expect(
        () =>
          document.querySelectorAll('#pane-chat .bubble[data-id] .files-cell--video').length === 2,
        'the dropped videos are in the room',
        60000
      )
      h.signal('all-sent')
      await h.untilFile('b-done', 300000)
    },

    async b(h) {
      await pair.guest(h, ROOM(h))
      await h.focus()
      await install(h)
      // Every photo's src as it changes: the preview has to come before the photo
      await h.js(watchPhotos)
      h.signal('b-watching')
      await h.untilFile('picked', 240000)
      await h.expect(
        (caption) => !!window.bubbleWith(caption),
        "ana's caption shows with her files",
        { ms: 120000, args: [CAPTION] }
      )
      await h.expect(
        (caption) => {
          const cells = [
            ...window
              .bubbleWith(caption)
              .querySelectorAll('.files-cell:not(.files-cell--video) img')
          ]
          return (
            cells.length === 2 &&
            cells.every((img) => !img.classList.contains('is-preview') && img.naturalWidth > 0)
          )
        },
        'both photos show full size',
        { ms: 120000, args: [CAPTION] }
      )
      const order = await h.js(() => window.__photoSrcs)
      for (const name of ['photo.png', 'photo.jpg']) {
        const seen = order[name] || []
        const first = seen[0]
        const last = seen[seen.length - 1]
        h.check(
          first?.startsWith('data:image/') && last?.startsWith('http://127.0.0.1:'),
          `${name}: its preview first, then the photo (${seen.map((s) => s.slice(0, 10)).join(' → ')})`
        )
      }
      const sizes = await h.js(
        (caption) =>
          [...window.bubbleWith(caption).querySelectorAll('.files-cell img')].map((img) => [
            img.naturalWidth,
            img.naturalHeight
          ]),
        CAPTION
      )
      h.check(
        sizes.every(([w, hgt]) => w >= 1000 && hgt >= 600),
        `the photos are full size (${sizes.map((s) => s.join('×')).join(', ')})`
      )
      await h.expect(
        (caption) =>
          window.bubbleWith(caption).querySelector('.file-card .file-card__name')?.textContent ===
          'notes.pdf',
        'the PDF shows as a card',
        { args: [CAPTION] }
      )

      // The viewer: full size, and Esc closes it
      await h.js(
        (caption) => window.bubbleWith(caption).querySelector('.files-cell').click(),
        CAPTION
      )
      await h.expect(
        () => {
          const img = document.querySelector('.viewer .viewer__img')
          return (
            img &&
            img.src.startsWith('http://127.0.0.1:') &&
            img.naturalWidth > 0 &&
            document.querySelector('.viewer__name')?.textContent === 'photo.png'
          )
        },
        'the viewer opens the photo full size',
        30000
      )
      await h.js(() => document.querySelector('.viewer__nav--next').click())
      await h.expect(
        () => document.querySelector('.viewer__name')?.textContent === 'photo.jpg',
        'the viewer goes to the next photo'
      )
      // Zoom: the wheel zooms, and the arrows then pan instead of changing photo; back at fit (0)
      // they go to the other photo again
      h.win.show()
      h.win.focus()
      await h.focus()
      await h.sleep(300)
      const point = await h.js(() => {
        const r = document.querySelector('.viewer__img').getBoundingClientRect()
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
      })
      const wc = h.win.webContents
      wc.sendInputEvent({ type: 'mouseMove', ...point })
      for (let i = 0; i < 3; i++) {
        wc.sendInputEvent({
          type: 'mouseWheel',
          ...point,
          deltaX: 0,
          deltaY: 120, // the page sees it as -120: up, zooming in
          wheelTicksY: 1,
          hasPreciseScrollingDeltas: true
        })
        await h.sleep(120)
      }
      await h.expect(
        () => document.querySelector('.viewer').classList.contains('is-zoomed'),
        'the wheel zooms the chat photo'
      )
      const arrow = async (keyCode) => {
        wc.sendInputEvent({ type: 'keyDown', keyCode })
        wc.sendInputEvent({ type: 'keyUp', keyCode })
        await h.sleep(300)
      }
      await arrow('Left')
      h.check(
        await h.js(() => document.querySelector('.viewer__name')?.textContent === 'photo.jpg'),
        'an arrow while zoomed pans, it does not change the photo'
      )
      await arrow('0')
      await arrow('Left')
      await h.expect(
        () =>
          document.querySelector('.viewer__name')?.textContent === 'photo.png' &&
          !document.querySelector('.viewer').classList.contains('is-zoomed'),
        'at fit again, the arrow goes to the other photo, at fit'
      )
      // The toolbar in the viewer's bar (real clicks): Actual size is the picture's own pixels
      // (100%), + and − are the keys' step, and the level goes back to fit
      const view = () =>
        h.js(() => {
          const img = document.querySelector('.viewer__img')
          const off = (sel) => document.querySelector(sel).disabled
          return {
            zoomed: document.querySelector('.viewer').classList.contains('is-zoomed'),
            level: document.querySelector('.viewer__zoom').textContent,
            drawn: img.getBoundingClientRect().width,
            fit: img.offsetWidth,
            natural: img.naturalWidth,
            actualOff: off('.viewer__tool--actual'),
            outOff: off('.viewer__tool[aria-label="Zoom out"]')
          }
        })
      const tool = async (selector) => {
        await pair.mouse(h, selector)
        await h.sleep(350)
        return view()
      }
      let v = await view()
      // (zoom out goes on under fit, so it is on at fit)
      h.check(!v.zoomed && !v.outOff, `at fit the toolbar shows ${v.level}, zoom out on`)
      await h.shot('viewer-toolbar')
      if (v.natural > v.fit + 1) {
        h.check(!v.actualOff, 'a photo bigger than its fit has an Actual size')
        v = await tool('.viewer__tool--actual')
        h.check(
          v.zoomed && v.level === '100%' && Math.abs(v.drawn - v.natural) < 1.5,
          `Actual size shows the real pixels (${v.level}, ${Math.round(v.drawn)} of ${v.natural} px)`
        )
        h.check(v.actualOff, 'and turns itself off there')
      } else {
        h.check(v.actualOff, 'a photo no bigger than its fit has no Actual size to go to')
      }
      v = await tool('.viewer__tool[aria-label="Zoom in"]')
      h.check(v.zoomed && !v.outOff, `the + button zooms in (${v.level})`)
      const afterIn = v.drawn
      v = await tool('.viewer__tool[aria-label="Zoom out"]')
      h.check(v.drawn < afterIn, `the − button zooms out (${v.level})`)
      v = await tool('.viewer__zoom')
      h.check(
        !v.zoomed && Math.abs(v.drawn - v.fit) < 1,
        `the level button goes back to fit (${v.level})`
      )
      await arrow('1')
      v = await view()
      h.check(
        v.natural > v.fit + 1 ? v.zoomed && v.level === '100%' : !v.zoomed,
        `the 1 key is Actual size (${v.level})`
      )
      await arrow('0')
      await h.js(() => document.querySelector('.viewer__nav--next').click())
      await h.expect(
        () => document.querySelector('.viewer__name')?.textContent === 'photo.jpg',
        'and back to photo.jpg'
      )
      await h.js(() =>
        document.dispatchEvent(
          new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        )
      )
      await h.expect(() => !document.querySelector('.viewer'), 'Esc closes the viewer')

      // Save the PDF: the saved file is ana's, byte for byte
      const saved = await save(h, CAPTION, 'notes.pdf')
      h.check(
        sha256(fs.readFileSync(saved)) === sha256(fs.readFileSync(h.fixtures.file('pdf'))),
        'the saved PDF is the original (sha256)'
      )

      // The pasted image and the dropped videos
      await h.untilFile('all-sent', 240000)
      await h.expect(
        () =>
          [...document.querySelectorAll('#pane-chat .bubble--files .files-cell')].some(
            (cell) =>
              cell.title.startsWith('Pasted image') &&
              cell.querySelector('img')?.naturalWidth > 0 &&
              !cell.querySelector('img').classList.contains('is-preview')
          ),
        "ana's pasted image shows",
        120000
      )
      await h.expect(
        () =>
          document.querySelectorAll('#pane-chat .bubble--files .files-cell--video').length === 2,
        'the two videos show with their posters',
        120000
      )
      for (const name of ['clip.webm', 'clip.mp4']) await playVideo(h, name)
      h.signal('b-done')
    },

    async 'a-again'(h) {
      await stillThere(h)
      h.signal('a-again-done')
      await h.untilFile('b-again-done', 240000)
    },

    async 'b-again'(h) {
      await stillThere(h)
      await playVideo(h, 'clip.webm')
      h.signal('b-again-done')
      await h.untilFile('a-again-done', 240000)
    }
  }
}

async function stillThere(h) {
  h.check((await h.booted()) === 'main', 'opens signed in')
  await h.roomOpen(ROOM(h), 60000)
  await h.focus()
  await install(h)
  await h.expect(
    (caption) => {
      const bubble = [...document.querySelectorAll('#pane-chat .bubble--files')].find(
        (el) => el.querySelector('.bubble__text')?.textContent.trim() === caption
      )
      const imgs = bubble ? [...bubble.querySelectorAll('.files-cell img')] : []
      return (
        imgs.length === 2 &&
        imgs.every((img) => img.naturalWidth > 0 && !img.classList.contains('is-preview')) &&
        bubble.querySelector('.file-card__name')?.textContent === 'notes.pdf'
      )
    },
    'the photos and the PDF are still there after the restart',
    { ms: 120000, args: [CAPTION] }
  )
  await h.expect(
    () =>
      [...document.querySelectorAll('#pane-chat .bubble--files .files-cell')].some(
        (cell) =>
          cell.title.startsWith('Pasted image') && cell.querySelector('img')?.naturalWidth > 0
      ),
    'the pasted image is still there',
    60000
  )
  await h.expect(
    () => document.querySelectorAll('#pane-chat .bubble--files .files-cell--video').length === 2,
    'the videos are still there'
  )
}

// Plays a video of the room in place and waits until it's playing
async function playVideo(h, name) {
  await h.js(
    (file) =>
      [...document.querySelectorAll('#pane-chat .files-cell--video')]
        .find((cell) => cell.title === file)
        ?.click(),
    name
  )
  await h.expect(
    () =>
      [...document.querySelectorAll('#pane-chat .files-cell--playing video')].some(
        (video) => !video.error && video.videoWidth > 0 && video.currentTime > 0.3
      ) && !document.querySelector('#pane-chat .files-cell--video video'),
    `${name} plays in place`,
    60000
  )
  // The one just clicked: every playing video has a picture and no error
  await h.expect(
    () =>
      [...document.querySelectorAll('#pane-chat .files-cell--playing video')].every(
        (video) => !video.error && video.videoWidth > 0 && video.currentTime > 0.3
      ),
    `${name} has a picture and its time goes on`,
    60000
  )
}

// Saves a file of the message with `caption` through its card's Save, as the window's download
// (the system's save dialog, skipped here: the harness gives the path). Resolves with its path
async function save(h, caption, name) {
  const dir = path.join(h.work, 'saved-' + h.role)
  fs.mkdirSync(dir, { recursive: true })
  const ses = h.win.webContents.session
  const done = new Promise((resolve, reject) => {
    ses.once('will-download', (event, item) => {
      const file = path.join(dir, item.getFilename())
      item.setSavePath(file)
      item.once('done', (e, state) =>
        state === 'completed' ? resolve(file) : reject(new Error(state))
      )
    })
  })
  await h.js(
    (text, file) =>
      [...window.bubbleWith(text).querySelectorAll('.file-card')]
        .find((card) => card.querySelector('.file-card__name').textContent === file)
        .querySelector('.file-card__save')
        .click(),
    caption,
    name
  )
  const file = await Promise.race([
    done,
    new Promise((resolve, reject) => setTimeout(() => reject(new Error('no download')), 30000))
  ])
  h.check(file.endsWith(name), `Save downloads ${name}`)
  return file
}

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex')
}

// In the page: records every photo's src as it changes, by file name
function watchPhotos() {
  window.__photoSrcs = {}
  const note = (img) => {
    const name = img.closest('.files-cell')?.title
    if (!name || !img.getAttribute('src')) return
    const list = (window.__photoSrcs[name] ||= [])
    if (list[list.length - 1] !== img.src) list.push(img.src)
  }
  new window.MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes' && record.target.matches('.files-cell__img')) {
        note(record.target)
      }
      for (const node of record.addedNodes || []) {
        if (node.nodeType !== 1) continue
        for (const img of node.querySelectorAll?.('.files-cell__img') || []) note(img)
      }
    }
  }).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['src']
  })
  return true
}

// The page helpers below, as window.bubbleWith and window.sentBubble
function install(h) {
  return h.js(`window.bubbleWith = ${bubbleWithInPage}; window.sentBubble = ${sentBubble}; true`)
}

// In the page: the bubble whose caption is `caption`
function bubbleWithInPage(caption) {
  return [...document.querySelectorAll('#pane-chat .bubble--files[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === caption
  )
}

// In the page: my bubble with `caption`, once it's in the room with `count` files
function sentBubble(caption, count) {
  const bubble = [...document.querySelectorAll('#pane-chat .bubble--files[data-id]')].find(
    (el) => el.querySelector('.bubble__text')?.textContent.trim() === caption
  )
  return bubble && bubble.querySelectorAll('.files-cell, .file-card').length === count
    ? bubble
    : null
}
