export function splitWords(text) {
  return String(text)
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((token) => token.replace(/^\d+[.):-]?/, '').replace(/[^a-z]/g, ''))
    .filter(Boolean)
}
