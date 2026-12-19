// The words and selectors of the privacy scenario
const ROOM = (h) => `Privacy ${h.tag}`
const SECRET = 'the secret'
const SECOND = 'we can talk about the budget after lunch'
const FROM_BRUNO = 'meet me by the river at noon'
const LONG =
  'we need to go over everything that happened this quarter, the hiring plan, the budget for the offsite, the roadmap for next year and what we promised the customers last week'
const EMOJI = 'great work 🎉🎉 see you at the 🍕 party 😀👍'
const LINK = 'read https://example.com/docs/privacy-screen?ref=capy&x=1 before the call'
const REPLY = 'sure, noon works for me too'
const TICKS = ['first tick while it is on', 'second tick while it is on']
const COMPOSER = '#pane-chat form.composer'
const THEIRS = '#pane-chat .group:not(.group--mine) .bubble__text'
const PHOTO = '#pane-chat .files-cell:not(.files-cell--video)'
const VIDEO = '#pane-chat .files-cell--video'
const MEETING = 'Budget secrets'
const TASK = 'buy the secret apples'
const TASKS = '#pane-chat aside.tasks'
const MEMBERS = '#pane-chat .chat-header__actions'
const ROW = 'aside.members:not(.tasks):not(.ask) .member:has(.avatar--photo)'
const HIS_ROW = 'aside.members:not(.tasks):not(.ask) .member--opens'
const CARD = 'dialog.trust-modal--person[open]'
const STATUS = 'back on monday, ask me later'

module.exports = {
  ROOM,
  SECRET,
  SECOND,
  FROM_BRUNO,
  LONG,
  EMOJI,
  LINK,
  REPLY,
  TICKS,
  COMPOSER,
  THEIRS,
  PHOTO,
  VIDEO,
  MEETING,
  TASK,
  TASKS,
  MEMBERS,
  ROW,
  HIS_ROW,
  CARD,
  STATUS
}
