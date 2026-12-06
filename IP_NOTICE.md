# Intellectual Property & Ideas Protection Notice

**Project:** Praxam — the browser & desktop polyglot IDE **Author & rights holder:** Hossam Magdy Balaha
(h3ossam@gmail.com)
**Effective:** 2026 (applies to every release, tag and distribution from the first commit forward)

---

## 1. Plain-language summary

Praxam is **open source, not open invention**.

The **source code** is published for study, teaching, personal and
non-commercial use under [CC BY-NC 4.0](./LICENSE) — you may read it, run
it, learn from it, fork it privately and share proper attribution.

The **ideas** behind it — the concepts, interaction models, architectural
decisions, workflows, naming and design language summarized in
§4 — are **not** licensed. They remain the exclusive intellectual
property of the author. Openness of the implementation is a donation of *access*, not a donation of *authorship*, and it
is never a waiver of the
authorship itself.

Stated plainly, because it is the most misunderstood point about this
repository: **the app is open source; the ideas are not open merchandise.**
Reading this code grants understanding, not a license to re-express the
same inventions in another codebase, another product, or another paper.
Creativity is investment — the author invested years of design decisions
into these ideas, and this notice reserves that investment the same way a
closed codebase would, while still letting everyone learn from, teach with,
and build on top of the open implementation *for non-commercial purposes*.

If you want to use any of this commercially — in a product, a service, a
paper's claimed contribution, or a derivative work — you need separate
written permission first (§8).

---

## 2. The two layers, precisely

| Layer                                    | What it is                                                                                            | Status                                                                         |
|------------------------------------------|-------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------|
| **The implementation**                   | Source code, assets, docs as shipped in this repository                                               | Open for non-commercial use under CC BY-NC 4.0, with attribution               |
| **The ideas & expression of authorship** | The concepts, architectures, interaction designs, workflows, methodology and trade dress listed in §4 | **All rights reserved.** Not licensed by the code license, and deliberately so |

A code license answers one question only: *what may you do with the bytes?*
It does not — and cannot — transfer the inventive substance those bytes
embody. This notice states that boundary explicitly so no reader can
mistake the first layer for the second.

---

## 3. No patent license — express reservation

Nothing in this repository, its documentation, its README, its comments,
its commit history, or any communication around it shall be construed as
a license, assignment, covenant, or implied waiver of any **patent,
utility model, or design right** owned, controlled, or licensable by the
author.

**All such rights are expressly reserved.** If you implement, or are
thinking of implementing, any of the mechanisms described in this
repository inside another product, and you have not obtained a separate
written license or a signed NDA before your disclosure, you are doing so
without the author's permission — regardless of what the open source
license says about the code.

The author is under no obligation to file, publish, list, or enumerate
any patent application in order for this reservation to be meaningful
and enforceable to the fullest extent the applicable law allows.

---

## 4. What is reserved (the protected ideas, non-exhaustive)

The list below is **illustrative, not exhaustive** — it is included so the
scope of the reservation is legible, not so it can be lawyered around.
Reserved **ideas and design decisions** include, among others (and
the list is **not limited to** these):

1. **The remote-display collaboration model** — the "remote-desktop-style,
   guest-installs-nothing" architecture in which a host IDE serializes
   its *actually running* application view as self-contained DOM frames (with canvas/video snapshots, form-state
   mirroring, scroll-offset
   emulation, webfont embedding and adaptive quality tiers), streams
   them through a password-gated relay to thin `/join` pages, and
   injects the guests' mapped input events back into the host DOM —
   including the mirror/individual viewport modes, ghost-cursor overlay,
   door-password rooms with rotation, and QR-invite flow.
2. **The IDE's integrated-experience concepts** — the polyglot
   single-surface workspace layout, the run-management and
   session-replay abstractions, the focus/ambient model, the toolbox
   studio concepts, and the teaching-first workflow design, as
   conceived, named and arranged here.
3. **The interaction design language** — the specific combination,
   arrangement and visual behavior of the UI surfaces (menus, session
   card, guest popup window with its chrome and affordances, activity
   feeds, ghost cursors) and the naming of features.
4. **Trade dress & identity** — the Praxam name, logo, favicon set,
   color language, documentation voice and overall look-and-feel.
5. **The written record** — this documentation, the README, the guides,
   the CHANGELOG narrative and the figures, as authored works.

Reproducing, imitating, or re-deriving any of the above into a
competing or commercial product — even with the code rewritten — is
outside the license. Clean-room re-implementation does **not** launder
the idea: the reservation follows the concept, not the bytes.

---

## 5. Trademark & branding

"Praxam", the project wordmark, the logo and favicon set, and the
release identity are marks of the author. You may reference them for
identification, review, teaching and citation. You may **not**:

- use them in a product, service, domain, package name, store listing,
  or repository name of your own;
- distribute modified builds under the same name or marks;
- imply endorsement, partnership, or certification by the author.

Forks that remain genuinely private, educational and non-commercial may
keep the attribution; anything that ships to others must be renamed and
must state prominently that it is an unofficial derivative.

---

## 6. What you *may* do (good faith, no permission needed)

- **Read, run, and learn** — study the architecture, use the IDE for
  your own work and coursework.
- **Teach with it** — use it in lectures, tutorials and papers as the
  subject, with citation and a link.
- **Report and fix** — file issues and submit patches under
  [CONTRIBUTING.md](./CONTRIBUTING.md) (see §7 for the IP terms of
  contributions).
- **Quote it** — reproduce limited excerpts in reviews, academic
  works and technical writing, with attribution.
- **Self-host it** — for yourself, your lab, your team or your class.

## 7. What you may *not* do without written permission

- **Commercial use** of the app, its code, or any reserved idea —
  including paid hosting, paid courses built on it, bundled
  distribution, or use inside a commercial product or service.
- **Building a competing product** — including SaaS, desktop, or
  "inspired-by" offerings whose value derives from the reserved ideas
  in §4, whether hand-written or code-generated.
- **Training commercial models on this repository** — the repository
  may be read by humans for learning; it may not be used as corpus,
  distillation source, or evaluation asset to train, tune, or benchmark
  a product (or a model behind a product) that competes with, or
  replicates the ideas of, Praxam. Research benchmarking of *this
  project itself*, with citation, is fine.
- **Removing or obscuring** this notice, the LICENSE terms, or the
  attribution requirements when redistributing anything derived from
  the repository.

## 8. Contributions

Pull requests are welcome. By submitting one you grant the author a
perpetual, worldwide, non-exclusive, royalty-free right to use, modify,
and redistribute your contribution **as part of Praxam under its
license terms** — but you **retain** your own copyright in it, and you
assert it is yours to give. The author's reserved rights (§3–§5) are **not** transferred, diluted, or waived by
accepting contributions,
and the merged work as a whole remains under this notice.

## 9. Enforcement, fairness, and prior art

- This notice asserts what IP law actually gives: **copyright, trade
  secrets, and trademark/trade dress** — and it *reserves* patent
  rights rather than grants them. It is a boundary, not a weapon.
- The author respects genuine independent invention and established
  prior art: if you built the same idea independently and can show it,
  say so and we will talk.
- Mistakes get a conversation first (h3ossam@gmail.com); deliberate
  commercial strip-mining gets the full weight of the above.

## 10. Licensing & contact

For commercial licenses, partnerships, permissions, NDAs, or anything
the CC BY-NC 4.0 license and this notice do not clearly answer:

**Hossam Magdy Balaha — h3ossam@gmail.com**

---

*This notice is part of the project's legal documentation and travels
with every copy of the repository. Where this notice and the CC BY-NC
4.0 license text appear to conflict, the reading is: the license governs
the code; this notice governs everything the license was never meant
to give away.*
