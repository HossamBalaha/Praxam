# Disclaimer

**Last updated: 2026-12-01 · Applies to Praxam and its documentation, examples and distributables.**

## 1. Software provided "as is"

Praxam is provided **as is, without warranty of any kind**, express or implied, including but not limited to the
warranties of merchantability, fitness for a particular purpose and noninfringement. In no event shall the author or
copyright holders be liable for any claim, damages or other liability, whether in an action of contract, tort or
otherwise, arising from, out of or in connection with the software or its use. The software is distributed under
**CC-BY-NC-4.0** (see `LICENSE`); commercial use requires separate permission.

## 2. Local execution risk

Praxam executes code **on your machine** by design: Python scripts, shell commands, terminal sessions and 29+ language
runtimes spawn local processes, and its file APIs read and write real folders on your disk. You are responsible for the
code you run and the files you modify. Keep backups of important data — the app's own history, cache and undo features
are conveniences, not a version-control system.

## 3. Write mode and database edits

The SQLite workbench's write mode (and the Data view's GUI CRUD) applies real `INSERT` / `UPDATE` / `DELETE` / DDL
statements to your `.db` files. Write mode is **off by default** precisely because of this. Verify your data before
saving, and work on copies of irreplaceable databases.

## 4. Data privacy

- The IDE collects **no telemetry** and makes no measurement of anything you do with it. There are no accounts and no
  backend servers of the author's involved. The public website and documentation pages (never the IDE runs — the
  loader skips every localhost, private and desktop origin by code) load one disclosed, consent-gated analytics
  container for anonymous page views; see the privacy statement for the full disclosure and the opt-outs.
- Settings, run history and cached outputs live in **your browser's localStorage**; projects are your folders on disk.
- **AI features are opt-in and bring-your-own-endpoint**: code you submit through them is sent to the provider you
  configure (base URL + API key stored locally in your browser). Read that provider's privacy policy before use.
- **Update checks** contact the public GitHub Releases API through the app's local server proxy when enabled (default:
  on startup; configurable or disable entirely in Settings → Advanced). Only the repository name is sent; no usage data.
- If you expose the app beyond localhost (LAN/Docker), you are responsible for access control —
  see [security.md](docs/security.md) for the token and header-hardening options.

## 5. AI-generated code and content

AI-assisted features (explain / improve / generate tests / inline chat / review / agent mode) and parts of the bundled
example registry are produced with the help of large language models. AI output **can be wrong, incomplete or subtly
unsafe**. Review, test and validate everything before relying on it in production. The author accepts no liability for
outcomes of AI-suggested code.

## 6. Examples and bundled files

The `python_scripts/` tree (samples, data files, long-file stress fixtures, notebooks, media) exists to demonstrate the
IDE's capabilities. Sample code is intentionally simple and is **not** hardened for production use; sample data is
synthetic.

## 7. Third-party dependencies

Praxam builds on open-source packages (Next.js, React, Electron, Pyodide-free local interpreters, parsing and rendering
libraries, and others listed in `package.json`). Their licenses apply; this disclaimer covers only the Praxam codebase
and its documentation.

## 8. Educational purpose

Praxam is an educational / productivity tool. It is not a certified medical, legal, financial or safety-critical system,
and must not be used as one.

## 9. Ideas and intellectual property

The code is open; the **ideas are not open merchandise** — the concepts, architectures, interaction designs, workflows
and trade dress behind Praxam are reserved intellectual property, and no patent license is granted. This disclaimer
limits liability; it does not widen the license. The full plain-language boundary (what is open, what is reserved, what
needs written permission) lives in [IP_NOTICE.md](IP_NOTICE.md).

---

Questions or concerns? Open an issue at <https://github.com/HossamBalaha/Praxam/issues> or contact the author
via <https://hossambalaha.github.io/>.
