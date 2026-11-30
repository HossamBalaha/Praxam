# Settings — Tab 2: History (9 rows)

Back to the [settings index](./SETTINGS-REFERENCE.md). The History tab is the
home of the undo engine's behavior AND the clipboard capture rules — both sections moved
out of the long Editor tab so the "how many ms until Ctrl+Z groups" and the Windows-style
copy-history configuration are visible in one place. Every default below is read from
`DEFAULT_SETTINGS` in `src/lib/settings.ts`.

## Undo history

*(The advanced undo configuration — the Ctrl+Z engine's knobs.)*

| Key                 | Label                     | Control      | Default     | Range/Options      | What it does                                                                                                                                                                                         |
|---------------------|---------------------------|--------------|-------------|--------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `editorUndoHistory` | Praxis-managed undo       | Switch       | `"managed"` | managed / native   | ON: the sequenced engine owns Ctrl+Z in both editors. OFF: the browser's default textarea undo (the Edit ▸ checkbox twin).                                                                           |
| `undoGroupingMs`    | Grouping timeout (ms)     | Number input | `1500`      | 100–5000, step 100 | How long consecutive keystrokes merge into ONE undo group — type `xxx` then `yyy` inside the window and a single Ctrl+Z reverts both; past it they become separate groups. Applies live (no reload). |
| `undoHistoryMax`    | Max history size (states) | Number input | `300`       | 10–5000, step 10   | Undo states kept per buffer in memory; the oldest are evicted beyond the limit (a shrinking limit evicts immediately).                                                                               |
| *(button)*          | Undo History timeline     | Button       | —           | —                  | Opens the Undo History modal (Edit ▸ Undo History…): every recorded state, jump to any of them, timeline-preserving.                                                                                 |

## Clipboard

*(The Win+V-style copy history — the full Windows-style capture set.)*

| Key                        | Label                                 | Control      | Default | Range/Options   | What it does                                                                                                                                                                                |
|----------------------------|---------------------------------------|--------------|---------|-----------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `clipboardHistoryEnabled`  | Clipboard history                     | Switch       | `true`  | —               | Record every text copied in the app. localStorage, text only. Recording stops the moment it is off.                                                                                         |
| `clipboardHistoryMax`      | Clipboard history size (entries)      | Number input | `50`    | 1–500, step 5   | Entries kept — the oldest fall off beyond the limit.                                                                                                                                        |
| `clipboardHistoryMinChars` | Minimum entry size (characters)       | Number input | `1`     | 1–100           | Copies shorter than this are not recorded — keep stray single-character Ctrl+C picks out of the list. Default 1 records everything.                                                         |
| `clipboardHistoryDedupe`   | Duplicate copies                      | Select       | `"top"` | top / keep      | `Move to top` (Win+V style): a re-copy returns its entry to the top with a fresh stamp. `Keep position`: only the timestamp refreshes, so the order stays stable while re-pasting snippets. |
| `clipboardHistoryPreview`  | Row preview length (characters)       | Number input | `160`   | 40–400, step 20 | The one-line preview each panel row shows before the `…` ellipsis; applies live through the settings-saved event.                                                                           |
| `clipboardRecordAppCopies` | Record tool-button copies             | Switch       | `true`  | —               | ON: every copy records — user selections AND the ~40 programmatic copy buttons (copy path, copy output…). OFF: only YOUR Ctrl+C selections record.                                          |
| *(buttons)*                | Clear clipboard history / Open panel… | Buttons      | —       | —               | Clear now removes every stored entry (the system clipboard is untouched); Open panel… mounts the floating Clipboard History panel (`praxis:open-clipboard-history`).                        |

## Where the surfaces live

- The floating **Clipboard History panel**: Edit ▸ Clipboard History…, Ctrl+Shift+V (toggles), or the Open panel… button
  above. Draggable by the header, position persisted
  at `praxis.clipboardHistoryPos`, non-modal (the editor keeps working underneath).
- The **Undo History timeline** modal: Edit ▸ Undo History…, the ⌘U-style menu entry, or
  the Open timeline… button above.
- The engine itself: `lib/editor-undo.ts` (the sequenced history both editors share) —
  the grouping timeout and stack size are exactly the constants this tab configures.
- The clipboard store: `lib/ClipboardHistory.ts` (capture hooks, dedupe, caps) — the
  capture rules this tab sets apply on every copy, immediately.
