# First Pass

A browser tool where a highway engineer tries a roundabout idea in minutes, sees which checks pass, and only then builds
it in Civil 3D. She changes one shared drawing by hand on the page or by asking Claude through the connector (on her own
Claude plan; the server holds no AI key). `docs/design.md` is the design and the contract between the parts; read it
first. `CONTRACT.md` records each behavior as built.

## Commands (all from `firstpass/`)

- `npm test`: the engine, worker and page tests on node:test (no network, no browser, no wrangler), then the speed test
  in `tests/speed/` on its own (each keeps trying for a quiet moment, `quickest` in `tests/engine/helpers.mjs`).
  One file: `node --test tests/worker/<name>.test.mjs`.
- `npm run dev`: the dev server on Node at http://localhost:8788 (`PORT=8790 npm run dev` for another port). It serves
  `public/` and the real Worker routes on a local database (`.dev/dev.sqlite`, the D1 fake on node:sqlite), makes a
  Dev user and a sample project the first time, and prints the page link (`/#k=<key>`) and the connector address
  (`/mcp/<token>`). Delete `.dev/` to start again.
- `npm run test:web`: browser tests in `tests/web/` on node:test, one file at a time, in the Chromium of the Playwright
  already installed on the machine (never `playwright install`). Each file starts its own server on an in-memory
  database, with photo tiles answered 404.
- `FP_EZDXF_PYTHON=<a python with ezdxf> node --test tests/engine/dxf.test.mjs`: the DXF tests plus ezdxf's audit of
  the file (skipped without the variable; keep ezdxf in a virtual environment outside the repo).
  `FP_EZDXF_PYTHON=<that python, with lxml> FP_LANDXML_XSD=<LandXML-1.2.xsd, kept outside the repo> node --test
  tests/engine/landxml.test.mjs`: the LandXML tests plus Python's XML parser and the LandXML 1.2 schema.
- `tests/golden/`: the exports' reference files for one fixed drawing, compared byte for byte. After a deliberate change
  to a writer or to the roundabout's geometry: `FP_GOLDEN_RENEW=1 node --test tests/engine/golden.test.mjs`, read
  `git diff tests/golden/`, and say why in CONTRACT.md.
- `npm run build`: bundles `src/worker/index.js` to `public/_worker.js` (esbuild; the file is git-ignored).
- `npm run test:workerd`: the Worker under the real runtime. Builds, makes a local D1 in `.wrangler/test-workerd`
  (git-ignored) with the migrations and a test user, starts `wrangler pages dev` on port 8791 (`FP_PORT`), checks
  health, a keyed project write and read, the connector, the tile rule and that `/` never runs the Worker, then stops
  it. Not part of `npm test`; needs wrangler 4 (`npx`, or `FP_WRANGLER=<path to wrangler>`). Run it before a deploy
  when the Worker's entry, routes or bindings changed.
- `npm run map`: regenerates `docs/agent-map.md`. A test fails when it is stale: run it after adding a file, a route
  or a tool.
- A new user: `node scripts/add-user.mjs "Name" --origin https://<site>` prints the SQL to run with wrangler and her two
  links once (`--dev` adds the user to the dev database instead; `--admin` makes the owner, who sees everyone's problem
  reports).
- Deploy: `sh scripts/deploy.sh` on the owner's Mac, one command the first time too: checks the Cloudflare sign-in,
  tests, build, makes the D1 database (writing its id into `wrangler.toml`) and the Pages project when missing,
  remote migrations, `pages deploy --branch main`, and prints the address. Never run it from a session.

## Where things are

`docs/agent-map.md` lists every route with the file and function that handle it, every connector tool, and every file
with its first comment line. Read it to find a file. The overview:

- `public/js/engine/` the maths engine (pure JS, no DOM, no Node APIs), shared by the page and the Worker:
  `roundabout/params.js` (every parameter: label, unit, min, max), `rules.js` (every design limit), `checks/*.js`
  (one file per check, listed in `checks/index.js`), `evaluate.js`. Tests: `tests/engine/`.
- `public/js/engine/crs.js` state plane conversion: `toLatLon`, `fromLatLon` (CCS83 zones 1 to 6, EPSG 2225 to 2230,
  US survey feet, NAD83 taken as WGS84) and `zoneFor` (by county lines; the project's `epsg` overrides it). Tested
  against proj4, a dev dependency that must never be imported under `public/` or `src/`.
- `public/js/engine/export/` the exports: `index.js` the registry (`EXPORTS`, `exportFileName`, `fileNameFor`), `dxf.js`
  the DXF writer and `checkDxf`, `landxml.js` the LandXML writer (surfaces, points, alignments with profiles) and `landxml-check.js` its check. The page's EXPORT command
  (`commands/export.js`) builds the file in her browser, the only place files are made (the server cannot in its time limit).
  No file is saved that fails its export's check. `svg.js` draws the printed sheet, `points.js` the point file.
- `public/js/draw/underlay.js` the aerial photo under the drawing (tiles placed through `crs.js`).
- Objects (points, lines, surfaces; design.md Phase 2): `public/js/engine/objects.js` what every object shares
  (`validateObject`, `shapeOf`, `gripsOf`, `measuresOf`, `boundsOf`, `nextId`, `pathInfo`, `getPath`, `setPath`);
  `engine/kinds/` the kinds registry (`index.js` `KINDS`, one file per kind, `fields.js` the shared field checks);
  `engine/tin.js` the surface maths (`triangulate`, `sample`, `sampler`, `contours`, `boundary`);
  `app/object-ops.js` the four object ops and `OBJECT_LIMITS`, shared by the page and `src/worker/store/ops.js`. On the
  page: `app/shapes.js` the shape cache both views share, `app/selection.js`, `app/object-drag.js` (a grip drag: one
  change on release), `app/object-scene.js` with `draw/paint-objects.js`, `object-paint.js`, `object-hit.js` (plan).
- `public/js/draw3d/` the 3D drawing: `index.js` (`createView3`: WebGL2 `gl.js`, or lines only `wire.js` with a plain
  line why), `camera3.js`, `scene3.js` (`buildScene3`, draped lines, `scene.extra` for a drag), `pick3.js` (`pick3`,
  `levelPoint`, `levelChange`). `app/view3-scene.js` feeds it from the page (the roundabout draped on the highest surface,
  level 0 where none; a grip drag builds only the moving piece), `app/round3.js` the roundabout as a solid; `ui/view3.js` is
  the 3D view in the drawing area, `app/look.js` which view and visual style is on. `public/dev/view3.html` its demo page.
- `src/worker/index.js` the entry (it exports only `default`; workerd refuses other exports, and
  `tests/worker/bundle.test.mjs` checks the bundle): keyed `/api/*` (header `X-Key`), the connector at `/mcp/<token>`,
  `/tiles/*`, static files otherwise. `src/worker/routes.js` holds the route table, `KEY_HEADER` and
  `WORKER_PREFIXES`; each `src/worker/api/*.js` file exports its `routes`.
- `src/worker/store/` the database side: `ops.js` (the change ops, their checks and exact inverses, pure),
  `change.js` (applyChange, undoChange, the poll, history), `projects.js`, `users.js`.
- `src/worker/mcp/` the connector: `registry.js` lists the tools, one file each in `mcp/tools/`; `instructions.js`
  (under 2,000 characters); `server.js` (JSON-RPC). Objects: `kinds.js` (the kinds in words, from the registry),
  `objects.js` (an object as Claude reads it), tools `get_objects`, `add_objects`, `change_objects`, `move_objects`,
  `remove_objects`; also `change_legs`, `new_project`, `export_link` (DXF and LandXML links).
- `src/worker/debug/` problem reports: `trace.js` (request traces), `bugs.js` (reports and their routes; a report is
  one database row, so a big project beside a screenshot is kept trimmed with a plain note, `fitReport`).
- `public/js/shared/report.js` (breadcrumbs, traceparent, `window.fpState()`, the button hook) and `report-sheet.js`
  (the Report a problem sheet, loaded when opened).
- `public/js/app/`, `draw/`, `ui/`, `commands/`, `css/`, `index.html` the page.
- The finished surface: `engine/roundabout/grading.js`, `design-surface.js`, `graded.js`, `grade-marks.js`; the ground it is set
  on `engine/ground.js`. Figures, impact, her limits, the search: `engine/measures.js`, `impact.js`, `limits.js`, `search.js`.
- Files read in: `engine/import/` (pure readers), `app/import-*.js` (the worker and its session), `ui/import-view.js` (the
  window), `app/bases.js` drawings attached under the design. Public maps: `engine/public-maps.js`, `src/worker/api/maps.js`.
- The chat's jobs done by her open page: `app/asks.js`, `app/asks/`, `src/worker/mcp/page.js`, `store/asks.js` (design.md, "Her
  page works for the chat").
- `migrations/` D1 migrations, numbered. `tests/worker/` node:test on `tests/worker/d1-fake.mjs` (a D1 on
  node:sqlite) with `helpers.mjs` (`setup()`, `call`, `tool`, `newProject`).
- `claude/skills/fix-bugs/SKILL.md` how a problem report is fixed.

## A new kind of object (an arc, a road line, a pad)

1. `public/js/engine/kinds/<kind>.js`: copy the nearest kind (`point.js` one position, `line.js` a list of points,
   `surface.js` triangles) and default-export `{ kind, title, plural, prefix, order, fields, describe, create, validate,
   shape, grips, measures }` (and `bounds(obj)` when it draws beyond its grips). Use `kinds/fields.js` for the checks
   (0.001 ft, refusals in plain words with the label and unit, never throwing). The prefix (capital letters) is new.
2. One line in `engine/kinds/index.js`. That is all the changes, undo, the connector's tools (`mcp/kinds.js` reads the
   registry), Properties, Prospector, both views, the DXF and the problem reports need.
3. `shape(obj)` gives `{ paths: [{ pts, closed, tag }], points: [{ x, y, z, label? }], mesh: { pts, tris } | null,
   contours }`: everything draws and writes from it. A mesh is also a LandXML surface. A new path tag takes the line
   color; its own color is one entry in `draw/colors.js` `LAYERS` and one in `app/view3-scene.js` `TAG3`.
4. An icon named as the kind in `public/icons/icons.js` (Prospector's folder). To draw it by hand: a command file in
   `public/js/commands/` (see `point.js`, `line.js`, `surface.js`) and its line in `commands/index.js`.
5. Tests: `tests/engine/kinds.test.mjs` (the registry test names the kinds in order; its validate, shape, grips and
   measures), `tests/worker/mcp-objects.test.mjs` (add_objects, change_objects on one of its paths, undo),
   `tests/engine/dxf-objects.test.mjs`, and `tests/engine/landxml.test.mjs` when it has a mesh.
6. `npm run map`, `node scripts/module-graph.mjs`, `npm test`, `npm run test:web`, and a dated CONTRACT.md section.

## Conventions

- Every change to a drawing goes through `store/change.js applyChange` (ops in `store/ops.js`), from the page and the
  connector alike, so undo works the same for both. Never write `projects.doc` directly from a route.
- One file per part, one registry (design.md, Modular rule): a new check, parameter, rule, command, tool or export is one
  file plus one line in its registry. Limits only in `rules.js`, parameters only in `params.js`.
- Plain words in every string she reads: short sentences, the parameter's label and unit ("Inscribed circle diameter
  must be between 70 and 300 ft"), no arrows or symbols. No AI model names in code or comments, or in the words of a commit message (the attribution lines a session adds at the end of a commit are separate).
- Secrets only through env. Keys and tokens are stored only as SHA-256 hashes; never log or print them.
- Every `/api` answer is JSON with `Cache-Control: no-store`; errors are `{error: "<plain sentence>"}`.
- `public/_routes.json` lists the Worker's prefixes (`/api/*`, `/mcp/*`, `/tiles/*`); a test keeps it in step with
  the router. A new prefix goes in both.
- Every source file starts with a `// ` comment saying what it is for (the agent map shows it; a test checks).
- A behavior change: a dated CONTRACT.md section, and tests.
- The connector's tools/list stays under 32,000 characters (`LIST_MAX`, a test checks).

## Problem reports: how she reports and how you fix

She taps Report a problem, types a line and/or adds a screenshot. The report holds her words, the page and what was open,
the last calls with their trace ids, breadcrumbs, errors, versions, the request traces, and the project JSON (the page's
copy and the server's), so a geometry problem replays as a test fixture. Traces (`debug_traces`) hold each call's route,
SQL text (never the values), time and error; they are kept when a call failed, ran slow, or a report asked. The setting
`debug_capture` (`PUT /api/settings`) turns it all off.

She does not fix problems herself: she sends the sheet's Copy for Claude text (a prompt, "First Pass problem
report <id>: ...") to the person who runs First Pass, and the owner's Claude Code fixes it with the
owner's connector or key. The owner is the admin user (`add-user.mjs --admin`): `bugs` and `GET /api/bugs?all=1` show
every user's reports with the reporter's name; everyone else sees only their own.

On that prompt, follow `claude/skills/fix-bugs/SKILL.md`: read it with the connector's `bugs {action: "get", id}`, say
"What I understood: ..." and wait, find the handler from the trace's route in `docs/agent-map.md`, write a failing
test from the bundle's project, fix, `npm test`, then close the report with the link.
