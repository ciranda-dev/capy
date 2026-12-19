// Native notifications, kept until closed
const { Notification } = require('electron')

const notifications = new Set() // kept until closed, or their events stop firing

// it opens the window on a click, even in Do not disturb, since it isn't news from a room
function say(title, body, show) {
  if (!Notification.isSupported()) return
  const notification = new Notification({
    title: String(title).slice(0, 120),
    body: String(body).slice(0, 300),
    silent: true
  })
  notifications.add(notification)
  const forget = () => notifications.delete(notification)
  notification.on('click', () => {
    forget()
    show()
  })
  notification.on('close', forget)
  notification.show()
}

function roomNotice(options, roomId, { show, command, t }) {
  const notification = new Notification({
    title: String(options.title || 'Capy').slice(0, 120),
    body: String(options.body || '').slice(0, 300),
    silent: !!options.silent,
    hasReply: !!roomId,
    replyPlaceholder: t('Reply'),
    actions: roomId ? [{ type: 'button', text: t('Mark as read') }] : []
  })
  notification.roomId = roomId
  notifications.add(notification)
  const forget = () => notifications.delete(notification)
  notification.on('click', () => {
    forget()
    show()
    if (roomId) command({ type: 'open-room', roomId })
  })
  notification.on('reply', (evt, text) => {
    forget()
    if (roomId && typeof text === 'string' && text.trim()) {
      command({ type: 'reply', roomId, text: text.slice(0, 4096) })
    }
  })
  notification.on('action', (evt, index) => {
    forget()
    if (roomId && index === 0) command({ type: 'mark-read', roomId })
  })
  notification.on('close', forget)
  notification.show()
}

// Electron's close() takes a delivered one away too
function closeNotifications() {
  for (const notification of [...notifications]) {
    notifications.delete(notification)
    notification.close()
  }
}

function lockedNotice(options, show) {
  const notification = new Notification({ title: 'Capy', body: '', silent: !!options.silent })
  notifications.add(notification)
  const forget = () => notifications.delete(notification)
  notification.on('click', () => {
    forget()
    show()
  })
  notification.on('close', forget)
  notification.show()
}

function remind(options, roomId, meeting, { show, command, t }) {
  // null for none (the minute after a denial)
  const join = options.join === null ? null : String(options.join || t('Join')).slice(0, 40)
  const notification = new Notification({
    title: String(options.title || 'Capy').slice(0, 120),
    body: String(options.body || '').slice(0, 300),
    silent: !!options.silent,
    actions: join === null ? [] : [{ type: 'button', text: join }]
  })
  notifications.add(notification)
  const forget = () => notifications.delete(notification)
  notification.on('click', () => {
    forget()
    show()
    command({ type: 'open-meeting', roomId, ...meeting })
  })
  notification.on('action', (evt, index) => {
    forget()
    show()
    if (index === 0) command({ type: 'join-meeting', roomId, ...meeting })
  })
  notification.on('close', forget)
  notification.show()
}

function askNotice(options, roomId, { show, command }) {
  const notification = new Notification({
    title: String(options.title || 'Capy').slice(0, 120),
    body: String(options.body || '').slice(0, 300),
    silent: !!options.silent
  })
  notifications.add(notification)
  const forget = () => notifications.delete(notification)
  notification.on('click', () => {
    forget()
    show()
    command({ type: 'open-call', roomId })
  })
  notification.on('close', forget)
  notification.show()
}

function meetingOf(value) {
  if (!value || typeof value !== 'object') return null
  const { meetingId, occurrence } = value
  if (typeof meetingId !== 'string' || !/^\d{15}-[0-9a-f]{8}$/.test(meetingId)) return null
  if (typeof occurrence !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(occurrence)) return null
  return { meetingId, occurrence }
}

function clearRoom(roomId) {
  for (const notification of [...notifications]) {
    if (notification.roomId !== roomId) continue
    notifications.delete(notification)
    notification.close()
  }
}

module.exports = {
  say,
  roomNotice,
  closeNotifications,
  lockedNotice,
  remind,
  askNotice,
  meetingOf,
  clearRoom
}
