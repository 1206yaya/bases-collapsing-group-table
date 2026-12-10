import { BasesEntry, BasesEntryGroup, BasesPropertyId, ListValue, NullValue, Value } from 'obsidian'

// Key for entries that have no (usable) groupBy value.
const NONE = '__bcgt_none__'

// A stand-in for a Bases group, built when list values are spread out. Only the
// members the renderers read (key / entries / hasKey) are provided.
const makeGroup = (key: Value | undefined, entries: BasesEntry[]): BasesEntryGroup =>
  ({ key, entries, hasKey: () => key !== undefined }) as unknown as BasesEntryGroup

// The non-empty elements of a list value, or null when `v` isn't a list.
const listItems = (v: Value | null): Value[] | null => {
  if (!(v instanceof ListValue)) return null
  const out: Value[] = []
  const seen = new Set<string>()
  for (let i = 0; i < v.length(); i++) {
    const item = v.get(i)
    if (!item || item instanceof NullValue) continue
    const s = item.toString().trim()
    if (!s || seen.has(s)) continue
    seen.add(s)
    out.push(item)
  }
  return out
}

interface ExplodeArgs {
  groups: BasesEntryGroup[]
  // The groupBy property (as a property id); null when it isn't known.
  groupBy: BasesPropertyId | null
  direction: 'ASC' | 'DESC'
  // All entries in the view's sort order, used to keep that order inside the
  // regrouped buckets.
  sorted: BasesEntry[]
}

// Multi-membership: when the groupBy property holds a LIST on some entry, put
// that entry into one group per list element (so a note with
// `[自然/海, 暮らし/食卓]` shows up under both branches) instead of a single
// group keyed by the whole list. Returns the original groups untouched when no
// entry has a list value, so non-list bases behave exactly as before.
export const explodeGroups = (args: ExplodeArgs): BasesEntryGroup[] => {
  const { groups, groupBy, direction, sorted } = args

  const valueOf = (entry: BasesEntry): Value | null => {
    if (!groupBy) return null
    try {
      return entry.getValue(groupBy)
    } catch {
      return null
    }
  }

  let anyList = false
  const buckets = new Map<string, { key: Value | undefined; entries: BasesEntry[] }>()
  const add = (k: string, key: Value | undefined, entry: BasesEntry): void => {
    let b = buckets.get(k)
    if (!b) {
      b = { key, entries: [] }
      buckets.set(k, b)
    }
    b.entries.push(entry)
  }

  for (const group of groups) {
    const groupKey = group.hasKey() && group.key ? group.key : undefined
    for (const entry of group.entries) {
      // Prefer the entry's own value; fall back to the group key in case the
      // groupBy property couldn't be read from the view config.
      const items = listItems(valueOf(entry)) ?? listItems(groupKey ?? null)
      if (items === null) {
        // Not a list: stay in the group Bases chose.
        add(groupKey ? groupKey.toString() : NONE, groupKey, entry)
        continue
      }
      anyList = true
      if (items.length === 0) add(NONE, undefined, entry)
      for (const item of items) add(item.toString().trim(), item, entry)
    }
  }
  if (!anyList) return groups

  const rank = new Map<BasesEntry, number>()
  sorted.forEach((e, i) => rank.set(e, i))
  const pos = (e: BasesEntry): number => rank.get(e) ?? Number.MAX_SAFE_INTEGER

  const keys = [...buckets.keys()].filter((k) => k !== NONE)
  keys.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  if (direction === 'DESC') keys.reverse()
  // Entries without a value go last, whatever the direction.
  if (buckets.has(NONE)) keys.push(NONE)

  return keys.map((k) => {
    const b = buckets.get(k)!
    // Array.prototype.sort is stable, so entries missing from `sorted` keep
    // their incoming order.
    b.entries.sort((x, y) => pos(x) - pos(y))
    return makeGroup(b.key, b.entries)
  })
}
