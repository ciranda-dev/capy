const fs = require('fs')
const path = require('path')
const { dialog } = require('electron')
const pair = require('../lib/pair')

const ROOM = (h) => `Studio ${h.tag}`
const BANNER = '#pane .call__recording'
const studioMessages = (h) => {
  const byId = new Map()
  for (const m of h.worker.messages) {
    if (m.type !== 'messages') continue
    for (const message of m.messages) {
      if (message.studio && !message.mine) byId.set(message.id, message)
    }
  }
  return [...byId.values()]
}

module.exports = {
  order: 100,
  plan: [['a', 'b']],
  timeout: 900000,
  roles: {
    async a(h) {
      const call = require('../lib/calls')(h)
      await pair.host(h, ROOM(h), `Ana ${h.tag}`)
      await call.start()
      h.signal('a-in-call')
      await call.untilTiles(2, 'Bruno in the call', 120000)

      await h.clickSelector('#pane .call__caret--record', { timeout: 60000 })
      await h.until(() => !!document.querySelector('.menu .call-record__studio'), 'the menu')
      await h.sleep(500)
      await h.shot('record-menu')
      await h.clickSelector('.menu .call-record__studio')
      await h.waitMessage('studio', (m) => m.on, 30000, 'the worker turned the studio on')
      await h.waitMessage(
        'recording-started',
        (m) => m.source === 'camera',
        30000,
        'Ana records her own side too'
      )
      await h.expect(
        (sel) => /You’re recording in studio mode/.test(document.querySelector(sel)?.title || ''),
        'Ana sees she records in studio mode',
        { args: [BANNER] }
      )
      await h.shot('host-banner')
      h.signal('studio-on')

      await h.untilFile('b-taking', 180000)
      await h.sleep(4000) // a few one-second pieces of each take
      await h.clickSelector('#pane .call__caret--record')
      await h.expect(
        () => /Stop the studio recording/.test(document.querySelector('.menu')?.textContent || ''),
        'the menu says the studio is on'
      )
      await h.clickSelector('.menu .call-record__studio')
      await h.waitMessage('studio', (m) => !m.on, 30000, 'the worker turned it off')
      await h.expect(
        () => !!document.querySelector('.modal-dialog[aria-label="Your studio recording"]'),
        'Ana’s own take is offered',
        30000
      )
      await h.sleep(500)
      await h.shot('host-own-take')
      const saved = path.join(h.work, 'saved', 'ana.webm')
      fs.mkdirSync(path.dirname(saved), { recursive: true })
      const show = dialog.showSaveDialog
      dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: saved })
      try {
        await h.click('Save to this computer', { within: '.modal-dialog' })
        await h.poll(() => fs.existsSync(saved) && fs.statSync(saved).size > 0, 'saved', 30000)
      } finally {
        dialog.showSaveDialog = show
      }
      const head = fs.readFileSync(saved).subarray(0, 4).toString('hex')
      h.check(head === '1a45dfa3', 'Ana’s take is a WebM')

      await h.poll(
        () => {
          const sources = studioMessages(h).map((m) => m.studio.source)
          return sources.includes('camera') && sources.includes('screen')
        },
        'Bruno’s camera and screen takes reach Ana',
        180000
      )
      h.check(true, 'Bruno’s camera and screen takes reach Ana')
      const hosts = new Set(studioMessages(h).map((m) => m.studio.host))
      h.check(
        hosts.size === 1 && studioMessages(h).every((m) => m.from !== m.studio.host),
        'each names Ana as its host'
      )

      await h.clickSelector('#pane .call__caret--record')
      await h.clickSelector('.menu .call-record__studio')
      await h.waitMessage('studio', (m) => m.on, 30000, 'on again')
      h.signal('studio-again')
      await h.poll(
        () => studioMessages(h).length >= 4,
        'the takes Bruno’s reload left come to Ana by themselves',
        240000
      )
      h.check(true, 'the takes Bruno’s reload left come to Ana by themselves')
      await h.clickSelector('#pane .call__caret--record')
      await h.clickSelector('.menu .call-record__studio')
      await h.expect(
        () => !!document.querySelector('.modal-dialog[aria-label="Your studio recording"]'),
        'her second take is offered',
        30000
      )
      await h.click('Discard', { within: '.modal-dialog' })
      await h.click('Discard', { within: '.modal-dialog' })

      await h.leaveCall()
      await h.expect(
        () => document.querySelectorAll('.bubble__studio').length >= 4,
        'the room shows Ana each of Bruno’s takes',
        60000
      )
      await h.shot('host-chat')
      await look(h, { language: 'ar' })
      await h.until(() => document.documentElement.dir === 'rtl', 'right to left')
      await h.shot('host-chat-ar')
      await look(h, { language: 'en' })
      await h.until(() => document.documentElement.dir === 'ltr', 'left to right')
      await look(h, { theme: 'light' })
      await h.shot('host-chat-light')
      await look(h, { theme: 'dark' })
      const sizeChat = h.win.getContentSize()
      h.win.setContentSize(860, 620)
      await h.sleep(600)
      await h.shot('host-chat-small')
      h.win.setContentSize(sizeChat[0], sizeChat[1])
      await h.sleep(600)
      h.check(
        !h.worker.messages.some(
          (m) => m.type === 'error' && /^(recording-|studio-)/.test(m.request || '')
        ),
        'no studio request was refused'
      )
      h.signal('a-done')
    },
    async b(h) {
      const call = require('../lib/calls')(h)
      h.fakeScreen()
      await pair.guest(h, ROOM(h), `Bruno ${h.tag}`)
      await h.untilFile('a-in-call', 240000)
      await h.clickSelector('#pane-chat .chat-header button.join-call:not([hidden])', {
        timeout: 60000
      })
      await call.lobbyReady(60000)
      await h.lobbyJoin({ camera: true })

      await h.untilFile('studio-on', 240000)
      await h.expect(
        () => !!document.querySelector('#pane .call__note--studio'),
        'Bruno is asked for his side',
        60000
      )
      await h.expect(
        (sel) => /is recording in studio mode/.test(document.querySelector(sel)?.title || ''),
        'Bruno sees the banner',
        { args: [BANNER] }
      )
      await h.shot('asked')
      await look(h, { language: 'ar' })
      await h.until(() => document.documentElement.dir === 'rtl', 'right to left')
      await h.shot('asked-ar')
      await look(h, { language: 'en' })
      await h.until(() => document.documentElement.dir === 'ltr', 'left to right')
      await look(h, { theme: 'light' })
      await h.shot('asked-light')
      await look(h, { theme: 'dark' })
      const sizeAsked = h.win.getContentSize()
      h.win.setContentSize(860, 620)
      await h.sleep(600)
      await h.shot('asked-small')
      h.win.setContentSize(sizeAsked[0], sizeAsked[1])
      await h.sleep(600)
      await h.click('Record my side', { within: '#pane .call__note--studio' })
      const camera = await h.waitMessage(
        'recording-started',
        (m) => m.source === 'camera',
        30000,
        'his camera take started'
      )
      await h.openShare('screen')
      await h.click('Share', { within: '.screen-pick' })
      await h.waitMessage(
        'recording-started',
        (m) => m.source === 'screen',
        30000,
        'his screen take started'
      )
      await h.shot('taking')
      h.signal('b-taking')

      await h.waitMessage(
        'recording-ended',
        (m) => m.id === camera.id && m.size > 0,
        180000,
        'his camera take ended with Ana’s studio'
      )
      await h.poll(
        () => h.worker.messages.filter((m) => m.type === 'recording-discarded').length >= 2,
        'both takes were sent and left this computer',
        180000
      )
      h.check(true, 'both takes were sent and left this computer')

      await h.untilFile('studio-again', 240000)
      await h.click('Record my side', { within: '#pane .call__note--studio', timeout: 60000 })
      await h.poll(
        () => h.worker.messages.filter((m) => m.type === 'recording-started').length >= 4,
        'his camera and screen take again',
        30000
      )
      await h.sleep(3000)
      h.win.webContents.reload()
      await h.poll(() => !h.win.webContents.isLoading(), 'the page loads again')
      await h.poll(
        () => h.worker.messages.filter((m) => m.type === 'recording-discarded').length >= 4,
        'the reloaded page sends what the one before recorded',
        180000
      )
      h.check(true, 'the reloaded page sends what the one before recorded')
      await h.untilFile('a-done', 300000)
    }
  }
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
