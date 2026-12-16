import type { BasesPropertyId } from 'obsidian'

// View options, read from the Bases view config (persisted in the .base file).
export interface TableSettings {
  // Fixed row height preset: 'short' | 'medium' | 'tall' | 'extra' (1/2/4/8
  // lines, with images capped to fit) or 'dynamic' (rows grow to content).
  rowHeight: string
  // Opening a group collapses the others ("expand only one").
  accordion: boolean
  // Default fold state for groups that have no saved state yet.
  startCollapsed: boolean
  // Show the entry count beside each group header.
  showCount: boolean
  // Sub-group headers show their entry count too. Off by default: only the top
  // level carries a count.
  subGroupCount: boolean
  // Show the number of direct sub-groups after a group's name. Off by default.
  branchTally: boolean
  // Drop a leading sort number from group names ("1. Tools" reads "Tools"). The
  // number still decides the order. On by default.
  hideOrderPrefix: boolean
  // Colour the header bands by depth, one hue per level. On by default.
  depthColors: boolean
  // Split the groupBy value on "/" into a nested tree.
  subGroup: boolean
  // A list-valued groupBy puts the note in one group per list element (so one
  // note can sit in several branches) instead of one group for the whole list.
  explodeLists: boolean
  // Additional properties to sub-group by, in order (each adds one nesting level
  // below the groupBy). Values are used whole — NOT split on "/".
  subCols: string[]
  // Columns for single groups, by fold key (the group's full path, as stored).
  // Sub-groups inherit them; every other group shows the view's own columns.
  // Table view only.
  groupColumns: Map<string, BasesPropertyId[]>
  // What happens to sub-groups when a group is opened: 'first' (open the first
  // sub-group), 'all' (open all), or 'none' (keep them collapsed).
  openBehavior: string
  // Optional moment.js format applied to date cells (e.g. "YYYY-MM-DD"). Empty
  // string = use Obsidian's default date rendering. Works around the Bases API
  // not exposing the per-property date format to custom views.
  dateFormat: string
  // Folder holding one note per group ("category notes"). When a note named
  // after a group exists there, the group header links to it. Blank = off.
  groupNoteFolder: string
  // Sub-group headers show their ancestors ("A → B") rather than just "B". Off by default.
  breadcrumb: boolean
  // Each group header gets one chevron button per level below it; a button
  // folds/unfolds every group on that level at once. On by default.
  levelButtons: boolean
  // Group headers get a drag grip and follow the saved `groupOrder`.
  manualOrder: boolean
  // The saved manual order (fold keys); empty when `manualOrder` is off, so the
  // groups keep the order Bases sorted them in.
  groupOrder: string[]
  // Checkbox property a row's hide button sets on its note. Blank = no button.
  // The base's filters decide what hiding means. Table view only.
  hideProperty: string
  // Column whose cell carries the hide button; null = the row's first column.
  hideButtonColumn: BasesPropertyId | null
}
