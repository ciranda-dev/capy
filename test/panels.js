const test = require('brittle')
const fs = require('fs')
const path = require('path')

// The composer's panels, one open at a time (renderer/js/views/chat/panels.js): an ES module with
// no imports, read and evaluated here as test/zoom.js does, a fresh copy for each test
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'chat', 'panels.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')

function fresh() {
  // eslint-disable-next-line no-new-func
  return new Function(SOURCE + '\nreturn { addPanel, claim }')()
}

// A panel that is open or not, holds or not, and counts how often it was closed
function panel({ open = false, holds } = {}) {
  const state = { open, closed: 0 }
  state.spec = {
    isOpen: () => state.open,
    close: () => {
      state.closed++
      state.open = false
    }
  }
  if (holds !== undefined) state.spec.holds = () => holds
  return state
}

test('opening one closes the other: the picker, then the camera', (t) => {
  const p = fresh()
  const picker = panel({ open: true })
  const camera = panel({ holds: false })
  p.addPanel('picker', picker.spec)
  p.addPanel('camera', camera.spec)
  t.is(p.claim('camera'), null, 'the camera may open')
  t.is(picker.closed, 1, 'the picker closed')
  t.is(picker.open, false)
  t.is(camera.closed, 0, 'the camera, not open, is left alone')
})

test('and the camera, then the picker (the bug: both stayed open)', (t) => {
  const p = fresh()
  const picker = panel()
  const camera = panel({ open: true, holds: false })
  p.addPanel('picker', picker.spec)
  p.addPanel('camera', camera.spec)
  t.is(p.claim('picker'), null)
  t.is(camera.closed, 1, 'the camera closed, as its Cancel does')
  t.is(picker.closed, 0)
})

test('a panel never closes itself, and nothing open closes nothing', (t) => {
  const p = fresh()
  const picker = panel({ open: true })
  const camera = panel()
  p.addPanel('picker', picker.spec)
  p.addPanel('camera', camera.spec)
  t.is(p.claim('picker'), null)
  t.is(picker.closed, 0, 'the picker asking for its own place stays as it is')
  t.is(camera.closed, 0)
})

test('what is no panel (Attach, a voice message) closes the open one', (t) => {
  const p = fresh()
  const picker = panel({ open: true })
  const camera = panel({ holds: false })
  p.addPanel('picker', picker.spec)
  p.addPanel('camera', camera.spec)
  t.is(p.claim('attach'), null)
  t.is(picker.closed, 1)
  camera.open = true
  t.is(p.claim('voice'), null)
  t.is(camera.closed, 1)
})

test('a video message recording or waiting for Send keeps its panel, and nothing opens', (t) => {
  const p = fresh()
  const picker = panel()
  const camera = panel({ open: true, holds: true })
  p.addPanel('picker', picker.spec)
  p.addPanel('camera', camera.spec)
  t.is(p.claim('picker'), 'camera', 'the one that holds is named')
  t.is(camera.closed, 0, 'the recording is not thrown away')
  t.is(camera.open, true)
  t.is(p.claim('voice'), 'camera')
  t.is(p.claim('attach'), 'camera')
  t.is(camera.closed, 0)
})

test('one that holds closes nothing at all, not even another open one', (t) => {
  const p = fresh()
  const first = panel({ open: true })
  const holder = panel({ open: true, holds: true })
  p.addPanel('first', first.spec)
  p.addPanel('holder', holder.spec)
  t.is(p.claim('picker'), 'holder')
  t.is(first.closed, 0, 'checked before anything closes')
})

test('a panel that holds only while open: closed, it is no obstacle', (t) => {
  const p = fresh()
  const camera = panel({ open: false, holds: true })
  const picker = panel()
  p.addPanel('camera', camera.spec)
  p.addPanel('picker', picker.spec)
  t.is(p.claim('picker'), null)
  t.is(camera.closed, 0)
})

test('a panel added again under its name replaces the first', (t) => {
  const p = fresh()
  const old = panel({ open: true })
  const now = panel({ open: true })
  p.addPanel('picker', old.spec)
  p.addPanel('picker', now.spec)
  t.is(p.claim('camera'), null)
  t.is(old.closed, 0)
  t.is(now.closed, 1)
})
