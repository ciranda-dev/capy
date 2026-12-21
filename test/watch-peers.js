const test = require('brittle')
const { capy } = require('../package.json')

test("the watch's blind peers keep the rooms and forward no phone push", (t) => {
  t.ok(Array.isArray(capy.watchPeers))
  for (const key of capy.watchPeers) {
    t.ok(capy.blindPeers.includes(key), `${key} must also be in blindPeers, or the worker drops it`)
    t.absent(capy.pushPeers.includes(key), `${key} must not be in pushPeers`)
  }
})
