# Working on Lobby240p

Read [docs/README.md](docs/README.md) first: it maps the documentation.
The plan is [docs/roadmap.md](docs/roadmap.md) (the next release and
its agreed decisions); what was decided before and why is
[docs/decisions.md](docs/decisions.md).

## Rules

- **English everywhere** in the repository: code, comments, user-facing
  strings, documentation, commit messages. (The maintainer writes in
  Turkish; answer them in Turkish.)
- **Discuss before coding.** Each topic of a release starts with a plan
  the maintainer approves (what, how, why, open questions). Record the
  answers in docs/roadmap.md before implementing. One topic at a time.
  A change of the look is shown as a mockup first.
- **One commit per step, on a branch** (e.g. `1.1-battery-saves`). Merge into
  `main` only with the maintainer's OK, fast-forward. Do not push unless
  asked.
- **Tests with every change:** `node --test tests/*.test.js` must pass
  before each commit; new behaviour comes with tests (see
  [docs/testing.md](docs/testing.md), including the launcher harness).
- **Docs with every change:** a changed feature updates its document in
  `docs/` in the same commit, and the README when users see it.
- **Principles** ([docs/architecture.md](docs/architecture.md)): zero npm
  dependencies and no build step; local-first on 127.0.0.1; the library in
  `games/` is read-only; Lobby240p writes only to `settings/`, `saves/` and
  `runtime/` through `system/dataStore.js`; every function works with the
  mouse alone, the keyboard alone and a gamepad alone (one known
  exception: Safari starts a game's sound, and with it the game, only
  after a click or key; see docs/architecture.md).
- **Downloads and anything outward-facing** (pushing, installing, network
  services) need the maintainer's approval first.
- The launcher scripts are ordered classic scripts sharing one global
  scope: top-level code may only use declarations from its own or earlier
  files (see architecture.md).

## Environment notes

- `games/` holds only the demo library in git (the maintainer's ROMs and
  BIOS files are local), and `runtime/` (installed EmulatorJS versions,
  an installed demo), `settings/` and `saves/` are not in git. The
  test suite needs none of them.
- `.claude/launch.json` and `system/mockups/` are local to the maintainer's
  machine (excluded from git).
