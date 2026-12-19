// One account on many devices (the words on one device), three apps: ana's desk makes two rooms,
// cris joins one and ana shares a photo there. The desk shows a device link (Settings → Devices →
// Add a device: a QR and the link, once, 10 minutes); ana's laptop, which never sees her 24 words,
// uses it (I already use Capy → Link to my account) and waits; the desk asks "Add this device?"
// with the name the laptop gives itself, ana accepts, and the laptop gets both rooms with their
// whole history and the photo in full. Each device is named by its type and the code from its key
// ("Mac · i1hp55 is added.", "Accept it on Mac · …", the rows of Settings → Devices), the request
// carries only the type, and no screen or device message carries the computer's host name. A
// message from the laptop is ana's own on the desk and ana's to cris; a room the desk makes next
// shows up on the laptop; Settings → Devices lists both on both (the desk keeps the words, the
// laptop was added from it); removing the laptop from the desk signs it out and it erases what it
// kept of the account, saying who removed it. A room pinned and muted on the desk is pinned and
// muted on the laptop, and a message read on the desk is no longer unread on the laptop.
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
    // ana's desk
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

      // A photo in the first room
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

      // Add a device: the link goes to the laptop (as ana would send it to herself), the request
      // comes back with the type the laptop says it is, and ana accepts it here
      const link = await flows.addDevice(h)
      h.check(link.startsWith('capy://device/'), 'a capy:// device link, never a web page')
      await h.shot('add-device')
      h.signal('device-link', link)
      // (Accept once the laptop has shown that it waits for it: nothing came there before)
      const laptop = await flows.accept(h, { after: 'link-asked' })
      await h.shot('device-added')

      // The laptop's message is ana's own here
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

      // pinned and muted here, so on the laptop too
      await rowMenu(h, ROOM2(h), 'Pin to top')
      await rowMenu(h, ROOM2(h), 'Mute notifications')
      h.signal('desk-prefs')
      // Cris writes in the first room while the desk looks at the second; read here once the
      // laptop counts it unread, it's read there too
      await h.openRoom(ROOM2(h))
      h.signal('desk-away')
      await h.untilFile('laptop-unread', 240000)
      await h.focus()
      await h.openRoom(ROOM1(h))
      await h.expectMessage(C2, 60000)
      await h.untilFile('laptop-read', 240000)

      // A room made here next goes to the laptop
      await h.createRoom(ROOM3(h))
      h.signal('room3')

      // Settings → Devices: both, what each one is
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

      // Remove the laptop: it logs out when it hears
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
      // The confirm says what removal really does, and what it can't (P2P has no delete)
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

      // The laptop's message comes as ana's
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
      // a message ana reads on her desk while her laptop looks elsewhere
      await h.untilFile('desk-away', 300000)
      await h.untilFile('laptop-away', 300000)
      await h.sendMessage(C2)
      await h.untilFile('desk-done', 480000)
    },

    // ana's laptop: linked from the desk, it never sees her 24 words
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

      // Both rooms, with the whole history and the photo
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

      // A message from the laptop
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

      // what the desk pinned and muted, pinned and muted here, without a touch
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
      // Cris writes in the first room while this one looks at the second: unread here, until
      // the desk reads it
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

      // The room the desk makes next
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

      // The desk removes this one: signed out, it erases what it kept of the account, and says who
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

// Opens the menu of a room's row in the sidebar and picks `label` in it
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

// Settings → Devices lists two devices, this one marked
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
  // each row says the day it came in, and "Remove the ones never opened" keeps its place but is off
  // while every device has opened the account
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
  // each row by its type and code ("Mac · i1hp55"), and no host name in the list or in what the
  // worker says of the devices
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

// In the page: the names of Settings → Devices' rows, in order
function rowNames() {
  const panel = [...document.querySelectorAll('section.set-panel')].find(
    (el) => el.getAttribute('aria-label') === 'Devices' && el.getClientRects().length > 0
  )
  return [...(panel?.querySelectorAll('.set-rows > .set-item .dev-name') || [])].map((el) =>
    el.textContent.trim()
  )
}

// with devices on the list that were let in and never opened, "Remove the ones never opened" lights
// up, says how many and asks first; nothing goes until it is confirmed. The worker's list is played
// from here (the real list has none), then the real one comes back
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

// In the page: Settings → Devices shows `count` devices, one of them "This device"
function deviceRows(count) {
  const panel = [...document.querySelectorAll('section.set-panel')].find(
    (el) => el.getAttribute('aria-label') === 'Devices' && el.getClientRects().length > 0
  )
  const list = panel?.querySelector('.set-rows')
  const rows = list ? [...list.querySelectorAll(':scope > .set-item')] : []
  const mine = rows.filter((row) => row.textContent.includes('This device'))
  return rows.length === count && mine.length === 1
}

// The photo fixture's width, from its PNG header
function pngWidth(h) {
  const png = fs.readFileSync(h.fixtures.file('png'))
  return png.readUInt32BE(16)
}
