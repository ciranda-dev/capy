// Appearance and language: ana goes Light, back to Dark, then System (nativeTheme follows each
// time), picks an accent, and the settings stay on her device. In a call she picks Português: it
// applies at once, in place (no reload, the worker's pid the same, Settings still on Appearance,
// the call going on until she leaves it). The UI's lang is pt-BR, the sidebar, the composer and the
// app menu speak Portuguese, the room and its chat are intact, and the menu-bar popover follows.
// bruno stays dark and English the whole time, and they keep chatting. Then screenshots of the main
// views in Light and Portuguese, and back to English from Settings, in place too: the menu and the
// popover in English
const fs = require('fs')
const path = require('path')
const { Menu, nativeTheme } = require('electron')
const tray = require('../lib/tray') // keeps the menu-bar icon, to open its popover
const worker = require('../lib/worker') // the Bare worker's pid

const ROOM = (h) => `Look ${h.tag}`
const BEFORE = 'Hi Bruno, changing my look'
const ANSWER = 'Still dark here'
const AFTER = 'Olá Bruno, agora em português'
const AFTER2 = 'Nice, I still read English'

module.exports = {
  order: 60,
  plan: [['a', 'b']],
  timeout: 600000,
  speech: false,
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('b-joined', 300000)
      await h.sendMessage(BEFORE)
      await h.expectMessage(ANSWER, 120000)

      // The menu bar's popover, open from the start: it follows this window's settings
      const opened = await tray(h).popover()

      await settings.open('Appearance')
      // Light, Dark, then System: the page, the main process's nativeTheme and the popover
      for (const theme of ['light', 'dark', 'system']) {
        await h.clickSelector(`.theme-card[data-theme="${theme}"]`)
        await h.poll(() => nativeTheme.themeSource === theme, `nativeTheme follows ${theme}`)
        h.check(true, `nativeTheme.themeSource is ${theme}`)
        const shown = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
        await h.expect(
          (want, name) =>
            document.documentElement.dataset.theme === want &&
            document
              .querySelector(`.theme-card[data-theme="${name}"]`)
              ?.getAttribute('aria-checked') === 'true',
          `${theme}: the page is ${shown}`,
          { args: [shown, theme] }
        )
        await h.poll(
          async () =>
            (await opened.webContents.executeJavaScript(
              'document.documentElement.dataset.theme'
            )) === shown,
          `the popover ${shown}`
        )
        h.check(true, `the popover follows: ${shown}`)
        if (theme === 'light') {
          h.signal('a-light')
          await h.untilFile('b-saw-light')
        }
      }

      // An accent, Mint
      const before = await accent(h)
      await h.clickSelector('.accent-dot--1')
      await h.expect(
        (was) =>
          document.documentElement.dataset.accent === '1' &&
          window.getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() !==
            was,
        'the Mint accent applies',
        { args: [before] }
      )

      // Português, in place, with a call on: nothing reloads, the worker is the same one and the
      // call goes on
      const pt = dictionary()
      const pids = worker.pids()
      h.check(pids.length === 1, `the worker runs as pid ${pids}`)
      await settings.close()
      await h.startCall()
      await settings.open('Appearance')
      await mark(h)
      await h.clickSelector('.lang-option[data-code="pt-BR"]')
      await h.until(() => document.documentElement.lang === 'pt-BR', 'the page speaks Portuguese')
      h.check(await stillMarked(h), 'the window did not reload')
      const here = await h.js(() => ({
        tab: document.querySelector('.set-nav--active .set-nav__name')?.textContent.trim(),
        inUse: document
          .querySelector('.lang-option[data-code="pt-BR"]')
          ?.classList.contains('is-current')
      }))
      h.check(
        here.tab === pt.Appearance && here.inUse,
        `Settings stays on ${here.tab}, Português in use`
      )
      const kept = await settings.stored()
      h.check(
        kept.theme === 'system' && kept.accent === 1 && kept.language === 'pt-BR',
        'System, Mint and Português are kept on this device'
      )
      const seen = await opened.webContents.executeJavaScript('document.documentElement.lang')
      h.log(`the popover, loaded again by main: lang="${seen}"`)
      await settings.close()
      h.check(
        await h.js(() => !!document.querySelector('#pane-call .call__leave')),
        'the call goes on'
      )
      await h.leaveCall(pt['Leave call'])
      h.check(await stillMarked(h), 'and still no reload after it')

      // The same worker, and the same person, rooms and messages
      await h.roomOpen(ROOM(h), 60000)
      h.check(
        JSON.stringify(worker.pids()) === JSON.stringify(pids),
        `the worker was not started again (pid ${worker.pids()})`
      )
      const look = await h.js(() => ({ ...document.documentElement.dataset }))
      h.check(look.accent === '1', 'the accent is still Mint')
      h.check(nativeTheme.themeSource === 'system', 'nativeTheme still follows the system')

      // The sidebar, the composer and the app menu in Portuguese
      const words = await h.js(() => ({
        heading: document.querySelector('#sidebar .side__heading span')?.textContent.trim(),
        upcoming: document.querySelector('#sidebar .side__upcoming-label')?.textContent.trim(),
        search: document.querySelector('#sidebar .side__search input')?.placeholder,
        composer: document.querySelector('#pane-chat .composer__input')?.placeholder
      }))
      h.log('sidebar and composer: ' + JSON.stringify(words))
      h.check(words.heading === pt.ROOMS, `the sidebar's heading says ${words.heading}`)
      h.check(words.upcoming === pt.Upcoming, `Upcoming says ${words.upcoming}`)
      h.check(
        words.composer === pt['Message {room}'].replace('{room}', ROOM(h)),
        `the composer says "${words.composer}"`
      )
      const menu = await h.poll(() => {
        const labels = (Menu.getApplicationMenu()?.items || []).map((item) => item.label)
        return labels.includes(pt.File) ? labels : null
      }, 'the app menu in Portuguese')
      h.log('app menu: ' + menu.join(', '))
      h.check(
        [pt.File, pt.Edit, pt.View, pt.Window].every((label) => menu.includes(label)),
        `the app menu says ${[pt.File, pt.Edit, pt.View, pt.Window].join(', ')}`
      )

      // The room and its chat are intact
      for (const text of [BEFORE, ANSWER]) await h.expectMessage(text, 30000)

      // The popover follows
      const window_ = await tray(h).popover()
      const shown = await h.poll(
        async () => {
          const seen = await window_.webContents.executeJavaScript(
            '({ lang: document.documentElement.lang, theme: document.documentElement.dataset.theme, accent: document.documentElement.dataset.accent, text: document.body.innerText })'
          )
          return seen.lang === 'pt-BR' && seen.text.includes(pt['Open Capy']) ? seen : null
        },
        'the popover in Portuguese',
        30000
      )
      h.check(true, `the popover follows: lang ${shown.lang}, "${pt['Open Capy']}"`)
      h.check(shown.accent === '1', 'the popover has the accent too')

      // They keep chatting
      h.signal('a-back')
      await h.sendMessage(AFTER)
      await h.expectMessage(AFTER2, 120000)

      // Light and Portuguese: screenshots of the main views
      await settings.open(pt.Appearance)
      await h.clickSelector('.theme-card[data-theme="light"]')
      await h.until(() => document.documentElement.dataset.theme === 'light', 'light')
      await shots(h, pt, settings)

      // Back to English from Settings, in place: Settings stays on Appearance, and the menu and the
      // popover speak English again
      await settings.open(pt.Appearance)
      await mark(h)
      await h.clickSelector('.lang-option[data-code="en"]')
      await h.until(
        () =>
          document.documentElement.lang === 'en' &&
          document.getElementById('app')?.dataset.view === 'settings' &&
          document.querySelector('.set-nav--active .set-nav__name')?.textContent.trim() ===
            'Appearance',
        'Settings → Appearance, in English'
      )
      h.check(await stillMarked(h), 'Settings → Appearance stays, in English, with no reload')
      h.check(
        JSON.stringify(worker.pids()) === JSON.stringify(pids),
        `the worker is still the same (pid ${worker.pids()})`
      )
      const english = await h.poll(() => {
        const labels = (Menu.getApplicationMenu()?.items || []).map((item) => item.label)
        return labels.includes('File') ? labels : null
      }, 'the app menu in English')
      h.check(english.includes('Edit') && english.includes('View'), 'the app menu is English again')
      await h.poll(
        async () =>
          (await window_.webContents.executeJavaScript('document.documentElement.lang')) === 'en' &&
          (await window_.webContents.executeJavaScript('document.body.innerText')).includes(
            'Open Capy'
          ),
        'the popover in English again',
        30000
      )
      h.check(true, 'the popover speaks English again')
      await settings.close()
      await h.roomOpen(ROOM(h))
      for (const text of [BEFORE, ANSWER, AFTER, AFTER2]) await h.expectMessage(text, 30000)
      h.check(
        (await h.js(() => document.querySelector('#sidebar .side__heading span')?.textContent)) ===
          'ROOMS',
        'the room, its messages and the sidebar are back, in English'
      )
      h.signal('a-done')
      await h.untilFile('b-done', 120000)
    },

    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('b-joined')
      await h.expectMessage(BEFORE, 60000)
      await h.sendMessage(ANSWER)

      await h.untilFile('a-light', 180000)
      await stillDarkAndEnglish(h, 'while ana is light')
      h.signal('b-saw-light')

      await h.untilFile('a-back', 300000)
      await h.expectMessage(AFTER, 120000)
      await h.sendMessage(AFTER2)
      await stillDarkAndEnglish(h, 'after ana’s switch')
      await h.untilFile('a-done', 300000)
      await stillDarkAndEnglish(h, 'at the end')
      h.signal('b-done')
    }
  }
}

async function stillDarkAndEnglish(h, when) {
  const page = await h.js(() => ({
    theme: document.documentElement.dataset.theme,
    lang: document.documentElement.lang,
    heading: document.querySelector('#sidebar .side__heading span')?.textContent.trim()
  }))
  const menu = (Menu.getApplicationMenu()?.items || []).map((item) => item.label)
  h.check(
    page.theme === 'dark' && nativeTheme.themeSource === 'dark',
    `dark ${when} (page ${page.theme}, nativeTheme ${nativeTheme.themeSource})`
  )
  h.check(
    page.lang === 'en' && page.heading === 'ROOMS' && menu.includes('File'),
    `English ${when}`
  )
}

function accent(h) {
  return h.js(() =>
    window.getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  )
}

// The app's own Portuguese, keyed by the English (renderer/js/i18n/pt-BR.js)
function dictionary() {
  const app = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
  const source = fs.readFileSync(path.join(app, 'renderer', 'js', 'i18n', 'pt-BR.js'), 'utf8')
  return new Function(source.replace(/^[\s\S]*?export default/, 'return '))()
}

// Marks this page, so a page that loaded again would be told from it: the language applies in
// place, so the mark stays
function mark(h) {
  return h.js(() => {
    window.__beforeReload = true
  })
}

function stillMarked(h) {
  return h.js(() => window.__beforeReload === true)
}

// The main views in Light and Portuguese, each saved to <work>/shots
async function shots(h, pt, settings) {
  await h.shot('pt-light-appearance')
  await h.click(pt['Notes & AI'], { within: '.set-side__nav' })
  await h.shot('pt-light-notes-ai')
  await settings.close()
  await h.roomOpen(ROOM(h))
  await h.shot('pt-light-chat')
  const header = (label) => h.header(label)
  await header(pt.Members)
  await h.shot('pt-light-members')
  await header(pt.Tasks)
  await h.shot('pt-light-tasks')
  await header(pt['Search and ask'])
  await h.shot('pt-light-search')
  await header(pt['Search and ask'])
  await header(pt['Schedule a meeting'])
  await h.until(() => !!document.querySelector('.sched-dialog'), 'the schedule dialog')
  await h.clickSelector('.sched-dialog .sched-template[data-template="standup"]')
  await h.shot('pt-light-schedule')
  await h.key('.sched-dialog', 'Escape')
  await h.clickSelector('#sidebar .side__upcoming')
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'upcoming', 'Upcoming')
  await h.shot('pt-light-upcoming')
  await h.openRoom(ROOM(h))
  await header(pt['Start voice call'])
  await h.until(() => !!document.querySelector('#pane .lobby'), 'the lobby')
  await h.sleep(1500) // the camera's fake picture and the mic's meter come in
  await h.shot('pt-light-lobby')
  await h.clickSelector('#pane .call__header .call__chat')
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'back to the room')
  h.check(true, 'screenshots of the main views in Light and Portuguese')
}
