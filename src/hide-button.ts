import { App, Notice, TFile, getFrontMatterInfo, getLanguage, parseYaml, setIcon, setTooltip } from 'obsidian'
import { editFlag, type Flag } from './note-flag'

const TEXT = {
  en: { hide: 'Hide from lists', show: 'Show in lists again', hidden: 'Hidden: ', shown: 'Shown again: ', undo: 'Undo', failed: 'Could not update the note: ' },
  ja: { hide: '一覧から隠す', show: '一覧に戻す', hidden: '非表示にしました: ', shown: '一覧に戻しました: ', undo: '元に戻す', failed: 'ノートを更新できませんでした: ' },
}
const text = (): typeof TEXT.en => (getLanguage() === 'ja' ? TEXT.ja : TEXT.en)

const writeFlag = async (app: App, file: TFile, key: string, next: Flag): Promise<Flag> => {
  let previous: Flag
  await app.vault.process(file, (content) => {
    const edit = editFlag(content, key, next, { info: getFrontMatterInfo, parse: parseYaml })
    previous = edit.previous
    return edit.content
  })
  return previous
}

// Flip the note's flag, then offer to put the old value back. Whether the row
// leaves the list is up to the base's own filters.
const toggle = async (app: App, file: TFile, key: string, isHidden: boolean, name: string): Promise<void> => {
  const t = text()
  const run = async (next: Flag): Promise<Flag> => {
    try {
      return await writeFlag(app, file, key, next)
    } catch (e) {
      new Notice(t.failed + (e instanceof Error ? e.message : String(e)))
      throw e
    }
  }
  const previous = await run(isHidden ? undefined : true)
  const notice = new Notice((isHidden ? t.shown : t.hidden) + name, 8000)
  const undo = notice.messageEl.createEl('button', { cls: 'bcgt-undo', text: t.undo })
  undo.addEventListener('click', () => {
    notice.hide()
    run(previous).catch(() => undefined)
  })
}

// The hide/show button at the right end of a row's cell, visible on hover.
export function renderHideButton(
  cell: HTMLElement,
  { app, file, property, isHidden }: { app: App; file: TFile; property: string; isHidden: boolean },
): void {
  const label = isHidden ? text().show : text().hide
  cell.addClass('bcgt-has-hide')
  const btn = cell.createEl('button', { cls: 'bcgt-hide-btn clickable-icon', attr: { 'aria-label': label } })
  setIcon(btn, isHidden ? 'eye' : 'eye-off')
  setTooltip(btn, label)
  btn.addEventListener('click', (evt) => {
    evt.preventDefault()
    evt.stopPropagation()
    btn.disabled = true
    const name = cell.querySelector('.bcgt-cell-content')?.textContent?.trim() || file.basename
    toggle(app, file, property, isHidden, name).catch(() => {
      btn.disabled = false
    })
  })
}
