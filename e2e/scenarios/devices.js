const fs = require('fs')
const flows = require('../lib/flows')

const ROOM1 = (h) => `Desk one ${h.tag}`
const ROOM2 = (h) => `Desk two ${h.tag}`
const ROOM3 = (h) => `Made later ${h.tag}`
const M1 = 'First room, from the desk'
const M2 = 'Second room, from the desk'
const C1 = 'Cris here, hi Ana'
const LAPTOP = 'Hello from the laptop'
const C2 = 'Cris again, read it anywhere'

module.exports = {
  order: 45,
  plan: [['a', 'c', 'laptop']],
  timeout: 720000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      const me = await h.waitMessage('identity', (m) => m.me?.name)
      h.signal('a-key', me.me.key)
      await h.createRoom(ROOM1(h))
      await h.sendMessage(M1)
      await h.createRoom(ROOM2(h))
      await h.sendMessage(M2)
      await h.openRoom(ROOM1(h))
      await h.shareInvite(ROOM1(h))
      await h.expectMessage(C1, 180000)

      await h.pick([h.fixtures.file('png')])
      await h.until(
        () => document.querySelectorAll('#pane-chat .attach-tray__list > li').length === 1,
        'the photo in the tray'
      )
      await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
      await h.expect(
        (width) =>
          [...document.querySelectorAll('#pane-chat .files-cell__img:not(.is-preview)')].some(
            (img) => img.complete && img.naturalWidth === width
          ),
        'the photo is shared',
        { args: [pngWidth(h)], ms: 60000 }
      )
      h.signal('desk-ready')

      const link = await flows.addDevice(h)
      h.check(link.startsWith('capy://device/'), 'a capy:// device link, never a web page')
      await h.shot('add-device')
      h.signal('device-link', link)
      const laptop = await flows.accept(h, { after: 'link-asked' })
      await h.shot('device-added')

      await h.untilFile('laptop-msg', 420000)
      await h.openRoom(ROOM1(h))
      await h.expect(
        (text) =>
          [...document.querySelectorAll('#pane-chat ol.messages .group--mine .bubble__text')].some(
            (el) => el.textContent.trim() === text
          ),
        "the laptop's message shows as ana's own",
        { args: [LAPTOP], ms: 120000 }
      )

      await rowMenu(h, ROOM2(h), 'Pin to top')
      await rowMenu(h, ROOM2(h), 'Mute notifications')
      h.signal('desk-prefs')
      await h.openRoom(ROOM2(h))
      h.signal('desk-away')
      await h.untilFile('laptop-unread', 240000)
      await h.focus()
      await h.openRoom(ROOM1(h))
      await h.expectMessage(C2, 60000)
      await h.untilFile('laptop-read', 240000)

      await h.createRoom(ROOM3(h))
      h.signal('room3')

      await flows.openSettings(h, 'Devices')
      const real = await devicesListed(h)
      h.check(
        (await h.js(rowNames)).includes(laptop),
        `the laptop's row is the label it was added with ("${laptop}")`
      )
      await ghostsShown(h, real)
      await h.untilFile('laptop-devices', 240000)
      h.check(
        real.some((d) => d.me && d.words) && real.some((d) => !d.me && d.linked && !d.words),
        'the desk keeps the words, the laptop was linked from it'
      )

      await h.until(() => {
        const panel = [...document.querySelectorAll('section.set-panel')].find(
          (el) => el.getAttribute('aria-label') === 'Devices'
        )
        const button = [...(panel?.querySelectorAll('.set-rows .set-item button') || [])].find(
          (b) => b.textContent.trim() === 'Remove'
        )
        button?.click()
        return !!button
      }, "the laptop's Remove button")
      await h.expect(() => {
        const text = document.querySelector('dialog.set-modal')?.textContent || ''
        return (
          /is signed out of your account/.test(text) && /A room’s key can’t be changed/.test(text)
        )
      }, 'Remove device says what it does and what it can’t')
      await h.shot('remove-device')
      await h.click('Remove device', { within: 'dialog.set-modal' })
      await h.waitMessage(
        'devices',
        (m) => m.devices.length === 1 && m.devices[0].me,
        60000,
        'the list without the laptop'
      )
      await h.expect(deviceRows, 'Settings → Devices lists only this one', { args: [1] })
      await h.untilFile('laptop-out', 240000)
      h.signal('desk-done')
    },

    async c(h) {
      await h.signUp(`Cris ${h.tag}`, { look: 3 })
      await h.joinRoom(await h.untilFile('invite'), ROOM1(h))
      await h.expectMessage(M1)
      await h.sendMessage(C1)
      const aKey = await h.untilFile('a-key')

      await h.untilFile('laptop-msg', 420000)
      await h.expect(
        (text, key, name) =>
          [...document.querySelectorAll('#pane-chat ol.messages li.group:not(.group--mine)')].some(
            (group) =>
              group.querySelector('.avatar')?.dataset.key === key &&
              group.querySelector('.group__name')?.textContent.startsWith(name) &&
              [...group.querySelectorAll('.bubble__text')].some(
                (el) => el.textContent.trim() === text
              )
          ),
        "the laptop's message shows as ana's",
        { args: [LAPTOP, aKey, `Ana ${h.tag}`], ms: 120000 }
      )
      await h.untilFile('desk-away', 300000)
      await h.untilFile('laptop-away', 300000)
      await h.sendMessage(C2)
      await h.untilFile('desk-done', 480000)
    },

    async laptop(h) {
      await h.booted()
      const link = await h.untilFile('device-link', 360000)
      await flows.link(h, link)
      h.check(
        !h.worker.messages.some((m) => m.type === 'identity' && m.me),
        'nothing of the account came before Accept'
      )
      await h.shot('link-waiting')
      h.signal('link-asked')
      await h.click('Open Capy', { within: '#view-onboarding', timeout: 180000 })
      await h.tour()
      await h.until(() => document.getElementById('app').dataset.view === 'main', 'the rooms')
      const me = h.worker.messages.findLast((m) => m.type === 'identity' && m.me)?.me
      h.check(me && me.words === false, 'in, without the words: a linked device')

      for (const name of [ROOM1(h), ROOM2(h)]) {
        await h.expect(
          (want) =>
            [...document.querySelectorAll('#sidebar button.room-row .room-row__name')].some(
              (el) => el.textContent.trim() === want
            ),
          `${name} is on the laptop`,
          { args: [name], ms: 180000 }
        )
      }
      await h.openRoom(ROOM1(h))
      await h.expectMessage(M1, 180000)
      await h.expectMessage(C1, 120000)
      await h.expect(
        (width) =>
          [...document.querySelectorAll('#pane-chat .files-cell__img:not(.is-preview)')].some(
            (img) => img.complete && img.naturalWidth === width
          ),
        `the photo loads in full (naturalWidth ${pngWidth(h)})`,
        { args: [pngWidth(h)], ms: 180000 }
      )
      await h.openRoom(ROOM2(h))
      await h.expectMessage(M2, 120000)

      await h.openRoom(ROOM1(h))
      await h.until(
        () => !document.querySelector('#pane-chat textarea.composer__input')?.disabled,
        'the composer to open',
        120000
      )
      await h.sendMessage(LAPTOP)
      h.check(
        await h.js(
          (text) =>
            [
              ...document.querySelectorAll('#pane-chat ol.messages .group--mine .bubble__text')
            ].some((el) => el.textContent.trim() === text),
          LAPTOP
        ),
        'it is ana’s own here too'
      )
      h.signal('laptop-msg')

      await h.untilFile('desk-prefs', 240000)
      await h.expect(
        (want) => {
          const row = document.querySelector('#sidebar ul.side__rooms button.room-row')
          return (
            row?.querySelector('.room-row__name')?.textContent.trim() === want &&
            !!row.querySelector('.room-row__pin') &&
            !!row.querySelector(
              '.room-row__side svg[aria-label="Muted"], .room-row__side .badge--muted'
            )
          )
        },
        `${ROOM2(h)} is pinned first and muted on the laptop too`,
        { args: [ROOM2(h)], ms: 120000 }
      )
      await h.shot('devices-prefs')
      await h.openRoom(ROOM2(h))
      h.signal('laptop-away')
      await h.expect(
        (want, text) => {
          const row = [
            ...document.querySelectorAll('#sidebar ul.side__rooms button.room-row')
          ].find((el) => el.querySelector('.room-row__name')?.textContent.trim() === want)
          return (
            !!row?.querySelector('.room-row__preview')?.textContent.includes(text) &&
            !!row.querySelector('.room-row__side .badge')?.textContent
          )
        },
        `${ROOM1(h)} has Cris's new message unread on the laptop`,
        { args: [ROOM1(h), C2], ms: 120000 }
      )
      h.signal('laptop-unread')
      await h.expect(
        (want, count) => {
          const row = [
            ...document.querySelectorAll('#sidebar ul.side__rooms button.room-row')
          ].find((el) => el.querySelector('.room-row__name')?.textContent.trim() === want)
          return !!row && (row.querySelector('.room-row__side .badge')?.textContent || '') === count
        },
        `read on the desk: ${ROOM1(h)} has nothing unread on the laptop`,
        { args: [ROOM1(h), ''], ms: 120000 }
      )
      h.signal('laptop-read')

      await h.untilFile('room3', 300000)
      await h.expect(
        (want) =>
          [...document.querySelectorAll('#sidebar button.room-row .room-row__name')].some(
            (el) => el.textContent.trim() === want
          ),
        'the room the desk made next shows up',
        { args: [ROOM3(h)], ms: 180000 }
      )

      await flows.openSettings(h, 'Devices')
      await devicesListed(h)
      h.signal('laptop-devices')

      const removed = await h.waitMessage(
        'device-removed',
        () => true,
        240000,
        'the removal to reach the laptop'
      )
      h.check(removed.erased === true, 'the laptop erased what it kept of the account')
      await h.poll(
        () => h.worker.messages.findLast((m) => m.type === 'identity')?.state === 'none',
        'the laptop to be signed out',
        60000
      )
      await h.expect(
        () =>
          document.querySelector('#view-onboarding .ob-card__title')?.textContent.trim() ===
          'This device was removed from your account',
        'the laptop says it was removed, and by whom',
        60000
      )
      h.check(
        await h.js(() =>
          /removed it on/.test(
            document.querySelector('#view-onboarding .ob-card__subtitle')?.textContent || ''
          )
        ),
        'with the day'
      )
      await h.shot('removed')
      h.signal('laptop-out')
      await h.untilFile('desk-done', 240000)
    }
  }
}

async function rowMenu(h, name, label) {
  await h.until(
    (want) => {
      const row = [...document.querySelectorAll('#sidebar button.room-row')].find(
        (el) => el.querySelector('.room-row__name')?.textContent.trim() === want
      )
      row?.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }))
      return !!row
    },
    `the menu of ${name} in the sidebar`,
    { args: [name] }
  )
  await h.click(label, { within: '.menu' })
}

async function devicesListed(h) {
  const listed = await h.waitMessage(
    'devices',
    (m) => m.devices.length === 2 && m.devices.filter((d) => d.me).length === 1,
    120000,
    'two devices in the list'
  )
  h.check(listed.devices.length === 2, 'the worker lists two devices')
  await h.expect(deviceRows, 'Settings → Devices lists both devices, this one marked', {
    args: [2],
    ms: 60000
  })
  await h.expect(
    () => {
      const panel = [...document.querySelectorAll('section.set-panel')].find(
        (el) => el.getAttribute('aria-label') === 'Devices' && el.getClientRects().length > 0
      )
      const rows = [...(panel?.querySelectorAll('.set-rows .set-item') || [])].slice(0, 2)
      const cleanup = [...(panel?.querySelectorAll('.set-card__header button') || [])].find(
        (b) => b.textContent.trim() === 'Remove the ones never opened'
      )
      return (
        rows.length === 2 &&
        rows.every((row) => /Added /.test(row.querySelector('.set-item__sub')?.textContent)) &&
        !!cleanup &&
        cleanup.disabled &&
        cleanup.style.visibility === 'hidden'
      )
    },
    'each device shows when it came in, and the clean-up button is off',
    { ms: 30000 }
  )
  const names = await h.js(rowNames)
  h.check(
    names.length === 2 && names.every((name) => flows.LABEL.test(name)),
    `each device by its type and a 6-character code (${names.join(', ')})`
  )
  const host =
    flows.hostIn(JSON.stringify(listed.devices)) ||
    flows.hostIn(
      await h.js(
        () =>
          [...document.querySelectorAll('section.set-panel')].find(
            (el) => el.getAttribute('aria-label') === 'Devices' && el.getClientRects().length > 0
          )?.textContent
      )
    )
  h.check(!host, 'no host name in Settings → Devices' + (host ? ` ("${host}")` : ''))
  await h.shot('devices-list')
  return listed.devices
}

function rowNames() {
  const panel = [...document.querySelectorAll('section.set-panel')].find(
    (el) => el.getAttribute('aria-label') === 'Devices' && el.getClientRects().length > 0
  )
  return [...(panel?.querySelectorAll('.set-rows > .set-item .dev-name') || [])].map((el) =>
    el.textContent.trim()
  )
}

async function ghostsShown(h, real) {
  const ghost = (n) => ({
    key: String(n).repeat(64),
    name: real[0].name,
    platform: 'darwin',
    at: Date.now() - n * 86400000,
    seen: Date.now() - n * 86400000,
    opened: false,
    me: false
  })
  const say = (devices) =>
    h.win.webContents.send(
      'pear:worker:ipc:/workers/main.js',
      Buffer.from(JSON.stringify({ type: 'devices', devices }))
    )
  say([...real.map((device) => ({ ...device, opened: true })), ghost(1), ghost(2)])
  await h.expect(() => {
    const button = [...document.querySelectorAll('.set-card__header button')].find(
      (b) => b.textContent.trim() === 'Remove the ones never opened'
    )
    return !!button && !button.disabled && button.style.visibility !== 'hidden'
  }, 'the clean-up button lights up with devices that never opened')
  await h.shot('devices-never-opened')
  await h.click('Remove the ones never opened')
  await h.expect(
    () =>
      /Remove the 2 devices that never opened\?/.test(
        document.querySelector('dialog.set-modal')?.textContent
      ),
    'it asks first, with how many'
  )
  await h.click('Cancel', { within: 'dialog.set-modal' })
  await h.until(() => !document.querySelector('dialog.set-modal'), 'the dialog to close')
  say(real)
  await h.expect(deviceRows, 'the real list is back', { args: [2] })
}

function deviceRows(count) {
  const panel = [...document.querySelectorAll('section.set-panel')].find(
    (el) => el.getAttribute('aria-label') === 'Devices' && el.getClientRects().length > 0
  )
  const list = panel?.querySelector('.set-rows')
  const rows = list ? [...list.querySelectorAll(':scope > .set-item')] : []
  const mine = rows.filter((row) => row.textContent.includes('This device'))
  return rows.length === count && mine.length === 1
}

function pngWidth(h) {
  const png = fs.readFileSync(h.fixtures.file('png'))
  return png.readUInt32BE(16)
}
