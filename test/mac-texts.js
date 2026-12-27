const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleExecutable</key>
	<string>Electron</string>
	<key>NSBluetoothAlwaysUsageDescription</key>
	<string>This app needs access to Bluetooth</string>
	<key>NSBluetoothPeripheralUsageDescription</key>
	<string>This app needs access to Bluetooth</string>
	<key>NSCameraUsageDescription</key>
	<string>This app needs access to the camera</string>
</dict>
</plist>
`

test(
  'the Mac app asks for each permission in every language Capy speaks, and never for Bluetooth',
  { skip: isBare },
  (t) => {
    const fs = require('fs')
    const os = require('os')
    const path = require('path')
    const { USAGE, REGIONAL, write } = require('../scripts/mac-texts')

    const contentsWith = (folders) => {
      const contents = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-mac-texts-'))
      t.teardown(() => fs.rmSync(contents, { recursive: true, force: true }))
      fs.writeFileSync(path.join(contents, 'Info.plist'), PLIST)
      for (const name of folders) {
        fs.mkdirSync(path.join(contents, 'Resources', name), { recursive: true })
      }
      return contents
    }
    const i18n = path.join(__dirname, '..', 'renderer', 'js', 'i18n')
    const spoken = fs.readdirSync(i18n).map((file) => file.slice(0, -3).replaceAll('-', '_'))
    const contents = contentsWith(
      ['en', 'en_GB', 'sv', 'pt_PT', 'es_419', 'zh_TW', ...spoken].map((name) => name + '.lproj')
    )
    write(contents)

    const plist = fs.readFileSync(path.join(contents, 'Info.plist'), 'utf8')
    t.absent(/Bluetooth/.test(plist), 'no Bluetooth text')
    t.is(
      plist,
      PLIST.replace(/\s*<key>NSBluetooth[\s\S]*?Bluetooth<\/string>/g, ''),
      'the rest stays'
    )

    const strings = (name) => {
      const file = path.join(contents, 'Resources', name + '.lproj', 'InfoPlist.strings')
      if (!fs.existsSync(file)) return null
      const out = {}
      for (const [, key, value] of fs
        .readFileSync(file, 'utf8')
        .matchAll(/^"(\w+)" = (".*");$/gm)) {
        out[key] = JSON.parse(value)
      }
      return out
    }
    for (const name of ['en', 'en_GB', 'sv']) t.is(strings(name), null, name + ' keeps Info.plist')
    for (const name of ['pt_PT', 'es_419', 'zh_TW', ...spoken]) {
      const texts = strings(name)
      t.alike(Object.keys(texts), Object.keys(USAGE), name + ' has every text')
      for (const [key, english] of Object.entries(USAGE)) {
        t.ok(texts[key] && texts[key] !== english, name + ' ' + key + ' is translated')
      }
    }
    for (const [name, words] of Object.entries(REGIONAL)) {
      for (const [key, english] of Object.entries(USAGE)) {
        t.is(strings(name)[key], words[english], name + ' ' + key + ' is its own text')
      }
    }
    for (const key of Object.keys(USAGE)) {
      t.not(
        strings('pt_PT')[key],
        strings('pt_BR')[key],
        'pt_PT ' + key + ' is not the Brazilian one'
      )
    }
    t.ok(strings('pt_PT').NSCameraUsageDescription.includes('câmara'), 'in European Portuguese')
    t.ok(
      strings('es_419').NSMicrophoneUsageDescription.includes('escuchen'),
      'in Latin American Spanish'
    )
    const dictionary = {}
    for (const file of fs.readdirSync(i18n).filter((name) => name.endsWith('.js'))) {
      const source = fs
        .readFileSync(path.join(i18n, file), 'utf8')
        .replace('export default', 'return')
      const words = new Function(source)() // eslint-disable-line no-new-func
      const name = file.slice(0, -3).replaceAll('-', '_')
      dictionary[name] = words
      for (const [key, english] of Object.entries(USAGE)) {
        t.is(strings(name)[key], words[english], name + ' ' + key + ' comes from ' + file)
      }
    }
    for (const [name, base] of [
      ['pt_PT', 'pt_BR'],
      ['es_419', 'es']
    ]) {
      t.ok(
        strings(name).NSAudioCaptureUsageDescription.includes(dictionary[base]['Share sound']),
        name + ' names the button as the app shows it'
      )
    }
    t.ok(
      strings('pt_BR').NSCameraUsageDescription.includes('câmera'),
      'each text under its own key'
    )
    t.ok(/[ء-ي]/.test(strings('ar').NSMicrophoneUsageDescription), 'in Arabic')

    t.exception(
      () => write(contentsWith(['en.lproj', 'pt_BR.lproj', 'es.lproj'])),
      /no \w+\.lproj folder/,
      'a language with no folder stops the build'
    )
    const odd = contentsWith(['zh_TW', ...spoken].map((name) => name + '.lproj'))
    fs.writeFileSync(
      path.join(odd, 'Info.plist'),
      PLIST.replace('<string>This app needs access to Bluetooth</string>', '<string/>')
    )
    t.exception(() => write(odd), /Bluetooth/, 'and so does a Bluetooth text it can not take out')
  }
)
