import { BasesView, BasesPropertyId, debounce, Platform, QueryController } from 'obsidian'
import buildTable, { type BuildTableArgs, type CloseGroupAt } from './build-table'
import buildCards from './build-cards'
import renderError from './render-error'
import type { TableSettings } from './types'
import { explodeGroups } from './explode-groups'
import { readGroupOrder, sortByOrder } from './group-order'

export const VIEW_TYPE = 'collapsing-group-table'
export const VIEW_TYPE_CARDS = 'collapsing-group-cards'

// View-config key holding the saved fold state: { sig, keys }. `sig` ties the
// saved folds to the accordion/start-collapsed options so changing those
// re-applies the default instead of restoring stale folds.
const FOLD_KEY = 'foldState'
// View-config key holding the manual group order: a flat list of fold keys. Not
// `groupOrder`: Obsidian 1.15.1 reads that key itself and drops every entry whose
// group it does not find there.
const ORDER_KEY = 'bcgtGroupOrder'

// A property as written in a .base file → its id (a bare name is a note property).
const toPropertyId = (raw: string): BasesPropertyId =>
  (/^(note|file|formula)\./.test(raw) ? raw : `note.${raw}`) as BasesPropertyId

export class GroupTableView extends BasesView {
  readonly type: string = VIEW_TYPE

  private viewContainerEl: HTMLElement
  // Session fold state; build-table mutates it in place.
  private collapsed: Set<string> | null = null
  // Signature (accordion + startCollapsed) the current fold state corresponds to.
  private collapseSig = ''
  // True once the user manually folds/unfolds. Until then we keep recomputing the
  // fold from saved-or-default against the current groups (so it applies even if
  // the first render predates grouping or the instance is reused on return).
  private userTouched = false

  // Persist the fold state — debounced so rapid toggles coalesce into one write,
  // and only ever during active interaction (never on unload, which corrupted
  // other bases when written during teardown).
  private saveFold = debounce(() => this.persistFold(), 700, true)

  // Vault-wide date-format default from the plugin settings tab; a per-view
  // dateFormat overrides it. Injected by the factory so the view stays decoupled
  // from the plugin class (no circular import).
  private getGlobalDateFormat: () => string

  // The fold shortcut's closer for the current render; null when there is no
  // group to close (ungrouped table, cards, error message).
  private closeGroupAt: CloseGroupAt | null = null

  constructor(
    controller: QueryController,
    parentEl: HTMLElement,
    getGlobalDateFormat: () => string = () => '',
  ) {
    super(controller)
    this.viewContainerEl = parentEl.createDiv('bcgt-view')
    this.getGlobalDateFormat = getGlobalDateFormat
  }

  onload(): void {
    super.onload()
    // Capture phase, so the fold runs before anything else treats the key as copy.
    this.registerDomEvent(this.viewContainerEl.ownerDocument, 'keydown', (evt) => this.onFoldKey(evt), {
      capture: true,
    })
  }

  // Cmd+C (Ctrl+C elsewhere) with the mouse over a group header or row closes
  // that group. Copy still wins when text is selected or a cell is being edited.
  private onFoldKey(evt: KeyboardEvent): void {
    if (!this.closeGroupAt || this.config.get('hoverFoldKey') === false) return
    if (evt.isComposing || evt.shiftKey || evt.altKey) return
    const mod = Platform.isMacOS ? evt.metaKey && !evt.ctrlKey : evt.ctrlKey && !evt.metaKey
    if (!mod || (evt.code !== 'KeyC' && evt.key.toLowerCase() !== 'c')) return
    const doc = this.viewContainerEl.ownerDocument
    if (doc.getSelection()?.toString()) return
    const active = doc.activeElement
    if (
      active instanceof HTMLElement &&
      this.viewContainerEl.contains(active) &&
      (active.isContentEditable || active.matches('input, textarea, select'))
    ) {
      return
    }
    const hovered = this.viewContainerEl.querySelectorAll<HTMLElement>('tr:hover')
    const row = hovered[hovered.length - 1]
    if (!row || !this.closeGroupAt(row)) return
    evt.preventDefault()
    evt.stopPropagation()
  }

  onDataUpdated(): void {
    this.viewContainerEl.empty()
    this.closeGroupAt = null

    const settings = this.readSettings()
    // A note whose groupBy value is a list belongs to every listed group (one
    // row per group) when "explodeLists" is on.
    let groups = settings.explodeLists
      ? explodeGroups({ groups: this.data.groupedData, sorted: this.data.data, ...this.readGroupBy() })
      : this.data.groupedData

    if (!groups || groups.length === 0) {
      renderError(this.viewContainerEl, 'No entries match this view.')
      return
    }

    // Columns to render. Table requires at least one (a column-less table is
    // pointless); cards allow none (covers/titles still show). null = abort.
    const columns = this.resolveColumns()
    if (columns === null) {
      renderError(this.viewContainerEl, 'Add at least one property (column) to this view.')
      return
    }

    // Bases returns a single empty-key group when no groupBy is configured —
    // render a plain table (no chevrons / controls) in that case.
    const isGrouped = !(groups.length === 1 && !groups[0].hasKey())

    const keyOf = (group: { key?: { toString(): string }; hasKey(): boolean }): string =>
      group.hasKey() && group.key ? group.key.toString() : '__bcgt_none__'

    // "Situational options": strip a prefix from group values (only when nesting)
    // so e.g. a folder MOC shows relative paths. Strip BEFORE the "/" split.
    const stripPrefix = this.resolveStripPrefix(settings.subGroup)
    const strip = (k: string): string => {
      if (!stripPrefix) return k
      if (k === stripPrefix) return '' // the base's own folder → root (ungrouped at top)
      if (k.startsWith(stripPrefix + '/')) return k.slice(stripPrefix.length + 1)
      return k
    }

    let allKeys = groups.map((g) => strip(keyOf(g)))
    // Manual order, un-nested: each Bases group is one top group, so rearrange
    // the groups themselves. (When nesting, buildGroupTree arranges each level.)
    if (!settings.subGroup && settings.groupOrder.length > 0) {
      const keysIn = allKeys
      const groupsIn = groups
      const idx = sortByOrder(keysIn.map((_, i) => i), (i) => keysIn[i], settings.groupOrder)
      groups = idx.map((i) => groupsIn[i])
      allKeys = idx.map((i) => keysIn[i])
    }
    // Top-level fold keys. With sub-grouping (Option X) the group value is split
    // on '/', so the top level is the distinct first segments; otherwise each
    // full group value is its own top group. An empty key (base-folder root) is
    // not a foldable group, so drop it here.
    const topKeys = settings.subGroup
      ? sortByOrder(
          Array.from(new Set(allKeys.map((k) => k.split('/')[0]).filter((k) => k.length > 0))),
          (k) => k,
          settings.groupOrder,
        )
      : allKeys

    // The signature ties saved folds to the options that change the fold-key
    // scheme (split toggle + sub-group columns + strip prefix), so they don't
    // carry over when those change.
    const sig =
      `${settings.accordion ? 'acc' : ''}|${settings.startCollapsed ? 'sc' : ''}` +
      `|${settings.subGroup ? 'sg' : ''}|${settings.subCols.join(',')}|${stripPrefix}`
    // applyOpenDefault: true when we're showing the option-driven default (no
    // saved folds) — buildTable then initialises sub-groups per "when opening a
    // group". When restoring saved folds, we leave them as-is.
    let applyOpenDefault = false
    if (this.collapsed === null || !this.userTouched) {
      // No manual folding yet — restore saved folds (if they match the current
      // options) or fall back to the option-driven default. Re-runs each render.
      const saved = this.savedFold(sig)
      if (saved) {
        this.collapsed = saved
      } else {
        this.collapsed = this.resolveCollapsed(topKeys, settings)
        applyOpenDefault = true
      }
      this.collapseSig = sig
    } else if (sig !== this.collapseSig) {
      // The user flipped an option — reset to the new default, save, and resume.
      this.collapsed = this.resolveCollapsed(topKeys, settings)
      this.collapseSig = sig
      this.userTouched = false
      this.saveFold()
      applyOpenDefault = true
    }
    // Stale-key pruning (top-level and sub-group keys) is done inside buildTable,
    // which knows every fold key that exists this render.

    // Guard the whole render so an unexpected error shows a message instead of
    // leaving a broken/blank view.
    try {
      this.closeGroupAt = this.build(this.viewContainerEl, {
        app: this.app,
        view: this,
        groups,
        columns,
        config: this.config,
        isGrouped,
        settings,
        // Pass already-computed keys so the builder uses the exact same key
        // strings as our collapsed set.
        keys: allKeys,
        collapsed: this.collapsed,
        applyOpenDefault,
        markTouched: () => {
          this.userTouched = true
          this.saveFold()
        },
        saveGroupOrder: (siblings) => this.saveGroupOrder(siblings),
      })
    } catch (e) {
      renderError(this.viewContainerEl, `Could not render the view: ${String(e)}`)
    }
  }

  // The renderer — overridden by the cards view. Default is the table.
  protected build(container: HTMLElement, args: BuildTableArgs): CloseGroupAt | null {
    return buildTable(container, args)
  }

  // Columns to display. Table: the configured order, falling back to all visible
  // properties; null (abort) when there are none. Cards override to allow none.
  protected resolveColumns(): BasesPropertyId[] | null {
    let columns = this.config.getOrder()
    if (columns.length === 0) columns = this.data.properties
    return columns.length === 0 ? null : columns
  }

  onunload(): void {
    // Deliberately NOT writing config here. A config.set during teardown is the
    // riskiest write timing (the controller may be switching bases), so we avoid
    // it entirely. Fold state is session-only until we have a safe persist path.
    this.viewContainerEl.empty()
  }

  private readSettings(): TableSettings {
    const df = this.config.get('dateFormat')
    const rh = this.config.get('rowHeight')
    const gnf = this.config.get('groupNoteFolder')
    const manualOrder = this.config.get('manualOrder') === true
    const hide = this.config.get('hideProperty')
    const hideCol = this.config.get('hideButtonColumn')
    return {
      rowHeight: typeof rh === 'string' ? rh : 'short',
      accordion: this.config.get('accordion') === true,
      startCollapsed: this.config.get('startCollapsed') === true,
      // default true
      showCount: this.config.get('showCount') !== false,
      subGroupCount: this.config.get('subGroupCount') === true,
      branchTally: this.config.get('branchTally') === true,
      // default true
      hideOrderPrefix: this.config.get('hideOrderPrefix') !== false,
      // default true
      depthColors: this.config.get('depthColors') !== false,
      subGroup: this.config.get('subGroup') === true,
      // default true
      explodeLists: this.config.get('explodeLists') !== false,
      subCols: this.readSubCols(),
      groupColumns: this.readGroupColumns(),
      openBehavior: typeof this.config.get('openBehavior') === 'string'
        ? (this.config.get('openBehavior') as string)
        : 'first',
      // Per-view value wins; blank inherits the global setting.
      dateFormat: (typeof df === 'string' && df.trim()) || this.getGlobalDateFormat(),
      groupNoteFolder: typeof gnf === 'string' ? gnf.trim() : '',
      // default true
      breadcrumb: this.config.get('breadcrumb') === true,
      // default true
      levelButtons: this.config.get('levelButtons') !== false,
      manualOrder,
      groupOrder: manualOrder ? readGroupOrder(this.config.get(ORDER_KEY)) : [],
      hideProperty: typeof hide === 'string' ? hide.trim().replace(/^note\./, '') : '',
      hideButtonColumn: typeof hideCol === 'string' && hideCol.trim() ? toPropertyId(hideCol.trim()) : null,
    }
  }

  // `groupColumns` from the view config: { "<group path>": [property, ...] }, with
  // properties written as in `order`. Anything malformed is ignored.
  private readGroupColumns(): Map<string, BasesPropertyId[]> {
    const out = new Map<string, BasesPropertyId[]>()
    const raw = this.config.get('groupColumns')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (!Array.isArray(val)) continue
      const cols = val
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .map((c) => toPropertyId(c.trim()))
      if (cols.length > 0) out.set(key.trim(), cols)
    }
    return out
  }

  // The view's groupBy property (as a property id) and direction. `groupBy`
  // isn't fully typed in the public API, so read it defensively.
  private readGroupBy(): { groupBy: BasesPropertyId | null; direction: 'ASC' | 'DESC' } {
    const gb = (this.config as unknown as { groupBy?: { property?: unknown; direction?: unknown } })
      .groupBy
    const raw = typeof gb?.property === 'string' ? gb.property.trim() : ''
    const direction = gb?.direction === 'DESC' ? 'DESC' : 'ASC'
    if (!raw) return { groupBy: null, direction }
    return { groupBy: toPropertyId(raw), direction }
  }

  // Resolve the "strip prefix" option (only when nesting). The field may hold a
  // literal path OR a Bases formula (e.g. `this.file.folder` to strip the base's
  // own folder): try evaluating it as a formula first; if that yields a string
  // different from the literal, use it, else use the literal.
  private resolveStripPrefix(subGroup: boolean): string {
    if (!subGroup) return ''
    const raw = this.config.get('stripPrefix')
    if (typeof raw !== 'string' || !raw.trim()) return ''
    const literal = raw.trim()
    try {
      const v = this.config.getEvaluatedFormula(this, 'stripPrefix')
      const s = v ? v.toString() : ''
      if (s && s !== 'null' && s !== literal) return s.trim()
    } catch {
      /* not a formula → use the literal */
    }
    return literal
  }

  // The selected sub-group property ids, in level order (2nd, 3rd), skipping
  // unset ones so a 3rd-level pick still works if the 2nd is set.
  private readSubCols(): string[] {
    const cols: string[] = []
    for (const key of ['subCol1', 'subCol2']) {
      const p = this.config.getAsPropertyId(key)
      if (p) cols.push(p)
    }
    return cols
  }

  // Saved folds if they match the current option-signature, else null. Keeps all
  // saved keys (top-level and sub-group); buildTable prunes any that are stale.
  private savedFold(sig: string): Set<string> | null {
    const saved = this.config.get(FOLD_KEY)
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      const s = saved as { sig?: unknown; keys?: unknown }
      if (s.sig === sig && Array.isArray(s.keys)) {
        return new Set(s.keys.filter((k): k is string => typeof k === 'string'))
      }
    }
    return null
  }

  // The option-driven default fold state:
  //  - accordion on → only the first group open (the rest collapsed);
  //  - else start-collapsed on → all collapsed;
  //  - else → all expanded.
  private resolveCollapsed(allKeys: string[], settings: TableSettings): Set<string> {
    if (settings.accordion) return new Set(allKeys.slice(1))
    return settings.startCollapsed ? new Set(allKeys) : new Set<string>()
  }

  // Save a dragged sibling set's new order, then redraw. The siblings replace
  // their old positions in the list; other levels' entries are kept. Runs from a
  // drop, so the view is on-screen (same guard as the fold write).
  private saveGroupOrder(siblings: string[]): void {
    if (!this.viewContainerEl.isConnected) return
    const moved = new Set(siblings)
    const kept = readGroupOrder(this.config.get(ORDER_KEY)).filter((k) => !moved.has(k))
    this.config.set(ORDER_KEY, [...kept, ...siblings])
    this.onDataUpdated()
  }

  // Write the current fold state to the view config. Guarded to only run while
  // the view is on-screen (never during teardown — that was the corruption).
  private persistFold(): void {
    if (this.collapsed === null || !this.viewContainerEl.isConnected) return
    this.config.set(FOLD_KEY, { sig: this.collapseSig, keys: Array.from(this.collapsed) })
  }
}

// Card layout — shares all the grouping/fold/persistence plumbing above; only
// the renderer differs.
export class GroupCardsView extends GroupTableView {
  readonly type: string = VIEW_TYPE_CARDS

  protected build(container: HTMLElement, args: BuildTableArgs): CloseGroupAt | null {
    buildCards(container, args)
    return null
  }

  // Cards show covers/titles even with no fields, so don't require columns and
  // don't fall back to all properties — use the configured order as-is.
  protected resolveColumns(): BasesPropertyId[] {
    return this.config.getOrder()
  }
}
