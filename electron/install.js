const { app } = require('electron')
const { spawn, execFile } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const L = require('capy-worker/lib/linux-install')
const report = require('./report')

const LOG = 'launch.log'
const GONE = ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD']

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

function refresh(dir) {
  return new Promise((resolve) => {
    execFile('update-desktop-database', [dir], { timeout: 5000 }, () => resolve())
  })
}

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

async function launch(ctx) {
  if (process.platform !== 'linux') return false
  const result = await run({ dir: ctx.dir, version: ctx.version })
  return result.done === 'relaunch'
}

module.exports = { launch, run, DESKTOP_FILE: L.DESKTOP_FILE }
