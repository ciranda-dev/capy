const PLUGS = ['audio-record', 'camera', 'password-manager-service']
const NAME = /^[a-z0-9](?:-?[a-z0-9])+(?:_[a-z0-9]{1,10})?$/
const TIMEOUT = 3000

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
