// Sets or removes one boolean frontmatter key by editing only its own line.
// processFrontMatter re-writes the whole block (quotes, dates), which turns a
// one-flag change into a noisy diff.

// What the text editing needs from Obsidian, passed in so this file stays pure.
export interface FrontMatterTools {
  info: (content: string) => { exists: boolean; from: number; to: number }
  parse: (yaml: string) => unknown
}

// undefined = the key is absent.
export type Flag = boolean | undefined

const toMap = (parsed: unknown): Record<string, unknown> => {
  if (parsed === null || parsed === undefined || parsed === '') return {}
  if (typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('frontmatter is not a map')
  return parsed as Record<string, unknown>
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const without = (map: Record<string, unknown>, key: string): string =>
  JSON.stringify(Object.entries(map).filter(([k]) => k !== key))

// The content with `key` set to `next`, and the value it had. Throws, leaving the
// note alone, when the edit could touch anything else.
export function editFlag(
  content: string,
  key: string,
  next: Flag,
  { info, parse }: FrontMatterTools,
): { content: string; previous: Flag } {
  const eol = /^[^\n]*\r\n/.test(content) ? '\r\n' : '\n'
  const { exists, from, to } = info(content)
  if (!exists) {
    if (next === undefined) return { content, previous: undefined }
    return { content: `---${eol}${key}: ${String(next)}${eol}---${eol}${content}`, previous: undefined }
  }

  const block = content.slice(from, to)
  const before = toMap(parse(block))
  const current = before[key]
  if (current !== undefined && current !== null && typeof current !== 'boolean') {
    throw new Error(`"${key}" is not a checkbox value`)
  }
  const previous = typeof current === 'boolean' ? current : undefined

  // Lines with their line breaks, so every other line is carried over verbatim.
  const lines: string[] = block.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const keyRe = new RegExp(`^(?:${escapeRe(key)}|"${escapeRe(key)}"|'${escapeRe(key)}')[ \\t]*:(?:[ \\t]|\\r?\\n|$)`)
  const at = lines.map((l, i) => (keyRe.test(l) ? i : -1)).filter((i) => i >= 0)
  if (at.length > 1 || (key in before && at.length === 0)) throw new Error(`cannot locate "${key}"`)

  if (next === undefined) {
    if (at.length === 1) lines.splice(at[0], 1)
  } else if (at.length === 1) {
    const brk = /\r?\n$/.exec(lines[at[0]])
    lines[at[0]] = `${key}: ${String(next)}${brk ? brk[0] : ''}`
  } else {
    const last = lines.length - 1
    if (last >= 0 && !lines[last].endsWith('\n')) lines[last] += eol
    lines.push(`${key}: ${String(next)}${eol}`)
  }
  let edited = lines.join('')
  // Keep whatever separated the block from the closing "---".
  if (!block.endsWith('\n') && content.slice(to).match(/^\r?\n/)) edited = edited.replace(/\r?\n$/, '')

  const after = toMap(parse(edited))
  if (without(before, key) !== without(after, key) || after[key] !== next) {
    throw new Error('the edit would change other properties')
  }
  return { content: content.slice(0, from) + edited + content.slice(to), previous }
}
