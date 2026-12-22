import { lockSetting } from './lock.js'

const KEY = 'capy:settings'

const DEFAULTS = {
  readReceipts: true,
  typing: true,
  online: true,
  // a key of its own: the old linkPreviews was stored true on every device whether set or not
  linkPreviewsOn: false,
  askBeforeLinks: true,
  downloads: true,
  lock: null,
  touchIdLock: false,
  viewerHint: false,
  privacyScreen: false,
  privacyAway: false,
  privacyBackground: false,
  privacyShare: false,
  micId: '',
  cameraId: '',
  speakerId: '',
  noiseSuppression: true,
  joinWithMic: true,
  joinWithCamera: false,
  audioOnly: false,
  muteShortcut: null,
  pushToTalk: false,
  talkKey: null,
  shareSound: false,
  cameraMode: 'video',
  sendAsSeen: true,
  transcribe: true,
  roomVoices: [],
  roomHeard: [],
  voiceNames: {},
  speechLanguage: 'auto',
  asrModel: '',
  autoMinutes: true,
  llmModel: '',
  suggestFindings: true,
  suggestAgenda: true,
  suggestQuestions: true,
  catchUp: true,
  autoScroll: true,
  marksHint: false,
  captions: false,
  captionLanguage: 'off',
  translateTo: '',
  readAloudSpeed: 1,
  readAloudVoices: {},
  readAloudHere: false,
  notifications: true,
  sound: true,
  previews: true,
  dockBadge: true,
  keepInTray: true,
  mentions: true,
  dnd: false,
  dndBeforeBusy: null,
  meetingReminder: '10',
  autoErrorReports: false,
  theme: 'dark',
  accent: 0,
  language: 'en',
  languageAuto: false,
  sidebarCollapsed: false,
  callInsights: true,
  mutedRooms: [],
  pinnedRooms: [],
  collapsedGroups: [],
  lastRoom: null,
  lastRead: {},
  roomPrefsMigrated: {},
  threadRead: {},
  backupChecked: {},
  nudges: {},
  wordsShown: {},
  decisionConflicts: {},
  stillTrueAsked: {},
  commentsSeen: {},
  tourDone: false,
  emojiTone: 0,
  recentEmoji: ['🔥', '😂', '👀', '🙏', '❤️', '👍', '🎉', '🤝'],
  recentGifs: {}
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

export function onChange(key, fn) {
  if (!listeners.has(key)) listeners.set(key, new Set())
  listeners.get(key).add(fn)
  return () => listeners.get(key).delete(fn)
}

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
