// AI tools (MCP): the rooms this computer shares with them, who reads and what they read, as the
// worker says (capy-worker's mcp-bridge). Off for every room until its person turns it on
import * as bus from './bus.js'

let state = { rooms: [], clients: [], reads: [] }
const listeners = new Set()

bus.on('ai-tools', ({ rooms, clients, reads }) => {
  state = { rooms, clients, reads }
  for (const fn of listeners) fn(state)
})

export function load() {
  bus.send('get-ai-tools')
}

export function current() {
  return state
}

export function isShared(roomId) {
  return state.rooms.includes(roomId)
}

export function share(roomId, on) {
  bus.send('set-ai-tools-room', { roomId, on })
}

export function stopAll() {
  bus.send('ai-tools-off')
}

export function onChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
