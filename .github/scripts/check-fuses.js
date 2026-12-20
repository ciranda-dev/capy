const { FuseV1Options, getCurrentFuseWire } = require('@electron/fuses')
const { FuseState } = require('@electron/fuses/dist/constants')

const OFF = ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments']

const app = process.argv[2]
getCurrentFuseWire(app).then((wire) => {
  const on = OFF.filter((name) => wire[FuseV1Options[name]] !== FuseState.DISABLE)
  if (on.length > 0) {
    console.error(`Still on in ${app}: ${on.join(', ')}`)
    process.exit(1)
  }
  console.log(`Off in ${app}: ${OFF.join(', ')}`)
})
