import { App, TFile, normalizePath } from 'obsidian'

// Sub-group-column fold keys join their levels with this (see group-tree.ts);
// such keys are not vault paths, so only the level's own label is looked up.
const COLSEP = '\u0001'

// The note that stands for a group ("category note"), looked up inside the
// view's "group notes folder". For a "/"-nested group the full path is tried
// first (`<folder>/自然/空.md`), then the group's own name (`<folder>/空.md`),
// so a flat folder of notes works and a nested one can disambiguate two groups
// that share a name. Returns null when the option is blank or no note exists.
export const findGroupNote = (app: App, folder: string, key: string, label: string): TFile | null => {
  const base = folder.trim().replace(/^\/+|\/+$/g, '')
  if (!base || !label || label === '__bcgt_none__') return null
  const candidates: string[] = []
  if (!key.includes(COLSEP)) candidates.push(key)
  candidates.push(label)
  for (const c of candidates) {
    const name = c.trim().replace(/^\/+|\/+$/g, '')
    if (!name) continue
    const file = app.vault.getFileByPath(normalizePath(`${base}/${name}.md`))
    if (file) return file
  }
  return null
}

// Fill a group header's label with a link to its note. Clicking opens the note
// (and does not toggle the fold — the rest of the header row still does).
export const renderGroupNoteLink = (
  label: HTMLElement,
  text: string,
  file: TFile,
  app: App,
  hover: { source: string; hoverParent: unknown },
): void => {
  const link = label.createEl('a', { cls: 'internal-link bcgt-group-note-link', text })
  link.addEventListener('click', (evt) => {
    evt.preventDefault()
    evt.stopPropagation()
    void app.workspace.openLinkText(file.path, file.path, evt.ctrlKey || evt.metaKey)
  })
  link.addEventListener('mouseenter', (evt) => {
    app.workspace.trigger('hover-link', {
      event: evt,
      source: hover.source,
      hoverParent: hover.hoverParent,
      targetEl: link,
      linktext: file.path,
      sourcePath: file.path,
    })
  })
}
