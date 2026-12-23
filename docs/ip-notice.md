# Intellectual Property & Ideas Protection Notice

```{admonition} TL;DR
:class: tip
Praxam is **open source, not open invention**: the code ships for study, teaching, personal and non-commercial use under CC BY-NC 4.0 with attribution, while the ideas behind it — the concepts, architectures, interaction designs, workflows and trade dress — remain the author's reserved intellectual property, and no patent license is granted. This page is the documentation-side summary of the repository's [`IP_NOTICE.md`](https://github.com/HossamBalaha/Praxam/blob/main/IP_NOTICE.md): what is open, what is reserved, what needs written permission, and where every other legal and community file of the project lives.
```

This page is the docs twin of the repository's [
`IP_NOTICE.md`](https://github.com/HossamBalaha/Praxam/blob/main/IP_NOTICE.md) — the same statement, in the same order,
so a reader of the documentation never has to leave the site to learn the terms. Where this summary and the repository
file ever differ, the repository file wins: it is the notice of record and it travels with every copy of the project.


```mermaid
flowchart LR
    A["Your contributions"] --> B{"Contribution accepted<br/>into the repository?"}
    B -- yes --> C["Licensed under the same<br/>CC BY-NC 4.0 terms"]
    B -- no --> D["Stay yours"]
    E["The author's code,<br/>docs and assets"] --> F["© 2026-2027 —<br/>CC BY-NC 4.0"]
    F --> G["Trademark reserved;<br/>no patent license granted"]
```

## The two layers, precisely

| Layer                                    | What it is                                                                               | Status                                                                                                                       |
|------------------------------------------|------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------|
| **The implementation**                   | Source code, assets and documentation as shipped in the repository                       | Open for non-commercial use under [CC BY-NC 4.0](https://github.com/HossamBalaha/Praxam/blob/main/LICENSE), with attribution |
| **The ideas & expression of authorship** | The concepts, architectures, interaction designs, workflows, methodology and trade dress | **All rights reserved.** Not licensed by the code license, and deliberately so                                               |

A code license answers one question only: *what may you do with the bytes?* It does not — and cannot — transfer the
inventive substance those bytes embody. The app is open source; the ideas are not open merchandise: reading the code
grants understanding, not a license to re-express the same inventions in another codebase, another product, or another
paper.

## No patent license — express reservation

Nothing in this repository, its documentation, its README, its comments, its commit history, or any communication around
it shall be construed as a license, assignment, covenant, or implied waiver of any **patent, utility model, or design
right** owned, controlled, or licensable by the author. **All such rights are expressly reserved.** If you implement any
of the mechanisms described here inside another product without separate written permission, you are doing so without
the author's permission — regardless of what the open source license says about the code.

## What is reserved

Reserved **ideas and design decisions** include, among others (and the list is **not limited to** these):

1. **The remote-display collaboration model** — the remote-desktop-style, guest-installs-nothing architecture in which a
   host IDE serializes its *actually running* application view as self-contained DOM frames, streams them through a
   password-gated relay to thin guest pages, and injects the guests' mapped input events back into the host DOM —
   including the mirror/individual viewport modes, the ghost-cursor overlay, door-password rooms with rotation, and the
   QR-invite flow.
2. **The IDE's integrated-experience concepts** — the polyglot single-surface workspace layout, the run-management and
   session-replay abstractions, the focus/ambient model, the toolbox studio concepts, and the teaching-first workflow
   design.
3. **The interaction design language** — the specific combination, arrangement and visual behavior of the UI surfaces
   and the naming of features.
4. **Trade dress & identity** — the Praxam name, logo, favicon set, color language, documentation voice and overall
   look-and-feel.
5. **The written record** — this documentation, the README, the guides, the changelog narrative and the figures, as
   authored works.

Reproducing, imitating, or re-deriving any of the above into a competing or commercial product — even with the code
rewritten — is outside the license. Clean-room re-implementation does **not** launder the idea: the reservation follows
the concept, not the bytes.

## Trademark & branding

"Praxam", the project wordmark, the logo and favicon set, and the release identity are marks of the author. You may
reference them for identification, review, teaching and citation. You may **not** use them in a product, service,
domain, package name or store listing of your own; distribute modified builds under the same name or marks; or imply
endorsement, partnership or certification. Forks that remain genuinely private, educational and non-commercial may keep
the attribution; anything that ships to others must be renamed and must state prominently that it is an unofficial
derivative.

## What you may do — and what you may not

**Good faith, no permission needed:** read, run and learn from the project; teach with it in lectures, tutorials and
papers as the subject, with citation and a link; report issues and submit patches under [
`CONTRIBUTING.md`](https://github.com/HossamBalaha/Praxam/blob/main/CONTRIBUTING.md); quote limited excerpts in reviews
and academic writing; and self-host it for yourself, your lab, your team or your class.

**Written permission required first:** commercial use of the app, its code, or any reserved idea (paid hosting, paid
courses, bundled distribution, use inside a commercial product); building a competing or "inspired-by" offering whose
value derives from the reserved ideas; training commercial models on this repository as corpus or distillation source;
and removing or obscuring the notice, the license terms or the attribution requirements when redistributing anything
derived from it.

## The project's legal & community files

Every project-level file referenced above, in one place — all of them live at the repository root:

| File                                                                                        | What it holds                                                                                                                    |
|---------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------|
| [`LICENSE`](https://github.com/HossamBalaha/Praxam/blob/main/LICENSE)                       | The CC BY-NC 4.0 license text that governs the code, assets and documentation                                                    |
| [`IP_NOTICE.md`](https://github.com/HossamBalaha/Praxam/blob/main/IP_NOTICE.md)             | The full Intellectual Property & Ideas Protection Notice this page summarizes (the notice of record)                             |
| [`DISCLAIMER.md`](https://github.com/HossamBalaha/Praxam/blob/main/DISCLAIMER.md)           | Liability limitations, usage terms, data privacy notes, AI-generated-code risks and domain-specific disclaimers                  |
| [`CITATION.cff`](https://github.com/HossamBalaha/Praxam/blob/main/CITATION.cff)             | The machine-readable citation file — GitHub's "Citation" dialog renders it; the BibTeX entry on the [index](index.md) matches it |
| [`CODE_OF_CONDUCT.md`](https://github.com/HossamBalaha/Praxam/blob/main/CODE_OF_CONDUCT.md) | The behavior contract for the community: issues, discussions and contributions                                                   |
| [`CONTRIBUTING.md`](https://github.com/HossamBalaha/Praxam/blob/main/CONTRIBUTING.md)       | How to report bugs, propose features and submit pull requests (the IP terms of contributions are stated in §8 of the notice)     |
| [`CHANGELOG.md`](https://github.com/HossamBalaha/Praxam/blob/main/CHANGELOG.md)             | The release log — one entry per release, the single place the release notes live                                                 |

## Contributions & contact

Pull requests are welcome. By submitting one you grant the author a perpetual, worldwide, non-exclusive, royalty-free
right to use, modify and redistribute your contribution **as part of Praxam under its license terms** — but you retain
your own copyright in it, and you assert it is yours to give. The author's reserved rights are not transferred, diluted
or waived by accepting contributions.

For commercial licenses, partnerships, permissions, NDAs, or anything the license and this notice do not clearly answer:
**Hossam Magdy Balaha — h3ossam@gmail.com**. Mistakes get a conversation first; deliberate commercial strip-mining gets
the full weight of the notice.

```{note} The enforcement posture
This notice asserts what IP law actually gives — copyright, trade secrets, and trademark/trade dress — and it reserves patent rights rather than grants them. It is a boundary, not a weapon. The author respects genuine independent invention and established prior art: if you built the same idea independently and can show it, say so and the conversation will reflect that.
```
