export const REASONS = ['spam', 'harassment', 'hate', 'violence', 'sexual', 'other']

const KEY = /^[0-9a-f]{64}$/

export function mayReportMessage(room, message) {
  if (!room || !message || room.secure || room.banned) return false
  if (message.mine || message.verified !== true) return false
  if (message.deleted || message.locked || message.refused) return false
  if (message.left || message.renamed !== undefined || message.pictured !== undefined) return false
  if (message.joined || message.removed) return false
  if (message.asking !== undefined) return false
  if (message.recordingRule !== undefined) return false
  if (message.meeting) return false
  return typeof message.from === 'string' && KEY.test(message.from)
}

export function mayReportPerson(room, member) {
  if (!room || !member || member.me || member.banned || room.secure || room.banned) return false
  return typeof member.key === 'string' && KEY.test(member.key)
}
