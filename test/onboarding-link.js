const test = require('brittle')
const fs = require('fs')
const path = require('path')

// what the device flow's onboarding screens read out of what the worker says
// (renderer/js/views/onboarding/linking.js, an ES module with no imports, evaluated here as
// test/invite-link.js does with invite.js)
const FILE = path.join(__dirname, '..', 'renderer', 'js', 'views', 'onboarding', 'linking.js')
const SOURCE = fs.readFileSync(FILE, 'utf8').replace(/^export /gm, '')
// eslint-disable-next-line no-new-func
const linking = new Function(SOURCE + '\nreturn { platformName, deviceIcon, linkView, baseName }')()

test('a platform as the screen names it', (t) => {
  t.is(linking.platformName('darwin'), 'macOS')
  t.is(linking.platformName('win32'), 'Windows')
  t.is(linking.platformName('linux'), 'Linux')
  t.is(linking.platformName('ios'), 'iOS')
  t.is(linking.platformName('android'), 'Android')
  t.is(linking.platformName('freebsd'), 'freebsd', 'one Capy doesn’t know shows as it came')
  t.is(linking.platformName('a b'), '', 'unless it isn’t a short word')
  t.is(linking.platformName('toString'), 'toString', 'never a property of the table')
  t.is(linking.platformName(null), '')
  t.is(linking.deviceIcon('ios'), 'smartphone')
  t.is(linking.deviceIcon('android'), 'smartphone')
  t.is(linking.deviceIcon('darwin'), 'laptop')
  t.is(linking.deviceIcon(undefined), 'laptop')
})

test('each state of a link has one card', (t) => {
  // one step each: looking, found, asked there, accepted
  t.is(linking.linkView('asking'), 'look')
  t.is(linking.linkView('connecting'), 'found')
  t.is(linking.linkView('asked'), 'asked')
  for (const state of ['accepted', 'joining', 'done']) {
    t.is(linking.linkView(state), 'accepted')
  }
  for (const state of ['cantreach', 'declined', 'expired', 'used', 'two', 'cancelled', 'failed']) {
    t.is(linking.linkView(state), state)
  }
  t.is(linking.linkView('none'), null)
  t.is(linking.linkView(undefined), null)
})

test('a saved file by its name alone', (t) => {
  t.is(linking.baseName('/Users/lia/Documents/Capy recovery words.txt'), 'Capy recovery words.txt')
  t.is(linking.baseName('C:\\Users\\lia\\words.txt'), 'words.txt')
  t.is(linking.baseName('words.txt'), 'words.txt')
  t.is(linking.baseName(''), '')
  t.is(linking.baseName(null), '')
  t.is(linking.baseName('/a/' + 'x'.repeat(200)).length, 80)
})
