const { FuseV1Options, getCurrentFuseWire } = require('@electron/fuses')
const { FuseState } = require('@electron/fuses/dist/constants')

const app = process.argv[2]
getCurrentFuseWire(app).then((wire) => {
  if (wire[FuseV1Options.RunAsNode] !== FuseState.DISABLE) {
    console.error(`RunAsNode is not off in ${app}`)
    process.exit(1)
  }
  console.log(`RunAsNode is off in ${app}`)
})
