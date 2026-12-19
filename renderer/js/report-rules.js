// What may be reported to a room's owner and admins, the desktop's twin of the phone's
// src/screens/rooms/lib/reportRules.ts. The worker decides it again (capy-worker's reports.js,
// Account#report), so these only keep a screen from offering what it would refuse. No imports, so
// test/report-rules.js runs it under Node as test/limits.js runs limits.js; each reason's words are
// ui/report-abuse.js's reasonLabel.

// The worker's reasons (reports.REASONS), in the order the dialog lists them
export const REASONS = ['spam', 'harassment', 'hate', 'violence', 'sexual', 'other']

const KEY = /^[0-9a-f]{64}$/

// Whether a message may be reported: someone else's, signed by them (so the report names who wrote
// it), still there and readable here, an ordinary message (not a line Capy writes, nor a meeting's
// card), in an open room you're still in. A secure room keeps nothing but its chat and has no key
// box to seal a report with
export function mayReportMessage(room, message) {
  if (!room || !message || room.secure || room.banned) return false
  if (message.mine || message.verified !== true) return false
  if (message.deleted || message.locked || message.refused) return false
  if (message.left || message.renamed !== undefined || message.pictured !== undefined) return false
  if (message.asking !== undefined) return false // Ask to join turned on or off
  if (message.recordingRule !== undefined) return false // who can record calls changed
  if (message.meeting) return false
  return typeof message.from === 'string' && KEY.test(message.from)
}

// Whether a person may be reported from their card: someone else, still in an open room you're in
// (someone the room removed isn't in it for the worker)
export function mayReportPerson(room, member) {
  if (!room || !member || member.me || member.banned || room.secure || room.banned) return false
  return typeof member.key === 'string' && KEY.test(member.key)
}
