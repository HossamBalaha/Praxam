# Menu Reference

```{admonition} TL;DR
The complete map of every menu surface in the app, in tables: all 16 top menus with every group, item, submenu (down 3 levels), checkbox toggle and dynamic row (labels verbatim, shortcuts exactly as displayed); the quick-actions strip on the menu bar's right edge (13 always-on buttons + 19 opt-in); every right-click context menu (explorer file single + multi-selection, folder, blank area, editor edit mode, editor read-only mode, editor tab); and the command palette's full command list with its conditional entries. Use it to find where an action lives or exactly what a menu contains before clicking through.
```

The menu bar is one Radix `Menubar`: 16 menus, hover-to-switch while open, real arrow-key navigation (←/→ between top-level menus), submenus up to 3 levels deep (the Examples cascade), checkbox items with `Check` indicators, and a native tooltip on every item (the styled 250 ms card plus the `title` fallback, rendered on disabled items too; both layers follow the Settings → Nav → "Menu tooltips" switch). The bar's open dropdown is **controlled state**, so in a collaboration session in **Mirror mode** a peer's menu open, hover-switch and close lands in every popup window live — the mirroring carries every nested submenu chain as well. On narrow screens the menu row itself pans horizontally (wheel, drag, Shift+wheel) instead of cutting menus off, and trigger badges summarize live state: **Terminal** shows a live session-count pill, **Git** an amber dirty-count pill (capped "99+"), **Collaborate** a Users icon + live "N peers" badge with a pulsing dot.

Menu labels follow the UI language (English/Arabic). Kind gating uses the capability engine with the concrete file types named in the tooltips (e.g. "Runs need a runnable file (.py, or an installed runtime's own extension…)"). In the tables below "☑ toggle" marks a checkbox item (the description says what the checked state means), "▸" marks a submenu opener, "—" means no shortcut is displayed, and items whose labels are built at runtime are described by their shape.


The whole menubar at a glance (the 16 top-level menus, counted from the `<MenubarMenu>` values in the component tree):

```mermaid
flowchart TD
    MENUBAR["The menu bar<br/>16 top-level menus"] --> FILE["File<br/>open · save · import"]
    MENUBAR --> EDIT["Edit<br/>undo · clipboard · find"]
    MENUBAR --> VIEW["View<br/>panels · theme · zoom"]
    MENUBAR --> RUN["Run<br/>run · run all · stop"]
    MENUBAR --> DATA["Data<br/>data-file workbenches"]
    MENUBAR --> AI["AI<br/>chat · review · completion"]
    MENUBAR --> GIT["Git<br/>status · commit · diff"]
    MENUBAR --> COLLAB["Collaborate<br/>sessions · mirror · voice"]
    MENUBAR --> FOCUS["Focus<br/>timer · ambient mixer"]
    MENUBAR --> EXAMPLES["Examples<br/>the curated library"]
    MENUBAR --> TEMPLATES["Templates<br/>starter kits"]
    MENUBAR --> EXTENSIONS["Extensions<br/>plugins · integrity"]
    MENUBAR --> BOOKMARKS["Bookmarks<br/>lines and files"]
    MENUBAR --> TOOLS["Tools<br/>the toolbox windows"]
    MENUBAR --> WINDOW["Window<br/>tabs · splits · layout"]
    MENUBAR --> HELP["Help<br/>docs · updates · about"]
```

## The 16 top menus

### File

The File menu groups creation, opening, saving and publishing actions. Its Open group is the project-switching surface: the trigger rows show the active project's name, and the recent list only contains projects Praxam itself opened through a deliberate action.

**New**

| Item                       | Shortcut | What it does                                                                         |
|----------------------------|----------|--------------------------------------------------------------------------------------|
| New Folder…                | —        | Creates a new empty folder in the workspace (name dialog).                           |
| New File…                  | —        | Creates a new empty file in a folder, with default content per extension.            |
| Upload ZIP As New Project… | —        | Uploads a .zip archive; it extracts into a new project directory and switches to it. |

**Open**

| Item                  | Shortcut | What it does                                                                                                                                             |
|-----------------------|----------|----------------------------------------------------------------------------------------------------------------------------------------------------------|
| Open Project ▸        | —        | Switches the active project; the row shows the active project's name (or "Default") — opens ▸ submenu.                                                   |
| Recent Projects ▸     | —        | The MRU of projects Praxam itself opened (deliberate opens only — never the raw registered list), newest first, at most 10 — opens ▸ submenu.            |
| Create New Project…   | —        | Creates a new empty project directory under the app root and switches to it.                                                                             |
| Open from GitHub URL… | —        | Imports a GitHub repository, a subfolder or a gist into the workspace (shallow import — reload from source anytime via the .praxam/source.json sidecar). |

**Open Project — submenu**

| Item                                 | Shortcut | What it does                                                                                                                        |
|--------------------------------------|----------|-------------------------------------------------------------------------------------------------------------------------------------|
| Default (python_scripts/)            | —        | Switches to the default python_scripts/ project; carries the ✓ when it is the active one.                                          |
| {Recent project} — one per MRU entry | —        | Switches back to that project (tooltip shows the full path); ✓ on the active entry.                                                |
| Open Folder…                         | —        | Opens the folder-picker dialog: browse the filesystem starting at the projects directory and open any folder as the active project. |

**Recent Projects — submenu**

| Item                                 | Shortcut | What it does                                                                                                                                |
|--------------------------------------|----------|---------------------------------------------------------------------------------------------------------------------------------------------|
| {MRU entry} — one per recent project | —        | Switches back to that project; each row shows a relative time ("just now", "5m ago", "2h ago", "3d ago"), newest first, at most 10 entries. |
| No recent projects yet               | —        | The disabled placeholder row shown while the MRU list is empty.                                                                             |
| Clear Recent List                    | —        | Forgets the recent-projects list (the projects themselves stay registered); rendered only when the list has entries.                        |

**Save & Download**

| Item                    | Shortcut | What it does                                                                                                                                                                         |
|-------------------------|----------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Save                    | ⌘S       | Writes the current file to disk.                                                                                                                                                     |
| Save All                | ⌘⌥S      | Saves every open editor tab.                                                                                                                                                         |
| Close All Editors       | —        | Closes every open tab; the workspace renders as a solid blank area until another file is opened (⌘⇧T can still reopen the last one).                                                 |
| Close All Projects      | —        | Unloads every project server-side (the choice persists across reloads) and returns the workspace to the clean start screen — the Explorer landing state and the guided welcome card. |
| Download Current File…  | —        | Downloads the current file to your computer.                                                                                                                                         |
| Publish Snapshot Link…  | —        | Encodes the current workspace into a shareable URL hash; opening the link boots Praxam with these files preloaded.                                                                   |
| Publish Static Gallery… | —        | Publishes the project as ONE self-contained, syntax-highlighted, read-only gallery page — code and figures embedded, renders offline forever, no server or git needed.               |
| Settings…               | ⌘,       | Opens the Settings dialog.                                                                                                                                                           |

### Edit

The Edit menu serves both editors (the Python editor and the file viewer's editor) — Undo/Redo route by kind — and collects the clipboard, find/replace, formatting, line utilities and screenshots.

**Undo & Clipboard**

| Item                                  | Shortcut | What it does                                                                                                                                                                                       |
|---------------------------------------|----------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Undo                                  | ⌘Z       | Undoes the last edit group (the page routes to the open editor's own engine).                                                                                                                      |
| Redo                                  | ⌘⇧Z      | Redoes the last undone edit.                                                                                                                                                                       |
| Praxam-Managed Undo History ☑ toggle | —        | ON: the IDE's own sequenced history engine owns ⌘Z in both editors — every edit group is walked back in exact order. OFF: the browser's native textarea undo runs (structured edits can clear it). |
| Undo History…                         | —        | Opens the visual undo timeline; browse every recorded edit group and jump to any state directly (⌘Z keeps walking sequentially after the jump).                                                    |
| Cut                                   | ⌘X       | Cuts the selection — enabled only for .py files (the Python editor).                                                                                                                               |
| Copy                                  | ⌘C       | Copies the selection — enabled only for .py files; every other kind copies through its own viewer's Copy actions.                                                                                  |
| Paste                                 | ⌘V       | Pastes the clipboard at the caret — Python editor only; other kinds paste directly in their Edit-mode textarea (Ctrl+V).                                                                           |
| Clipboard History…                    | ⌃⇧V      | Opens the Win+V-style copy-history palette; paste any text copied in this workspace at the caret.                                                                                                  |

**Find & Replace**

| Item           | Shortcut | What it does                                                                                                               |
|----------------|----------|----------------------------------------------------------------------------------------------------------------------------|
| Find…          | ⌘F       | Opens the in-editor find bar (Python editor only; every other kind has its own Find in view mode or the right-click menu). |
| Replace…       | ⌘⌥F      | Find and replace in the current file (Python only; other kinds replace in Edit mode or through the spell popover).         |
| Find In Files… | ⌘⇧H      | Searches across every .py file in the project and replaces across files.                                                   |

**Format & Lines**

| Item             | Shortcut | What it does                                                                                                                                                                                                                          |
|------------------|----------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Format Document  | ⌘⇧F      | Formats the current file — black/ruff for .py, per-kind formatters for .md/.html/.json/.toml/.yaml/.css/.sql and the code family (.js, .ts, .java, .c, .cpp, .r, .sh, .rb, .php, .go, .lua, .pl, .rs, .jl, .kt, .swift, .ps1, .bat…). |
| Organize Imports | —        | Sorts, merges and dedupes the import block with ruff (`--select I --fix`) — .py files only, no black fallback.                                                                                                                        |
| Auto-Indent File | —        | Re-indents the current file to the configured indentation (Settings → Editor → Indentation) — always works, only touches leading whitespace.                                                                                          |
| Lines & Case ▸   | —        | Opens the line-utilities and case-conversion submenu — opens ▸ submenu.                                                                                                                                                               |

**Lines & Case — submenu**

| Item                     | Shortcut | What it does                                                                                               |
|--------------------------|----------|------------------------------------------------------------------------------------------------------------|
| Toggle Comment           | ⌘/       | Toggles # comments on the selected lines (or the caret's line).                                            |
| Duplicate Line           | ⇧⌥↓      | Duplicates the current line (or every selected line).                                                      |
| Move Line Up             | ⌘⇧↑      | Moves the current line (or selection) up.                                                                  |
| Move Line Down           | ⌘⇧↓      | Moves the current line (or selection) down.                                                                |
| Delete Line              | ⌘⌫       | Deletes the caret's line — or every selected line.                                                         |
| Join Lines               | —        | Joins the caret's line with the next (or joins every selected line into one).                              |
| Split Lines              | —        | Splits the selection (or the caret's line) at commas into one item per line.                               |
| Surround With ▸          | —        | Opens the delimiter-wrapping submenu — opens ▸ submenu.                                                    |
| Sort Selected Lines      | —        | Sorts the selected lines alphabetically.                                                                   |
| Unique Lines             | —        | Removes duplicate lines from the selection (first occurrence wins).                                        |
| Reverse Lines            | —        | Reverses the order of the selected lines.                                                                  |
| Shuffle Lines            | —        | Shuffles the selected lines into a random order (great for quiz/flashcard data).                           |
| Select All               | ⌘A       | Selects the entire buffer.                                                                                 |
| Copy As Markdown Block   | —        | Copies the selected lines wrapped in a fenced Markdown code block — paste straight into a README or issue. |
| UPPERCASE                | —        | Converts the selection (or the word at the caret) to UPPERCASE.                                            |
| lowercase                | —        | Converts the selection (or word at the caret) to lowercase.                                                |
| Title Case               | —        | Converts the selection (or word at the caret) to Title Case.                                               |
| camelCase                | —        | Converts the selection (or word at the caret) to camelCase.                                                |
| PascalCase               | —        | Converts the selection (or word at the caret) to PascalCase.                                               |
| snake_case               | —        | Converts the selection (or word at the caret) to snake_case.                                               |
| kebab-case               | —        | Converts the selection (or word at the caret) to kebab-case.                                               |
| CONSTANT_CASE            | —        | Converts the selection (or word at the caret) to CONSTANT_CASE.                                            |
| Trim Trailing Whitespace | —        | Removes trailing whitespace from every line in the current file.                                           |
| Fold All Blocks          | —        | Folds every def/class block in the current file (edit mode).                                               |
| Unfold All Blocks        | —        | Unfolds every block in the current file (edit mode).                                                       |

**Surround With — submenu**

| Item          | Shortcut | What it does                                                     |
|---------------|----------|------------------------------------------------------------------|
| "quotes"      | —        | Wraps the selection (or the word at the caret) in double quotes. |
| (parentheses) | —        | Wraps the selection in parentheses.                              |
| [brackets]    | —        | Wraps the selection in square brackets.                          |
| {braces}      | —        | Wraps the selection in curly braces.                             |

**Screenshots**

| Item                | Shortcut | What it does                                                                                                                                            |
|---------------------|----------|---------------------------------------------------------------------------------------------------------------------------------------------------------|
| Screenshot: window… | —        | Screenshots one frame of the picked window (falls back to the app's workspace region) — then Save To File / Download / Copy in the Screenshot Studio.   |
| Screenshot: code…   | —        | Renders the WHOLE open file into a single PNG — filename header, line numbers, syntax-tinted.                                                           |
| Screenshot: region… | —        | Freezes the screen, then you drag a scissors-style rectangle over the frozen frame to snip exactly that region (falls back to the selected text lines). |

### View

The View menu holds the layout toggles, the editor-appearance submenu, the zoom trio and the project refresh. Its Navigate section is gone by design — one navigation surface lives in Run & Go.

**Layout**

| Item                                  | Shortcut | What it does                                                                                             |
|---------------------------------------|----------|----------------------------------------------------------------------------------------------------------|
| Sidebar ☑ toggle                     | ⌘B       | ON: the file-tree sidebar is visible.                                                                    |
| Bottom Panel ☑ toggle                | ⌘J       | ON: the bottom Output/Diagnostics/Notes panel is open.                                                   |
| Terminal Panel ☑ toggle              | ⌘`       | ON: the integrated terminal tab is frontmost and the bottom panel is open (a real shell / Python REPL).  |
| Clear Terminal                        | —        | Clears the active terminal session's scrollback (the menu twin of the panel's trash button).             |
| AI Chat Sidebar ☑ toggle             | ⌘⇧L      | ON: the AI chat sidebar is shown.                                                                        |
| Tabs On Top Of Bottom Panel ☑ toggle | —        | ON: the bottom panel's tabs sit in a horizontal row on top of the panel (left rail when OFF).            |
| Distraction-Free Mode ☑ toggle       | ⇧F11     | ON: header, menu bar, sidebar and bottom panel are hidden — just the editor.                             |
| Touch Mode ☑ toggle                  | —        | ON: bigger touch targets and wider scrollbars for tablet and phone screens (composes with distraction-free mode). |
| Fullscreen                            | F11      | Toggles the browser's fullscreen API — the whole page fills the screen (distinct from distraction-free). |

**Editor**

| Item     | Shortcut | What it does                                                   |
|----------|----------|----------------------------------------------------------------|
| Editor ▸ | —        | Every editor-appearance toggle in one place — opens ▸ submenu. |

**Editor — submenu**

| Item                             | Shortcut | What it does                                                                                                    |
|----------------------------------|----------|-----------------------------------------------------------------------------------------------------------------|
| Word Wrap ☑ toggle              | —        | ON: long lines wrap onto the next row (OFF: horizontal scrollbar).                                              |
| Minimap ☑ toggle                | —        | ON: a scaled-down minimap overview renders beside the code.                                                     |
| Line Numbers ☑ toggle           | —        | ON: line numbers render in the code viewer.                                                                     |
| Indent Guides ☑ toggle          | —        | ON: thin vertical guide lines appear at each indent level.                                                      |
| Sticky Scroll ☑ toggle          | —        | ON: the innermost def/class header stays pinned at the top of the code pane while scrolling (the sticky-scroll behavior). |
| Typewriter Scrolling ☑ toggle   | —        | ON: the caret stays vertically centered while typing (writers' mode).                                           |
| Code Folding ☑ toggle           | —        | ON: def/class blocks can be collapsed with the fold chevrons.                                                   |
| Whitespace Characters ☑ toggle  | —        | ON: trailing spaces and tabs become visible markers.                                                            |
| Highlight Current Line ☑ toggle | —        | ON: the caret's line gets a subtle highlight band.                                                              |
| Spell Check ☑ toggle            | —        | ON: misspelled words in markdown/text buffers show as info diagnostics with an add-to-dictionary action.        |

**Zoom**

| Item                    | Shortcut | What it does                              |
|-------------------------|----------|-------------------------------------------|
| Increase Code Font Size | ⌘=       | Increases the code viewer font size.      |
| Decrease Code Font Size | ⌘-       | Decreases the code viewer font size.      |
| Reset Code Font Size    | ⌘0       | Resets the code font size to the default. |

**Refresh**

| Item            | Shortcut | What it does                                                                 |
|-----------------|----------|------------------------------------------------------------------------------|
| Refresh Project | ⌘⇧R      | Re-reads the project from disk; the icon spins while a refresh is in flight. |

### Window

The Window menu applies the nine named layout presets (the active one carries the ✓), saves and restores named workspace sessions, and toggles the split pane and AI chat panel.

**Layout Presets**

| Item                | Shortcut | What it does                                                                                                                                             |
|---------------------|----------|----------------------------------------------------------------------------------------------------------------------------------------------------------|
| Editor + Output     | —        | Sidebar, editor and the Output tab — the classic working view (✓ while active).                                                                         |
| Editor + Terminal   | —        | Sidebar, editor and the integrated terminal.                                                                                                             |
| Triple split        | —        | Sidebar, side-by-side split editor panes and the bottom panel.                                                                                           |
| Zen                 | —        | Distraction-free — just the editor (the ⇧F11 twin).                                                                                                      |
| Editor + AI Chat    | —        | The editor with the AI chat open on the side — pair-writing sessions.                                                                                    |
| Terminal Focus      | —        | Max-height terminal with the explorer hidden — shell-first work.                                                                                         |
| Stacked Split       | —        | Split editor panes stacked top/bottom with the Output tab below.                                                                                         |
| File Browser        | —        | Explorer only — file management, favorites and folder actions.                                                                                           |
| Full Studio         | —        | Everything on — explorer, side-by-side split panes, Output and the AI chat.                                                                              |
| Workspace Sessions… | —        | Save and restore named workspace sessions — open tabs, split panes, bottom panel and terminals, restorable per activity (e.g. Debugging, Paper writing). |
| Next Preset         | —        | Steps through the presets (the navbar layout cycler's twin).                                                                                             |

**Panels**

| Item                        | Shortcut | What it does                                                        |
|-----------------------------|----------|---------------------------------------------------------------------|
| Editor Split Pane ☑ toggle | —        | ON: the editor split pane is open (side-by-side / stacked).         |
| AI Chat Sidebar ☑ toggle   | —        | ON: the AI chat sidebar is shown.                                   |
| Zen / Distraction-Free      | ⇧F11     | Enters distraction-free mode — just the editor.                     |
| Reset Layout                | —        | Back to the default layout: sidebar + editor + bottom output panel. |

### Terminal

The Terminal menu manages the integrated terminal's sessions — new shell or Python REPL, clear, kill, send-selection — reaching the panel via the praxam:terminal-command event. The trigger carries a live session-count pill.

**Sessions**

| Item                    | Shortcut | What it does                                    |
|-------------------------|----------|-------------------------------------------------|
| New Shell Session       | —        | Starts a new shell session in the project root. |
| New Python REPL Session | —        | Starts a new Python REPL session.               |

**Manage**

| Item                 | Shortcut | What it does                            |
|----------------------|----------|-----------------------------------------|
| Clear Active Session | —        | Clears the active session's scrollback. |
| Kill Active Session  | —        | Kills the active session.               |
| Kill All Sessions    | —        | Kills every terminal session.           |

**Send & Focus**

| Item                       | Shortcut | What it does                                                           |
|----------------------------|----------|------------------------------------------------------------------------|
| Send Selection To Terminal | —        | Sends the editor's current selection (or line) to the active terminal. |
| Focus Terminal             | ⌘`       | Focuses the terminal input.                                            |

**Remote & containers**

| Item                | Shortcut | What it does                                                                                                                                                             |
|---------------------|----------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Docker Containers…  | —        | The local daemon's containers through a strict-allowlist docker CLI bridge — list, tail-100 logs, and start / stop / restart with confirmation (read-only first).         |
| SSH Remote…         | —        | Run commands on a remote host over SSH (key or agent auth — no passwords stored), stream the output, and scp the current file. The IDE itself stays local.                |


### Bookmarks

The Bookmarks menu is one jump surface for the favorites (starred files) and the editor line bookmarks; the full management dialog is All Bookmarks….

**Jump To**

| Item                                                                                 | Shortcut | What it does                                                                                                                                               |
|--------------------------------------------------------------------------------------|----------|------------------------------------------------------------------------------------------------------------------------------------------------------------|
| {Jump entry} — up to 12 live rows                                                    | —        | One row per favorite + line bookmark (the list is capped at 12); the entry's own icon plus a hint chip on the right, and the row tooltip repeats the hint. |
| No bookmarks yet — star files in the explorer or add line bookmarks from the editor. | —        | The empty-state explainer row shown while there are no entries.                                                                                            |

**Add & Manage**

| Item               | Shortcut | What it does                                                                                                                                 |
|--------------------|----------|----------------------------------------------------------------------------------------------------------------------------------------------|
| Bookmark This Line | —        | Toggles a bookmark on the editor's current line (line bookmarks target Python .py files — capability-gated with a hint when the kind can't). |
| All Bookmarks…     | —        | Opens the full bookmarks management dialog.                                                                                                  |

### Run & Go

The former separate Run and Go menus are one menu now: Execution on top, Navigation below — every option appears exactly once.

**Execution**

| Item                                             | Shortcut | What it does                                                                                                                                                                                              |
|--------------------------------------------------|----------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Run Script                                       | ⌘↵       | Runs the current file — Python (.py) or a registry language's own file (.js/.ts/.m/.r/.sh/.java/.c/.cpp/.rb/.php/.go/.lua/.pl/.rs/.jl/.kt/.swift/.ps1/.bat…); output streams live via Server-Sent Events. |
| Stop Running Script                              | ⌘.       | Stops the running script — SIGTERM, then SIGKILL after 1.5 s.                                                                                                                                             |
| Run All In Folder                                | —        | Runs every runnable file in the current folder sequentially — Python its full pipeline, the other languages their own runtimes.                                                                           |
| Run With Coverage                                | —        | Runs the current script with line-coverage tracing (Python .py files only).                                                                                                                               |
| Run In Console…                                  | —        | Runs the current script in the persistent Python console — state (imports, variables, figures) survives every run.                                                                                        |
| Debug With Pdb…                                  | —        | Switches to the Diagnostics tab and starts pdb debugging (Python .py files only).                                                                                                                         |
| Run With Tutor View…                             | —        | Records the run once, then steps through it with the stack, the heap and a plain-language narration (Python runs only).                                                                                   |
| Record & Replay…                                 | —        | The time-travel debugger: record an execution once, then scrub the timeline backward/forward, inspect any variable at any point (Python runs only).                                                       |
| Run On Multiple Pythons…                         | —        | Runs the current script on several registered interpreters at once and compares outputs, exit codes and compatibility (Python files only).                                                                |
| Line & Memory Profile…                           | —        | Runs the current script with per-line timing (gutter heat) and optional tracemalloc memory deltas (Python runs only).                                                                                     |
| Run Queue…                                       | —        | Live view of every run executing on the server, with per-run Stop.                                                                                                                                        |
| Scheduled Runs…                                  | —        | Re-runs the current Python script on a fixed interval while a Praxam tab is open.                                                                                                                         |
| Notify On Finish: Off / When Tab Hidden / Always | —        | The browser-notification quick toggle — the label shows the current mode and each click cycles Off → When Tab Hidden → Always (full options live in Settings → Python).                                   |

**Navigation**

| Item                     | Shortcut | What it does                                                                                             |
|--------------------------|----------|----------------------------------------------------------------------------------------------------------|
| Go To File…              | ⌘K       | Fuzzy-finds any script by name.                                                                          |
| Go To File (Project)…    | ⌘T       | The project-wide file picker.                                                                            |
| Go To Line…              | ⌘G       | Jumps to a line number in the current file (works in the code editor — .py and the runnable code kinds). |
| Go To Symbol…            | ⌘R       | Jumps to any function/class definition in the current file (the .py symbol index).                       |
| Go To Symbol In Project… | —        | Searches symbols across the WHOLE project (functions, classes, methods).                                 |
| Toggle Header / Source (C/C++) | ⌘⌥O  | Opens the same-stem .h/.hh/.hpp header or .c/.cc/.cpp/.cxx source of the current file (active folder first, then the project). |
| Back                     | ⌃-       | Goes back to the previously viewed file (enabled when the nav history has an earlier entry).             |
| Forward                  | ⌃⇧-      | Redoes a Back — returns to the file you left.                                                            |
| Recent Files…            | —        | Reopens a recently viewed file.                                                                          |
| Local File History…      | —        | Opens the local file history panel — every save creates a snapshot you can roll back to.                 |

### AI

The AI menu opens the chat, routes explain/improve questions to the integrated assistant or any enabled external endpoint, and holds the test generator and the multi-file agent.

**Chat**

| Item          | Shortcut | What it does                                                                                            |
|---------------|----------|---------------------------------------------------------------------------------------------------------|
| Open AI Chat… | ⌘⇧L      | Opens the AI chat assistant sidebar, streaming responses from the provider configured in Settings → AI. |

**Code Actions**

| Item                         | Shortcut | What it does                                                                                                                                                            |
|------------------------------|----------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Explain Current File With AI | —        | Asks the integrated AI to explain what the current script does, step by step. A plain item while no external endpoint is enabled; otherwise it opens ▸ submenu (below). |
| Improve Current File With AI | —        | Asks the integrated AI to suggest readability, performance and correctness improvements for the current script. Same submenu growth as Explain.                         |

**Explain / Improve — submenu (while an external AI endpoint is enabled)**

| Item                                      | Shortcut | What it does                                                                                            |
|-------------------------------------------|----------|---------------------------------------------------------------------------------------------------------|
| Praxam AI (Built-In)                      | —        | Sends the question to the integrated chat sidebar (the "sidebar" chip marks it).                        |
| External AI Endpoints                     | —        | The section label above the endpoint rows.                                                              |
| Ask {endpoint} — one per enabled endpoint | —        | Copies the question to the clipboard and opens that endpoint in a new tab (the "copies" chip marks it). |
| Copy Question Only                        | —        | Copies the question text to the clipboard without opening anything.                                     |

**Developer Tools**

| Item               | Shortcut | What it does                                                                                                               |
|--------------------|----------|----------------------------------------------------------------------------------------------------------------------------|
| Generate AI Tests… | —        | Generates pytest tests for the current file with AI; the label flips to "Generating Tests…" (disabled) until it completes. |
| Agent Mode…        | —        | Plans and applies multi-file AI edits with per-file approvals; every apply lands as ONE multi-file undo group.             |
| AI Settings…       | —        | Opens the Settings dialog directly on the AI tab.                                                                          |

### Data

The Data menu is the home of the data tools: the column-stats band, the full profiler deck, chart preview, the transform pipeline and the SQL workbench.

**Profile**

| Item              | Shortcut | What it does                                                                                                                                                                                  |
|-------------------|----------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Profile This File | —        | Turns on the column-stats band for the open table — type, min/max/mean, unique and missing counts per column (the "stats band" chip); enabled when a CSV, TSV or spreadsheet table is active. |
| Data Profiler…    | —        | The full column-profile card deck for any table (the "deck" chip): types, nulls, five-number summaries, distributions and outliers — drop a CSV, paste, or profile the open table.            |

**Explore & Transform**

| Item                | Shortcut | What it does                                                                                                                     |
|---------------------|----------|----------------------------------------------------------------------------------------------------------------------------------|
| Chart Preview…      | —        | Picks X/Y columns of the current CSV and gets an instant chart + a matplotlib snippet; enabled when a CSV or TSV file is active. |
| Transform Pipeline… | —        | Chains filter / sort / select / rename / group-by / pivot / join steps over the current CSV with a live preview (CSV/TSV only).  |
| SQL Workbench…      | —        | Opens the SQLite SQL workbench — pick a .db file, browse the schema, run read-only queries.                                      |

### Tools

The Tools menu is organized as submenus (the flat list had grown past forty rows) — nothing removed, nothing duplicated. Kind gating applies inside: linting targets .py, the Python workbenches need a .py file, Export filters by the open file's kind.

**Code**

| Item           | Shortcut | What it does                                                    |
|----------------|----------|-----------------------------------------------------------------|
| Code Quality ▸ | —        | Formatting, linting and the project test run — opens ▸ submenu. |
| Export ▸       | —        | Exports the current script / its output — opens ▸ submenu.      |

**Code Quality — submenu**

| Item                | Shortcut | What it does                                                                                           |
|---------------------|----------|--------------------------------------------------------------------------------------------------------|
| Format Current File | ⌘⇧F      | Formats the current file (black/ruff for .py, per-kind formatters otherwise) without leaving the menu. |
| Lint Current File   | —        | Lints the current file with ruff and shows the issues in the Diagnostics tab (Python source only).     |
| Run All Tests…      | —        | Runs pytest over every test in the project and shows a structured report.                              |

**Export — submenu (kind-filtered by the open file)**

| Item                      | Shortcut | What it does                                                                                                                                 |
|---------------------------|----------|----------------------------------------------------------------------------------------------------------------------------------------------|
| Markdown Report…          | —        | Exports the current script + its latest output as Markdown.                                                                                  |
| Jupyter Notebook…         | —        | Exports the current script as a Jupyter notebook.                                                                                            |
| Standalone HTML…          | —        | Exports the script + output as a self-contained HTML page.                                                                                   |
| Plain Text…               | —        | Exports the script + output as one plain-text file.                                                                                          |
| JSON Bundle…              | —        | Exports the script, its output and metadata as a machine-readable JSON bundle.                                                               |
| PDF (Print)…              | —        | Opens a print-ready sheet (source + output) and brings up the browser's Save-as-PDF dialog — works offline, no server trip.                  |
| Session Report (HTML)…    | —        | One styled HTML page with the code, its output, captured figures and your notes — the homework-submission format.                            |
| LaTeX Report (.tex)…      | —        | A pdflatex/Overleaf-ready .tex with the source and output as listings (imports back into Praxam itself).                                     |
| reStructuredText (.rst)…  | —        | Sphinx / docs-tooling ready reStructuredText.                                                                                                |
| Copy As Markdown          | —        | Puts the whole report (source + output + notes) on the clipboard — paste into a PR, issue or chat.                                           |
| GitHub-Ready Repo (.zip)… | —        | The current folder as a repository-ready .zip — README.md, .gitignore and requirements.txt scaffolded in (existing files never overwritten). |
| Compress File To ZIP…     | —        | Compresses the current file into a .zip stored in the same folder or any location you pick.                                                  |
| Compress Folder To ZIP…   | —        | Compresses the current folder into a .zip stored next to it or in any location you pick.                                                     |

**Analysis & Library**

| Item                 | Shortcut | What it does                                                                                      |
|----------------------|----------|---------------------------------------------------------------------------------------------------|
| Code Analysis ▸      | —        | The dependency graph, the regex lab, the notebook refinery, file comparison and the CI log visualizer — opens ▸ submenu. |
| Snippets & Library ▸ | —        | The snippet palette, the snippet manager and the project dictionary — opens ▸ submenu.            |

**Code Analysis — submenu**

| Item                        | Shortcut | What it does                                                                                                                                                       |
|-----------------------------|----------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Run Diff Timeline…          | —        | The last N runs of the open file side by side — stdout diffs, figures and timing, regressions visible the moment they appear.                                      |
| Smart Paste…                | —        | Converts the clipboard into what the script wants — CSV to a DataFrame literal, JSON to a dict, a URL to a citation comment (also offered automatically on paste). |
| Regex Lab…                  | —        | Live-highlights match groups against the current buffer or selection and copies the equivalent Python re snippet.                                                  |
| Dependency Graph…           | —        | An interactive, node-based map of this project's file imports and module dependencies.                                                                             |
| Notebook ⇄ Script Refinery… | —        | Converts notebooks into sectioned scripts (markdown cells as docstrings) and scripts back into notebooks.                                                          |
| Compare Two Files…          | —        | Compares any two files side by side (line diff with +/- markers).                                                                                                  |
| CI Log Visualizer…          | —        | Paste a GitHub Actions run's plain-text log (or drop the .txt export) — jobs, steps, statuses, durations and failure excerpts rendered as a vertical pipeline, parsed locally with no network calls. |
| Cancel Compare              | —        | Closes every open comparison dialog (files / clipboard / folders); dimmed while none is open.                                                                      |

**Snippets & Library — submenu**

| Item                | Shortcut | What it does                                                                                                                                                |
|---------------------|----------|-------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Snippets…           | Ctrl+/   | Opens the snippets palette — insert reusable code snippets.                                                                                                 |
| Snippet Manager…    | —        | Manages the snippet library — rename, edit, delete, import / export packs, the community marketplace, encrypted sync and the snippet-to-extension promoter. |
| Project Dictionary… | —        | Manages .praxam/spell-ignore.json — add, remove or clear the words spell-check skips.                                                                       |

**Workbenches**

| Item          | Shortcut | What it does                                                                                                                     |
|---------------|----------|-----------------------------------------------------------------------------------------------------------------------------------|
| Workbenches ▸ | —        | The data and Python workbenches — SQL engines, the API client, the hex editor, the smell scan, the Schema Designer and the anonymizer — opens ▸ submenu. |

**Workbenches — submenu**

| Item                  | Shortcut | What it does                                                                                                                                                                           |
|-----------------------|----------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| DuckDB Workbench…    | —        | SQL over analytical files — query .parquet / .csv / .feather with full SQL (window functions, joins) under a SELECT-only gate; targets the active analytical file or opens a picker.   |
| API Client (.http)…  | —        | A full REST client — opens an untitled in-memory .http draft (nothing written to disk until an explicit Save As); fully active whenever a .http/.rest file is open.                      |
| Hex Editor…          | —        | Binary inspector — hex + ASCII columns, offset navigation, search, guarded in-place byte editing.                                                                                      |
| AST Explorer…        | —        | Side panel with the file's abstract syntax tree — collapsible nodes with line spans; click a node to highlight its exact source range (Python files).                                  |
| Bytecode Inspector…  | —        | Shows what CPython actually executes — dis output aligned with the source, plus a diff mode after edits (Python files).                                                                |
| Docstring Studio…    | —        | Generates or repairs docstrings (Google / NumPy / Sphinx) with AI enrichment, a project-wide docstring coverage report, and the project-level README/documentation generator (Python files). |
| Code Smell Detector… | —        | The heuristic smell scan (any runnable language, no parser) — each row jumps to the smell's line and carries a "Suggest refactor with AI" button into the integrated AI chat.            |
| Task Runner Panel…   | —        | Auto-detected npm scripts, Makefile / justfile targets and pyproject tasks — one-click run, pinned favorites, per-task output channels.                                                 |
| Schema Designer…     | —        | The drag-and-drop ER canvas — draggable table cards, FK bezier edges (drag a column onto a column), the SQLite ⇄ DuckDB dialect toggle, DDL import + export.                            |
| Anonymize Data…      | —        | The PII workbench — paste or upload a CSV / SQL dump, the detector proposes the PII columns (email / phone / card / IP / date / name), and you pick a masking strategy per column.         |

**Utilities**

| Item                  | Shortcut | What it does                                                                                |
|-----------------------|----------|---------------------------------------------------------------------------------------------|
| Environment ▸         | —        | The dependency manager, run history, developer toolbox and the jump list — opens ▸ submenu. |
| Appearance & Access ▸ | —        | Accessibility options and the interface theme picker — opens ▸ submenu.                     |

**Environment — submenu**

| Item                | Shortcut | What it does                                                                                                                          |
|---------------------|----------|---------------------------------------------------------------------------------------------------------------------------------------|
| Project Health…     | —        | One glance at the project's condition — test coverage, comment-debt density and dependency staleness, scored locally on demand.       |
| Dependency Manager… | —        | The selected environment's installed packages — check outdated, update or remove any package, install new ones, pin requirements.txt. |
| Run History…        | ⌘⇧H      | Opens the run history drawer — see past runs and re-open them; carries a count chip (capped "99+").                                   |
| Developer Toolbox…  | —        | The offline developer toolbox — converters, encoders, hashes, UUID, time, color, cron, regex, diff, escape, faker.                    |
| Jump To…            | ⌘⇧J      | Jump — pinned tabs, favorites, recent files, folders and last runs in one overlay.                                                    |

**Appearance & Access — submenu**

| Item              | Shortcut | What it does                                                                                                          |
|-------------------|----------|-----------------------------------------------------------------------------------------------------------------------|
| Accessibility ▸   | —        | The accessibility option set (high contrast, font size, screen reader, motion, and the rest below) — opens ▸ submenu. |
| Interface Theme ▸ | —        | The full interface-theme picker; the trigger shows the active theme's label — opens ▸ submenu (50 themes below).      |

**Accessibility — submenu**

| Item                                     | Shortcut | What it does                                                                            |
|------------------------------------------|----------|-----------------------------------------------------------------------------------------|
| High-Contrast Mode ☑ toggle             | —        | ON: the high-contrast color theme is active.                                            |
| Large Text Mode (125%) ☑ toggle         | —        | ON: UI text renders at 125% for readability.                                            |
| Increase Code Font Size                  | —        | Bumps the code viewer font size up by 1 px.                                             |
| Decrease Code Font Size                  | —        | Bumps the code viewer font size down by 1 px.                                           |
| Dyslexia-Friendly Mode ☑ toggle         | —        | ON: wider letter-spacing + line-height + the Atkinson Hyperlegible font stack.          |
| Color-Blind Mode (Blue/Orange) ☑ toggle | —        | ON: red/green status indicators swap to blue/orange (deuteranopia/protanopia-friendly). |
| Screen Reader Mode ☑ toggle             | —        | ON: extra ARIA labels + keyboard hints for screen-reader users.                         |
| Reduce Motion ☑ toggle                  | —        | ON: animations and transitions are disabled.                                            |
| Enhanced Focus Rings ☑ toggle           | —        | ON: thicker focus rings for keyboard navigation.                                        |
| Wrap Tab Navigation ☑ toggle            | —        | ON: Tab wraps from the last focusable element back to the first.                        |
| Always Show Shortcut Hints ☑ toggle     | —        | ON: keyboard shortcut hints show next to every menu item / button that has one.         |
| Sticky Cursor Indicator ☑ toggle        | —        | ON: a visible caret indicator stays on the active line even when not focused.           |
| Highlight Current Line ☑ toggle         | —        | ON: a subtle highlight band renders on the line under the mouse / caret.                |
| Show Whitespace Characters ☑ toggle     | —        | ON: trailing whitespace and tab/space differences surface in the code viewer.           |
| Open Full Settings…                      | —        | Opens the full Settings dialog (⌘,).                                                    |

**Interface Theme — submenu (all 50 themes; the active one carries the ✓, every row shows a bg/accent swatch)**

| Item                                                | Shortcut | What it does                                                   |
|-----------------------------------------------------|----------|----------------------------------------------------------------|
| Praxam Light (`light`)                              | —        | The classic light workspace — clean paper white.               |
| Studio Light (`studio-light`)                       | —        | A calm default light — blue links, soft greys.                 |
| GitHub Light (`github-light`)                       | —        | GitHub's clean light interface — familiar and neutral.         |
| One Light (`one-light`)                             | —        | The classic balanced light — warm grey surfaces, blue accent.       |
| Quiet Light (`quiet-light`)                         | —        | A warm quiet light — rose-tinted paper for prose.              |
| Nord Light (`nord-light`)                           | —        | Nord's snowstorm side — frosty blues, cool and calm.           |
| Material Lighter (`material-lighter`)               | —        | Material Theme's lightest — pale blue panels, teal accent.     |
| Ayu Light (`ayu-light`)                             | —        | Ayu's daylight side — soft orange on cream greys.              |
| Everforest Light (`everforest-light`)               | —        | Everforest's daylight — green-tinged paper, calm contrast.     |
| Catppuccin Latte (`catppuccin-latte`)               | —        | Catppuccin's daylight side — soft pastel light.                |
| Solarized Light (`solarized-light`)                 | —        | The warm cream classic — reading-friendly daylight.            |
| Gruvbox Light (`gruvbox-light`)                     | —        | Retro groove in daylight — faded paper and warm ink.           |
| Paper Sepia (`paper-sepia`)                         | —        | An aged-manuscript sepia tone — gentle on the eyes.            |
| High Contrast Light (`high-contrast-light`)         | —        | Pure white with black ink — maximum readability.               |
| Alabaster (`alabaster`)                             | —        | The minimal light classic — near-white stone, one teal accent. |
| Tomorrow (`tomorrow-light`)                         | —        | Base16 Tomorrow Light — soft greys with steel-blue links.      |
| Horizon Light (`horizon-light`)                     | —        | Horizon's warm daylight — peach paper, coral accent.           |
| Rosé Pine Dawn (`rose-pine-dawn`)                   | —        | The Rosé Pine sunrise — warm dawn cream with rose accents.     |
| Winter Is Coming (Light) (`winter-is-coming-light`) | —        | Crisp pale frost — cool greys and an icy blue accent.          |
| Blueprint (`blueprint`)                             | —        | Engineering drafting paper — pale blue sheet, deep ink lines.  |
| Deuteranopia Safe (`cvd-deuteranopia`)              | —        | Blue/orange Okabe-Ito palette readable under deuteranopia.      |
| Protanopia Safe (`cvd-protanopia`)                  | —        | Sky-blue/vermillion Okabe-Ito palette readable under protanopia. |
| Tritanopia Safe (`cvd-tritanopia`)                  | —        | Red/teal Okabe-Ito palette readable under tritanopia.          |
| Praxam Dark (`dark`)                                | —        | The classic dark workspace — charcoal surfaces.                |
| One Dark (`one-dark`)                               | —        | The classic balanced dark — soft blue-grey surfaces.        |
| Studio Dark+ (`studio-dark`)                   | —        | A deep blue-charcoal dark.                                       |
| Monokai (`monokai`)                                 | —        | The classic warm dark with olive-brown editor vibes.           |
| Dracula (`dracula`)                                 | —        | The famous purple-tinted dark palette.                         |
| Nord (`nord`)                                       | —        | Blustery cold blues — calm, low-contrast arctic dark.          |
| Gruvbox Dark (`gruvbox-dark`)                       | —        | Retro groove — warm beige-on-brown contrast.                   |
| Solarized Dark (`solarized-dark`)                   | —        | Ethan Schoonover's precise low-glare dark laboratory.          |
| Tokyo Night (`tokyo-night`)                         | —        | Night-city blues with cyan neon accents.                       |
| Rosé Pine (`rose-pine`)                             | —        | All natural — muted rose and pine on a soft dark base.         |
| GitHub Dark (`github-dark`)                         | —        | GitHub's dark mode — deep neutral blues and soft greys.        |
| Catppuccin Mocha (`catppuccin-mocha`)               | —        | The soothing pastel dark — warm and low-strain.                |
| Catppuccin Frappé (`catppuccin-frappe`)             | —        | Catppuccin's middle roast — softer than Mocha, still pastel.   |
| Ayu Dark (`ayu-dark`)                               | —        | Ayu's calm dark — orange accents on slate blue.                |
| Everforest Dark (`everforest-dark`)                 | —        | Green-toned comfort — the calm of a forest at dusk.            |
| Kanagawa Wave (`kanagawa-wave`)                     | —        | The Great Wave palette — blue-ink sumi-e tones.                |
| Moonlight (`moonlight`)                             | —        | A violet night sky — indigo surfaces, lavender accent.         |
| Shades of Purple (`shades-of-purple`)               | —        | Royal purples with vivid cyan — a bold dark classic.           |
| Vesper (`vesper`)                                   | —        | Minimal matte black-grey — an essay in restraint.              |
| Synthwave '84 (`synthwave-84`)                      | —        | Neon retro-future — purple sunsets and hot pink.               |
| High Contrast Dark (`high-contrast-dark`)           | —        | Near-black with bright white text — maximum readability.       |
| Night Owl (`night-owl`)                             | —        | Sarah Drasner's deep navy night — electric blue accents.       |
| Material Ocean (`material-ocean`)                   | —        | Material's deepest blue with cyan ripples.                     |
| Arc Dark (`arc-dark`)                               | —        | The Arc desktop shell — slate surfaces, arcing blue.           |
| Rosé Pine Moon (`rose-pine-moon`)                   | —        | Rosé Pine's moonlit variant — twilight violet with rose.       |
| Panda Syntax (`panda-syntax`)                       | —        | The playful panda — warm charcoal with hot pink accents.       |
| Terminal Green (`terminal-green`)                   | —        | A retro CRT terminal — phosphor green on near-black.           |

### Extensions

The Extensions menu deep-links the six surfaces of the Extensions center dialog (in the panel's tab order), then lists the installed plugins live — one runnable item per contributed command.

**Extensions center**

| Item               | Shortcut | What it does                                                                                                                |
|--------------------|----------|-----------------------------------------------------------------------------------------------------------------------------|
| Manage Extensions… | —        | Built-in extensions — enable/disable, run commands (the Manage tab).                                                        |
| Examples Gallery…  | —        | One-click install from a dozen ready example plugins — the Install button flips to Uninstall once installed.                |
| Installed Plugins… | —        | Your installed plugins — enable/disable, run commands, uninstall, install from file or JSON; carries a count chip when > 0. |
| Plugin Tutor…      | —        | A 7-step walkthrough of manifests, permissions and the praxam.* API.                                                        |
| Verify Plugin…     | —        | Checks a plugin manifest field by field before installing it.                                                               |
| Test Plugin I/O…   | —        | Runs a plugin against a test document and watches its output live.                                                          |

**Installed — click to run**

| Item                                                | Shortcut | What it does                                                                                                                                                                           |
|-----------------------------------------------------|----------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| {Command title} — one per contributed command       | —        | Runs that command right away — the plugin acts in the active editor; the row shows the plugin's name as a chip. Disabled (with an explaining tooltip) while its plugin is not running. |
| {Plugin name} — one per plugin without commands     | —        | The plugin contributes no commands ("no commands" chip) — the item opens its card in the Installed tab instead.                                                                        |
| No plugins installed yet — try the Examples Gallery | —        | The disabled hint row shown while nothing is installed.                                                                                                                                |

### Git

The Git menu is the dedicated version-control tab; while the scripts folder is not inside a repository every repository action stays disabled with an honest hint, and an amber notice row explains: "No git repository detected — the actions below need one. Open a project inside a repository (or run git init in the scripts folder); they enable the moment a repository is found." The trigger carries the amber dirty-count pill.

**Repository**

| Item                     | Shortcut | What it does                                                                                                                                                            |
|--------------------------|----------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Commit…                  | —        | Stages and commits modified files — the Commit dialog with message + file checklist.                                                                                    |
| Commit History…          | —        | Browses the commit history — every commit's message, changed files and full diff.                                                                                       |
| Graph View…              | —        | The repository as a visual DAG — branch lanes, merge forks, refs badges and the stash stack; click a commit for its message, files and patch.                           |
| Branches…                | —        | Lists / creates / checks out / deletes branches (the branch picker dialog).                                                                                             |
| Stashes…                 | —        | The stash stack — push, pop, apply or drop stashes with a diff preview.                                                                                                 |
| View Changes…            | —        | Opens the Git Diff tab — side-by-side diff of every modified file; carries an "N modified" chip (capped "99+") while files are dirty.                                   |
| Review Changes With AI…  | —        | Scans the working diff hunk-by-hunk and leaves inline AI comments (bug risk, style, missing test) with one-click apply-fix; enabled only when there are modified files. |
| Resolve In Merge Editor… | —        | Resolves this file's conflict markers in the three-way merge editor (Ours / Base / Theirs columns, per-chunk accept).                                                   |

**Compare**

| Item               | Shortcut | What it does                                                                                              |
|--------------------|----------|-----------------------------------------------------------------------------------------------------------|
| Compare Two Files… | —        | Compares any two files side by side (line diff with +/- markers) — a file utility that also belongs here. |
| Cancel Compare     | —        | Closes every open comparison dialog (files / clipboard / folders); dimmed while none is open.             |

**Status**

| Item          | Shortcut | What it does                                                                                                                                       |
|---------------|----------|----------------------------------------------------------------------------------------------------------------------------------------------------|
| {Status line} | —        | The live disabled footer row: "No repository — version control actions are disabled", "N files with uncommitted changes", or "Working tree clean". |

### Collaborate

The Collaborate menu holds the Live Share-style session controls over the remote display — the owner hosts a room, guests join on the thin `/join` page and watch the owner's live screen in their own draggable popups. While a session is live the trigger shows the Users icon + a "N peers" badge with a pulsing dot, and Create/Join disable themselves; a Session Replay recording swaps the trigger's icon for a camcorder with a pulsing red dot and a REC pill.

**Live session**

| Item             | Shortcut | What it does                                                                                                                                                  |
|------------------|----------|---------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Create Session…  | —        | Opens the Create Session dialog — room code, door password, max participants (2–16) and the invite link, then starts hosting. Disabled while a session is live. |
| Join Session…    | —        | Joins an existing session — paste the invite link or room code; the dialog verifies the room, the password and the participant capacity before connecting. Disabled while a session is live. |
| Copy Invite Link | —        | Copies the invite link for the active session to the clipboard.                                                                                               |
| End Session      | —        | Ends the live session and disconnects every guest.                                                                                                            |
| Reviews…         | —        | The session's async review threads — PR-style file:line comments over the workspace (persisted with the room, every participant sees them live). Enabled only while a session is live. |

**Tools & Settings**

| Item                    | Shortcut | What it does                                                                                                                                                                                   |
|-------------------------|----------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| How It Works…           | —        | The step-by-step tutor: what a session is, hosting, joining, what syncs live, the see-or-behind-the-scenes switches and the privacy model.                                                     |
| Session Replay Studio…  | —        | Records the live session as an encrypted event log and replays it later — timeline scrubbing, per-participant tracks, export sealed with a passphrase; shows a pulsing REC chip while the recorder is capturing (it keeps running when the studio dialog is closed). |
| Collaboration Settings… | —        | Display name, cursor color, the DOM mirror scope, stream defaults and guest permissions (read-only vs edit) — the Settings dialog on its Collaboration tab.                                    |

### Focus

The Focus menu arms and controls the concentration timers, drives the shared ambient-sounds engine (which plays with or without a timer), and opens the floating widget's settings and the study statistics. Every item here is dynamic — the labels and chips follow the live timer state.

**Arm A Session (Starts On Your Click)**

| Item                                                          | Shortcut | What it does                                                                                                                                                                                                                                                                                                           |
|---------------------------------------------------------------|----------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Pomodoro 25/5                                                 | 25m      | The classic Pomodoro technique — 25 min focus, 5 min short breaks. ARMS the session: the clock waits for your Start click.                                                                                                                                                                                             |
| 52 / 17 Rule                                                  | 52m      | The 52/17 rule (DeskTime productivity study) — 52 min focus, 17 min breaks. Arms the session the same way.                                                                                                                                                                                                             |
| Deep Work 90                                                  | 90m      | One 90-minute ultradian deep-work cycle followed by a 20-minute recovery break. Arms the session.                                                                                                                                                                                                                      |
| Custom Session                                                | —        | Arms a session with your custom durations (set them in Focus Settings… below) — the countdown waits for Start.                                                                                                                                                                                                         |
| Start Countdown · {clock} armed / Countdown running · {clock} | —        | The explicit START — nothing counts down until this (or the widget's Start) is clicked. While armed it shows the armed clock; while running it becomes a disabled "Countdown running" row with a pulsing dot and a "live" chip (clicking would restart the clock); says "Start Countdown" alone when nothing is armed. |

**Session Control**

| Item                             | Shortcut | What it does                                                                                                                                                                                                      |
|----------------------------------|----------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Start / Pause / Resume · {clock} | —        | The smart button — the label follows the mode (Start · {clock} when armed, Pause · {clock} while running, Resume · {clock} while held, "Start · Pause · Resume" when idle); a "held" chip marks a paused session. |
| Skip Focus / Skip Break          | —        | Skips the remaining time of the current phase — the next phase starts immediately; a skipped focus block does not count toward the statistics. Reads "Skip Phase" (disabled) when no session is active.           |
| Stop Session · {clock}           | —        | Stops and resets the session — zen mode lifts, the tab title restores; disabled with no clock while nothing runs.                                                                                                 |

**Ambient Sounds (No Timer Needed)**

| Item                              | Shortcut | What it does                                                                                                                                                                               |
|-----------------------------------|----------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Ambient Sounds On / Off ☑ toggle | —        | ON: the whole ambient mix plays — fully independent of the focus timer (with nothing in the mix yet, a gentle rain starts by default). Carries an "N in mix" chip while tracks are active. |
| Ambient Mixer…                    | —        | All 121 sounds on one draggable panel: toggle any combination, per-track volume sliders, master volume, one-click blends (Rainy café, Deep forest, …); carries an "N on" chip.             |

**Timer & Statistics**

| Item                | Shortcut | What it does                                                                                                                  |
|---------------------|----------|-------------------------------------------------------------------------------------------------------------------------------|
| Show Floating Timer | —        | Shows the floating draggable timer — it stays on top of the IDE while you work.                                               |
| Hide Floating Timer | —        | Hides the floating timer; sessions keep running underneath.                                                                   |
| Focus Settings…     | —        | Opens the floating Focus widget on its settings page — focus/break durations, auto-chain, chime, zen mode and the daily goal. |
| Study Statistics…   | —        | Today's focus blocks and minutes, day streak and all-time totals.                                                             |

### Examples

The Examples menu creates complete, runnable example files into the selected folder (or the first folder) — file names and identifiers honor Settings → Editor → Naming style, and a disabled footer row states it: "Created in the selected folder · names follow your naming style". The structure is static: one submenu per language group (each trigger carrying its example count), cascading category → subcategory → example — submenus up to 3 levels deep. Single-category groups (R, SQL, JSON, YAML, Shell, Config, Data, Project Files, MATLAB and every registry language) skip the redundant category level and list their subcategories one level shallower; the multi-category groups (Python, Markdown, Text, Web) keep the full cascade. Every leaf list is 3–28 items, every submenu is capped-height scrollable, and every example row's tooltip repeats its description.

**Browse By Language — the 27 groups**

| Group         | Examples | Cascade                                                                    |
|---------------|----------|----------------------------------------------------------------------------|
| Python        | 2,150    | language → category → subcategory → example                                |
| Markdown      | 150      | language → category → subcategory → example                                |
| Text          | 150      | language → category → subcategory → example                                |
| R             | 50       | language → subcategory → example (single category)                         |
| SQL           | 50       | language → subcategory → example (single category)                         |
| JSON          | 50       | language → subcategory → example (single category)                         |
| YAML          | 50       | language → subcategory → example (single category)                         |
| Shell         | 50       | language → subcategory → example (single category)                         |
| Config        | 50       | language → subcategory → example (single category)                         |
| Data          | 50       | language → subcategory → example (single category)                         |
| Project Files | 50       | language → subcategory → example (single category)                         |
| MATLAB        | 50       | language → subcategory → example (single category)                         |
| Web           | 100      | language → category (Web Design / Web Development) → subcategory → example |
| Java          | 50       | language → subcategory → example (single category)                         |
| C             | 50       | language → subcategory → example (single category)                         |
| C++           | 50       | language → subcategory → example (single category)                         |
| Ruby          | 50       | language → subcategory → example (single category)                         |
| PHP           | 50       | language → subcategory → example (single category)                         |
| Go            | 50       | language → subcategory → example (single category)                         |
| Lua           | 50       | language → subcategory → example (single category)                         |
| Perl          | 50       | language → subcategory → example (single category)                         |
| Rust          | 50       | language → subcategory → example (single category)                         |
| Julia         | 50       | language → subcategory → example (single category)                         |
| Kotlin        | 50       | language → subcategory → example (single category)                         |
| Swift         | 50       | language → subcategory → example (single category)                         |
| PowerShell    | 50       | language → subcategory → example (single category)                         |
| Batch         | 50       | language → subcategory → example (single category)                         |

### Help

The Help menu holds the shortcuts reference and trainer, the tutorial, the PWA install offer, the update check, and the about links.

**Getting Started**

| Item                | Shortcut | What it does                                                                                                                                                                                                                           |
|---------------------|----------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Keyboard Shortcuts… | —        | Opens the keyboard shortcuts reference dialog (custom bindings from Settings → Shortcuts replace the defaults, with a "custom" badge).                                                                                                 |
| Shortcut Trainer…   | —        | Browses + practices the keyboard shortcuts — press the combo, get instant feedback.                                                                                                                                                    |
| Show Tutorial…      | —        | Re-shows the first-launch tutorial walkthrough (5 steps).                                                                                                                                                                              |
| Install As App…     | —        | Shows the browser's PWA install dialog (own window, own taskbar entry, offline-capable; needs a Chromium-family browser — for a desktop window on any browser use: bun run desktop). Rendered only while the install offer is pending. |
| Check for Updates…  | —        | Checks the GitHub releases for a newer version of Praxam (cadence configurable in Settings → Advanced).                                                                                                                                |
| Environment Doctor…  | —        | A local health check of python3, git, node, docker, bun, curl and make — detects, reports, and suggests per-OS fix commands; never installs anything itself.                                                                        |
| Workspace Stats…     | —        | The local-only dashboard of your coding activity (languages, lines, runs, AI interactions) — stored on this device, never uploaded.                                                                                                  |

**About**

| Item                     | Shortcut | What it does                                                                                                           |
|--------------------------|----------|------------------------------------------------------------------------------------------------------------------------|
| About The Author…        | —        | Opens the author profile dialog — Hossam Magdy Balaha (education, citation metrics, selected highlights, links).       |
| View On GitHub ↗         | —        | Opens the project's GitHub repository in a new tab.                                                                    |
| Read The Docs ↗          | —        | Opens the full documentation (readthedocs.io) — guides, settings, shortcuts and the whole reference set, in a new tab. |
| Support The Project ☕ ↗ | —        | The optional, one-click way to say thanks on Buy Me A Coffee (the app is free and stays free).                         |
| Support QR (Scan On Phone) | —     | The local coffee-QR dialog — scan it with a phone camera to reach the support page; nothing is embedded, the dialog's own button opens the external page. |

## The quick-actions strip (the menu bar's right edge)

Always-on buttons first (13), then the opt-in extras (19) configured in Settings ▸ Nav ▸ Top-right quick actions — the opt-in switches default to OFF, and while off the button is completely hidden from the bar (its action stays reachable from the menus). The whole strip pans horizontally (wheel / middle-drag / Shift+wheel) and is width-capped at half the bar, so the cluster can never crowd out the menus.

| Button                           | Shortcut     | What it does                                                                                                                                                                                                                                                   |
|----------------------------------|--------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Run                              | —            | "Run the current file — or the pinned entry point when one is set (right-click a file ▸ Pin as run entry point)"; shows the active run-config's name as a badge, dimmed (with a tooltip) when the open file is not runnable.                                   |
| Jump                             | Ctrl+Shift+J | "Jump to anything — pinned tabs, favorites, recents, last runs (Ctrl+Shift+J)".                                                                                                                                                                                |
| Screenshot (split button)        | —            | "Screenshots — fires the default kind (…). Change it under Settings → Capture → Screenshot Capture; the chevron picks another kind once (Edit ▸ Screenshots too)" — the chevron dropdown lists Screenshot: window… / code… / region… with the default checked. |
| Developer Toolbox                | —            | "Developer Toolbox — offline converters, encoders, hashes, generators, colors, network, time, reference, media studios (Tools → Developer Toolbox too)".                                                                                                       |
| Layout preset (dropdown)         | —            | "Layout: {label} — click to pick another": the dropdown lists all nine presets ("active" chip on the current one), then Step To Next Preset and Reset Layout.                                                                                                  |
| Terminal toggle                  | Ctrl+`       | "Toggle the terminal panel (Ctrl+`)"; pressed-state styling while open.                                                                                                                                                                                        |
| Command palette (opt-in)         | Ctrl+Shift+P | "Command palette — every action in one searchable list (Ctrl+Shift+P)".                                                                                                                                                                                        |
| Distraction-free (opt-in)        | Shift+F11    | "Distraction-free mode — just the editor (Shift+F11)".                                                                                                                                                                                                         |
| Run queue (opt-in)               | —            | "Run queue — every run executing right now, with per-run Stop".                                                                                                                                                                                                |
| Scheduled runs (opt-in)          | —            | "Scheduled runs — re-run scripts on a fixed interval".                                                                                                                                                                                                         |
| Go to file (opt-in)              | ⌘T           | "Go to file (⌘T) — jump straight to any file in the project".                                                                                                                                                                                                  |
| Bookmarks (opt-in)               | —            | "Bookmarks — favorites + line bookmarks, one click to jump".                                                                                                                                                                                                   |
| Dependency Manager (opt-in)      | —            | "Dependency Manager — browse / install / remove the environment's pip packages".                                                                                                                                                                               |
| Jump list (opt-in)               | —            | "Jump list — symbols and outline places in the open file".                                                                                                                                                                                                     |
| Go to symbol in project (opt-in) | —            | "Go to symbol in project — functions, classes, methods across every folder".                                                                                                                                                                                   |
| Snippets (opt-in)                | Ctrl+/       | "Snippets palette (Ctrl+/) — insert reusable code snippets".                                                                                                                                                                                                   |
| Snippet Manager (opt-in)         | —            | "Snippet Manager — rename, edit, delete, import / export snippet packs".                                                                                                                                                                                       |
| Local file history (opt-in)      | —            | "Local file history — every save creates a snapshot you can roll back to".                                                                                                                                                                                     |
| Commit history (opt-in)          | —            | "Git commit history — messages, changed files and full diffs".                                                                                                                                                                                                 |
| Git changes (opt-in, badge)      | —            | "Git diff — side-by-side diff of every modified file"; carries a violet dirty-count badge (capped "99+").                                                                                                                                                      |
| Chart preview (opt-in)           | —            | "Chart preview — pick X/Y columns of the current CSV and get an instant chart"; disabled with a hint until a CSV/TSV file is active.                                                                                                                           |
| SQLite workbench (opt-in)        | —            | "SQLite workbench — pick a .db file, browse the schema, run read-only queries".                                                                                                                                                                                |
| Fullscreen (opt-in)              | F11          | "Fullscreen (F11) — the browser's whole window".                                                                                                                                                                                                               |
| Shortcut trainer (opt-in)        | —            | "Shortcut trainer — browse + practice the keyboard shortcuts with instant feedback".                                                                                                                                                                           |
| Keyboard shortcuts (opt-in)      | —            | "Keyboard shortcuts — the full reference dialog".                                                                                                                                                                                                              |
| Search                           | Ctrl+K       | "Search scripts (Ctrl+K)".                                                                                                                                                                                                                                     |
| AI chat                          | —            | "Toggle AI chat assistant"; pressed-state styling while open.                                                                                                                                                                                                  |
| Run history (badge)              | ⌘⇧H          | "Run history (⌘⇧H)"; carries an emerald run-count badge (capped "99+").                                                                                                                                                                                        |
| Refresh                          | ⌘⇧R          | "Refresh project (⌘⇧R)"; the icon spins while refreshing.                                                                                                                                                                                                      |
| Settings                         | ⌘,           | "Settings (⌘,)".                                                                                                                                                                                                                                               |
| Interface theme (dropdown)       | —            | "Interface theme: {label} — click to pick a theme": lists all 50 themes with swatches (dark-family rows carry a moon glyph), the active one checked.                                                                                                           |
| Active-project chip              | —            | "Active project: {name}" — a passive indicator chip, not a button.                                                                                                                                                                                             |

## Right-click context menus

Every right-click menu below is data-driven: the group set and its order come from the kind/surface spec (src/lib/context-menu-spec.ts via MenuGroups), so a group renders only when the right-clicked thing's kind allows it — the surviving groups keep the canonical relative order. The header row always shows the file's name (or the selection count).

### Explorer — a file (single selection)

**Top-level groups & items**

| Item          | Shortcut | What it does                                                                                                                |
|---------------|----------|-----------------------------------------------------------------------------------------------------------------------------|
| Open ▸        | —        | Opens the file in the editor, in the split pane, or with the terminal cd'd into its containing folder — opens ▸ submenu.    |
| Run ▸         | ⌘↵       | Every way to execute this file (run, console, terminal, task, coverage, pdb, interpreter picker, pytest) — opens ▸ submenu. |
| Organize ▸    | —        | Rename the file or create a new file / subfolder next to it — opens ▸ submenu.                                              |
| Format ▸      | —        | Auto-format / re-indent the file on disk without opening it (undoable from the editor's local history) — opens ▸ submenu.   |
| Workspace ▸   | —        | Pin, AI context, snapshots, read-only lock — opens ▸ submenu.                                                               |
| AI ▸          | —        | Explain, review or test this file with the AI assistant — opens ▸ submenu.                                                  |
| Clipboard ▸   | ⌘X / ⌘C  | Cut / copy the file, its name, or its path — opens ▸ submenu.                                                               |
| Appearance ▸  | —        | Pick a custom icon, icon color and text color for this file — opens ▸ submenu.                                              |
| Send ▸        | —        | Download the file or reveal it in your OS file explorer — opens ▸ submenu.                                                  |
| Export ▸      | —        | Export this file — the formats its type supports — opens ▸ submenu.                                                         |
| Compare       | —        | The compare group: the merge editor, clipboard / another-file compares, and the Compare ▸ history submenu (table below).    |
| Move / Copy ▸ | —        | Move or copy this file to another folder (with optional rename) — opens ▸ submenu.                                          |
| Delete…       | —        | Deletes this file permanently (cannot be undone).                                                                           |
| Properties    | —        | Shows file metadata: size, type, modification date, path, line/word/char count, hash, description, tags.                    |

**Open — submenu**

| Item               | Shortcut | What it does                                                                                     |
|--------------------|----------|--------------------------------------------------------------------------------------------------|
| Open               | —        | Opens this file in the editor (same as left-click).                                              |
| Open In Split View | —        | Opens the file, then shows it side-by-side in the read-only split pane (Ctrl+\ toggles it back). |
| Open in Terminal   | —        | Opens the integrated terminal in the file's containing directory (subfolder-aware).              |

**Run — submenu**

| Item                | Shortcut | What it does                                                                                                                                                                                      |
|---------------------|----------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Run                 | ⌘↵       | Opens this file and runs it now — output streams to the panel below.                                                                                                                              |
| Run In Console      | —        | Runs the file in the persistent Python console (bottom panel) without opening it (Python only).                                                                                                   |
| Run In Terminal     | —        | Executes the file inside the integrated terminal with its OWN interpreter (node / Rscript / bash / ruby / gcc / …) — interactive stdin/stdout, exactly like a real shell run.                     |
| Run Task…           | —        | Shown for task files (package.json / Makefile / justfile / pyproject.toml): opens the Tasks panel and runs the file's first task — every task it defines is listed there with its own Run button. |
| Run With Coverage…  | —        | Opens the file and runs it with line-coverage tracing — the Diagnostics panel shows the per-line heatmap (Python only).                                                                           |
| Debug With pdb…     | —        | Starts an interactive pdb session on this file inside the integrated terminal — breakpoints with b, step with n/s, continue with c (Python only).                                                 |
| Run With…           | —        | Runs the file with a specific Python interpreter — a one-shot override of Settings → Python (Python only).                                                                                        |
| Run pytest On File… | —        | Runs pytest on just this file and shows a structured pass/fail report (Python only).                                                                                                              |

**Organize — submenu**

| Item                                     | Shortcut | What it does                                                               |
|------------------------------------------|----------|----------------------------------------------------------------------------|
| Rename…                                  | —        | Renames this file (stays in the same folder).                              |
| New File Here…                           | —        | Creates a new file next to this one (inside the same folder / subfolder).  |
| New Subfolder Here…                      | —        | Creates a new subfolder next to this one.                                  |
| Duplicate                                | —        | Creates a copy of this file in the same folder (named "<stem> (1).<ext>"). |
| Add To Favorites / Remove From Favorites | —        | Stars or unstars this file (favorites pin to the top of the explorer).     |

**Format — submenu**

| Item                                    | Shortcut | What it does                                                                                                                                             |
|-----------------------------------------|----------|----------------------------------------------------------------------------------------------------------------------------------------------------------|
| Auto-Format (black / ruff)              | —        | Formats this Python file on disk through black / ruff (the same engine as Edit ▸ Format Document); the built-in fallback runs when neither is installed. |
| Auto-Indent                             | —        | Re-indents the file to the configured indentation (Settings → Editor → Indentation) without opening it.                                                  |
| Auto-Format {kind} / Auto-Indent {kind} | —        | For non-Python kinds the labels name the kind (e.g. Auto-Format JSON); the indent twin is omitted for kinds that have none.                              |

**Workspace — submenu**

| Item                                           | Shortcut | What it does                                                                                                                 |
|------------------------------------------------|----------|------------------------------------------------------------------------------------------------------------------------------|
| Pin As Run Entry Point / Unpin Run Entry Point | —        | Makes the navbar Run button target this file regardless of which file is open (runnable files only).                         |
| Add File To AI Context                         | —        | Attaches this file to every AI chat message — the chat sidebar shows it as attached context.                                 |
| Save Labeled Snapshot Now…                     | —        | Saves a labeled copy of the file's current content to the Local file history.                                                |
| Lock Read-Only / Unlock (Allow Edits)          | —        | Locks this file read-only — the viewer's Edit affordances disappear until you unlock it here.                                |
| Open SQL Workbench…                            | —        | Shown for .db / .sqlite / .sqlite3 / .db3 files: opens the SQLite workbench — schema tree, read-only queries, saved queries. |

**AI — submenu**

| Item                          | Shortcut | What it does                                                                                  |
|-------------------------------|----------|-----------------------------------------------------------------------------------------------|
| Edit With AI…                 | —        | Opens the file in the editor and shows the draggable Edit-with-AI card on it (Ctrl+I).        |
| Explain This File With AI…    | —        | Opens the AI chat with this file and a walk-through prompt.                                   |
| Review & Improve With AI…     | —        | Asks the AI to review this file for bugs and style and propose improvements.                  |
| Generate Tests For This File… | —        | Generates a pytest suite for this file (live preview, then written next to it — Python only). |

**Clipboard — submenu**

| Item                     | Shortcut | What it does                                                                         |
|--------------------------|----------|--------------------------------------------------------------------------------------|
| Copy File Name           | —        | Copies just the file name to the clipboard.                                          |
| Copy Name (No Extension) | —        | Copies the name without its extension — QuickSort.py → QuickSort.                    |
| Copy As Module Path      | —        | Copies the dotted import path — Algorithms.Sorting.QuickSort (Python only).          |
| Copy As Import Statement | —        | Copies a ready import line — from Algorithms.Sorting import QuickSort (Python only). |
| Copy Path                | —        | Copies the file's relative path (folder/file).                                       |
| Copy Absolute Path       | —        | Copies the file's absolute filesystem path (server-side).                            |
| Copy File Contents       | —        | Fetches the file fresh from disk and copies its full text.                           |
| Cut                      | ⌘X       | Cuts this file — then right-click a folder and pick Paste to move it.                |
| Copy                     | ⌘C       | Copies this file — then right-click a folder and pick Paste to copy it.              |

**Appearance — submenu**

| Item          | Shortcut | What it does                                                             |
|---------------|----------|--------------------------------------------------------------------------|
| Icon & Color… | —        | Picks this file's icon and its color (applies to the icon and the name). |

**Send — submenu**

| Item                   | Shortcut | What it does                                          |
|------------------------|----------|-------------------------------------------------------|
| Download               | —        | Downloads this file to your computer.                 |
| Open Containing Folder | —        | Opens the containing folder in your OS file explorer. |

**Export — submenu (kind-filtered: only the formats this file's type supports)**

| Item                      | Shortcut | What it does                                                                                                                                              |
|---------------------------|----------|-----------------------------------------------------------------------------------------------------------------------------------------------------------|
| Markdown Report…          | —        | Exports this file + its latest output as a Markdown (.md) report.                                                                                         |
| Jupyter Notebook…         | —        | Exports this file as a Jupyter notebook (.ipynb) — # %% markers split it into cells, Markdown blocks become markdown cells.                               |
| Standalone HTML…          | —        | Exports the file + output as a self-contained styled HTML page.                                                                                           |
| Plain Text…               | —        | Exports the file + (optional) output as one plain-text (.txt) file.                                                                                       |
| JSON Bundle…              | —        | Exports a machine-readable JSON bundle (.json) of the file, its output and metadata.                                                                      |
| PDF (Print)…              | —        | Opens a print-ready sheet and brings up the browser's Save-as-PDF dialog.                                                                                 |
| Session Report (HTML)…    | —        | One styled HTML page with this file's code, output, figures and notes — the homework-submission format.                                                   |
| LaTeX Report (.tex)…      | —        | Exports this file as a pdflatex-ready LaTeX report (.tex).                                                                                                |
| reStructuredText (.rst)…  | —        | Exports this file as reStructuredText (.rst) — Sphinx / docs tooling format.                                                                              |
| Copy As Markdown          | —        | Copies this file + its output as Markdown straight to the clipboard.                                                                                      |
| GitHub-Ready Repo (.zip)… | —        | The folder containing this file as a repository-ready .zip — README.md, .gitignore and requirements.txt scaffolded in (existing files never overwritten). |
| Compress To ZIP…          | —        | Compresses this file into a .zip stored in the same folder or any location you pick.                                                                      |

**Compare**

| Item                       | Shortcut | What it does                                                                                             |
|----------------------------|----------|----------------------------------------------------------------------------------------------------------|
| Resolve In Merge Editor…   | —        | Opens the three-way merge editor (Ours / Base / Theirs columns) when this file carries conflict markers. |
| Compare With Clipboard…    | —        | Diffs this file against the text currently on your clipboard.                                            |
| Compare With Another File… | —        | Picks any second file and diffs the two side by side.                                                    |
| Compare ▸                  | —        | The history compares — opens ▸ submenu.                                                                  |

**Compare — submenu**

| Item                | Shortcut | What it does                                                                                              |
|---------------------|----------|-----------------------------------------------------------------------------------------------------------|
| With Local History… | —        | Opens this file in the Local History panel — every save created a snapshot you can diff and roll back to. |
| With git HEAD…      | —        | Opens the Git Diff panel on this file — your uncommitted changes vs the last commit.                      |

**Move / Copy — submenu**

| Item     | Shortcut | What it does                                                                 |
|----------|----------|------------------------------------------------------------------------------|
| Move To… | —        | Picks a destination folder — the file moves there (cut + paste in one step). |
| Copy To… | —        | Picks a destination folder — a copy is created there (the original stays).   |

### Explorer — a multi-selection

While the right-clicked file is part of a multi-selection (Ctrl/⇧ click), ONLY the batch actions below show — the single-file items stay hidden until the selection is cleared. The header reads "N files selected".

**Batch actions**

| Item                 | Shortcut | What it does                                                                                               |
|----------------------|----------|------------------------------------------------------------------------------------------------------------|
| Organize Selected ▸  | —        | Favorite or restyle every selected file at once — opens ▸ submenu.                                         |
| Clipboard ▸          | —        | Copy / cut / zip the selection — then right-click a folder and pick Paste — opens ▸ submenu.               |
| Split Selected ▸     | —        | Opens every selected file in its own split editor pane — opens ▸ submenu.                                  |
| Move Selected To… ▸  | —        | Moves every selected file into a folder of your choice — opens ▸ submenu (one row per destination folder). |
| Delete Selected (N)… | —        | Deletes every selected file permanently (cannot be undone).                                                |
| Clear Selection      | —        | Clears the multi-selection.                                                                                |

**Organize Selected — submenu**

| Item                       | Shortcut | What it does                                                                    |
|----------------------------|----------|---------------------------------------------------------------------------------|
| Favorite Selected (N)      | —        | Toggles favorites for every selected file.                                      |
| Icon & Color Selected (N)… | —        | Picks ONE icon / icon color / text color and applies it to every selected file. |

**Clipboard — submenu**

| Item              | Shortcut | What it does                                                           |
|-------------------|----------|------------------------------------------------------------------------|
| Copy Selected (N) | —        | Copies every selected file — then right-click a folder and pick Paste. |
| Cut Selected (N)  | —        | Moves every selected file — then right-click a folder and pick Paste.  |
| Zip Selected (N)… | —        | Zips every selected file into ONE archive and downloads it.            |

**Split Selected — submenu**

| Item            | Shortcut | What it does                             |
|-----------------|----------|------------------------------------------|
| Split {N} right | —        | One side-by-side pane per selected file. |
| Split {N} down  | —        | One stacked pane per selected file.      |

**Move Selected To… — submenu (dynamic)**

| Item                                       | Shortcut | What it does                                                                                                  |
|--------------------------------------------|----------|---------------------------------------------------------------------------------------------------------------|
| {Folder name} — one per destination folder | —        | Moves the N selected file(s) into that folder (folders that already contain every selected file are omitted). |

### Explorer — a folder or subfolder

One menu serves the root folder rows and the nested subfolder rows (the nested scope narrows every count). The synthetic project-root row hides Rename, the zip exports and Delete; its header shows the project name.

**Top-level groups & items**

| Item                  | Shortcut | What it does                                                                                                                                                |
|-----------------------|----------|-------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Run All Scripts (N)   | —        | Runs all N runnable files in this folder sequentially (Python its full pipeline, other languages their own runtimes), each result added to the run history. |
| Format (N) ▸          | —        | Auto-format / re-indent every formattable file in the folder on disk (unsuitable files are skipped) — opens ▸ submenu.                                      |
| Paste                 | —        | Pastes the cut/copied file(s) into this folder (the row names what is on the clipboard); disabled with a hint when nothing is on it.                        |
| Rename…               | —        | Renames this folder (all files inside stay).                                                                                                                |
| Open in Terminal      | —        | Opens the integrated terminal inside this folder (cd there; a new shell session starts if none is live).                                                    |
| Create ▸              | —        | New files, examples, templates and imports into this folder — opens ▸ submenu.                                                                              |
| Clipboard ▸           | —        | Paste into this folder, or copy its name / path — opens ▸ submenu.                                                                                          |
| Organize ▸            | —        | Find, rename, unfavorite, collapse / expand — opens ▸ submenu.                                                                                              |
| Appearance ▸          | —        | Icon & color, sorting — opens ▸ submenu.                                                                                                                    |
| Reveal In OS Explorer | —        | Opens this folder in your OS file explorer (Explorer / Finder / file manager).                                                                              |
| Export ▸              | —        | Export or compress this folder — opens ▸ submenu.                                                                                                           |
| Diagnostics ▸         | —        | Lint summary and folder metadata — opens ▸ submenu.                                                                                                         |
| Workspace ▸           | —        | Open, compare, scaffold, tree — opens ▸ submenu.                                                                                                            |
| Delete…               | —        | Deletes this folder and ALL files inside it (cannot be undone); never offered on the project root.                                                          |

**Format — submenu**

| Item                | Shortcut | What it does                                                                                                                                                      |
|---------------------|----------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Auto-Format All (N) | —        | Formats every suitable file in the folder sequentially (Python through black / ruff, other kinds through their offline formatters); unsuitable files are skipped. |
| Auto-Indent All (N) | —        | Re-indents every suitable file to the configured indentation — line content untouched.                                                                            |

**Create — submenu**

| Item                 | Shortcut | What it does                                                                                                                                               |
|----------------------|----------|------------------------------------------------------------------------------------------------------------------------------------------------------------|
| New File Here…       | —        | Creates a new empty file in this folder.                                                                                                                   |
| New Subfolder Here…  | —        | Creates a subfolder inside this folder (folders can nest further).                                                                                         |
| New Example… ▸       | —        | The same language → (category) → subcategory → example cascade as the Examples menu, created into this folder.                                             |
| New From Template… ▸ | —        | The shipped script templates (fetched on hover): one row per template with its description; shows "Loading Templates…" / "No Templates Available." states. |
| Upload Files Here…   | —        | Uploads one or more files from your computer into this folder.                                                                                             |
| Import .zip Here…    | —        | Extracts a .zip archive's contents into this folder (label flips to "Importing…" while busy).                                                              |

**Clipboard — submenu**

| Item                   | Shortcut | What it does                                                                                  |
|------------------------|----------|-----------------------------------------------------------------------------------------------|
| Paste (move / copy: …) | —        | Pastes the clipboard's file(s) into this folder — the label names the mode and what is on it. |
| Copy Folder Name       | —        | Copies the folder name to the clipboard.                                                      |
| Copy Path              | —        | Copies the folder's relative path.                                                            |
| Copy Absolute Path     | —        | Copies the folder's absolute filesystem path (server-side).                                   |

**Organize — submenu**

| Item                     | Shortcut | What it does                                                                                                                       |
|--------------------------|----------|------------------------------------------------------------------------------------------------------------------------------------|
| Find In Folder…          | —        | Quick-filters this folder's files by name — bubbles the matching letters (Esc restores).                                           |
| Search In Folder…        | —        | Full-text search across this folder's files — results jump to the matching file and line.                                          |
| Rename…                  | —        | Renames this folder (hidden on the project-root row).                                                                              |
| Unfavorite All Files (N) | —        | Removes all N favorites from this folder at once — the files themselves are untouched; disabled with a hint when none are starred. |
| Collapse All Folders     | —        | Collapses every folder in the explorer.                                                                                            |
| Expand All Folders       | —        | Expands every folder in the explorer.                                                                                              |
| Refresh Tree             | —        | Re-reads the folder from disk (new, deleted or renamed files appear immediately).                                                  |

**Appearance — submenu**

| Item          | Shortcut | What it does                                                               |
|---------------|----------|----------------------------------------------------------------------------|
| Icon & Color… | —        | Picks this folder's icon and its color (applies to the icon and the name). |
| Sort By ▸     | —        | How files inside folders are ordered — opens ▸ submenu.                    |

**Sort By — submenu**

| Item       | Shortcut | What it does                                                                                            |
|------------|----------|---------------------------------------------------------------------------------------------------------|
| Name       | —        | Alphabetical order (✓ on the active mode).                                                             |
| Modified   | —        | Newest or oldest first.                                                                                 |
| Size       | —        | Largest or smallest first.                                                                              |
| Type       | —        | Grouped by extension.                                                                                   |
| Ascending  | —        | The direction for the active mode (A → Z, oldest first, or smallest first); ✓ on the active direction. |
| Descending | —        | The reversed direction (Z → A, newest first, or largest first).                                         |

**Export — submenu**

| Item                      | Shortcut | What it does                                                                                                                        |
|---------------------------|----------|-------------------------------------------------------------------------------------------------------------------------------------|
| Download Folder As .zip   | —        | Downloads the whole folder (all files, recursively) as a .zip archive (hidden on the project-root row).                             |
| Export Folder As .ipynb   | —        | Combines every .py file in the folder (and its subfolders) into one Jupyter notebook — each script becomes a section of # %% cells. |
| GitHub-Ready Repo (.zip)… | —        | This folder as a repository-ready .zip — README.md, .gitignore and requirements.txt scaffolded in (hidden on the project-root row). |
| Compress To ZIP…          | —        | Compresses this folder into a .zip stored next to it, or in any location you pick (hidden on the project-root row).                 |

**Diagnostics — submenu**

| Item            | Shortcut | What it does                                                                                                                    |
|-----------------|----------|---------------------------------------------------------------------------------------------------------------------------------|
| Issues Summary… | —        | Lints every Python file in the folder and summarizes the issues (unused imports, unused vars, …) — download or save the report. |
| Properties      | —        | Shows folder metadata: file count, total size, modification date, largest file, newest file.                                    |

**Workspace — submenu**

| Item                         | Shortcut | What it does                                                                                                             |
|------------------------------|----------|--------------------------------------------------------------------------------------------------------------------------|
| Open As Workspace Root…      | —        | Makes this folder the active project root — the explorer switches to it (hidden on the project-root row).                |
| Compare With Another Folder… | —        | Diffs this folder against another one — same / modified / only-in-A / only-in-B, by relative path.                       |
| Copy Folder Tree (Text)      | —        | Copies this folder's file list as an indented text tree.                                                                 |
| Scaffold From Blueprint…     | —        | Creates a ready-made mini-project (Data analysis / Package skeleton / ML experiment / Report bundle) inside this folder. |

### Explorer — the blank area

Right-clicking the explorer's blank bottom area shows the IDE's folder actions instead of the browser's default menu, under an "Explorer" header label.

**Top-level groups & items**

| Item       | Shortcut | What it does                                                          |
|------------|----------|-----------------------------------------------------------------------|
| New ▸      | —        | Creates a new folder or a file in the project root — opens ▸ submenu. |
| Project ▸  | —        | Reveal, import a ZIP project, or re-scan — opens ▸ submenu.           |
| Collapse ▸ | —        | Collapses subfolders or every folder in the tree — opens ▸ submenu.   |

**New — submenu**

| Item                      | Shortcut | What it does                                                  |
|---------------------------|----------|---------------------------------------------------------------|
| New Folder…               | —        | Creates a new top-level folder in this project.               |
| New File In Project Root… | —        | Creates a new file at the same top level the folders live on. |

**Project — submenu**

| Item                   | Shortcut | What it does                                                                                   |
|------------------------|----------|------------------------------------------------------------------------------------------------|
| Reveal Project Folder  | —        | Opens the project root folder in your OS file explorer (label flips to "Opening…" while busy). |
| Upload ZIP As Project… | —        | Uploads a .zip archive — extracts into a new project directory and switches to it.             |
| Refresh                | —        | Re-scans the project folder.                                                                   |

**Collapse — submenu**

| Item                 | Shortcut | What it does                                                      |
|----------------------|----------|-------------------------------------------------------------------|
| Collapse Subfolders  | —        | Collapses every expanded subfolder in the tree.                   |
| Collapse All Folders | —        | Collapses every top-level folder AND every subfolder in the tree. |

### Editor — edit mode

The edit-mode menu keeps the browser's native clipboard and undo/redo actions (so replacing its menu loses nothing) and adds the line utilities, refactors, AI group and the file-type-aware Insert Block submenu. The header shows the file's name.

**Top-level groups & items**

| Item           | Shortcut | What it does                                                                                             |
|----------------|----------|----------------------------------------------------------------------------------------------------------|
| Navigate ▸     | —        | Find, jump to a line or symbol, toggle a bookmark — opens ▸ submenu.                                     |
| File ▸         | —        | Save, switch modes, open in split view, open the containing folder — opens ▸ submenu.                    |
| Format ▸       | —        | Auto-indent, Format Document, Format Selection — opens ▸ submenu.                                        |
| Run ▸          | —        | Run the whole file or just the selection — opens ▸ submenu.                                              |
| Refactor ▸     | —        | Rename, jump to definition, find usages, change all occurrences — opens ▸ submenu.                       |
| Inspect ▸      | —        | The AST tree, the bytecode, property-based tests — opens ▸ submenu.                                      |
| Edit ▸         | —        | Undo / redo, clipboard, comment, duplicate, move lines, convert case, trim whitespace — opens ▸ submenu. |
| Fold ▸         | —        | Fold or unfold code blocks (rendered only while code folding is enabled) — opens ▸ submenu.              |
| AI ▸           | —        | Explain, improve, document, or test the selected code with the integrated AI — opens ▸ submenu.          |
| Clipboard ▸    | —        | Copy the file name, its absolute path, or the path with the caret's line — opens ▸ submenu.              |
| Insert Block ▸ | —        | Insert a styled code block at the cursor — opens ▸ submenu.                                              |

**Navigate — submenu**

| Item            | Shortcut | What it does                                                                      |
|-----------------|----------|-----------------------------------------------------------------------------------|
| Find…           | Ctrl+F   | Opens the in-file find bar — prefills with the current selection.                 |
| Go To Line…     | ⌃G       | Opens the Go to line dialog and jumps to a line number.                           |
| Goto Symbol…    | ⌘R       | Opens the Goto Symbol palette — jump to a function, class or block in this file.  |
| Toggle Bookmark | —        | Toggles a bookmark on the caret's line — list and jump via Run & Go ▸ Bookmarks…. |

**File — submenu**

| Item                     | Shortcut | What it does                                                                                            |
|--------------------------|----------|---------------------------------------------------------------------------------------------------------|
| Save                     | Ctrl+S   | Saves the edited file to disk (label flips to "Saving…" while in flight).                               |
| Switch To View Mode      | —        | Discards edits and returns to the read-only view.                                                       |
| New File From Selection… | —        | Creates a NEW .py file whose content is the selected code — asks for folder + name (needs a selection). |
| Open In Split View       | —        | Shows this file side-by-side in the read-only split pane (Ctrl+\ toggles it back).                      |
| Download                 | —        | Downloads this file to your computer.                                                                   |
| Reveal In Explorer       | —        | Reveals this file in the Explorer's file tree (expands its folder and highlights the row).              |
| Local File History…      | —        | Opens the local file history panel — every save created a snapshot you can diff and roll back to.       |
| Open Containing Folder   | —        | Opens the containing folder in your OS file explorer.                                                   |

**Format — submenu**

| Item             | Shortcut | What it does                                                                                              |
|------------------|----------|-----------------------------------------------------------------------------------------------------------|
| Auto-Indent File | —        | Re-indents every line to its Python block level in the configured unit — removes stray extra indentation. |
| Format Document  | ⌘⇧F      | Formats the whole file with black/ruff.                                                                   |
| Format Selection | —        | Formats ONLY the selected text (black/ruff) and splices it back in (needs a selection).                   |

**Run — submenu**

| Item                    | Shortcut | What it does                                                                                   |
|-------------------------|----------|------------------------------------------------------------------------------------------------|
| Run File                | ⌘↵       | Runs this whole file now — output streams to the panel below (same as the toolbar Run button). |
| Run Selection In Python | ⌘⇧↵      | Runs the SELECTED lines in Python; with no selection it runs the caret's current LINE.         |

**Refactor — submenu**

| Item                    | Shortcut | What it does                                                                                                         |
|-------------------------|----------|----------------------------------------------------------------------------------------------------------------------|
| Rename Symbol…          | ⇧F6      | Renames the symbol under the caret (word-boundary replace across the whole project).                                 |
| Go To Definition        | ⌘⇧B      | Jumps to the def/class of the symbol under the caret (searches the whole project).                                   |
| Find Usages…            | ⌥F7      | Finds every occurrence of the symbol across the project.                                                             |
| Change All Occurrences… | —        | Selects the word under the caret and opens Find & Replace prefilled with it — replace every occurrence in this file. |
| Extract Function…       | ⌥⌘M      | Moves the selected code into a new function def (deterministic, no AI) and replaces it with a call.                  |
| Extract Variable…       | ⌥⌘V      | Assigns the selected expression to a new variable on the line above and replaces it with the name.                   |
| More Refactors… ▸       | —        | The AST refactor toolkit — opens ▸ submenu.                                                                          |

**More Refactors… — submenu**

| Item                   | Shortcut | What it does                                                                                                       |
|------------------------|----------|--------------------------------------------------------------------------------------------------------------------|
| Refactor Palette…      | ⌃⇧R      | Every AST transform with a preview and apply.                                                                      |
| Organize Imports       | —        | Groups + sorts imports (stdlib / third-party / local) and removes the unused ones.                                 |
| Inline Variable…       | —        | Inlines the variable assignment at the caret (all usages replaced).                                                |
| Move Symbol To Module… | —        | Moves the def/class under the caret to another module — imports rewritten everywhere.                              |
| Change Signature…      | —        | Adds / removes / reorders parameters across every call site.                                                       |
| Loop ⇄ Comprehension   | —        | Converts the for-loop at the caret into a comprehension (and back).                                                |
| Docstring Studio…      | —        | Generates or repairs the docstring for the def/class at the caret (Google / NumPy / Sphinx styles, AI enrichment). |

**Inspect — submenu**

| Item                     | Shortcut | What it does                                                                                               |
|--------------------------|----------|------------------------------------------------------------------------------------------------------------|
| AST Explorer…            | —        | The file's syntax tree with clickable node-to-source highlights.                                           |
| Show Bytecode…           | —        | dis output side-by-side with the source, with a bytecode diff mode.                                        |
| Generate Property Tests… | —        | The property-tests workbench — scaffold @given strategies from this file's defs, run with shrink analysis. |

**Edit — submenu**

| Item                       | Shortcut | What it does                                                                                                                          |
|----------------------------|----------|---------------------------------------------------------------------------------------------------------------------------------------|
| Undo                       | Ctrl+Z   | Undoes the last edit.                                                                                                                 |
| Redo                       | Ctrl+Y   | Redoes the last undone edit.                                                                                                          |
| Cut                        | —        | Cuts the selection.                                                                                                                   |
| Copy                       | —        | Copies the selection.                                                                                                                 |
| Copy As Markdown Block     | —        | Copies the selected lines wrapped in a fenced python Markdown code block — paste straight into a README or issue (needs a selection). |
| Save Selection As Snippet… | —        | Saves the selected code into the machine-wide snippet library (Ctrl+/ inserts it anywhere).                                           |
| Paste                      | —        | Pastes from the clipboard at the caret.                                                                                               |
| Select All                 | Ctrl+A   | Selects the entire buffer.                                                                                                            |
| Lines ▸                    | —        | Move / delete / join / sort the caret's or the selected lines — opens ▸ submenu.                                                      |
| Convert Case ▸             | —        | Converts the selection (or the word at the caret) to another case style — opens ▸ submenu.                                            |
| Trim Trailing Whitespace   | —        | Removes trailing whitespace from every line in the file.                                                                              |

**Lines — submenu**

| Item                | Shortcut | What it does                                                                          |
|---------------------|----------|---------------------------------------------------------------------------------------|
| Toggle Comment      | ⌘/       | Toggles # comments on the selected lines (or the caret's line).                       |
| Duplicate Line      | ⇧⌥↓      | Duplicates the current line (or every selected line).                                 |
| Move Line Up        | ⌘⇧↑      | Moves the current line (or selection) up.                                             |
| Move Line Down      | ⌘⇧↓      | Moves the current line (or selection) down.                                           |
| Delete Line         | ⌘⌫       | Deletes the caret's line — or every selected line.                                    |
| Join Lines          | —        | Joins the caret's line with the next (or joins every selected line into one).         |
| Sort Selected Lines | —        | Sorts the selected lines alphabetically (needs a multi-line selection).               |
| Unique Lines        | —        | Removes duplicate lines from the selection (first occurrence wins, blank lines kept). |
| Reverse Lines       | —        | Reverses the order of the selected lines.                                             |
| Shuffle Lines       | —        | Shuffles the selected lines into a random order.                                      |

**Convert Case — submenu**

| Item          | Shortcut | What it does                                                    |
|---------------|----------|-----------------------------------------------------------------|
| UPPERCASE     | —        | Converts the selection (or word at the caret) to UPPERCASE.     |
| lowercase     | —        | Converts the selection (or word at the caret) to lowercase.     |
| Title Case    | —        | Converts the selection (or word at the caret) to Title Case.    |
| camelCase     | —        | Converts the selection (or word at the caret) to camelCase.     |
| PascalCase    | —        | Converts the selection (or word at the caret) to PascalCase.    |
| snake_case    | —        | Converts the selection (or word at the caret) to snake_case.    |
| kebab-case    | —        | Converts the selection (or word at the caret) to kebab-case.    |
| CONSTANT_CASE | —        | Converts the selection (or word at the caret) to CONSTANT_CASE. |

**Fold — submenu**

| Item               | Shortcut | What it does                                                           |
|--------------------|----------|------------------------------------------------------------------------|
| Fold Current Block | —        | Folds (or unfolds) the innermost def/class block containing the caret. |
| Fold All           | —        | Folds every def/class block in the file.                               |
| Unfold All         | —        | Unfolds every block in the file.                                       |

**AI — submenu**

| Item               | Shortcut | What it does                                                                                                                                                |
|--------------------|----------|-------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Edit with AI…      | Ctrl+I   | Opens the inline Edit-with-AI card anchored at the selection — ask for a change, preview the answer, apply it over the selection with one Ctrl+Z undo step. |
| Explain Selection  | —        | Sends the selection (or the whole file) to the AI chat with an explain prompt.                                                                              |
| Improve Code       | —        | Asks the AI to rewrite the selection (or file) cleaner — same behavior.                                                                                     |
| Simplify           | —        | Asks the AI to reduce the code's complexity — same behavior, simpler logic.                                                                                 |
| Generate Docstring | —        | Asks the AI to add a docstring to the selection.                                                                                                            |
| Add Type Hints     | —        | Asks the AI to annotate the selection (or file) with type hints — same behavior, inferred types only.                                                       |
| Generate Tests     | —        | Generates pytest test cases for this file (opens the test preview dialog).                                                                                  |

**Clipboard — submenu**

| Item                | Shortcut | What it does                                                                         |
|---------------------|----------|--------------------------------------------------------------------------------------|
| Copy File Name      | —        | Copies the file name without its path or extension — QuickSort.py → QuickSort.       |
| Copy File Path      | —        | Copies this file's absolute filesystem path (server-side).                           |
| Copy Path With Line | :N       | Copies the absolute path plus the caret's line number (the row shows the live line). |

**Insert Block — submenu (dynamic: one labeled category per block family, one row per template)**

| Item                             | Shortcut | What it does                                                                                  |
|----------------------------------|----------|-----------------------------------------------------------------------------------------------|
| {Category label}                 | —        | The uppercase category headers (the file-type-aware block-template families).                 |
| {Block label} — one per template | —        | Inserts that styled code block at the cursor; the tooltip carries the template's description. |

### Editor — read-only view mode

The view-mode menu mirrors the edit menu's structure (the cell view and the large-file fallback show it too). The header shows the file's name.

**Top-level groups & items**

| Item                        | Shortcut | What it does                                                                                                   |
|-----------------------------|----------|----------------------------------------------------------------------------------------------------------------|
| Run ▸                       | —        | Run the whole file or the selected lines — opens ▸ submenu.                                                    |
| Edit File                   | E        | Switches to edit mode (inline textarea editor with the same theme).                                            |
| Edit with AI…               | Ctrl+I   | Opens the inline Edit-with-AI card at the caret line — ask about the selection, drag the card anywhere.        |
| Explain Selection With AI…  | —        | Sends the selected lines to the AI chat sidebar with a request to explain them.                                |
| Simplify Selection With AI… | —        | Asks the AI to reduce the selected lines' complexity — same behavior, simpler logic.                           |
| Find…                       | Ctrl+F   | The top-level find twin — opens the in-file find bar, prefilled with the current selection.                    |
| Navigate ▸                  | —        | Find, jump, bookmark, split view, and Select all — opens ▸ submenu.                                            |
| Format ▸                    | —        | Both actions switch to the editor seeded with the result — opens ▸ submenu.                                    |
| Refactor ▸                  | —        | Rename, jump to definition, find usages — opens ▸ submenu.                                                     |
| Inspect ▸                   | —        | The AST tree, the bytecode, property-based tests — opens ▸ submenu.                                            |
| Clipboard ▸                 | —        | Copy the selection, a fenced Markdown block, the whole file, its name, or its absolute path — opens ▸ submenu. |
| File ▸                      | —        | Download, reveal in Explorer, local history, open the containing folder — opens ▸ submenu.                     |
| View ▸                      | —        | Code theme and collapse controls — opens ▸ submenu.                                                            |

**Run — submenu**

| Item                    | Shortcut | What it does                                                                                   |
|-------------------------|----------|------------------------------------------------------------------------------------------------|
| Run File                | ⌘↵       | Runs this whole file now — output streams to the panel below (same as the toolbar Run button). |
| Run Selection In Python | ⌘⇧↵      | Runs the SELECTED lines (the highlighted text) in Python — output streams to the panel below.  |

**Navigate — submenu**

| Item               | Shortcut | What it does                                                                       |
|--------------------|----------|------------------------------------------------------------------------------------|
| Find…              | Ctrl+F   | Opens the in-file find bar — prefills with the current selection.                  |
| Go To Line…        | —        | Opens the Go to line dialog and jumps to a line number.                            |
| Goto Symbol…       | ⌘R       | Opens the Goto Symbol palette — jump to a function, class or block in this file.   |
| Toggle Bookmark    | —        | Toggles a bookmark on the current line — list and jump via Run & Go ▸ Bookmarks….  |
| Open In Split View | —        | Shows this file side-by-side in the read-only split pane (Ctrl+\ toggles it back). |
| Select All         | —        | Selects the whole code body (then Copy selection, or let Find prefill from it).    |

**Format — submenu**

| Item             | Shortcut | What it does                                                                                                               |
|------------------|----------|----------------------------------------------------------------------------------------------------------------------------|
| Format Document  | ⌘⇧F      | Formats this file with black/ruff — switches to the editor seeded with the formatted text (Ctrl+Z undoes).                 |
| Auto-Indent File | —        | Re-indents every line to its Python block level in the configured unit — switches to the editor with the re-indented text. |

**Refactor — submenu**

| Item             | Shortcut | What it does                                                                  |
|------------------|----------|-------------------------------------------------------------------------------|
| Rename Symbol…   | ⇧F6      | Renames the selected symbol (word-boundary replace across the whole project). |
| Go To Definition | ⌘⇧B      | Jumps to the def/class of the selected symbol (searches the whole project).   |
| Find Usages…     | ⌥F7      | Finds every occurrence of the selected symbol across the project.             |

**Inspect — submenu**

| Item                     | Shortcut | What it does                                                                                               |
|--------------------------|----------|------------------------------------------------------------------------------------------------------------|
| AST Explorer…            | —        | The file's syntax tree with clickable node-to-source highlights.                                           |
| Show Bytecode…           | —        | dis output side-by-side with the source, with a bytecode diff mode.                                        |
| Generate Property Tests… | —        | The property-tests workbench — scaffold @given strategies from this file's defs, run with shrink analysis. |

**Clipboard — submenu**

| Item                   | Shortcut | What it does                                                                                                      |
|------------------------|----------|-------------------------------------------------------------------------------------------------------------------|
| Copy Selection         | —        | Copies the text currently selected in the view (works on the highlighted code).                                   |
| Copy As Markdown Block | —        | Copies the selected lines wrapped in a fenced python Markdown code block — paste straight into a README or issue. |
| Copy All               | —        | Copies the entire file contents to the clipboard.                                                                 |
| Copy File Name         | —        | Copies the file name without its path or extension — QuickSort.py → QuickSort.                                    |
| Copy File Path         | —        | Copies this file's absolute filesystem path (server-side).                                                        |

**File — submenu**

| Item                     | Shortcut | What it does                                                                                      |
|--------------------------|----------|---------------------------------------------------------------------------------------------------|
| Download                 | —        | Downloads this file to your computer.                                                             |
| Reveal In Explorer       | —        | Reveals this file in the Explorer's file tree (expands its folder and highlights the row).        |
| Local File History…      | —        | Opens the local file history panel — every save created a snapshot you can diff and roll back to. |
| New File From Selection… | —        | Creates a NEW .py file whose content is the selected lines — asks for folder + name.              |
| Open Containing Folder   | —        | Opens the containing folder in your OS file explorer.                                             |

**View — submenu**

| Item                        | Shortcut | What it does                                                                                                                                        |
|-----------------------------|----------|-----------------------------------------------------------------------------------------------------------------------------------------------------|
| Code Theme…                 | —        | Shows or hides the code theme picker bar.                                                                                                           |
| Collapse Code / Expand Code | —        | Shows fewer lines (collapse) or the full code (expand); rendered only when the file is taller than the collapsed preview and has no notebook cells. |

### Editor tab right-click

**Top-level items & groups**

| Item                | Shortcut | What it does                                                                                            |
|---------------------|----------|---------------------------------------------------------------------------------------------------------|
| Open                | —        | Switches to this tab.                                                                                   |
| Pin tab / Unpin tab | —        | Pins (or unpins) the tab — pinned tabs keep their name, can't be closed, and carry the filled pin icon. |
| Reveal In Explorer  | —        | Reveals this file in the Explorer's file tree.                                                          |
| Split ▸             | —        | Opens this file — or every multi-selected tab — in split panes — opens ▸ submenu.                       |
| Close ▸             | —        | Closes this tab, the others, or all of them — opens ▸ submenu.                                          |

**Split — submenu**

| Item                     | Shortcut | What it does                                                                                       |
|--------------------------|----------|----------------------------------------------------------------------------------------------------|
| Split editor right       | Ctrl+\   | Opens this file in a pane beside the editor.                                                       |
| Split editor down        | —        | Opens this file in a pane below the editor.                                                        |
| Split {N} selected right | —        | With tabs multi-selected (Ctrl/Cmd+click): one side-by-side pane per selected tab, in click order. |
| Split {N} selected down  | —        | With tabs multi-selected: one stacked pane per selected tab, in click order.                       |
| Clear selection ({N})    | —        | Drops the multi-selection and returns to a single active tab.                                      |

**Close — submenu**

| Item                   | Shortcut | What it does                                                          |
|------------------------|----------|-----------------------------------------------------------------------|
| Close / Close (pinned) | —        | Closes this tab; pinned tabs show "Close (pinned)" and stay disabled. |
| Close Others           | —        | Closes every other tab.                                               |
| Close All              | —        | Closes every tab.                                                     |

## The command palette (⌘⇧P)

The palette lists every action in one searchable, grouped list (Run / File / View / Tools / AI), tracks the last five invoked commands in a "Recently used" section at the top (persisted to localStorage, entries that no longer exist are skipped), and grows conditionally: the file commands need a file open, the AST/bytecode/Hypothesis trio needs a Python file, and the export trio appears only after a completed run (runResult present, nothing running).

**Run**

| Command             | Shortcut | What it does                                                              |
|---------------------|----------|---------------------------------------------------------------------------|
| Run current script  | ⌘↵       | Runs the open script (shown while a file is open and nothing is running). |
| Stop running script | —        | Stops the running script (shown while one is).                            |
| Run all in {folder} | —        | Runs every runnable file in the active folder sequentially.               |

**File**

| Command                             | Shortcut | What it does                                                                                         |
|-------------------------------------|----------|------------------------------------------------------------------------------------------------------|
| Search scripts                      | ⌘K       | Opens the go-to-file search.                                                                         |
| Open run history                    | ⌘⇧H      | Opens the run history drawer.                                                                        |
| Open snippet palette                | ⌘⇧S      | Opens the snippets palette.                                                                          |
| Reopen last closed tab              | ⌘⇧T      | Reopens the most recently closed tab (shown while the closed-tab history has one).                   |
| Close all editors                   | —        | Closes every open editor tab (shown while any are open).                                             |
| Save current file                   | ⌘S       | Saves the open file (with a file open).                                                              |
| Save all open tabs                  | ⌘⌥S      | Saves every open tab (with a file open).                                                             |
| Find in current file                | ⌘F       | Opens the in-editor find bar (with a file open).                                                     |
| Find and replace                    | ⌘⌥F      | Opens find & replace (with a file open).                                                             |
| Format document (black/ruff)        | ⌘⇧F      | Formats the open file (with a file open).                                                            |
| Compare two files…                  | —        | Opens the two-file compare dialog, the current file preselected as the left side (with a file open). |
| Compare current file with clipboard | —        | Diffs the open file against the clipboard (with a file open).                                        |

**View**

| Command                         | Shortcut | What it does                                                          |
|---------------------------------|----------|-----------------------------------------------------------------------|
| Toggle file tree sidebar        | —        | Shows/hides the file-tree sidebar (the drawer on mobile).             |
| Toggle light / dark theme       | —        | Flips the next-themes light/dark mode.                                |
| Open settings                   | ⌘,       | Opens the Settings dialog.                                            |
| Reveal current file in Explorer | —        | Reveals the open file in the Explorer's file tree (with a file open). |

**Tools**

| Command                              | Shortcut | What it does                                                                |
|--------------------------------------|----------|-----------------------------------------------------------------------------|
| Open AST Explorer                    | —        | Opens the AST Explorer (Python files only).                                 |
| Open Bytecode Inspector              | —        | Opens the Bytecode Inspector (Python files only).                           |
| Generate property tests (Hypothesis) | —        | Opens the property-tests workbench (Python files only).                     |
| Export as Markdown                   | —        | Exports the last run as a Markdown report (after a completed run).          |
| Export as Jupyter notebook           | —        | Exports the last run as a notebook (after a completed run).                 |
| Export as standalone HTML            | —        | Exports the last run as a self-contained HTML page (after a completed run). |

**AI**

| Command                | Shortcut | What it does                           |
|------------------------|----------|----------------------------------------|
| Open AI chat assistant | ⌘⇧L      | Opens (or closes) the AI chat sidebar. |

```{tip}
Every menu above also mirrors live in a collaboration session in Mirror mode — including the hover-opened submenu chains and the hovered item's highlight. (In Individual mode the host still EXECUTES every guest's menu action, but each popup keeps its own view.) See the {doc}`Collaboration guide <../guide/collaboration>` for the full mirrored-surface contract.
```
