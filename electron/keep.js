// Closing the window keeps Capy running in the tray on Windows and Linux, as the macOS menu bar keeps it there.
// The close button hides the window, so the worker, the swarm and a call go on; the tray icon (Windows), "Open Capy",
// a notification or a second launch brings it back, and Quit really quits.
//
// Nothing here changes macOS: `keeps` is false there. This file needs nothing of Electron (the window, the tray and
// the notification come in as arguments), so Node tests it with a fake window.
//
// Electron says nothing about whether a tray is on screen. On Linux this asks the session bus whether a
// StatusNotifierWatcher is there and, without one, treats plain GNOME as having no tray and every other desktop as
// having one. That is a guess a desktop can make wrong, which is why the switch in Settings exists and a second
// launch always brings a hidden window back.
const fs = require('fs')
const path = require('path')

const WATCHER = 'org.kde.StatusNotifierWatcher'
const RECHECK = 30 * 1000 // ms before the bus is asked again (Linux)
const FILE = 'keep-in-tray.json'

// Does the session bus have a StatusNotifierWatcher? true, false, or null when no tool could ask.
// gdbus comes with GLib, which every GTK desktop (and so Electron on Linux) has; dbus-send is
// the older fallback
function watcherOwned(run = (...args) => require('child_process').execFile(...args)) {
  const ask = (file, args, parse) =>
    new Promise((resolve) => {
      run(file, args, { timeout: 2000 }, (err, stdout) => {
        if (err) return resolve(null)
        resolve(parse(String(stdout)))
      })
    })
  const dbus = ['org.freedesktop.DBus', '/org/freedesktop/DBus']
  return ask(
    'gdbus',
    [
      'call',
      '--session',
      '--dest',
      dbus[0],
      '--object-path',
      dbus[1],
      '--method',
      'org.freedesktop.DBus.NameHasOwner',
      WATCHER
    ],
    (out) => (/true/.test(out) ? true : /false/.test(out) ? false : null)
  ).then((answer) =>
    answer !== null
      ? answer
      : ask(
          'dbus-send',
          [
            '--session',
            '--print-reply',
            '--dest=' + dbus[0],
            dbus[1],
            'org.freedesktop.DBus.NameHasOwner',
            'string:' + WATCHER
          ],
          (out) => (/boolean true/.test(out) ? true : /boolean false/.test(out) ? false : null)
        )
  )
}

// Is there a tray to leave Capy in? Windows always has its notification area (the icon may sit
// in the taskbar's overflow); on Linux a watcher on the bus says yes, and without one only plain
// GNOME says no (a desktop name such as "ubuntu:GNOME" lists the shell last; Budgie and the
// like draw a tray of their own)
function trayExists({ platform, desktop = '', watcher = null }) {
  if (platform === 'win32') return true
  if (platform !== 'linux') return false
  if (watcher === true) return true
  const names = String(desktop).toLowerCase().split(':')
  return !(names.includes('gnome') && !names.includes('budgie'))
}

// What was already said, kept in a small file in the app's data folder: the hint that Capy is
// still running is for the first time only, and so is the note that this desktop has no tray
function fileStore(dir, files = fs) {
  const file = path.join(dir, FILE)
  const read = () => {
    try {
      return JSON.parse(files.readFileSync(file, 'utf8')) || {}
    } catch {
      return {}
    }
  }
  return {
    has: (key) => read()[key] === true,
    mark: (key) => {
      try {
        files.writeFileSync(file, JSON.stringify({ ...read(), [key]: true }))
      } catch {} // a folder that can't be written says the hint again next time, nothing worse
    }
  }
}

// enabled(): the switch in Settings. tray(): the shell made a tray icon. quitting(): the app is
// quitting for real. secureOpen(): a secure room is on screen. notify(title, body): a native
// notification. text(english, vars): the app's words. store: { has, mark }
function create({
  platform = process.platform,
  desktop = process.env.XDG_CURRENT_DESKTOP,
  run,
  now = Date.now,
  enabled,
  tray,
  quitting,
  secureOpen,
  notify,
  text,
  store,
  inCall = () => false // a call is on (electron/throttle.js)
}) {
  const keeps = platform === 'win32' || platform === 'linux'
  let watcher = null
  let asked = -Infinity
  let asking = null
  let ending = false // Windows is logging off or shutting down: never hold that up

  // Is a tray on screen right now: the shell made one and, on Linux, the desktop shows it
  function trayUsable() {
    return keeps && !!tray() && trayExists({ platform, desktop, watcher })
  }

  // Ask the bus again (Linux; at most every 30 s), so a tray that came up later (the GNOME
  // extension switched on) counts at the next close
  function refresh() {
    if (platform !== 'linux') return Promise.resolve()
    if (asking) return asking
    if (now() - asked < RECHECK) return Promise.resolve()
    asked = now()
    asking = watcherOwned(run)
      .then((owned) => {
        watcher = owned
      })
      .finally(() => {
        asking = null
      })
    return asking
  }

  function said(key, title, body) {
    if (store.has(key)) return
    store.mark(key)
    notify(title, body)
  }

  // Should this close hide the window? Said once, on the way, when it is the first time or the
  // desktop has no tray to hide it in
  function onClose() {
    if (!keeps || ending || quitting() || !enabled()) return false
    // A secure room on screen is not kept: closing the window ends Capy as it always did there,
    // so nothing of it goes on unseen in a tray (SECURITY.md)
    if (secureOpen()) return false
    if (!trayUsable()) {
      said(
        'noTray',
        'Capy',
        text('This desktop shows no system tray, so closing the window quits Capy.')
      )
      return false
    }
    said(
      'hint',
      'Capy',
      platform === 'win32'
        ? text(
            'Capy is still running in the tray. Quit it from its menu. If you don’t see its icon, look under the ^ arrow in the taskbar.'
          )
        : text('Capy is still running in the tray. Quit it from its menu.')
    )
    return true
  }

  // Hidden, the window is still the page of a call in progress: no throttling of its timers and audio, which
  // Chromium would apply to a hidden page. Shown again, it throttles like any window, unless a call is on (throttle.js)
  function hide(win) {
    if (win.isDestroyed()) return
    win.webContents.setBackgroundThrottling(false)
    win.hide()
  }

  function attach(win) {
    if (!keeps) return
    win.on('close', (evt) => {
      if (!onClose()) return
      evt.preventDefault()
      hide(win)
    })
    win.on('show', () => {
      if (!win.isDestroyed() && !inCall()) win.webContents.setBackgroundThrottling(true)
      refresh()
    })
    win.on('focus', () => refresh())
    // Windows logging off or shutting down closes every window: hiding one would hold it up
    win.on('query-session-end', () => (ending = true))
    win.on('session-end', () => (ending = true))
    refresh()
  }

  return { keeps, attach, onClose, hide, refresh, trayUsable }
}

module.exports = { create, trayExists, watcherOwned, fileStore }
