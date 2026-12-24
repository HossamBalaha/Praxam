# Accessibility

```{admonition} TL;DR
:class: tip
The accessibility suite in one place: the vision switches (high contrast, large text, dyslexia-friendly, color-blind palette, reduce motion), the assistive-tech switches (screen reader mode, enhanced focus indicators, sticky cursor indicator, always-on shortcut hints, wrap Tab navigation) and the English/Arabic interface language with a full right-to-left flip — all collected in Settings → Accessibility and mirrored under Tools, applied before first paint with no flash. Use it to see what each switch does, how the keyboard-first design and the shortcut trainer support navigation, and the honest limits of a custom editing surface under a screen reader.
```

The IDE is keyboard-first, with a screen reader mode and a dedicated settings section for access needs: **Settings →
Accessibility** collects the switches in one tab, and the **Tools → Accessibility** submenu mirrors them next to the
code font size, current-line highlight and whitespace marks. Every item below is in the shipped product today, and each
switch applies instantly, stacks freely with the others and persists across reloads.

## The suite

**Vision & readability:**

- **High contrast mode** — stronger borders and text contrast across the whole UI.
- **Large text mode** — bumps the base UI font size to 125%. Code gets its own increase and decrease entries, and the
  editor's font size and zoom live in Settings → Editor.
- **Dyslexia-friendly mode** — relaxed letter and word spacing tuned for dyslexic readers, on the Atkinson Hyperlegible
  font stack.
- **Color-blind friendly palette** — swaps red/green status colors for a color-blind-safe blue/orange set.
- **Reduce motion** — disables animations and transitions. The OS-level `prefers-reduced-motion` preference is honored
  as well.

**Interaction & assistive tech:**

- **Screen reader mode** — extra ARIA labeling and simplified landmarks for assistive tech, plus a skip link, an
  aria-live region and focus-visible tooltips.
- **Enhanced focus indicators** — thicker, high-visibility focus rings on every control.
- **Sticky cursor indicator** — keeps a subtle marker on the last caret line while you scroll away.
- **Always show shortcut hints** — keyboard hints on buttons and tooltips stay visible permanently.
- **Wrap Tab navigation** — Tab and Shift+Tab move focus cyclically instead of escaping to the browser chrome at the
  edges.

**Language:**

- **Interface language** — English and Arabic, with a full right-to-left flip of the app shell.

## No flash before first paint

An inline bootstrap script in the root layout applies every accessibility mode — high contrast, large text,
dyslexia-friendly, color-blind, reduce motion, screen reader, enhanced focus, sticky cursor, shortcut hints, wrap Tab —
as `data-*` attributes on the root element **before first paint**. Your preferred modes are already active the moment
the page paints; there is no flash of the unstyled default on reload. Reduced motion is honored twice: the OS-level
preference is respected by the animation runtime, and the in-app switch covers everything else.

## Keyboard-first design

Menus open and navigate from the keyboard with accelerators; the command palette, go-to-file, the tab switcher (Alt+1–9)
and every dialog are keyboard operable. Dozens of shortcuts are rebindable in **Settings → Shortcuts**, with conflict
detection, and the full registry is documented in [Keyboard Shortcuts](shortcuts.md). The built-in **shortcut trainer**
(in the Help menu) drills the shortcuts with live feedback — a practice game for learning the keyboard surface instead
of memorizing a card.

### The dialog keyboard contract

Every surface that renders `role="dialog"` follows one contract — including the custom (non-Radix) dialogs, which
implement it by hand:

| Guarantee                                 | Radix dialogs | The first-run tutorial, the shortcut trainer, the site's QR and mobile-menu dialogs |
|-------------------------------------------|---------------|---------------------------------------------------------------------------------------|
| Escape closes                             | built in      | window-level handler with the layered guard below                                    |
| Focus moves into the dialog on open       | built in      | the primary action (Next / the filter input / the close button) is focused            |
| Tab and Shift+Tab cycle inside the dialog | built in      | a focus trap walks the dialog's own focusable set                                    |
| Focus returns to the opener on close      | built in      | the trigger is re-focused when the dialog closes                                     |

**The layered-Escape rule**: when a popup or overlay sits under an open modal (the peek-references popup, the
lightbulb fix menu, the clipboard panel, the trainer), the FIRST Escape always closes the TOPMOST dialog — the
underlying surface closes on the next press. Every window-capture Escape handler checks for an open
`[role="dialog"][data-state="open"]` before acting, so a hidden popup can never swallow the key the user aimed at the
dialog in front of them.

**Typing gates**: global shortcuts that switch context (Alt+1–9 tab switching, ⌘⇧K global find, the ⌘⇧H history) all
check whether the caret is inside an input, textarea or contenteditable first — on macOS, Option+digit types a special
character, and a shortcut that fires mid-typing would both swallow the character and yank the file out from under the
user.

## What the suite targets — and its honest limits

The suite targets WCAG-informed practices: contrast (high contrast mode, the color-blind palette), focus visibility
(enhanced focus indicators), keyboard operability (menus, the palette, dialogs) and reduced motion (OS-level and
in-app). This is a statement of intent and of shipped behavior — not a formal third-party audit.

The code editor is a custom editing surface, not the platform's native text control. Screen reader mode compensates — a
live region announces editor activity, and high-visibility carets keep the position visible — but a custom surface is
never a perfect substitute for native text behaviors. If a screen reader misses something in the editor, that is a bug
worth reporting, not an intended boundary.

## Where to report issues

Accessibility problems are bugs like any other: report them on
the [GitHub repository issues](https://github.com/HossamBalaha/Praxam/issues) — say what you were doing, which
accessibility switches were on, and what the assistive technology announced.

```{note} Security statement
The security statement itself lives in [Security](security.md) — the supported versions, how to report a vulnerability privately, and every documented boundary of the localhost-first posture. It is not duplicated here.
```

## Feature map

| Surface                     | What it does                                                       | Where                                     |
|-----------------------------|--------------------------------------------------------------------|-------------------------------------------|
| Screen-reader announcements | Diff summaries + hunk lists via aria-live                          | `src/lib/diff-announcements.ts`, DiffView |
| Keyboard reachability       | Every menu, palette and dialog is focusable and Escape-closable    | menu-bar, command palette, settings       |
| Reduced motion              | Animation-heavy UI honors `prefers-reduced-motion`                 | theme provider, toasts                    |
| RTL                         | Full Arabic chrome dictionary + `dir` follows the language setting | `src/lib/i18n.ts`, page shell             |

```mermaid
flowchart LR
  U[User action] --> K{Keyboard or pointer?}
  K -- Keyboard --> F[Focus chain + Escape closes]
  K -- Pointer --> C[Hover tooltips + 36px hit targets]
  F --> SR[Screen-reader announcements]
  C --> SR
```
