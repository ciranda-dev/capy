const fs = require('fs')
const path = require('path')
const { ipcMain } = require('electron')

const PIN = '482915'
const WRONG = '111111'
const LOCK = '.lock'
const PIN_INPUT = '.lock .pin__input'

function noTouchId() {
  ipcMain.removeHandler('app:canPromptTouchID')
  ipcMain.handle('app:canPromptTouchID', () => false)
}

async function enter(h, selector, digits) {
  await h.until(
    (sel) => {
      const input = document.querySelector(sel)
      return !!input && !input.disabled && !input.readOnly
    },
    `the PIN field (${selector}) to take digits`,
    { args: [selector] }
  )
  await h.type(selector, digits)
}

const lineOf = (h, scope) =>
  h.js((sel) => document.querySelector(sel + ' .pin__line')?.textContent.trim(), scope)

async function lockScreenUp(h) {
  await h.expect(
    () => {
      const lock = document.querySelector('.lock')
      return (
        !!lock &&
        lock.querySelector('.lock__title')?.textContent.trim() === 'Capy is locked' &&
        document.getElementById('app')?.dataset.view !== 'main'
      )
    },
    'the lock screen covers the window, and the rooms are not shown',
    60000
  )
}

const electron = require('electron')
const tray = require('../lib/tray')

const isMac = process.platform === 'darwin'
const MENU_OFF = ['new-room', 'copy-invite', 'settings', 'privacy-screen', 'reload', 'devtools']
const MENU_CLICKED = ['new-room', 'copy-invite', 'settings', 'privacy-screen']
const MENU_KEPT = ['quit', 'minimize', 'copy', 'paste', 'selectall']
const LOCKED_ROWS = ['Capy is locked', 'Open Capy', 'Quit Capy']
const CLIPBOARD = 'capy-e2e: what the clipboard held before the lock'

const menuItem = (id) => electron.Menu.getApplicationMenu()?.getMenuItemById(id)

function menuItems() {
  const out = []
  const walk = (menu) => {
    for (const item of menu?.items || []) {
      out.push(item)
      walk(item.submenu)
    }
  }
  walk(electron.Menu.getApplicationMenu())
  return out
}

function popoverSays(pop) {
  return pop.webContents.executeJavaScript(`(() => {
    const card = document.getElementById('card')
    const invite = card.querySelector('[data-key="invite"]')
    return {
      rows: [...card.querySelectorAll('.pop__name, .pop__label')].map((el) => el.textContent.trim()),
      text: card.textContent,
      invite: !!invite && !invite.disabled,
      status: card.querySelector('.pop__status-value')?.textContent.trim() || null
    }
  })()`)
}

const popoverCommand = (pop, command) =>
  pop.webContents.executeJavaScript(`window.tray.command(${JSON.stringify(command)})`)

const dndOf = async (settings) => (await settings.stored()).dnd === true
const privacyOn = (h) => h.js(() => document.documentElement.classList.contains('privacy-on'))

async function nothingOutsideTheLock(h, settings) {
  const room = `Locked ${h.tag}`
  const name = `Ana ${h.tag}`
  await h.createRoom(room)
  const invite = await h.inviteOf(room)
  const listed = await h.waitMessage(
    'rooms',
    (m) => m.rooms.some((r) => r.name === room && r.id),
    30000,
    `${room} in the rooms`
  )
  const roomId = listed.rooms.find((r) => r.name === room).id
  const pop = isMac ? await tray(h).popover() : null
  const before = { dnd: await dndOf(settings), privacy: await privacyOn(h), status: null }
  if (pop) {
    const open = await h.poll(async () => {
      const says = await popoverSays(pop)
      return says.invite && says.text.includes(name) ? says : null
    }, 'the popover names her and offers Copy invite')
    h.check(!open.text.includes('#'), `the popover shows no #tag ("${open.rows[0]}")`)
    before.status = open.status
  }
  await electron.clipboard.writeText(CLIPBOARD)

  h.win.webContents.reload()
  await h.poll(() => !h.win.webContents.isLoading(), 'the page loads again')
  await lockScreenUp(h)
  await h.poll(() => menuItem('new-room')?.enabled === false, 'the app menu locks with the window')
  for (const id of MENU_OFF) {
    h.check(menuItem(id)?.enabled === false, `locked: the menu's ${id} is off`)
  }
  const kept = menuItems().filter((item) => MENU_KEPT.includes(String(item.role).toLowerCase()))
  h.check(
    kept.length >= MENU_KEPT.length && kept.every((item) => item.enabled),
    `locked: ${kept.map((item) => item.role).join(', ')} stay on`
  )
  for (const id of MENU_CLICKED) menuItem(id).click()
  electron.app.emit('open-url', { preventDefault() {} }, 'capy://join/' + invite)
  if (pop) {
    const locked = await h.poll(async () => {
      const says = await popoverSays(pop)
      return JSON.stringify(says.rows) === JSON.stringify(LOCKED_ROWS) ? says : null
    }, 'the popover says only that Capy is locked')
    h.check(
      !locked.text.includes(name) && !locked.text.includes('#') && !/online/i.test(locked.text),
      `locked: the popover has no name, no #tag, nobody online ("${locked.text}")`
    )
    const told = await pop.webContents.executeJavaScript('window.tray.getState()')
    h.check(
      JSON.stringify(Object.keys(told || {}).sort()) === '["isMac","locked"]' && told.locked,
      `locked: main tells the popover only that (${JSON.stringify(told)})`
    )
    for (const command of [
      { type: 'new-room' },
      { type: 'open-settings' },
      { type: 'copy-invite' },
      { type: 'toggle-dnd', value: !before.dnd },
      { type: 'toggle-privacy' },
      { type: 'set-status', status: 'busy', until: 0 },
      { type: 'open-status' },
      { type: 'open-room', roomId }
    ]) {
      await popoverCommand(pop, command)
    }
  }
  await h.sleep(2000)
  h.check((await electron.clipboard.readText()) === CLIPBOARD, 'locked: the clipboard is unchanged')
  const page = await h.js(() => ({
    lock: !!document.querySelector('.lock'),
    view: document.getElementById('app')?.dataset.view,
    menu: !!document.querySelector('.menu'),
    dialog: !!document.querySelector('.modal-dialog')
  }))
  h.check(
    page.lock && page.view !== 'settings' && page.view !== 'main' && !page.menu && !page.dialog,
    `locked: no Settings, no New room menu, no room, no Join dialog (${JSON.stringify(page)})`
  )
  h.check((await dndOf(settings)) === before.dnd, 'locked: Do not disturb is unchanged')
  h.check((await privacyOn(h)) === before.privacy, 'locked: the privacy screen is unchanged')
  h.check(
    await h.js(() => window.bridge.takeInviteLink().then((link) => link === null)),
    'locked: main hands the window no link, which waits'
  )
  if (isMac) h.check(electron.app.getBadgeCount() === 0, 'locked: the Dock shows no count')
  await h.shot('locked-everywhere')

  await enter(h, PIN_INPUT, PIN)
  await h.expect(
    () =>
      !document.querySelector('.lock') && document.getElementById('app')?.dataset.view === 'main',
    'the right PIN opens Capy',
    60000
  )
  for (const id of MENU_OFF) {
    h.check(menuItem(id)?.enabled === true, `unlocked: the menu's ${id} is on again`)
  }
  await h.expect(
    (want) => document.getElementById('join-invite')?.value === want,
    'unlocked: the link that waited fills the Join dialog',
    { args: [invite], ms: 30000 }
  )
  await h.click('Cancel', { within: '.modal-dialog' })
  await h.until(() => !document.querySelector('.modal-dialog'), 'the Join dialog closes')
  await h.openRoom(room)
  if (pop) {
    const open = await h.poll(async () => {
      const says = await popoverSays(pop)
      return says.invite && says.text.includes(name) ? says : null
    }, 'unlocked: the popover names her again, Copy invite on')
    h.check(!open.text.includes('#'), 'unlocked: still no #tag in the popover')
    h.check(
      open.status === before.status,
      `the status stayed as it was while locked (${open.status})`
    )
    h.check(
      ['New room', 'Do not disturb', 'Status', 'Privacy screen', 'Settings…'].every((row) =>
        open.rows.includes(row)
      ),
      `unlocked: the popover's commands are back (${open.rows.join(', ')})`
    )
    await popoverCommand(pop, { type: 'copy-invite' })
    await h.poll(
      async () => (await electron.clipboard.readText()) === invite,
      'unlocked: the popover copies the invite'
    )
    h.check(true, 'unlocked: the popover’s Copy invite works')
    await popoverCommand(pop, { type: 'toggle-dnd', value: !before.dnd })
    await h.poll(async () => (await dndOf(settings)) === !before.dnd, 'unlocked: Do not disturb')
    h.check(true, 'unlocked: Do not disturb follows the popover')
    await popoverCommand(pop, { type: 'toggle-dnd', value: before.dnd })
    await h.poll(async () => (await dndOf(settings)) === before.dnd, 'Do not disturb as it was')
  }
  await electron.clipboard.writeText(CLIPBOARD)
  await h.poll(
    async () => {
      menuItem('copy-invite').click()
      return (await electron.clipboard.readText()) === invite
    },
    'unlocked: the menu copies the invite',
    15000,
    1000
  )
  h.check(true, 'unlocked: the menu’s Copy Invite works')
  menuItem('new-room').click()
  await h.expect(
    () => !!document.querySelector('.menu')?.textContent.includes('Create a room'),
    'unlocked: New Room opens the New room menu'
  )
  await h.js(() =>
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  )
  await h.until(() => !document.querySelector('.menu'), 'the New room menu closes')
  menuItem('privacy-screen').click()
  await h.poll(async () => (await privacyOn(h)) === !before.privacy, 'unlocked: Privacy screen')
  h.check(true, 'unlocked: the menu’s Privacy screen works')
  menuItem('privacy-screen').click()
  await h.poll(async () => (await privacyOn(h)) === before.privacy, 'the privacy screen as it was')
  menuItem('settings').click()
  await h.expect(
    () => document.getElementById('app')?.dataset.view === 'settings',
    'unlocked: Settings… opens Settings'
  )
  await settings.close()
}

module.exports = {
  order: 49,
  plan: [['a'], ['a-again']],
  timeout: 420000,
  speech: false,
  roles: {
    async a(h) {
      noTouchId()
      const words = await h.signUp(`Ana ${h.tag}`)
      h.signal('a-words', words.join(' '))
      const settings = require('../lib/settings')(h)

      await settings.open('Privacy & security')
      const before = await h.until(() => {
        const options = [...document.querySelectorAll('.set-main .lock-method .seg__item')]
        if (options.length !== 3) return null
        return {
          labels: options.map((o) => o.textContent.trim()),
          checked: options.map((o) => o.getAttribute('aria-checked')),
          touchOff: options[1].disabled,
          note: document.querySelector('.set-main .lock-line__text')?.textContent.trim()
        }
      }, 'the Lock Capy row')
      h.check(
        JSON.stringify(before.labels) === '["Off","Touch ID","PIN"]' &&
          before.checked[0] === 'true',
        'Off · Touch ID · PIN, Off picked'
      )
      h.check(before.touchOff, 'no Touch ID here: its segment is dimmed, in its place')
      h.check(
        before.note === 'This computer has no Touch ID. A PIN locks Capy here.',
        `the line says so ("${before.note}")`
      )
      await h.js(() =>
        document.querySelector('.set-main .lock-method')?.scrollIntoView({ block: 'center' })
      )
      await h.shot('settings-off')

      await h.clickSelector('.set-main .lock-method .seg__item[data-method="pin"]')
      await h.expect(
        () =>
          document.querySelector('dialog.pin-dialog .set-modal__title')?.textContent ===
          'Set a PIN',
        'Set a PIN opens'
      )
      const keeper = await h.until(() => {
        const line = document.querySelector('dialog.pin-dialog .pin-keeper')
        return line && line.textContent ? { text: line.textContent, h: line.offsetHeight } : null
      }, 'the keychain line')
      const KEEPER = {
        darwin:
          'Your Mac may ask for your keychain password so Capy can keep the PIN safe. That is normal.',
        win32: 'Capy keeps the PIN protected by your Windows account. You will not see any prompt.'
      }[process.platform]
      h.check(!KEEPER || keeper.text === KEEPER, `the dialog says it first ("${keeper.text}")`)
      h.check(keeper.h > 50, `three lines reserved for it (${keeper.h}px)`)
      const DIALOG = 'dialog.pin-dialog .pin__input'
      await enter(h, DIALOG, PIN)
      await h.until(
        () =>
          document.querySelector('dialog.pin-dialog .pin-step')?.textContent === 'Enter it again',
        'the second entry'
      )
      await enter(h, DIALOG, '654321')
      await h.expect(
        () =>
          document.querySelector('dialog.pin-dialog .pin__line')?.textContent ===
          'The two PINs don’t match. Start again.',
        'a mismatch starts again'
      )
      await enter(h, DIALOG, PIN)
      await h.until(
        () =>
          document.querySelector('dialog.pin-dialog .pin-step')?.textContent === 'Enter it again',
        'the second entry, again'
      )
      await enter(h, DIALOG, PIN)
      await h.expect(
        () =>
          document.querySelector('dialog.pin-dialog .pin__line')?.textContent ===
          'Your PIN is set.',
        'the PIN is set'
      )
      await h.shot('set-pin-saved')
      await h.until(
        () => !document.querySelector('dialog.pin-dialog'),
        'the dialog closes by itself'
      )
      await h.expect(
        () =>
          document
            .querySelector('.set-main .lock-method .seg__item[data-method="pin"]')
            ?.getAttribute('aria-checked') === 'true' &&
          document.querySelector('.set-main .lock-line')?.classList.contains('lock-line--pin'),
        'PIN is picked, with Change PIN and Remove PIN'
      )
      await h.js(() =>
        document.querySelector('.set-main .lock-method')?.scrollIntoView({ block: 'center' })
      )
      await h.shot('settings-pin')

      const file = path.join(h.storage, 'pin-lock.json')
      const text = fs.readFileSync(file, 'utf8')
      h.check(!text.includes(PIN), 'the record holds no PIN')
      if (process.platform !== 'win32') {
        h.check((fs.statSync(file).mode & 0o777) === 0o600, 'the record is mode 0600')
      }
      h.log(`record: ${JSON.parse(text).sealed ? 'sealed by the keychain' : 'a plain file'}`)
      await settings.close()

      h.win.webContents.reload()
      await h.poll(() => !h.win.webContents.isLoading(), 'the page loads again')
      await lockScreenUp(h)
      h.win.webContents.openDevTools({ mode: 'detach' })
      await h.poll(
        () => !h.win.webContents.isDevToolsOpened(),
        'DevTools close by themselves',
        15000
      )
      h.check(true, 'DevTools stay shut while Capy is locked')
      await h.shot('lock')

      await enter(h, PIN_INPUT, WRONG)
      await h.expect(
        () => document.querySelector('.lock .pin')?.classList.contains('is-wrong'),
        'a wrong PIN: the cells turn red'
      )
      const wrong = await lineOf(h, LOCK)
      h.check(wrong === 'That’s not the PIN. 4 tries left.', `the line says "${wrong}"`)
      await h.shot('lock-wrong')
      await enter(h, PIN_INPUT, PIN)
      await h.expect(
        () =>
          !document.querySelector('.lock') &&
          document.getElementById('app')?.dataset.view === 'main' &&
          !!document.getElementById('splash')?.classList.contains('splash--hidden'),
        'the right PIN opens Capy',
        60000
      )

      await settings.open('Recovery words')
      await h.expect(
        () =>
          document.querySelector('.words-gate__title')?.textContent.trim() ===
            'Enter your PIN to see the words' && !document.querySelector('.words__reveal'),
        'the words ask for the PIN first'
      )
      await h.sleep(500)
      await h.shot('words-gate')
      await enter(h, '.words-gate .pin__input', WRONG)
      await h.expect(
        () =>
          document.querySelector('.words-gate .pin__line')?.textContent ===
          'That’s not the PIN. 4 tries left.',
        'a wrong PIN there counts too'
      )
      await enter(h, '.words-gate .pin__input', PIN)
      await h.until(
        () => !!document.querySelector('.words__reveal'),
        'the hold, once the PIN passed'
      )
      await h.poll(
        () =>
          h.js(async () => {
            if (document.querySelector('.words__sheet.is-shown')) return true
            const reveal = document.querySelector('.words__reveal')
            reveal?.dispatchEvent(
              new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
            )
            await new Promise((resolve) => setTimeout(resolve, 900))
            return !!document.querySelector('.words__sheet.is-shown')
          }),
        'the words to show after holding the button'
      )
      const shown = await h.js(
        () =>
          [...document.querySelectorAll('.words__word')].filter((w) => w.textContent.trim()).length
      )
      h.check(shown === 24, 'the 24 words show after the PIN and the hold')
      await h.click('Hide words', { within: '.words__actions' })

      await settings.close()
      await nothingOutsideTheLock(h, settings)
    },

    async 'a-again'(h) {
      noTouchId()
      await lockScreenUp(h)
      h.win.webContents.reload()
      await h.poll(() => !h.win.webContents.isLoading(), 'the page loads again')
      await lockScreenUp(h)
      for (let left = 4; left >= 1; left--) {
        await enter(h, PIN_INPUT, WRONG)
        await h.until(
          (want) => document.querySelector('.lock .pin__line')?.textContent === want,
          `${left} left`,
          {
            args: [
              left === 1
                ? 'That’s not the PIN. 1 try left.'
                : `That’s not the PIN. ${left} tries left.`
            ]
          }
        )
      }
      h.check(true, 'each wrong try says the tries left')
      await enter(h, PIN_INPUT, WRONG)
      await h.expect(
        () =>
          document.querySelector('.lock .pin')?.classList.contains('is-off') &&
          document.querySelector('.lock .pin__input')?.disabled,
        'the fifth wrong try: a wait, the field takes nothing'
      )
      const wait = await lineOf(h, LOCK)
      h.check(/^Try again in (30|29|28) seconds$/.test(wait), `the line counts down ("${wait}")`)
      await h.shot('lock-wait')
      const early = await h.js((pin) => window.bridge.pinVerify(pin), PIN)
      h.check(
        early && early.ok === false && early.waitMs > 0 && early.left === 0,
        `main refuses even the right PIN while waiting (${JSON.stringify(early)})`
      )
      await h.until(
        () => {
          const input = document.querySelector('.lock .pin__input')
          return !!input && !input.disabled
        },
        'the wait to end',
        { ms: 45000, every: 500 }
      )
      await enter(h, PIN_INPUT, PIN)
      await h.expect(
        () =>
          !document.querySelector('.lock') &&
          document.getElementById('app')?.dataset.view === 'main' &&
          !!document.getElementById('splash')?.classList.contains('splash--hidden'),
        'after the wait, the right PIN opens Capy',
        60000
      )
      await forgotNeedsProof(h)
    }
  }
}

async function forgotNeedsProof(h) {
  noTouchId()
  const words = (await h.untilFile('a-words')).split(' ')
  h.win.webContents.reload()
  await h.poll(() => !h.win.webContents.isLoading(), 'the page loads again')
  await lockScreenUp(h)
  await h.click('Forgot your PIN?', { within: '.lock' })
  const offered = await h.until(() => {
    const dialog = document.querySelector('dialog.reset-dialog')
    if (!dialog) return null
    return {
      ways: [...dialog.querySelectorAll('.ob-choice-row strong')].map((el) =>
        el.textContent.trim()
      ),
      erase: [...dialog.querySelectorAll('button')].some((b) => /erase/i.test(b.textContent))
    }
  }, 'Reset your PIN')
  h.check(
    JSON.stringify(offered.ways) === '["Approve on another device","Type your 24 words"]',
    `two ways to prove it's you (${offered.ways.join(', ')})`
  )
  h.check(!offered.erase, 'no erase is offered from the lock screen')
  await h.shot('reset-pin')
  await h.click('Type your 24 words', { within: 'dialog.reset-dialog' })
  const fill = (list) =>
    h.until(
      (typed) => {
        const inputs = [...document.querySelectorAll('dialog.reset-dialog .ob-restore__cell input')]
        if (inputs.length !== 24) return false
        inputs[0].value = typed.join(' ')
        inputs[0].dispatchEvent(new Event('input', { bubbles: true }))
        return inputs.every((input, i) => input.value === typed[i])
      },
      'the 24 words in the reset grid',
      { args: [list] }
    )
  await fill([...words].reverse())
  await h.click('Check', { within: 'dialog.reset-dialog' })
  await h.expect(
    () =>
      document.querySelector('dialog.reset-dialog .input-hint.is-invalid')?.textContent ===
      'Those words don’t open this account. Check the order and the spelling.',
    'wrong words: one sentence'
  )
  h.check(
    await h.js(() => !!document.querySelector('.lock')),
    'still locked: the window alone opens nothing'
  )
  h.check(
    await h.js(() =>
      [...document.querySelectorAll('dialog.reset-dialog .ob-restore__cell input')].every(
        (i) => !i.value
      )
    ),
    'the words leave the page as soon as they are sent'
  )
  await fill(words)
  await h.click('Check', { within: 'dialog.reset-dialog' })
  await h.expect(
    () =>
      !document.querySelector('.lock') &&
      document.querySelector('dialog.pin-dialog .set-modal__title')?.textContent ===
        'Choose a new PIN',
    'the right words: the lock goes, and Choose a new PIN',
    60000
  )
  await h.shot('choose-new-pin')
  await h.click('Skip', { within: 'dialog.pin-dialog' })
  await h.expect(
    () => document.getElementById('app')?.dataset.view === 'main',
    'Skip leaves Capy open',
    60000
  )
  const status = await h.js(() => window.bridge.pinStatus())
  h.check(status && status.set === false, 'no PIN any more: main forgot it')
}
