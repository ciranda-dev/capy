// How long something ran, said the same way everywhere a call's length shows (the recap, the
// call's card, its notes, the Meetings panel): "under a minute" only when it was, else the
// minutes rounded to the nearest one (a call of 14 min 40 s is "15 min"), and hours past 60
import { t } from '../i18n.js'

export function lengthOf(ms) {
  if (!Number.isFinite(ms) || ms < 60000) return t('under a minute')
  const total = Math.round(ms / 60000)
  if (total < 60) return t('{count} min', { count: total })
  return t('{hours} h {minutes} min', { hours: Math.floor(total / 60), minutes: total % 60 })
}
