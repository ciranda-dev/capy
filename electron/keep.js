const fs = require('fs')
const path = require('path')

const WATCHER = 'org.kde.StatusNotifierWatcher'
const RECHECK = 30 * 1000
const FILE = 'keep-in-tray.json'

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

function trayExists({ platform, desktop = '', watcher = null }) {
  if (platform === 'win32') return true
  if (platform !== 'linux') return false
  if (watcher === true) return true
  const names = String(desktop).toLowerCase().split(':')
  return !(names.includes('gnome') && !names.includes('budgie'))
}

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
      } catch {}
    }
  }
}

function create({
  platform = process.platform,
  desktop = process.env.XDG_CURRENT_DESKTOP,
  run,
  now = () => performance.now(),
  enabled,
  tray,
  quitting,
  secureOpen,
  notify,
  text,
  store,
  inCall = () => false
}) {
  const keeps = platform === 'win32' || platform === 'linux'
  let watcher = null
  let asked = -Infinity
  let asking = null
  let ending = false // Windows is logging off or shutting down: never hold that up

  function trayUsable() {
    return keeps && !!tray() && trayExists({ platform, desktop, watcher })
  }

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

  function onClose() {
    if (!keeps || ending || quitting() || !enabled()) return false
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
    win.on('query-session-end', () => (ending = true))
    win.on('session-end', () => (ending = true))
    refresh()
  }

  return { keeps, attach, onClose, hide, refresh, trayUsable }
}

module.exports = { create, trayExists, watcherOwned, fileStore }
