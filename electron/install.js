// Capy installs itself on Linux, the main process's part: an AppImage run from anywhere else copies
// itself to ~/Applications/Capy.AppImage, writes its desktop entry and icons, and starts again from there.
// The decisions are in workers/lib/linux-install.js; this gives them the real process.
//
// app.relaunch is not used: Electron starts that child at exit with this process's group, so closing the
// terminal (SIGHUP) would stop the new Capy too. The copy is spawned detached (its own session), its output
// going to a log under userData, and unref()'d. A shell in front of it waits for this process to exit first
// (the single-instance lock and the storage are free only then).
const { app } = require('electron')
const { spawn, execFile } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const L = require('capy-worker/lib/linux-install')
const report = require('./report')

const LOG = 'launch.log'
const GONE = ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD'] // the old run's; the new AppImage sets its own

// The AppImage at `dest` started detached, resolving once it has spawned and throwing when it
// couldn't
async function relaunch(dest) {
  const { command, args } = L.relaunchCommand({
    exec: dest,
    args: process.argv.slice(1),
    pid: process.pid,
    extract: L.extractedRun(process.env)
  })
  const log = path.join(app.getPath('userData'), LOG)
  await fs.promises.mkdir(path.dirname(log), { recursive: true })
  const fd = fs.openSync(log, 'w', 0o600)
  try {
    const env = { ...process.env, [L.MARKER]: '1' }
    for (const key of GONE) delete env[key]
    const child = spawn(command, args, {
      detached: true,
      stdio: ['ignore', fd, fd],
      env,
      cwd: os.homedir()
    })
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve)
      child.once('error', reject)
    })
    child.unref()
  } finally {
    fs.closeSync(fd)
  }
}

// The desktop database knows the new entry; a computer without the tool is fine
function refresh(dir) {
  return new Promise((resolve) => {
    execFile('update-desktop-database', [dir], { timeout: 5000 }, () => resolve())
  })
}

// force: opens the copy even when this run is itself a relaunch ("Move it for me"). Resolves what
// selfInstall says; when it can't, the caller keeps running where it is.
async function run({ dir, version, force = false }) {
  const result = await L.selfInstall({
    platform: process.platform,
    env: process.env,
    packaged: app.isPackaged,
    appImage: process.env.APPIMAGE,
    home: app.getPath('home'),
    dir,
    version,
    icons: path.join(__dirname, '..', 'build', 'icon'),
    wmClass: app.getName().toLowerCase(),
    extract: L.extractedRun(process.env),
    force,
    refresh,
    relaunch
  })
  if (result.done === 'stay' && !force) {
    report.onError(
      new Error(
        `Capy could not install itself, so it runs from where it is: ${result.error.message}`
      )
    )
  }
  return result
}

// At launch, before the window. Resolves true when the copy is starting (this one should quit)
async function launch(ctx) {
  if (process.platform !== 'linux') return false
  const result = await run({ dir: ctx.dir, version: ctx.version })
  return result.done === 'relaunch'
}

module.exports = { launch, run, DESKTOP_FILE: L.DESKTOP_FILE }
