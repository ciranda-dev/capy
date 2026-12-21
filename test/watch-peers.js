const test = require('brittle')
const { capy } = require('../package.json')

test("the watch's blind peers keep the rooms and forward no phone push", (t) => {
  t.ok(Array.isArray(capy.watchPeers))
  for (const key of capy.watchPeers) {
    t.ok(capy.blindPeers.includes(key), `${key} is in blindPeers, so the worker takes it`)
    t.absent(capy.pushPeers.includes(key), `${key} is not in pushPeers`)
  }
})
