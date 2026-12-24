# Keyboard Shortcuts

```{admonition} TL;DR
Every keyboard shortcut in Praxam: the 56 rebindable bindings (Settings ▸ Shortcuts — with conflict detection, per-item reset and a "custom" badge), the fixed global keys (tab switcher, split, zoom), and the per-surface keys (Python editor, Vim mode, notebooks, terminal, explorer, media). ⌘ means Ctrl on Windows/Linux and Cmd on macOS.
```

```{figure} /_static/shortcut-groups.png
:alt: A horizontal bar chart of the rebindable shortcut bindings per group.
:width: 100%

The 56 rebindable bindings by group, counted from `SHORTCUT_GROUPS` in `src/lib/shortcuts.ts`.
```

Rebinding goes through a checked flow — a conflict is never silently applied:

```mermaid
flowchart LR
    A["Open Settings ▸ Shortcuts"] --> B["Focus a binding's<br/>“Press keys…” well"]
    B --> C["Press the new chord"]
    C --> D{"Chord already used<br/>by another binding?"}
    D -- yes --> E["Conflict chip:<br/>names both bindings"]
    E --> F["Keep editing / pick another"]
    D -- no --> G["Badge turns “custom”<br/>+ a Reset appears"]
    G --> H["Applied instantly,<br/>stored in praxam-custom-shortcuts"]
    H --> I["Reset restores the default<br/>for that one binding"]
```

## The 56 rebindable bindings

All 56 live in Settings ▸ Shortcuts, grouped as below; rebinds are stored in local storage and applied instantly. Ten of
them display rebindable hints but stay hardcoded in their live handlers (marked ✻) — the binding still changes in the
trainer and reference; the handler reads the fixed combo. The native textarea trio (cut/copy/paste) is browser-owned.

### File

| Shortcut | Action                | id              |
|----------|-----------------------|-----------------|
| ⌘S       | Save the current file | `file.save`     |
| ⌘⌥S      | Save all open tabs    | `file.saveAll`  |
| ⌘,       | Open Settings         | `file.settings` |

### Edit

| Shortcut | Action                                                     | id                      |
|----------|------------------------------------------------------------|-------------------------|
| ⌘Z       | Undo (the sequenced engine when Praxam-managed undo is on) | `edit.undo`             |
| ⌘⇧Z      | Redo                                                       | `edit.redo`             |
| ⌘X       | Cut                                                        | `edit.cut`              |
| ⌘C       | Copy                                                       | `edit.copy`             |
| ⌘V       | Paste                                                      | `edit.paste`            |
| ⌘⇧V 0…9  | Paste from clipboard ring — Ctrl/Cmd+Shift+V then 0-9 pastes ring slot N (slot numbers are shown in the Clipboard History dialog) | `edit.pasteRingSlot` |
| ⌘F       | Find in current file                                       | `edit.find` ✻          |
| ⌘⌥F      | Replace in current file                                    | `edit.replace`          |
| ⌘⇧F      | Format document (black / the offline formatters)           | `edit.format`           |
| Tab      | Accept AI completion / insert indent                       | `edit.acceptCompletion` |
| Esc      | Dismiss AI suggestion / find bar / dialogs                 | `edit.dismiss`          |

### View

| Shortcut | Action                                           | id                        |
|----------|--------------------------------------------------|---------------------------|
| ⌘B       | Toggle the file-tree sidebar                     | `view.toggleSidebar`      |
| ⌘J       | Toggle the bottom Output/Diagnostics/Notes panel | `view.toggleBottomPanel`  |
| ⌘⇧L      | Toggle the AI chat sidebar                       | `view.toggleAiChat`       |
| ⌘K       | Search scripts                                   | `view.searchScripts`      |
| ⌘⇧R      | Refresh project                                  | `view.refreshTree`        |
| ⌘=       | Increase code font size                          | `view.zoomIn`             |
| ⌘-       | Decrease code font size                          | `view.zoomOut`            |
| ⌘0       | Reset code font size (Ctrl/Cmd+wheel also zooms) | `view.zoomReset`          |
| ⇧F11     | Toggle distraction-free mode                     | `view.distractionFree` ✻ |
| ⌘⌥O     | Toggle between a C/C++ header and its source file (same stem) | `view.toggleHeaderSource` ✻ |
| F11      | Toggle browser fullscreen                        | `view.fullscreen` ✻      |
| ⌘`       | Toggle the integrated Terminal panel             | `view.toggleTerminal` ✻  |

### Editor (in-editor only)

| Shortcut | Action                                                                         | id                            |
|----------|--------------------------------------------------------------------------------|-------------------------------|
| ⌘R       | Goto symbol palette                                                            | `editor.gotoSymbol` ✻        |
| ⌘⇧B      | Go-to-declaration                                                              | `editor.gotoDeclaration`      |
| F12      | Go to definition (the alternate binding — same action as ⌘⇧B; also Ctrl/Cmd+click)   | `editor.gotoDef`              |
| ⇧F12     | Find references — the peek popup at the caret                                  | `editor.findReferences`       |
| Insert   | Toggle overtype mode — typed characters replace the next character instead of inserting (editor, edit mode) | `editor.overtype`          |
| ⌥F12     | Peek definition — the compact definition popup at the caret                    | `editor.peekDefinition`      |
| ⌥F7      | Find usages (every occurrence across the project)                              | `editor.findUsages`           |
| ⇧F6      | Rename refactor (word-boundary replace across files)                           | `editor.rename`               |
| ⌥↵       | Quick fixes / intention actions                                                | `editor.quickFix`             |
| ⌘D       | Stack the next occurrence onto the caret set — true multi-caret; Esc collapses | `editor.selectNextOccurrence` |
| ⌘F2      | Toggle a bookmark on the current line                                          | `editor.toggleBookmark`       |
| F2       | Jump to next bookmark                                                          | `editor.nextBookmark`         |
| ⇧F2      | Jump to previous bookmark                                                      | `editor.prevBookmark`         |
| ⌘⇧↑      | Swap the current line up                                                       | `editor.swapLineUp`           |
| ⌘⇧↓      | Swap the current line down                                                     | `editor.swapLineDown`         |
| ⌘/       | Toggle `#` comment on the selected lines                                       | `editor.toggleComment`        |
| ⇧⌥↓      | Duplicate the current line (or each selected line)                             | `editor.duplicateLine`        |
| ⌘⇧↵      | Run the selected lines in Python                                               | `editor.runSelection`         |

### Run

| Shortcut | Action                                        | id                 |
|----------|-----------------------------------------------|--------------------|
| ⌘↵       | Run the current script                        | `run.runScript` ✻ |
| ⌘.       | Stop the running script                       | `run.stop` ✻      |
| ⇧↵       | Run the `# %%` code cell containing the caret | `run.runCell`      |

### AI

| Shortcut | Action                            | id                     |
|----------|-----------------------------------|------------------------|
| ⌥\       | Force an AI code-completion fetch | `ai.triggerCompletion` |

### Navigation

| Shortcut  | Action                                                               | id                           |
|-----------|----------------------------------------------------------------------|------------------------------|
| ⌘⇧P       | Open the command palette                                             | `nav.commandPalette` ✻      |
| ⌘⇧H       | Open run history                                                     | `view.toggleHistory`         |
| ⌘⇧S       | Open snippet palette (⌘/ toggles comments inside the editor)         | `nav.snippets`               |
| ⌘⇧T       | Reopen last closed tab                                               | `nav.reopenClosedTab` ✻     |
| ⌘T        | Go to Symbol in project                                              | `nav.gotoSymbolInProject` ✻ |
| ⌘PageDown | Switch to the next editor tab                                        | `nav.nextTab`                |
| ⌘PageUp   | Switch to the previous editor tab                                    | `nav.prevTab`                |
| ⌥1…⌥9     | Switch to editor tab 1–9 (9 = last tab) — fixed binding via `e.code` | `nav.tabByIndex`             |

## Fixed global keys

| Shortcut                                | Action                                                                                                              |
|-----------------------------------------|---------------------------------------------------------------------------------------------------------------------|
| Ctrl+Tab / Ctrl+Alt+Tab / Cmd+Tab       | Tab-switcher overlay (MRU; Tab/Shift+Tab cycle, arrows, Enter or Ctrl-release commits, Esc cancels, typing filters) |
| ⌘P                                      | Fuzzy open-file (quick open)                                                                                        |
| ⌘⇧O                                     | Go to Symbol in the current file                                                                                    |
| ⌘⇧J                                     | Jump list overlay (pinned tabs, favorites, recents, last runs)                                                      |
| ⌃⇧V                                     | Toggle the Clipboard History floating panel (Win+V style)                                                           |
| Ctrl+- / Ctrl+Shift+- and Alt+← / Alt+→ | Editor-history Back / Forward                                                                                       |
| Alt+1…Alt+9                             | Jump to tab N (fires even while typing)                                                                             |
| ⌘⇧⌥F / Ctrl+Shift+Alt+F                 | Project-wide Find-in-Files dialog (⌘⇧H is the run-history drawer's alone — the old double binding opened both at once)                                                            |
| Ctrl/Cmd+wheel                          | Code font zoom                                                                                                      |
| Ctrl+\ (or Ctrl+\|)                     | Split editor right (with the current multi-selection)                                                               |
| Ctrl+Z (capture-phase)                  | The newest multi-file undo group (multi-file edits revert as one)                                                   |

## Per-surface keys

### Python editor (edit + view modes)

- Multi-caret: Esc/arrows/Home/End/PageUp collapse; per-caret typing, Enter, Backspace, Delete.
- Completion popup: ↓/↑ cycle, Tab or ↵ accept, Esc close. Vim mode intercepts every non-Ctrl key when on; `Esc`
  resolves in priority order: signature help → AI suggestion → snippet tabstops → find bar.
- Auto-pair `(` `[` `{` `"` `'` `` ` `` (wraps a selection; smart skip-over of closers); Enter auto-indents; the Tab
  chain is snippet tabstop → accept AI ghost → snippet expansion → smart block indent/dedent → indent unit.
- `⌘⇧R` refactor palette · `⌘I` inline AI chat · `⌘Home`/`⌘End` jump top/bottom (⇧ extends selection) · plain Home/End
  on the scroll container scroll to the line's start/end · `⌘↑`/`⌘↓` scroll ~12 lines · view-mode `⌘Z` one-shot
  dictionary-add undo.

### Vim mode (Settings ▸ Editor ▸ Vim mode)

- Modes: normal / insert / visual. Counts, registers `"a–z`, marks `m{a-z}` / `'{}` / `` `{}` ``, macros `q` / `@`.
- Motions: `h l j k w W b B e E 0 ^ $ G gg { } ; , f/F/t/T %`.
- Operators: `d c y > <` with `i`/`a` text objects (`iw aw iW aW i" a" i' a'`).
- Normal commands: `i a I A o O x X s S D C Y p P ~ . v V u :`.
- Ex bar: `:w :q :q! :wq :x :noh :set nu/rnu/nonu/nornu :%s/old/new/[g]`.

### Non-Python text editor (the FileViewer)

The same sequenced undo (`Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y`), `⌘D` next-occurrence multi-caret, completion popup keys,
auto-pair + skip-over, Enter newline with leading-whitespace copy (YAML `key:` adds a level), Tab/Shift+Tab indent +
block indent/dedent; the find bar takes `↵` next / `⇧↵` previous / Esc close with `Aa` / `|w|` / `.*` toggles, and the
replace row takes `↵` replace-next / `⇧↵` arm replace-all / Esc close.

### Notebooks (`.ipynb`)

Command mode: `a` cell above, `b` cell below, `d d` delete cell, `j`/`↓` and `k`/`↑` move, `↵` edit. Edit mode: `↵`
newline + auto-indent, `⇧↵` run cell + advance, `⌘↵` run in place, Esc end edit, Tab indent / Shift+Tab dedent, `⌘Z`/
`⌘⇧Z`/`⌘Y` undo/redo, `⌘⇧F` format cell.

### Terminal panel

`↵` submit · `↑`/`↓` history · `Ctrl+R` reverse-i-search (Enter submit, Esc restore, Ctrl+R cycle) · `Ctrl+C` SIGINT ·
`Ctrl+D` EOF · `Ctrl+L` clear · `Ctrl+A`/`Ctrl+E` caret start/end · `Ctrl+U` kill-to-start · `Ctrl+K` kill-to-end ·
`Ctrl+W` kill word · `Ctrl+Shift+F` scrollback find (Esc close, Enter next, Shift+Enter previous, F3 next).

### Explorer tree

`Delete`/`Backspace` delete (multi-select asks with a count) · `Ctrl+C`/`Ctrl+X` copy/cut · `Ctrl+V` paste into the
focused file's folder · `F2` rename. Mouse: Ctrl/Cmd+click multi-select, Shift+click range.

### Editor tabs

Ctrl+click multi-select · Shift+click range · middle-click close · drag reorder · `↵`/`Space` select the focused tab.

### Media & figures

Video/audio: Space play/pause · `←`/`→` seek ∓5 s (`⇧` ±10 s) · `↑`/`↓` volume · `M` mute · `L` loop. Plot lightbox: Esc
close · `←`/`→` previous/next plot · `+`/`=` zoom in · `-` zoom out · `0` reset. Image toolbox: wheel/Ctrl+wheel zoom,
drag pan, double-click reset.

### The settings dialog and palettes

The rebind recorder captures keydown (Esc cancels); the Shortcut Trainer practices with capture-phase listening (Esc
exits practice); the Clipboard History panel closes on Esc (a Radix modal above it consumes its own Escape first).
