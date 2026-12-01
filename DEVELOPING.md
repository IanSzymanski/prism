# Developing Prism

How this repository is laid out, how the kit builds every output, and how to build and test it. For what Prism is and how to use it, see [README.md](README.md).

Prism ships as a Claude plugin built from this repository: a zip of the plugin is attached to each release in GitHub Releases. To release, stamp the version with `python3 tools/build.py <version>` (it checks the tutorial, stamps every skill and the kit, and zips the plugin into `dist/`), merge that, then run **Actions > Release > Run workflow** with the same version (`.github/workflows/release.yml`; a version's own notes go in `.github/release-notes/<version>.md`). `HANDOFF.md` holds the working notes, standing rules and design decisions; the backlog lives in the pinned Prism Backlog artifact it links. The ChatGPT edition is deprecated and frozen (`chatgpt/`).

## What it makes

| Output | Build | File |
|---|---|---|
| Sheet (one-pager, brief, case study, white paper) | `run.sh sheet` | Letter PDF, plus an optional white print copy (`--print`) |
| Brochure | `run.sh sheet` with `layout: brochure` | Letter trifold PDF, two sides of three panels |
| 5x7 card (postcard, invitation, mailer) | `run.sh sheet` with `layout: 5x7` | 5 × 7 in PDF, front and optional back, portrait or landscape, optional bleed |
| Deck | `run.sh deck` | Editable 16:9 PowerPoint with native charts; the brand's Office fonts come as a pack (`run.sh fonts`) |
| Social posts, stories, carousels, email headers | `run.sh social` | PNGs plus `captions.md`; stories are checked against the app's safe area |
| Blog post | `run.sh blog` | Header PNG, chart PNGs, `post.md` and `post.html` |
| HTML email | `run.sh email` | HTML, an images zip, plain text, light and dark previews |
| Website illustration | `run.sh illustration` | An animated UI mockup of one feature for a website feature page: the single HTML block (dark and light) for the site, a bench page that previews it live, finished-frame PNGs at desktop and phone width and a strip of the motion. `run.sh illustration bench OUT.html A.md B.md` lays several out as a feature page |
| Website page | `run.sh web` | A whole page for the brand's WordPress site: the block markup to paste into a draft (the brand's site kit, or plain WordPress blocks for a brand without one), `page.json` (template and page settings, search fields, image slots, photos to upload) and the photos. `run.sh web compare A.html B.html` lists every block that differs between two saved pages |
| Animated film | `run.sh motion brief` | A brief Claude Motion makes the film from; Prism checks and renders the film it made; Export on the film's page saves the MP4. Techniques: stat story, kinetic type and UI walkthrough (`run.sh motion gaps` lists what a walkthrough still needs from the person) |
| Package | `run.sh packages` | A set of outputs from one piece (such as a case study package), delivered as one zip |

Every block format the outputs share (stats, charts, flows, quotes, media rows, galleries, QR codes, logo positions, brand components, device mockups) is described in `plugin/prism/skills/prism-produce/references/formats/`, one card per output plus `components.md`.

**Device mockups** (core): `![](images/app.png){device=phone|tablet|laptop}` puts a screenshot in a phone, tablet or laptop frame (`tone="light"` for silver, `.landscape` to turn a phone or tablet). Sheets, brochures, cards and posts draw the frame as vector; decks place framed PNGs and add **overset** media slides (`.overset-left`, `.overset-right`: the picture runs off that edge) and **layers** (a laptop with a phone in front, each its own picture); films take `frame=phone|tablet|laptop`. `run.sh devices render SHOT OUT.png --device laptop` makes one on its own.

**UI walkthroughs** (`technique: walkthrough`): a product film rebuilt from the person's screenshots, which are layout guides (`{.screen}`) rather than pictures: an opening title, the app building in, numbered steps with a collapsing step card, actions (`.click`, `.fill`, `.choose`, `.focus`, `.open`, `.toast` and more) that run one after another, and an end card with a recap of the steps. Hand-offs follow the screens: the same screen keeps its chrome, a desktop-to-phone change reframes, and the brief carries the house rules for walkthrough videos (pacing, zoom, focus scrim, typing speed, nothing overset). `run.sh motion gaps` turns what's missing (screenshots, demo or real data, the call to action, assumed details) into interview questions; the needed ones stop the brief.

**Website pages** (`layout: web`): the format file is Prism Markdown (`::: hero`, `## heading` sections, `::: media`, `::: features`, `:::: band`, `::: cta-card`, `::: faq`). The build adds the spacers, the brand's page end and the sides (headings and media rows alternate down the page), so moving sections in design mode keeps the zigzag. Core (`build-web.js`, `web-blocks.js`) parses, checks, names image slots and writes `page.json`; the blocks come from the brand's site kit (profile `web.renderer`, Case Amplify's in `kit/brands/case-amplify/web/`), else core's plain WordPress blocks. Every build parses its markup with WordPress's own block parser (no stray text, no repeated block id). The site bridge that would create drafts from `page.json` is specified in `docs/wordpress-bridge.md` and not built yet.

**Motion holds** grow with the words on screen: after its last entrance lands, every scene holds a second for every 20 characters it shows (3 s at least, 12 s at most). `read:` in a film's front matter changes the rate; `hold=` on a scene sets one by hand.

## How a piece is made

1. **Draft** (`prism-draft`): an interview asks only what it doesn't know (audience, length, outputs, photos); `/prism-interview` asks everything up front. A writer agent produces `content.md` and a `claims.md` ledger; a reviewer agent flags claims and brand issues without rewriting.
2. **Proof:** the words open in a Claude Doc (content, claims, reviewer flags as comments), or as the two files. Approval is a hard stop: nothing is designed before it.
3. **Produce** (`prism-produce`): one formatter agent per output writes `formats/<format>.md`; then a number check, design mode, build, preview, `verify`, delivery.
4. **Revise:** wording and facts go into `content.md` and are patched into every format file; layout changes touch one output. Every edit is vetted (`run.sh vet`).

Also:

- **Quick mode** (`prism-quick`): one output in one pass, no questions and no proof stop; the reply lists every claim to check.
- **Design mode:** a plain wireframe of each output on a Claude Design canvas; drag, delete and edit there, say "done", and the changes go back into the Markdown and rebuild.
- **Co-op mode:** the owner invites teammates to the proof doc and canvas; their `@claude` requests are applied by the owner's Prism; only the owner approves and exports (`plugin/prism/skills/prism-produce/references/coop.md`).
- **Brands:** `prism-onboard` (or `/prism-onboard`) maps a design system onto Prism's roles, shows it on a swatch sheet and publishes it into the design system's `prism/` folder (editors only), so no release is needed; a design system Prism can't publish into still gets a bundle for a release.
- **Tutorial:** `/prism-tutorial` is a guided walkthrough on a sample piece in the default brand (another with `/prism-tutorial in the <brand> brand`): the sample prompt and notes, the interview, the draft, the proof in Claude Docs, design mode in Claude Design, the export, then the same words as a deck, a carousel or an animated film, with why each stage is there, what can be done in it and how it is shared, and a pause after each one (`prism-draft/references/walkthrough.md`). `/prism-tutorial rundown` gives the overview, and a topic (`/prism-tutorial design mode`) just that part.

## Layout

| Path | What |
|---|---|
| `plugin/prism/` | The plugin: skills `prism-draft`, `prism-produce`, `prism-quick`, `prism-onboard`; agents `prism-writer`, `prism-reviewer`, `prism-formatter`; commands `/prism-interview`, `/prism-onboard`, `/prism-tutorial` |
| `plugin/prism/skills/prism-produce/kit/` (below: `kit/`) | The build kit every output goes through, synced into a workspace as `.prism-kit` by `kit/sync.sh` (every skill runs it once per session, so a plugin update reaches existing workspaces) |
| `kit/run.sh` | The one entry point for every build and tool (below) |
| `kit/roles.json` | Core's role vocabulary: what a brand must or may map |
| `kit/brands/<id>/` | One brand: `profile.json`, a pinned `snapshot/` of its design system, `layers/*.css`, `ornaments.js`, `digest.md`, Office fonts, brand-owned files |
| `kit/motion-techniques.json` | The motion vocabulary: techniques, layouts, classes, transitions, backdrops, frames and the hold rule |
| `kit/packages.json` | Core packages (brands add their own in their design system) |
| `kit/tutorial/` | The walkthrough's neutral sample piece (`sample.json`, fictional notes); a brand's own sample is `kit/brands/<id>/tutorial/`, with fixed files (draft, proof comments, approved words, layouts) so every run shows the same doc, flags and boards |
| `kit/devices.js` | Phone, tablet and laptop mockups |
| `fixtures/` | One sample per output type, used for every regression build |
| `guide/` | The user guide, built as a sheet |
| `tests/` | The test suites (below), `diff-builds.py`, the frozen `reference-0.13.1/` sources and the `f15/` co-op test kit |
| `tools/` | `build.py` (stamps the version, checks the tutorial, zips the plugin into `dist/`), `check-tutorial.py`, `check-plugin.js` (the plugin's text files are LF and every brand's pinned files match), `pin-profile.js`, `add-brand.py`, `brand-art/` |
| `fonttools/` | `add_arrows.py`, which added ← → ↑ ↓ to the kit fonts |
| `chatgpt/` | **Deprecated.** The frozen ChatGPT edition builder; not updated or built |
| `studio/` | Prism Studio, the desktop app: an Electron shell around the plugin and its kit (workspace library, design mode on the kit's boards, builds, Claude Code). Its own README, tests and packaging; `.github/workflows/studio.yml` tests it and builds the Mac and Windows installers |

Brands today: run `run.sh brands` (it marks the default and lists onboarding drafts). A piece picks one with `brand:` in its front matter. Core never names a brand: a brand's identifying words live in its profile's `identity.terms`, and `tests/core-brand-free.test.py` keeps them out of core.

## Requirements

Node 20+, Python 3.10+, pandoc, and Chromium through Playwright. `kit/run.sh` runs `setup.sh` the first time an output type is built and installs what that build needs (pandoc, Chromium, pptxgenjs, sharp, pikepdf, the Office fonts, GSAP for illustrations, WordPress's block parser for website pages, which need no browser); `run.sh setup all` does it up front. Tests also use PyMuPDF (`pip install pymupdf`), and run the kit's scripts directly, so they need the module path `run.sh` works out: after `run.sh setup all`, set `KIT` to the kit's absolute path and source `kit/env.sh` and `kit/kitenv.sh` (CI does this), or have a global Playwright.

## Build

```bash
# The plugin zip into dist/ (version stamped everywhere; never pass --help: the first argument is the version)
python3 tools/build.py 2.0.0

# One output, from a workspace with the kit synced in (sync.sh copies it, and replaces an older or edited copy)
bash plugin/prism/skills/prism-produce/kit/sync.sh .prism-kit
bash .prism-kit/run.sh sheet fixtures/sheet-paperwork-brief.md out/brief.pdf      # --print adds the white print copy
bash .prism-kit/run.sh sheet fixtures/brochure.md out/brochure.pdf
bash .prism-kit/run.sh sheet fixtures/5x7.md out/card.pdf
bash .prism-kit/run.sh sheet fixtures/sheet-paperwork-brief.md out/brief.pdf --canvas out/brief.canvas.html   # also the live canvas (Studio)
bash .prism-kit/run.sh deck fixtures/deck.md out/deck.pptx
bash .prism-kit/run.sh social fixtures/carousel.md out/carousel                  # also social.md, stories.md, email.md
bash .prism-kit/run.sh blog fixtures/blog.md out/blog
bash .prism-kit/run.sh email fixtures/html-email-newsletter.md out/newsletter
bash .prism-kit/run.sh illustration fixtures/illustration.md out/illustration       # also illustration-notes.md, illustration-full.md
bash .prism-kit/run.sh illustration bench out/bench.html fixtures/illustration-full.md fixtures/illustration.md fixtures/illustration-notes.md
bash .prism-kit/run.sh web fixtures/web.md out/web                                # tests/web/vocational-rehabilitation.md is the live page's round trip
bash .prism-kit/run.sh web compare tests/web/vocational-rehabilitation.original.html out/web/<tag>-blocks.html
bash .prism-kit/run.sh motion brief fixtures/motion.md --out out/motion           # then link, check and render the film
bash .prism-kit/run.sh motion gaps fixtures/motion-walkthrough.md                 # a walkthrough's questions for the person
bash .prism-kit/run.sh devices render shot.png out/shot-laptop.png --device laptop
bash .prism-kit/run.sh verify out/brief.pdf                                       # deliver only on OK
```

The other `run.sh` commands:

| Command | What |
|---|---|
| `check` | Numbers in a format file that aren't in `content.md`, sign, percent, currency and scale included. Every build runs the same check on a format file in a piece (`<piece>/formats/`) and refuses strays; a number that is not a claim goes in the format file's front matter as `allow-numbers: [...]` |
| `vet` | Fixes numbering and slips after an edit, flags what needs a look, lists changed passages (`--was`, `--fix`) |
| `preview` | A contact sheet of built outputs (PDF pages, slides, PNGs) for a visual check |
| `images` | Normalises uploaded photos and finds each one's focal point |
| `library` | The brand's reusable photos (`brand:<id>` in Markdown) |
| `fonts` | The PowerPoint font pack sent with a deck |
| `tag` | The naming rule for exported files (`<slug>-<output>-v<version>`) |
| `wire`, `wire-diff` | Design mode: boards and canvas, then reading edits back into the Markdown |
| `sheet … --canvas`, `social … --canvas` | Prism Studio's live canvas (`marks.js`, `prism-marks.lua`): the page as built, written next to the output, with every top-level block of the format file tagged with its board id (`data-pb`, and `data-pi` for a fenced div's items) and the page's geometry in `<meta name="prism-canvas">`. A sheet's PDF also gets a named destination for every block-level box (its page and its offset there), which is where Studio draws the page breaks. The marks are HTML comments while pandoc's filters and the in-page steps run, so the page lays out exactly as without them; delivered files never ask for a canvas (`tests/canvas.test.js` compares them pixel for pixel) |
| `state` | A piece's state between sessions: canvas, versions, exports, co-op owner and invitees |
| `exports` | The Exports page for co-op invitees |
| `packages` | List, use, check, claim-check and zip packages |
| `layouts` | A brand's page layouts for a format (`--brand`, `--format sheet`, `--json`): the Prism default layouts every brand can use and the brand's own, with what each needs and when to pick it. `layouts save <id> <format file> --brand B --name --use --when` makes a brand layout from a sheet someone arranged (its body as slots, into an onboarding draft); `layouts check <format file>` says where a sheet departs from its layout's slots |
| `brands`, `resolve`, `palette`, `swatch`, `pin`, `ds` | Brands: list them, resolve a profile's roles, the email and Office palette, the swatch sheet, re-pin after a change, read a design system in (`ds assets`, `ds place`), move a brand's Prism folder in and out of its design system (`ds pack`, `ds install`, `ds remove`), and bring brands in each session (`ds plan`, `ds seen`, `ds want`, `ds default`, `ds status`) |
| `onboard` | Add or update a brand (`start`, `map`, `report`, `pack` to publish into the design system, `bundle` for a release, `update`) |
| `tutorial` | The walkthrough's sample piece in a brand (`--out <workspace>` sets it up, `--prompt` prints the full sample message the person is shown, `--approve` and `--format <name>` put a sample's fixed approved words and layouts in place, `--json`) |
| `devices` | Device mockups: `list`, `render`, `svg`, `html` |
| `setup` | Install a part's tools up front |

To build a fixture in another brand, add `brand: <id>` to its front matter.

## Test

```bash
node tests/resolve.test.js             # the default profile equals the 0.13.1 kit's values
node tests/brands.test.js              # core holds no brand; every brand resolves and its ornaments draw
node tests/roles.test.js               # optional roles fall back, a required-only brand resolves, the profile's build theme
node tests/drafts.test.js              # onboarding drafts build like shipped brands, say so, and are never the default
node tests/ds-brands.test.js           # brands in their design systems: pack, install, the same build, drift, the workspace default
node tests/onboard.test.js             # onboarding: draft from a design system, map, bundle, update (publishing: ds-brands)
node tests/components.test.js          # closing styles, new design-system components noticed, components from the interview
node tests/packages.test.js            # packages: definitions, a piece's package, checks, claims, the zip
node tests/layouts.test.js             # page layouts: the Prism defaults, brand layouts from a design system or a draft, the builds, format: and its old spelling, slots (save, check, the swatch), the cover's darkening
node tests/qr.test.js                  # the QR block in every output
node tests/sheet-modifiers.test.js     # sheet modifiers: title-area photo, fill: page, colophon: off, plain flows, rounded QR codes, the closing card's QR column
node tests/logo.test.js                # logo positions on any block
node tests/card5x7.test.js             # 5x7 cards: sizes, sides, overflow, packages and design mode
node tests/kit-small.test.js           # file tags, state paths, unbroken terms, PDF details, photo metadata, print copies
node tests/motion.test.js              # motion: the language, holds, the brief, the film check, walkthroughs and their gaps
node tests/devices.test.js             # device mockups: geometry, sheets, overset and layered deck slides, films
node tests/deck-variants.test.js       # decks: dark and vivid slides, the brand footer (number left, logo right)
node tests/illustration.test.js        # website illustrations: parsing, the block, the brand's look, motion, phone, the bench
node tests/web.test.js                 # website pages: sections and sides, the site kit byte for byte, the VR round trip, slots, page.json, checks, core blocks
node tests/social-checks.test.js       # posts and carousels: counters, point numbers, the thread, the vivid ground, the word, layout, color, photo and stat checks
python3 tests/assets.test.py           # focal points, crop markup, the brand image library, photo metadata
python3 tests/wire.test.py             # design mode: boards, canvas, read-back, state, co-op, website page sides
node tests/canvas.test.js              # Studio's live canvas: every board block tagged on the real page, the sheet's page geometry and PDF destinations, delivered files unchanged
python3 tests/tutorial.test.py         # the tutorial and walkthrough still describe every command, format, skill and stage; samples complete
python3 tests/readme.test.py           # DEVELOPING.md still names every run.sh command and test suite; README.md points here; agent copies match
python3 tests/core-brand-free.test.py  # no brand is named in core; defaults come from the profiles
```

**Prism Studio** (`studio/`) has its own suites: `npm test` (the library, including a real board read-back and sheet build through the kit) and `xvfb-run -a npm run test:e2e` (the app driven end to end). Studio reads what the kit writes (`wire/<format>/wire.json`'s `sourceHash`, `.prism/state.json`, `run.sh tag`, `wire-diff`'s report lines, and the live canvas: `marks.js`'s block ids, which must stay the board's, its `prism-canvas` geometry and the sheet PDF's named destinations), so a change to those keeps `studio/lib` and `studio/ui/live.js` in step; `.github/workflows/studio.yml` runs both on every pull request that touches `studio/` or `plugin/`.

**CI** (`.github/workflows/ci.yml`) runs every suite on each pull request and push to main, with the kit set up as a workspace would (`run.sh setup all`); the website illustration suite and the check of core blocks with WordPress's own block library (`PRISM_WP_MODULES`) run nightly and from **Actions > CI > Run workflow**.

**Line endings:** the plugin ships LF, and each brand's `profile.json` pins its files' bytes by SHA-256, so a converted file stops every build in that brand. `.gitattributes` keeps every checkout LF whatever `core.autocrlf` says (a brand's `snapshot/` is never converted: it is the design system byte for byte, CRLF included where upstream has it). `node tools/check-plugin.js [plugin folder]` fails on a text file with CRLF or a pinned file that doesn't match; CI runs it on every pull request (once on a Windows checkout too), the Release and Studio workflows before they build, and Studio's packaging on the copy inside the app.

**Regression rule:** before a change, build every fixture (and the guide) with the current kit; after it, build again and run `python3 tests/diff-builds.py BEFORE AFTER`. PDFs and PNGs are compared pixel by pixel, decks by slide XML and media, text outputs line by line. Two runs of an unchanged kit differ by nothing, so any reported difference is real and needs a reason.

**Keep the docs current:** a new `run.sh` command, output or test suite updates this file in the same change, and a user-facing feature updates `README.md` and `plugin/prism/README.md` too. `tests/readme.test.py` fails when a command or test suite is missing here, or an output is missing from the plugin README.

## Brands

A brand is a Claude Design System plus a Prism folder inside it (`project/prism/`: the profile, digest, layers, ornaments, layouts, packages). The profile maps core roles to the design system's own names. Each session reads the brands the person can open into `.prism/brands/<id>/` (`references/brands.md`: `ds plan`, `ds want`, `ds install`) and builds from that copy, pinned so a changed file warns or stops the build. The bundled brands in `kit/brands/` carry a pinned `snapshot/` of their design system instead, as a fallback and for the tutorial. Each profile's `source.url` is its live design system.

A brand sets its own sheet defaults in its profile's `options.sheet`: `byline: false` (no author and date under the title), `colophon: false` (no closing line; `colophon: on` in a format file brings it back), `cta_qr: "beside-copy"` (a closing card's QR beside all of its copy) and `checks: ["orphans", "variety"]` (`sheet-checks.js`: titles and headings never end on one word, paragraphs that do are reported, and sections that keep using the same format are reported). Case Amplify turns all of them on.

After changing any file in a brand folder, run `node tools/pin-profile.js <brand>`, then the resolve and brands tests. Every font a brand ships travels with its license (the SIL Open Font License requires it): beside the font, or in the brand's `licenses/` (or `snapshot/licenses/`) folder; renamed Office copies say they are Modified Versions in `office/OFL.txt`. `run.sh fonts` puts the licenses in the deck font pack, and `tests/brands.test.js` fails a font without one. Prism's own artwork is generated: `python3 tools/brand-art/prism.py <design system project dir> <out dir>` (the brand's `snapshot/` works as the project dir).
