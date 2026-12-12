const MAX = 160

/** Trims a meta description to the ~160 characters search results show, at a word boundary. */
export function fitMetaDescription(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= MAX) return clean
  const cut = clean.slice(0, MAX - 1)
  const space = cut.lastIndexOf(' ')
  const head = space > MAX / 2 ? cut.slice(0, space) : Array.from(clean).slice(0, MAX - 1).join('')
  return `${head.replace(/[\s,.;:—–-]+$/, '')}…`
}
