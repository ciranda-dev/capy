const fs = require('fs')
const path = require('path')

const USAGE = {
  NSMicrophoneUsageDescription:
    'Capy uses your microphone so the people in your rooms can hear you in calls.',
  NSAudioCaptureUsageDescription:
    'Capy shares the sound your computer plays when you share your screen with Share sound on.',
  NSCameraUsageDescription:
    'Capy uses your camera so the people in your rooms can see you in calls and video messages.',
  NSLocalNetworkUsageDescription:
    'Capy connects straight to the people in your rooms on the same network, and finds them there when there is no internet.'
}
const I18N = path.join(__dirname, '..', 'renderer', 'js', 'i18n')
// Electron ships these folders, and zh_TW, and a Mac set to one reads only it, falling back to English
const REGIONAL = {
  pt_PT: {
    'Capy uses your microphone so the people in your rooms can hear you in calls.':
      'O Capy usa o seu microfone para que as pessoas das suas salas ouçam a sua voz nas chamadas.',
    'Capy shares the sound your computer plays when you share your screen with Share sound on.':
      'O Capy partilha o som que o seu computador reproduz quando partilha o ecrã com «Compartilhar o som» ativado.',
    'Capy uses your camera so the people in your rooms can see you in calls and video messages.':
      'O Capy usa a sua câmara para que as pessoas das suas salas vejam a sua imagem nas chamadas e nas mensagens de vídeo.',
    'Capy connects straight to the people in your rooms on the same network, and finds them there when there is no internet.':
      'O Capy liga-se diretamente às pessoas das suas salas na mesma rede e encontra-as aí quando não há internet.'
  },
  es_419: {
    'Capy uses your microphone so the people in your rooms can hear you in calls.':
      'Capy usa tu micrófono para que las personas de tus salas te escuchen en las llamadas.',
    'Capy shares the sound your computer plays when you share your screen with Share sound on.':
      'Capy comparte el sonido que reproduce tu computadora cuando compartes la pantalla con Compartir el sonido activado.',
    'Capy uses your camera so the people in your rooms can see you in calls and video messages.':
      'Capy usa tu cámara para que las personas de tus salas te vean en las llamadas y en los mensajes de video.',
    'Capy connects straight to the people in your rooms on the same network, and finds them there when there is no internet.':
      'Capy se conecta directamente con las personas de tus salas en la misma red y las encuentra ahí cuando no hay internet.'
  }
}
// Electron's plist carries Bluetooth usage texts, and Capy never touches Bluetooth
const BLUETOOTH = /\s*<key>NSBluetooth\w*UsageDescription<\/key>\s*<string>[^<]*<\/string>/g

function languages() {
  const out = {}
  for (const file of fs.readdirSync(I18N)) {
    if (!file.endsWith('.js')) continue
    const at = path.join(I18N, file)
    const words = new Function(fs.readFileSync(at, 'utf8').replace('export default', 'return'))() // eslint-disable-line no-new-func
    out[file.slice(0, -3).replaceAll('-', '_')] = words
  }
  out.zh_TW = out.zh_CN
  for (const [name, words] of Object.entries(REGIONAL)) {
    if (out[name]) throw new Error(`${name} has a dictionary now: take it out of REGIONAL`)
    out[name] = words
  }
  return out
}

function stringsOf(name, words) {
  return Object.entries(USAGE)
    .map(([key, english]) => {
      if (!words[english]) throw new Error(`${name} has no translation for ${key}`)
      return `"${key}" = ${JSON.stringify(words[english])};\n`
    })
    .join('')
}

function write(contents) {
  const plist = path.join(contents, 'Info.plist')
  const kept = fs.readFileSync(plist, 'utf8').replace(BLUETOOTH, '')
  if (kept.includes('NSBluetooth')) throw new Error('Info.plist still has a Bluetooth usage text')
  fs.writeFileSync(plist, kept)
  const resources = path.join(contents, 'Resources')
  for (const [name, words] of Object.entries(languages())) {
    const folder = path.join(resources, name + '.lproj')
    if (!fs.existsSync(folder)) throw new Error(`no ${name}.lproj folder in ${resources}`)
    fs.writeFileSync(path.join(folder, 'InfoPlist.strings'), stringsOf(name, words))
  }
}

module.exports = { USAGE, REGIONAL, write }
