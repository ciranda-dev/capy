const test = require('brittle')
const fs = require('fs')
const path = require('path')

// 15.2: a snap of Capy whose microphone or camera plug isn't connected says how to turn it on.
// renderer/js/media/snap.js decides when (an ES module with no imports, read and evaluated here
// as test/adapt.js does), and electron/snap.js asks snapctl which plugs are connected (a fake
// execFile here)

const FILE = path.join(__dirname, '..', 'renderer', 'js', 'media', 'snap.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
// eslint-disable-next-line no-new-func
const snap = new Function(
  SOURCE + '\nreturn { SNAP_PLUGS, KEYCHAIN_PLUG, unavailable, heldBack, keychainHeld }'
)()
const main = require('../electron/snap')

const error = (name) => Object.assign(new Error(name), { name })

test('unavailable: only the errors of a device that isn’t there for Capy', (t) => {
  t.ok(snap.unavailable(error('NotAllowedError')), 'not allowed')
  t.ok(snap.unavailable(error('NotFoundError')), 'none found')
  t.ok(snap.unavailable(error('NotReadableError')), 'listed, but it can’t be opened')
  t.absent(snap.unavailable(error('OverconstrainedError')), 'a constraint is something else')
  t.absent(snap.unavailable(error('AbortError')), 'and so is a timeout')
  t.absent(snap.unavailable(null))
  t.absent(snap.unavailable(undefined))
  t.absent(snap.unavailable('NotFoundError'), 'a string is no error')
})

test('heldBack: nothing outside a snap', (t) => {
  t.is(snap.heldBack(null, ['microphone']), null, 'main says null outside a snap')
  t.is(snap.heldBack(undefined, ['camera']), null)
  t.is(snap.heldBack('capy', ['camera']), null, 'not an answer')
  t.is(snap.heldBack({ connected: [] }, ['camera']), null, 'no name')
  t.is(snap.heldBack({ name: 'Capy', connected: [] }, ['camera']), null, 'not a snap’s name')
  t.is(snap.heldBack({ name: 'capy; rm -rf ~', connected: [] }, ['camera']), null)
  t.is(snap.heldBack({ name: '-capy', connected: [] }, ['camera']), null)
  t.is(snap.heldBack({ name: 'capy', connected: [] }, 'camera'), null, 'kinds is a list')
})

test('heldBack: only the kinds that failed, and only while their plug is off', (t) => {
  const none = { name: 'capy', connected: [] }
  t.alike(snap.heldBack(none, ['microphone']), {
    name: 'capy',
    kinds: ['microphone'],
    commands: ['sudo snap connect capy:audio-record']
  })
  t.alike(snap.heldBack(none, ['camera']), {
    name: 'capy',
    kinds: ['camera'],
    commands: ['sudo snap connect capy:camera']
  })
  t.alike(
    snap.heldBack(none, ['camera', 'microphone']),
    {
      name: 'capy',
      kinds: ['microphone', 'camera'],
      commands: ['sudo snap connect capy:audio-record', 'sudo snap connect capy:camera']
    },
    'the microphone first, whatever the order asked'
  )
  t.is(snap.heldBack(none, []), null, 'nothing failed: no note')
  t.is(snap.heldBack(none, ['speaker']), null, 'a speaker has no plug to turn on')

  const camera = { name: 'capy', connected: ['camera'] }
  t.alike(
    snap.heldBack(camera, ['camera', 'microphone'])?.kinds,
    ['microphone'],
    'a video message that failed: only the microphone is off'
  )
  t.is(snap.heldBack(camera, ['camera']), null, 'the camera is on: something else is why')
  const both = { name: 'capy', connected: ['audio-record', 'camera'] }
  t.is(snap.heldBack(both, ['camera', 'microphone']), null, 'both on: the usual messages')
})

test('heldBack: snapctl couldn’t say, so each kind that failed is named', (t) => {
  const unknown = { name: 'capy', connected: null }
  t.alike(snap.heldBack(unknown, ['microphone'])?.kinds, ['microphone'])
  t.alike(snap.heldBack(unknown, ['camera', 'microphone'])?.kinds, ['microphone', 'camera'])
  t.alike(snap.heldBack({ name: 'capy' }, ['camera'])?.kinds, ['camera'], 'no list at all')
  t.is(snap.heldBack(unknown, []), null)
})

test('heldBack: a second install side by side is named as snapd names it', (t) => {
  const held = snap.heldBack({ name: 'capy_beta', connected: [] }, ['camera', 'microphone'])
  t.alike(held.commands, [
    'sudo snap connect capy_beta:audio-record',
    'sudo snap connect capy_beta:camera'
  ])
  t.is(snap.SNAP_PLUGS.microphone, 'audio-record')
  t.is(snap.SNAP_PLUGS.camera, 'camera')
})

// A fake execFile: answers[args.join(' ')] is [code, stdout, stderr] (code 0: no error), an
// Error to fail with as it is, or missing (snapctl isn't there)
function fakeRun(answers, calls = []) {
  return (file, args, options, callback) => {
    calls.push({ file, args, options })
    const answer = answers[args.join(' ')]
    if (answer instanceof Error) return callback(answer, '', '')
    if (!answer) {
      return callback(Object.assign(new Error('spawn snapctl ENOENT'), { code: 'ENOENT' }), '', '')
    }
    const [code, stdout = '', stderr = ''] = answer
    if (code === 0) return callback(null, stdout, stderr)
    callback(Object.assign(new Error('exit ' + code), { code, killed: false }), stdout, stderr)
  }
}

const SNAP_ENV = { SNAP: '/snap/capy/12', SNAP_NAME: 'capy', SNAP_INSTANCE_NAME: 'capy' }
const inSnap = (run, env = SNAP_ENV) => main.access({ platform: 'linux', packaged: true, env, run })

test('access: null outside a snap, and snapctl isn’t asked', async (t) => {
  const calls = []
  const run = fakeRun({}, calls)
  t.is(await main.access({ platform: 'darwin', packaged: true, env: SNAP_ENV, run }), null)
  t.is(await main.access({ platform: 'win32', packaged: true, env: SNAP_ENV, run }), null)
  t.is(await main.access({ platform: 'linux', packaged: false, env: SNAP_ENV, run }), null, 'dev')
  t.is(await main.access({ platform: 'linux', packaged: true, env: {}, run }), null, 'no $SNAP')
  t.is(
    await main.access({ platform: 'linux', packaged: true, env: { APPIMAGE: '/x' }, run }),
    null,
    'an AppImage'
  )
  t.is(await inSnap(run, { SNAP: '/snap/x/1', SNAP_INSTANCE_NAME: 'X Y' }), null, 'a bad name')
  t.is(calls.length, 0)
})

test('access: the connected plugs from is-connected --list', async (t) => {
  const calls = []
  const run = fakeRun(
    { 'is-connected --list': [0, 'audio-playback\ncamera\ndesktop\nhome\nnetwork\n'] },
    calls
  )
  t.alike(await inSnap(run), { name: 'capy', connected: ['camera'] })
  t.is(calls.length, 1, 'one question')
  t.is(calls[0].file, 'snapctl')
  t.alike(calls[0].args, ['is-connected', '--list'])
  t.ok(calls[0].options.timeout > 0, 'it can’t hang the window')

  const all = fakeRun({ 'is-connected --list': [0, 'audio-record\ncamera\n'] })
  t.alike((await inSnap(all)).connected, ['audio-record', 'camera'])
  const none = fakeRun({ 'is-connected --list': [0, ''] })
  t.alike((await inSnap(none)).connected, [], 'nothing connected')
  t.alike(
    await inSnap(none, { SNAP: '/snap/capy/1', SNAP_INSTANCE_NAME: 'capy_beta' }),
    { name: 'capy_beta', connected: [] },
    'the instance name of a second install'
  )
  t.is((await inSnap(none, { SNAP: '/snap/capy/1', SNAP_NAME: 'capy' })).name, 'capy')
})

test('access: an older snapctl without --list is asked about each plug', async (t) => {
  const calls = []
  const run = fakeRun(
    {
      'is-connected --list': [1, '', "error: unknown flag `list'\n"],
      'is-connected audio-record': [1, '', ''],
      'is-connected camera': [0, '', ''],
      'is-connected password-manager-service': [1, '', '']
    },
    calls
  )
  t.alike(await inSnap(run), { name: 'capy', connected: ['camera'] })
  t.alike(
    calls.map((call) => call.args.join(' ')),
    [
      'is-connected --list',
      'is-connected audio-record',
      'is-connected camera',
      'is-connected password-manager-service'
    ]
  )
})

test('access: unknown when snapctl can’t say', async (t) => {
  const failing = fakeRun({
    'is-connected --list': [1, '', 'error: unknown flag\n'],
    'is-connected audio-record': [1, '', 'error: snap "capy" has no plug or slot named\n']
  })
  t.alike(await inSnap(failing), { name: 'capy', connected: null }, 'an error, not an answer')
  const odd = fakeRun({
    'is-connected --list': [2, '', ''],
    'is-connected audio-record': [0, '', ''],
    'is-connected camera': [10, '', '']
  })
  t.alike(await inSnap(odd), { name: 'capy', connected: null }, 'an exit code it doesn’t know')
  t.alike(await inSnap(fakeRun({})), { name: 'capy', connected: null }, 'no snapctl at all')
  const slow = Object.assign(new Error('timed out'), { code: null, killed: true })
  t.alike(
    await inSnap(fakeRun({ 'is-connected --list': slow, 'is-connected audio-record': slow })),
    { name: 'capy', connected: null },
    'it took too long'
  )
  const killedWithCode = Object.assign(new Error('killed'), { code: 1, killed: true })
  t.alike(
    await inSnap(
      fakeRun({
        'is-connected --list': killedWithCode,
        'is-connected audio-record': killedWithCode
      })
    ),
    { name: 'capy', connected: null },
    'killed is never an answer'
  )
  const throwing = () => {
    throw new Error('spawn failed')
  }
  t.alike(await inSnap(throwing), { name: 'capy', connected: null }, 'execFile threw')
})

test('keychainHeld: the command while a snap’s keychain plug is off', (t) => {
  const held = snap.keychainHeld({ name: 'capy', connected: ['audio-record', 'camera'] })
  t.alike(held, { name: 'capy', command: 'sudo snap connect capy:password-manager-service' })
  t.alike(
    snap.keychainHeld({ name: 'capy_beta', connected: [] }),
    { name: 'capy_beta', command: 'sudo snap connect capy_beta:password-manager-service' },
    'a second install'
  )
  t.alike(
    snap.keychainHeld({ name: 'capy', connected: null })?.name,
    'capy',
    'snapctl couldn’t say: main already said there is no keychain'
  )
  t.is(snap.keychainHeld({ name: 'capy', connected: ['password-manager-service'] }), null)
  t.is(snap.keychainHeld(null), null, 'not a snap')
  t.is(snap.keychainHeld('capy'), null, 'not an answer')
  t.is(snap.keychainHeld({ connected: [] }), null, 'no name')
  t.is(snap.keychainHeld({ name: 'capy; rm -rf ~', connected: [] }), null, 'not a snap’s name')
})

test('access: the plugs it asks about', (t) => {
  t.alike(main.PLUGS, ['audio-record', 'camera', 'password-manager-service'])
  t.is(snap.KEYCHAIN_PLUG, main.PLUGS[2], 'the window and main name the same plug')
})

// The real execFile, out of any snap: snapctl isn't there (a Mac) or refuses outside a snap (a
// Linux with snapd), so it can't say. Node only: Bare has no child_process
const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

test('access: the real snapctl, outside a snap, can’t say', { skip: isBare }, async (t) => {
  t.is(await main.access(), null, 'by default: not a packaged snap')
  t.alike(await main.access({ platform: 'linux', packaged: true, env: SNAP_ENV }), {
    name: 'capy',
    connected: null
  })
})
