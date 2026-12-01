# Prism Studio

A desktop app for making things with Prism on your own computer. Your pieces live in a workspace folder as plain files (the material, the approved words, every format, its design-mode boards and the files it built), and Studio keeps them organized, finds and opens them, opens design mode for any piece, builds its outputs with the Prism kit, and talks to Claude about it.

Studio doesn't replace Prism: it ships the same plugin and runs the same kit, so a piece made in Studio, in Cowork or in Claude Code is the same folder and opens in all three.

## Install

Download the installer for your computer from the latest **Studio** workflow run (**Actions › Studio › Run workflow**, then the run's **Artifacts**): `prism-studio-mac` (a `.dmg` for Apple silicon and Intel) or `prism-studio-windows` (a setup `.exe`).

The installers aren't signed yet:

- **Mac:** open the `.dmg` and drag Prism Studio to Applications. The first time, right-click the app and choose **Open**, or allow it under **System Settings › Privacy & Security**.
- **Windows:** if SmartScreen stops the installer, choose **More info › Run anyway**.

Studio needs on the computer what the kit needs. **Settings** checks each one and says what's missing:

| Tool | Why | Where to get it |
|---|---|---|
| Node.js 20+ | Builds every output | nodejs.org |
| Python 3.10+ | Checks, previews, verification | python.org |
| Bash | Runs the kit (`run.sh`) | Built into macOS; on Windows, Git for Windows (Git Bash) |
| pandoc | Sheets, brochures, cards | Optional: the kit installs a copy the first time it builds a sheet |
| Claude Code | Drafting, proofing and revising in Studio | Optional: without it, Studio copies each message for a Cowork task |

The first build of each output type installs what that type needs (Chromium, the deck tools and so on), so it takes longer once.

## Using it

**Workspace.** On first run, create a workspace (a folder, `Documents/Prism` by default), open one you already use with Prism, or let Studio find Prism folders on the computer. The workspace menu at the top of the sidebar switches between recent ones.

**Library.** Every piece is a card with its latest preview, stage and brand. The sidebar filters by stage (in proof, approved, in design, exported), pins, collections, brand and the archive. Drag a card onto a collection to add it; right-click a card to pin, collect, archive or show it in its folder. Collections, pins and the archive are kept in `<workspace>/.prism/studio.json`, so they travel with the folder.

**Search** (⌘K or Ctrl+K) finds pieces by title, files by name, and words inside the Markdown files (the approved words, claims, format files, logs, pasted material).

**Opening Prism files.** **Open** takes any file or folder: a file inside a workspace opens its piece, a workspace opens as the workspace, and anything else comes in as a piece (a piece folder is copied, a `content.md` starts a piece around the words, a format file becomes a quick piece, anything else becomes source material). Dropping files on the window does the same; dropping them on a piece's Material adds them to its `source/`.

**A new piece.** **New piece** asks for a working title, what it is, the outputs (or a package), audience, brand, the material (files or pasted text), the full process or quick mode, and anything else for Prism. It creates the folder Prism expects (`source/`, `formats/`, `out/`, a log entry) and either starts Claude on it or copies the message for Cowork.

**A piece.** The header shows the stage across Prism's process and the next step (start drafting, read and approve the words, produce the outputs, open design mode, build). Tabs show the overview, the words (with the reviewer's flags), the claims ledger, every format with its built files and preview, every file in the folder, and the log. Studio watches the folder, so whatever Prism writes (from Studio, Cowork or Claude Code) shows up as it happens.

**Claude.** The panel on the right is one conversation per piece, kept in `<piece>/.prism/`. Studio runs Claude Code in the workspace with the Prism plugin it ships, so the usual Prism requests work: "approve the draft", "produce a sheet and a deck", "make it shorter", "done". Without Claude Code, **Copy for Cowork** copies the message with where the piece is; paste it into a Cowork task with the workspace folder selected.

**Design mode.** Sheets, brochures, 5x7 cards and posts (social, stories, carousels, email headers) are designed on the real page: the page exactly as the kit builds it, in the brand's fonts and colours, with the real photos, charts, icons, QR codes and masthead, and a sheet laid out on its sheets of paper where the PDF breaks it, with its footer line and page numbers. Decks, HTML emails, blog posts, website pages and illustrations show the kit's design-mode board (the wireframe the Claude Design canvas shows) in the brand's type and colour, and so does any format while its page is first being built. Click a block to select it, click again to select an item inside it, double-click words to retype them, drag blocks on the page or in Layers to reorder them, Delete removes one, ⌘Z or Ctrl+Z undoes. Every change saves on its own through the kit's read-back (`wire-diff`): moves and removals go into the format file and are vetted, retyped words go into the format file, the approved words and every other format that carries them (numbers wait for Prism's number check), and the page rebuilds in a second or two. Split shows the real PDF beside the page; Preview shows it alone. A piece that already has a Claude Design canvas also has **Claude Design**, which opens it on claude.ai.

The real page is the kit's own: each preview build of a sheet or post also writes `.prism/studio/preview/<format>.canvas.html` (`--canvas`, the kit's `marks.js`), the page as built with every block tagged with its design-mode board id, and the sheet's PDF records where each box landed (named destinations), which is where Studio draws the page breaks. The board stays underneath as the model: an edit on the page is made on the board too, and the board is what the read-back reads, so design mode on the page and on the board save the same way.

**Builds.** **Build** (one format) or **Build all** runs the kit as Prism does: the build (with its number check), `verify`, the export record, and a preview for page formats. Films are made in Claude Motion, so Studio doesn't build them.

## How Claude runs

Each message runs `claude -p` in the workspace folder with `--plugin-dir` set to the plugin Studio ships, `--output-format stream-json`, and `--resume` to keep the piece's conversation. The message goes in on stdin. Settings choose the permission mode (edit files in the workspace by default), whether Claude may run the kit's commands without asking, the model, and whether to use the plugin Studio ships or the one already installed in Claude Code.

## Develop

```bash
cd studio
npm install
npm start                       # the app, from this checkout (it uses ../plugin/prism)
npm test                        # the library: workspace, organization, search, imports, boards, Claude's stream, a real kit build
xvfb-run -a npm run test:e2e    # the app itself, driven end to end (drop xvfb-run where there is a display)
npm run dist:mac                # or dist:win: the installer, into studio/dist/ (afterPack checks the plugin copy inside it)
npm run check:plugin            # the plugin Studio ships: LF line endings, every brand's pinned files (../tools/check-plugin.js)
npm run icons                   # redraw build/icon.png
```

| Path | What |
|---|---|
| `main.js` | The main process: window, menu, the workspace on disk, file watching, builds, Claude, and the calls the UI makes |
| `preload.js` | The only bridge from the UI to the computer: a fixed list of calls and events |
| `lib/workspace.js` | Pieces, their stage, organization, search, new pieces, imports, finding Prism folders |
| `lib/kit.js` | The kit: sync into the workspace, builds, boards, read-back |
| `lib/board.js` | Design-mode boards: reading them, and splicing an edited board back into its wrapper |
| `lib/canvas.js` | The live canvas: the page a preview build wrote, its stylesheets inlined and its files served from the workspace |
| `lib/claude.js` | Claude Code: the command, its stream as events, one session per piece, the Cowork handoff |
| `lib/env.js` | Finding bash, node, python3, pandoc and claude (a Mac app gets the login shell's PATH) |
| `ui/` | The window: `app.js` (library, piece, Claude, dialogs), `design.js` (design mode), `live.js` (the real page: print rules, paper pages from the PDF's breaks, blocks and items), `transfer.js` (words retyped on the page placed on the board), `md.js`, Prism's fonts and Phosphor icons with their licenses |
| `test/` | `lib.test.js` (node:test) and `e2e.js` (Playwright's Electron driver) |

The renderer runs sandboxed with no Node access; it reaches files only through `preload.js`, and the `pfile:` scheme serves only files inside the open workspace.

## Not yet

- Installers aren't signed or notarized, and there's no auto-update.
- Studio is tested on Linux here and in CI; the Mac and Windows builds are made in CI but haven't been tried on those machines yet. On Windows the kit runs through Git Bash.
- Formats designed on the board (decks, HTML emails, blog posts, website pages, illustrations) show photos as grey boxes there; the built files have them. Sheets, cards and posts show them on the real page.
- On the real page, a move that takes a panel to another spread of a brochure, or an item moved inside a frame, shows once the page rebuilds (a second or two), not as it's dropped.
