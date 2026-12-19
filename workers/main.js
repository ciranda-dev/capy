// Capy's Pear-end: the room worker lives in the capy-worker package, the one worker the desktop
// and the phone both run (hello-pear-worker's "shared cross-platform backend", the way
// hello-pear-react-native's workers/main.js is just require('hello-pear-worker')). Its own
// package.json#imports makes its require('pear-runtime') pear-mobile on a phone; nothing here
// changes per platform. electron/main.js spawns this file as '/workers/main.js'.
require('capy-worker')
