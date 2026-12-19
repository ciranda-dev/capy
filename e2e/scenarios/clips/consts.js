const ROOM = (h) => `Clips ${h.tag}`
const AFTER = 'That was the video message'
const THEIRS = '#pane-chat .bubble--clip:not(.bubble--mine) .clip'
const MINE = '#pane-chat .bubble--clip.bubble--mine .clip'
const BUTTON = '#pane-chat form.composer .composer__video'
const PANEL = '#pane-chat .recorder'
const PHOTOS = '#pane-chat .bubble--files[data-id] .files-cell'
const MAX_CLIP = 10e6
const LEAST_SECONDS = 30
const MINE_CLIP = (id) => `#pane-chat .bubble--mine .clip[data-clip="${id}"]`
const THEIRS_CLIP = (id) => `#pane-chat .bubble--clip:not(.bubble--mine) .clip[data-clip="${id}"]`

module.exports = {
  ROOM,
  AFTER,
  THEIRS,
  MINE,
  BUTTON,
  PANEL,
  PHOTOS,
  MAX_CLIP,
  LEAST_SECONDS,
  MINE_CLIP,
  THEIRS_CLIP
}
