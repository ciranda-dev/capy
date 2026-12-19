// Settings of this device, kept in localStorage. Storage can be missing or throw (a private
// window, cleared site data), so every read falls back to the defaults.
import { lockSetting } from './lock.js'

const KEY = 'capy:settings'

const DEFAULTS = {
  // Privacy & security: the worker gets these as { type: 'privacy' }
  readReceipts: true,
  typing: true,
  // Online status is now the Invisible status (the account's, status.js): a device that had this switch off takes
  // Invisible once, then this goes back on. The worker still obeys it (an older window's), so it is still sent
  online: true,
  // Link previews: this device's worker fetches a typed link's page for its card, so the site sees this computer's
  // address: off until its person turns it on. It has a key of its own because the old `linkPreviews` was stored as true
  // by every device whether or not its person touched it (set() keeps every value)
  linkPreviewsOn: false,
  // Ask before opening links: a link from a message opens in the browser only once its person says so in "Open this
  // link?" (ui/link-ask.js), whose "Don't ask again" turns this off
  askBeforeLinks: true,
  // Download automatically: what a message carries comes by itself; off, only the text, the stickers and GIFs of up
  // to 8 MB do, and everything else waits for its Download (the worker's lib/fetching.js enforces it). Kept per device:
  // it's about this disk
  downloads: true,
  // Lock Capy: 'off' | 'touchid' | 'pin', null until picked. An older Capy's `touchIdLock` is read in its place
  // (lockSetting) and kept in step with it. A PIN that is set locks whatever this says (its record is main's)
  lock: null,
  touchIdLock: false,
  // The photo viewer's one-time hint about scrolling, pinching and dragging: seen on this device
  viewerHint: false,
  // The privacy screen: the eye in the sidebar turns it on and off, and it stays on until it is turned off. The three
  // below turn it on by themselves
  privacyScreen: false,
  privacyAway: false,
  privacyBackground: false,
  privacyShare: false,
  // Audio & video: the devices calls use, '' for the system default (media/devices.js)
  micId: '',
  cameraId: '',
  speakerId: '',
  joinWithMic: true, // how the lobby starts: the last choice you joined with
  joinWithCamera: false,
  cameraMode: 'video', // the composer's camera panel opens as it was last used: 'photo' | 'video'
  // A photo or a video message from a camera that faces you goes as the panel shows it, a mirror; off, as the camera
  // sees it. Calls are the same either way
  sendAsSeen: true,
  // voiceFilter, stutterSmooth and voiceFilterLive kept by an older Capy are read by nothing: voice messages and
  // calls go as recorded
  // Notes & AI
  transcribe: true, // transcribe my voice in calls
  speechLanguage: 'auto', // the language I speak (Whisper's code, or 'auto')
  asrModel: '', // the model picked for transcription, '' until one is downloaded
  autoMinutes: true, // write my own minutes when a call ends (js/after-call.js)
  llmModel: '', // the model picked for the minutes, '' until one is downloaded
  // What the AI finds in a call on this computer, each shown as a suggestion that a click adds
  suggestFindings: true, // decisions and tasks in the talk, while the call goes on and in its notes
  suggestAgenda: true, // which agenda item the talk is on
  suggestQuestions: true, // the questions nobody answered, when the call is over
  catchUp: true, // "Catch me up" when I join a call that has been going a while
  // The call's live transcript (and its Messages tab) follows the newest line while you are at its bottom; off, it
  // never scrolls by itself and a chip counts the new lines
  autoScroll: true,
  // The call bar's Decision and Task buttons were pointed out once, in a first call
  marksHint: false,
  captions: false, // live captions over the call's stage
  captionLanguage: 'off', // translate captions to this language, or 'off' for as said
  // a message's Translate goes into this language, '' for the app's (chat/translate.js)
  translateTo: '',
  // Notifications
  notifications: true,
  sound: true,
  previews: true,
  dockBadge: true,
  keepInTray: true, // Windows and Linux: closing the window leaves Capy in the tray
  mentions: true,
  dnd: false,
  dndBeforeBusy: null, // what Do not disturb was before Busy turned it on, null while not Busy
  meetingReminder: '10', // minutes before a meeting: 'off', '0', '5', '10' or '15'
  // Help & feedback: error reports go only when you send them, unless this is on
  autoErrorReports: false,
  // Appearance (js/look.js) and language (js/i18n.js): theme 'dark' | 'light' | 'system', accent 0-4 (the looks),
  // language 'en' | 'pt-BR' | 'es' | 'ar' (a change applies at once, in place)
  theme: 'dark',
  accent: 0,
  language: 'en',
  languageAuto: false, // "Match my computer": the language follows the system's (js/i18n.js)
  // Layout and per-room state
  sidebarCollapsed: false,
  callInsights: true, // the live insights beside a call
  // mutedRooms, pinnedRooms and lastRead follow the account: they stay here as its cache, for the sidebar's first
  // paint (chat/state.js followAccount)
  mutedRooms: [],
  pinnedRooms: [], // room ids at the top of the sidebar, the most recently pinned first
  lastRoom: null,
  lastRead: {}, // room id -> id of the newest message seen in that room
  roomPrefsMigrated: {}, // identity key -> this window's own pins, mutes and reads went to it
  threadRead: {}, // room id -> { id of a thread's first message -> its newest reply seen }
  backupChecked: {}, // identity key -> when its 24 words were last checked (three typed)
  // the path after the first run, per identity (js/reminders.js): the sidebar's cards that ask to save the words, lock
  // Capy and add a device, and when Recovery words last showed them
  nudges: {},
  wordsShown: {},
  tourDone: false, // the first-run guided tour
  emojiTone: 0, // the skin tone the picker applies: 0 for the emoji's own, 1-5 for 👋🏻-👋🏿
  recentEmoji: ['🔥', '😂', '👀', '🙏', '❤️', '👍', '🎉', '🤝'],
  recentGifs: {} // identity key -> the GIFs it sent from this device (chat/gifs.js)
}

let values = load()
const listeners = new Map()

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}

export function get(key) {
  return key in values ? values[key] : DEFAULTS[key]
}

export function set(key, value) {
  values = { ...values, [key]: value }
  try {
    localStorage.setItem(KEY, JSON.stringify(values))
  } catch {}
  for (const fn of listeners.get(key) || []) fn(value)
  for (const fn of listeners.get('*') || []) fn(key, value)
}

// Listen to one key, or '*' for all of them as (key, value)
export function onChange(key, fn) {
  if (!listeners.has(key)) listeners.set(key, new Set())
  listeners.get(key).add(fn)
  return () => listeners.get(key).delete(fn)
}

// The lock picked on this computer, an old Touch ID switch read as Touch ID (js/lock.js)
export function lock() {
  return lockSetting({ lock: get('lock'), touchIdLock: get('touchIdLock') })
}

export function setLock(method) {
  set('lock', method)
  set('touchIdLock', method === 'touchid')
}

export function privacy() {
  return {
    readReceipts: get('readReceipts'),
    typing: get('typing'),
    online: get('online'),
    linkPreviews: get('linkPreviewsOn') === true,
    downloads: get('downloads') !== false
  }
}
