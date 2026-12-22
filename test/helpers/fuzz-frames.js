const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = 'f'.repeat(64)
const CALL = 'call-1'
const NOW = Date.UTC(2026, 9, 23, 15, 0)

const who = (key) => ({ key, name: 'Bo', tag: 'bbbb', look: 2, me: key === ME })
const el = () => document.createElement('div')

function messageOf(i, extra = {}) {
  const at = NOW - 3600000 + i * 60000
  return {
    id: at + '-' + i,
    at,
    from: i % 2 ? BO : ME,
    mine: i % 2 === 0,
    text: 'line ' + i,
    ...extra
  }
}

function frames() {
  return {
    rooms: {
      type: 'rooms',
      rooms: [
        { id: ROOM, name: 'Room', invite: 'invite', info: { at: NOW, joined: NOW - 86400000 } }
      ]
    },
    members: {
      type: 'members',
      roomId: ROOM,
      members: [
        { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, online: true, role: 'owner' },
        {
          key: BO,
          name: 'Bo',
          tag: 'bbbb',
          look: 2,
          online: true,
          status: 'busy',
          role: 'admin',
          runs: true
        }
      ]
    },
    flooding: {
      type: 'writer-flooding',
      roomId: ROOM,
      key: 'c'.repeat(64),
      reason: 'flooding',
      identity: BO
    },
    messages: {
      type: 'messages',
      roomId: ROOM,
      messages: [
        messageOf(1),
        messageOf(2, { reply: messageOf(1).id, mentionsMe: true }),
        messageOf(3, { sticker: 'capy-wave' }),
        messageOf(4, {
          files: [
            { id: 'f1', name: 'photo.png', type: 'image/png', size: 2048, width: 10, height: 10 }
          ]
        }),
        messageOf(5, {
          preview: {
            url: 'https://example.com',
            title: 'Example',
            description: 'A page',
            siteName: 'ex'
          }
        }),
        messageOf(6, { thread: messageOf(1).id }),
        messageOf(7, { deleted: true, text: '' }),
        messageOf(8, { left: true }),
        messageOf(9, { renamed: 'New name' })
      ]
    },
    typing: { type: 'typing', roomId: ROOM, keys: [BO] },
    receipts: { type: 'receipts', roomId: ROOM, receipts: { [BO]: messageOf(3).id } },
    delivered: { type: 'delivered', roomId: ROOM, delivered: { [BO]: messageOf(4).id } },
    reactions: {
      type: 'reactions',
      roomId: ROOM,
      reactions: { [messageOf(1).id]: [{ emoji: '👍', count: 2, keys: [ME, BO], mine: true }] }
    },
    pins: {
      type: 'pins',
      roomId: ROOM,
      pins: [{ id: messageOf(2).id, text: 'pinned', from: BO, at: NOW, by: ME }]
    },
    tasks: {
      type: 'tasks',
      roomId: ROOM,
      tasks: [
        {
          id: 't1',
          title: 'Write it',
          owner: BO,
          due: '2026-10-30',
          dueAt: NOW + 86400000,
          done: false,
          callId: CALL,
          by: ME
        },
        { id: 't2', title: 'Done one', owner: ME, done: true, by: BO }
      ]
    },
    calls: {
      type: 'calls',
      roomId: ROOM,
      calls: [
        {
          id: CALL,
          startedAt: NOW - 1800000,
          endedAt: NOW - 600000,
          people: [ME, BO],
          segments: 3,
          minutes: { title: 'Sync', summary: 'We met' },
          recap: {
            title: 'Sync',
            people: [ME, BO],
            lengthMs: 1200000,
            plannedMin: 30,
            decisions: [{ text: 'Ship it' }],
            tasks: [{ title: 'Write it', owner: BO }],
            checks: [{ text: 'Check', done: false }],
            undiscussed: [{ title: 'Later' }]
          }
        }
      ]
    },
    call: {
      type: 'call',
      roomId: ROOM,
      callId: CALL,
      callMs: 60000,
      people: [
        { key: ME, me: true, ms: 1000, speaking: false },
        { key: BO, ms: 2000, speaking: true, moveOn: { item: 0, since: NOW } }
      ]
    },
    meetings: {
      type: 'meetings',
      roomId: ROOM,
      meetings: [
        {
          id: 'm1',
          title: 'Standup',
          kind: 'standup',
          start: NOW + 3600000,
          end: NOW + 5400000,
          zone: 'UTC',
          repeat: { every: 'week', days: [1, 3, 5] },
          agenda: [{ title: 'News', minutes: 5, owner: ME }],
          rsvp: { [ME]: 'yes', [BO]: 'maybe' },
          by: ME
        }
      ]
    },
    upcoming: {
      type: 'upcoming',
      ref: 'upcoming',
      items: [
        {
          roomId: ROOM,
          meetingId: 'm1',
          occurrence: '2026-10-23',
          title: 'Standup',
          start: NOW + 3600000,
          end: NOW + 5400000,
          answer: 'yes'
        }
      ]
    },
    poll: {
      type: 'poll',
      roomId: ROOM,
      poll: {
        id: 'p1',
        callId: CALL,
        kind: 'poll',
        question: 'Lunch?',
        options: ['Yes', 'No'],
        counts: [1, 1],
        votes: [
          { key: ME, v: 0 },
          { key: BO, v: 1 }
        ],
        total: 2,
        starter: ME,
        open: true
      }
    },
    questions: {
      type: 'questions',
      roomId: ROOM,
      callId: CALL,
      moderates: true,
      anonymous: true,
      questions: [
        {
          id: '1'.repeat(32),
          seq: 1,
          text: 'Why Friday?',
          momentMs: 1000,
          anon: false,
          by: BO,
          mine: false,
          votes: 2,
          voted: true,
          answered: true,
          answeredMs: 5000,
          hidden: false,
          pinned: true
        },
        {
          id: '2'.repeat(32),
          seq: 2,
          text: 'And the docs?',
          momentMs: 2000,
          anon: true,
          by: '',
          mine: true,
          votes: 0,
          voted: false,
          answered: false,
          answeredMs: null,
          hidden: true,
          pinned: false
        }
      ]
    },
    round: {
      type: 'round',
      roomId: ROOM,
      round: {
        gen: 1,
        turn: 0,
        order: [ME, BO],
        current: ME,
        paused: false,
        finished: false,
        secs: 60,
        elapsed: 1000,
        warnMs: 20000
      }
    },
    breakout: {
      type: 'breakout',
      roomId: ROOM,
      breakout: {
        seed: 1,
        secs: 300,
        elapsed: 1000,
        count: 2,
        warnMs: 30000,
        groups: [[ME], [BO]],
        mine: 0,
        ended: false
      }
    },
    agenda: {
      type: 'agenda',
      roomId: ROOM,
      callId: CALL,
      meeting: { id: 'm1', title: 'Standup' },
      agenda: {
        items: [
          { title: 'News', minutes: 5, owner: ME, spent: 60000 },
          { title: 'Plans', minutes: 10 }
        ],
        current: 0,
        since: NOW,
        by: ME,
        at: NOW
      }
    },
    checkins: {
      type: 'checkins',
      roomId: ROOM,
      entries: [
        {
          meetingId: 'm1',
          occurrence: '2026-10-23',
          key: BO,
          yesterday: 'Wrote it',
          today: 'Ship it',
          blockers: 'None',
          at: NOW,
          made: [false]
        }
      ],
      closed: []
    },
    devices: {
      type: 'devices',
      devices: [
        {
          key: ME,
          name: 'Mac',
          platform: 'darwin',
          at: NOW - 86400000,
          seen: NOW,
          opened: true,
          me: true
        },
        {
          key: BO,
          name: 'Old laptop',
          platform: 'linux',
          at: NOW - 864000000,
          seen: null,
          opened: false
        }
      ]
    },
    network: {
      type: 'network',
      status: 'open',
      reason: '',
      relay: false,
      version: 4,
      peers: 3,
      port: 49737,
      ip: '203.0.113.7',
      nat: 'consistent',
      dhtKey: 'k'.repeat(64),
      swarmKey: 's'.repeat(64),
      test: { at: NOW, asked: 4, answered: 4, rtt: 40 }
    },
    updateStatus: {
      type: 'update-status',
      version: '1.0.9',
      place: { kind: 'applications', path: '/Applications/Capy.app', writable: true, reason: '' },
      state: 'idle',
      next: null,
      progress: null,
      checkedAt: NOW,
      nextCheckAt: NOW + 3600000,
      peers: 2,
      peersAt: NOW,
      retryAt: null,
      error: null,
      held: null,
      stall: { stalled: false, since: null, step: null, retryAt: null, round: 0, last: null }
    },
    updateProgress: {
      type: 'update-progress',
      percent: 40,
      bytes: 4e7,
      total: 1e8,
      speed: 1e6,
      peers: 2
    },
    contacts: {
      type: 'contacts',
      contacts: [{ key: BO, name: 'Bo', tag: 'bbbb', look: 2, verified: false, blocked: false }]
    },
    canvas: {
      type: 'canvas',
      roomId: ROOM,
      boardId: CALL,
      elements: [
        {
          id: 'n1',
          data: { type: 'sticky', x: 10, y: 10, w: 120, h: 80, text: 'Idea' },
          at: NOW,
          by: BO
        },
        {
          id: 'a1',
          data: {
            type: 'arrow',
            points: [
              [0, 0],
              [50, 50]
            ],
            start: { id: 'n1' }
          },
          at: NOW,
          by: BO
        }
      ]
    },
    canvasLive: {
      type: 'canvas-live',
      roomId: ROOM,
      boardId: CALL,
      from: BO,
      cursor: { x: 20, y: 30, sel: ['n1'], laser: false }
    },
    roomFiles: {
      type: 'room-files',
      roomId: ROOM,
      tree: {
        id: 'root',
        name: '',
        folders: [
          {
            id: 'd1',
            name: 'Docs',
            folders: [],
            files: [
              { id: 'x1', name: 'a.pdf', size: 10, versions: [{ v: 1, by: BO, at: NOW, size: 10 }] }
            ]
          }
        ],
        files: [{ id: 'x2', name: 'b.txt', size: 3, by: ME, at: NOW }]
      },
      transfers: [{ id: 'x1', state: 'downloading', bytes: 5, total: 10 }],
      runs: []
    }
  }
}

function sendAll(app, list) {
  for (const message of Object.values(list)) app.frame(message)
}

module.exports = { ME, BO, ROOM, CALL, NOW, who, el, messageOf, frames, sendAll }
