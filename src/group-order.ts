import { setIcon } from 'obsidian'

// The saved manual order: a flat list of fold keys (top groups and sub-groups
// alike). Siblings are compared by their position in it.
export const readGroupOrder = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : []

// Items named in `order` come first, in that order; the rest follow in their
// incoming order (so a group that appears later lands after the arranged ones).
// Returns `items` untouched when there is nothing to arrange.
export const sortByOrder = <T>(items: T[], keyOf: (item: T) => string, order: string[]): T[] => {
  if (order.length === 0 || items.length < 2) return items
  const rank = new Map<string, number>()
  order.forEach((k, i) => rank.set(k, i))
  const pos = (item: T): number => rank.get(keyOf(item)) ?? Number.MAX_SAFE_INTEGER
  // Array.prototype.sort is stable, so unranked items keep their order.
  return [...items].sort((a, b) => pos(a) - pos(b))
}

export interface GroupDrag {
  // Add a drag grip to `host` (inside the header) and make `header` a drop
  // target for its siblings.
  attach(header: HTMLElement, host: HTMLElement, key: string): void
}

interface GroupDragOptions {
  // The fold keys sharing a parent with `key`, in display order (incl. `key`).
  siblingsOf: (key: string) => string[]
  // Called with the siblings' new order after a drop.
  onReorder: (siblings: string[]) => void
}

// Drag-to-reorder for group headers. A header can only be dropped among its own
// siblings: moving it under another parent would mean rewriting the notes'
// groupBy values, which this does not do.
export const createGroupDrag = (opts: GroupDragOptions): GroupDrag => {
  let dragging: string | null = null
  let source: HTMLElement | null = null
  let marked: HTMLElement | null = null

  const unmark = (): void => {
    marked?.removeClass('bcgt-drop-before', 'bcgt-drop-after')
    marked = null
  }
  const isBefore = (header: HTMLElement, evt: DragEvent): boolean => {
    const rect = header.getBoundingClientRect()
    return evt.clientY < rect.top + rect.height / 2
  }
  const accepts = (key: string): boolean =>
    dragging !== null && dragging !== key && opts.siblingsOf(dragging).includes(key)

  return {
    attach(header, host, key) {
      const grip = host.createSpan({ cls: 'bcgt-drag-grip', attr: { draggable: 'true', 'aria-label': 'Drag to reorder' } })
      setIcon(grip, 'grip-vertical')
      // The grip never toggles the fold.
      grip.addEventListener('click', (evt) => evt.stopPropagation())
      grip.addEventListener('dragstart', (evt) => {
        evt.stopPropagation()
        dragging = key
        source = header
        header.addClass('bcgt-dragging')
        if (evt.dataTransfer) {
          evt.dataTransfer.effectAllowed = 'move'
          evt.dataTransfer.setData('text/plain', key)
          evt.dataTransfer.setDragImage(host, 0, 0)
        }
      })
      grip.addEventListener('dragend', () => {
        source?.removeClass('bcgt-dragging')
        source = null
        dragging = null
        unmark()
      })

      header.addEventListener('dragover', (evt) => {
        if (!accepts(key)) return
        evt.preventDefault()
        evt.stopPropagation()
        if (evt.dataTransfer) evt.dataTransfer.dropEffect = 'move'
        if (marked !== header) unmark()
        marked = header
        const before = isBefore(header, evt)
        header.toggleClass('bcgt-drop-before', before)
        header.toggleClass('bcgt-drop-after', !before)
      })
      header.addEventListener('dragleave', () => {
        if (marked === header) unmark()
      })
      header.addEventListener('drop', (evt) => {
        if (!accepts(key) || dragging === null) return
        evt.preventDefault()
        evt.stopPropagation()
        const moved = dragging
        const siblings = opts.siblingsOf(moved).filter((k) => k !== moved)
        siblings.splice(siblings.indexOf(key) + (isBefore(header, evt) ? 0 : 1), 0, moved)
        unmark()
        opts.onReorder(siblings)
      })
    },
  }
}

// The siblings of a fold key, given the top-level keys and the parent → direct
// children map that buildGroupTree fills in.
export const siblingKeys = (
  key: string,
  topLevelKeys: string[],
  directChildren: Map<string, string[]>,
): string[] => {
  if (topLevelKeys.includes(key)) return topLevelKeys
  for (const kids of directChildren.values()) if (kids.includes(key)) return kids
  return []
}
