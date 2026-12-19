// A strict snap's plugs for the microphone, the camera and the keychain. The Snap Store
// auto-connects the first two since 2026-11-05, and not the keychain's, which gives a snap every
// secret in the user's keyring: that one stays a manual connection (renderer/js/media/snap.js).
// A person can still turn the microphone or the camera off, so it asks here which are connected,
// each time.
//
// snapctl is in every snap, and `is-connected` is one of the commands it runs for a user that
// isn't root (snapd's ctlcmd nonRootAllowed); `--list` prints the connected ones. A snapd without
// --list is asked about each plug: exit 0 when connected, 1 when not. Anything else, and Capy
// can't tell. Nothing here needs Electron, so Node tests it with a fake execFile.
const PLUGS = ['audio-record', 'camera', 'password-manager-service']
// snapd's instance names: lowercase letters, digits and single hyphens, and an optional _key
const NAME = /^[a-z0-9](?:-?[a-z0-9])+(?:_[a-z0-9]{1,10})?$/
const TIMEOUT = 3000 // ms snapctl has to answer

// What snapctl said: { code, stdout, stderr }, code -1 when it couldn't run or didn't finish
function ask(run, args) {
  return new Promise((resolve) => {
    try {
      run('snapctl', args, { timeout: TIMEOUT }, (err, stdout, stderr) => {
        const code = !err ? 0 : typeof err.code === 'number' && !err.killed ? err.code : -1
        resolve({ code, stdout: String(stdout || ''), stderr: String(stderr || '') })
      })
    } catch {
      resolve({ code: -1, stdout: '', stderr: '' })
    }
  })
}

// Which of PLUGS are connected, or null when snapctl couldn't say
async function connectedPlugs(run) {
  const list = await ask(run, ['is-connected', '--list'])
  if (list.code === 0) {
    const names = list.stdout.split('\n').map((line) => line.trim())
    return PLUGS.filter((plug) => names.includes(plug))
  }
  const connected = []
  for (const plug of PLUGS) {
    const one = await ask(run, ['is-connected', plug])
    if (one.code === 0) connected.push(plug)
    else if (one.code !== 1 || one.stderr.trim() !== '') return null
  }
  return connected
}

// null outside a snap; in one, { name, connected }: the snap's instance name (what
// `snap connect <name>:camera` takes) and its connected plugs among PLUGS (null: unknown)
async function access({
  platform = process.platform,
  packaged = false,
  env = process.env,
  run = (...args) => require('child_process').execFile(...args)
} = {}) {
  if (platform !== 'linux' || !packaged || !env.SNAP) return null
  const name = env.SNAP_INSTANCE_NAME || env.SNAP_NAME || ''
  if (!NAME.test(name)) return null
  return { name, connected: await connectedPlugs(run) }
}

module.exports = { access, PLUGS }
