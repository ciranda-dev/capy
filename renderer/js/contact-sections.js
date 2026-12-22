export function shownName(contact) {
  return contact.nickname || contact.name
}

export function peopleSections(list, query = '') {
  const words = query.trim().toLowerCase()
  const found = list
    .filter((contact) => matches(contact, words))
    .sort(
      (a, b) =>
        Number(b.online) - Number(a.online) ||
        (shownName(a) || a.tag).localeCompare(shownName(b) || b.tag)
    )
  const shown = found.filter((contact) => !contact.blocked)
  return {
    contacts: shown.filter((contact) => contact.state === 'mutual'),
    sent: shown.filter((contact) => contact.state === 'sent'),
    people: shown.filter((contact) => contact.state === null && knownBy(contact)),
    blocked: found.filter((contact) => contact.blocked)
  }
}

function knownBy(contact) {
  return contact.rooms.length > 0 || contact.orgs.length > 0
}

function matches(contact, words) {
  if (!words) return true
  return [contact.nickname, contact.name, contact.tag].some((text) =>
    text.toLowerCase().includes(words)
  )
}

export function canAddTo(room) {
  if (!room || room.name === null || room.banned) return false
  if (room.waiting || room.syncing || room.refused || room.broken) return false
  if (!room.secure) return true
  const me = [...room.members.values()].find((member) => member.me)
  return !!me && (me.owner === true || me.role === 'owner')
}

export function addableTo(list, room, query = '') {
  if (!canAddTo(room)) return []
  const words = query.trim().toLowerCase()
  return list.filter(
    (contact) =>
      matches(contact, words) &&
      (contact.state === 'mutual' || contact.orgs.length > 0) &&
      !contact.blocked &&
      !isIn(room, contact.key) &&
      !contact.adding.includes(room.id)
  )
}

function isIn(room, key) {
  const member = room.members.get(key)
  return !!member && !member.left
}

export function roomsFor(contact, rooms) {
  const shared = new Set(contact.rooms.map((room) => room.id))
  return rooms.filter(
    (room) =>
      canAddTo(room) &&
      !room.dm &&
      !shared.has(room.id) &&
      !isIn(room, contact.key) &&
      !contact.adding.includes(room.id)
  )
}
