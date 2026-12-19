// Words as a person pastes them. The window never has the word list: the worker checks
// the words, once, when Restore is pressed, and nothing here says which ones are on it.

// "1. orbit 2) maple, velvet" → ['orbit', 'maple', 'velvet']
export function splitWords(text) {
  return String(text)
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((token) => token.replace(/^\d+[.):-]?/, '').replace(/[^a-z]/g, ''))
    .filter(Boolean)
}
