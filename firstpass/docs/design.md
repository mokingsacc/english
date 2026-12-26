# First Pass: design (phase 1, roundabouts)

First Pass is a browser tool where a highway engineer tries a roundabout idea in minutes, sees which checks pass, and only
then builds it in Civil 3D. She changes one shared drawing two ways: by hand on the page, or by asking Claude through a
connector on her own Claude plan. It is our own small tool, not a copy of Civil 3D: no DWG, no Dynamo or LISP runtime.

This file is the contract between the parts. If you build a part, build exactly to this file. If something here is
wrong or missing, say so in your report rather than quietly doing something else.

## The owner's rules (his words, 10 and 11 Nov 2026)

- "it will be used to test out ideas before committing to them, browser based", "easy to use and help a lot".
- "make sure its a modular design so if theres any fix she wants to do ... or a new feature ... then she can do that".
- "the debugging should be a simple process, those things which we incorporated into the debugging of the practice hub
  this should have also".
- "make the look and feel of the thing as close to autodesk civil 3d as possible, so theres no learning curve".
- "use public data and then where she has permission she can insert her own data".
- Plain words in every string she sees. No model names in code or comments, or in the words of a commit message (the attribution lines a session adds at the end of a commit are separate). Secrets only through env.

## Shape

- Home: this repo, folder `firstpass/`. Nothing outside `firstpass/` is touched (the repo also holds other apps).
- Runs as one Cloudflare Pages project with a single Worker script and one D1 database. No Durable Objects, no
  WebSockets: the page polls for changes about every 1.5 s. No framework, no bundler for the page: plain ES modules.
- One maths engine, pure JS with no DOM and no Node APIs, in `public/js/engine/`. The page imports it directly; the Worker
  imports the same files (esbuild bundles `src/worker/index.js` to `public/_worker.js` at deploy).
- World coordinates are California state plane feet (CCS83, US survey feet, the zone stored on the project), x = easting,
  y = northing, angles as compass bearings in degrees clockwise from north. The same numbers she sees in Civil 3D.

```
firstpass/
  public/                 static page (index.html, css/, js/app/*, js/engine/*, js/shared/report*.js, vendor/)
  src/worker/             index.js (router), api/*.js, mcp/*.js, debug/*.js, store/*.js (D1, change log, undo)
  migrations/             D1 migrations, numbered
  tests/engine/           node:test, no browser
  tests/worker/           node:test on a D1 fake (node:sqlite)
  tests/web/              Playwright against scripts/dev-server.mjs
  scripts/                dev-server.mjs, agent-map.mjs, build.mjs, deploy.sh, add-user.mjs
  docs/                   design.md (this file), agent-map.md (generated)
  CLAUDE.md  CONTRACT.md  package.json  wrangler.toml
```

Commands (all from `firstpass/`): `npm test` (engine + worker tests, no network), `npm run dev` (dev server on Node
with the D1 fake, serves the page and the real Worker routes), `npm run test:web` (Playwright), `npm run build`,
`npm run map` (regenerate docs/agent-map.md; a test fails when it is stale).

## Modular rule: one file per part, one registry

Every capability is one file that default-exports a part object, and one registry file lists them. The page's panels
and the connector's tool list are generated from the registries, so adding a part never needs edits elsewhere.

- Checks: `public/js/engine/checks/<id>.js` exports `{ id, title, order, run(ctx) }`; `checks/index.js` lists them.
  `run` returns `{ status: 'pass'|'warn'|'fail'|'info', value, unit, limit, items: [{ leg, status, value, text }],
  explain, fix, where }`. `explain` and `fix` are plain sentences she reads. `where` is geometry to highlight.
- Parameters: `public/js/engine/roundabout/params.js` is the single table of every parameter: `{ path, label, unit,
  min, max, step, default, group, help }`. The Properties palette, the command line, validation and the connector's
  tool schema all read this table.
- Rules (design limits): `public/js/engine/rules.js`, a data table `{ id, value, unit, label, source, min, max }`, each with the page it was read on.
  A project can override any value. Limits are never hard coded anywhere else.
- Commands: `public/js/app/commands/<name>.js` exports `{ name, aliases, ribbon: { tab, panel, label, icon }, run }`.
  The ribbon, the command line and right-click menus are generated from `commands/index.js`.
- Connector tools: `src/worker/mcp/tools/<name>.js` exports `{ name, description, inputSchema, run }`; `mcp/registry.js`.
- Exports: `public/js/engine/export/<format>.js`.

## Data model

```js
project = { id, name, epsg: 2226, site: { lat, lon }, rules: { [ruleId]: value }, options: [option], seq }
option  = { id: 'A', name: 'Option A', kind: 'roundabout', round: roundabout }
roundabout = {
  center: { x, y },            // state plane ft
  icd: 130,                    // inscribed circle diameter
  circWidth: 18,               // circulatory roadway width
  apronWidth: 10,              // truck apron, inside the circulatory roadway (mountable)
  legs: [{
    id: 'N', name: 'North leg',
    bearing: 0,                // direction from the center outward along the leg
    offsetLeft: 0,             // shift of the approach line to the entering driver's left
    approachSpeed: 45,         // mph, for stopping sight distance
    approachWidth: 12, entryWidth: 16, entryRadius: 65,
    exitWidth: 16, exitRadius: 150, departWidth: 12,
    splitterLength: 80, splitterWidth: 14   // island length outside the circle; width where it meets the circle
  }]
}
```

Right-hand traffic, counterclockwise circulation. One lane everywhere in phase 1 (keep a `lanes` field out until
multilane is designed).

## Engine

`evaluate(roundabout, rules) -> { ok, problems, geometry, movements, legs, checks, headline }`, pure, deterministic,
under 15 ms for four legs on a laptop (it runs on every drag frame). `problems` lists plain-word reasons when the shape
cannot be built (legs overlapping, circle too small for its widths); it must never throw on bad numbers.

### Derived geometry (`roundabout/derive.js`)

All curbs are chains of true line segments and circular arcs `{ type: 'line'|'arc', a, b, c?, r?, ccw?, tag }` (never
pre-flattened), so export can write real arcs.

- Circles about the center C: inscribed circle `Ri = icd/2` (outer curb of the circulatory roadway); central island
  edge `Rc = Ri - circWidth` (the curb cars follow); apron inner edge `Ra = Rc - apronWidth` (raised island).
- For each leg: `u` = unit vector outward along the bearing; an entering driver travels along `-u`; `rIn` = that
  driver's right; the entry lane lies on the `rIn` side and the exit lane on the other side. The leg axis is the line
  through `C - offsetLeft * rIn` with direction `u`.
- Splitter island: nose on the axis at distance `Ri + splitterLength` from C; it meets the inscribed circle at `Se`
  (lateral offset `splitterWidth/2` toward the entry side) and `Sx` (same toward the exit side). Its two edges are
  straight lines nose to `Se` and nose to `Sx` (curb, tag `splitter`).
- Entry right edge: a straight line from the far point (lateral offset `approachWidth` from the axis, at the nose
  station) to near the circle (lateral offset `splitterWidth/2 + entryWidth`), then the entry curb: an arc of radius
  `entryRadius` tangent to that line and externally tangent to the inscribed circle (center at distance `Ri +
  entryRadius` from C and `entryRadius` outside the edge line). Beyond the nose the edge runs parallel to the axis for
  250 ft. The exit side mirrors this with `exitWidth`, `exitRadius`, `departWidth`. Upstream of the nose the painted
  centerline is the axis (tag `centerline`).
- Outer curb between legs: inscribed circle arcs from one leg's exit tangent point to the next leg's entry tangent point.
- `geometry` also carries: entrance line and exit line per leg (across the mouth on the inscribed circle), the land
  take polygon (outer edge all round, out to each nose station), and named layers for export.

### Fastest paths (`roundabout/corridor.js`, `roundabout/fastest-path.js`, `qp.js`)

Source: NCHRP Report 672 section 6.7.1 (carried into NCHRP Research Report 1043). The fastest path is the smoothest,
flattest path of a single 6 ft wide car ignoring lane lines, kept clear of the edges by `fp.offset.curb` (5 ft from a
curb face), `fp.offset.centerline` (5 ft from a painted centerline) and `fp.offset.paint` (3 ft from a painted edge).

We compute it the way a racing line is computed: minimum bending energy inside a corridor.

1. Movements: every entry leg to every other leg. Class by turn angle between `-u(entry)` and `u(exit)`: within 45
   degrees of straight = through; otherwise right or left. No U-turns.
2. Boundaries for a movement i to j, as chains of the true primitives with their tags:
   right chain = entry right edge and curb of i, inscribed circle counterclockwise to j's exit curb, exit curb and edge
   of j. Left chain = centerline and splitter entry edge of i up to `Se`, the tangent segment from `Se` to the central
   island circle, the central island arc counterclockwise, the tangent segment to j's `Sx`, splitter exit edge and
   centerline of j.
3. Reference line: entry lane center from 250 ft out, the mid-roadway arc (radius `Ri - circWidth/2`), exit lane center
   to 250 ft out; smoothed and resampled every 4 ft. At each station k the allowed lateral offset `[lo_k, hi_k]` along
   the normal is found from the analytic distance to each chain minus its clearance (bisection on the true distance,
   not ray casting). If `lo > hi` anywhere, the movement reports "the path cannot fit" with the place.
4. Solve for offsets `a_k`: minimize `sum |p[k-1] - 2 p[k] + p[k+1]|^2` with `p[k] = c[k] + a[k] n[k]`, subject to the
   box bounds. Start and end are pinned to the left bound with the lane heading (two stations each end). The Hessian
   is pentadiagonal: use projected Newton with a banded Cholesky solve on the free set and a projected line search
   (`qp.js`, generic, with its own tests against a slow reference solver and a KKT check). Re-linearise two or three
   times (new reference = current path, uniform resample).
5. Radii: signed curvature along the path; split into runs by sign. The circulating run is the left-turning run that
   comes closest to C. `R1` = smallest least-squares circle radius over any `fp.window` (65 ft) window inside the
   right-turning run before it, `R2` likewise inside the circulating run, `R3` inside the right-turning run after it.
   A run shorter than the window is fitted whole (not below 20 ft). No run = radius infinite. For a left-turn movement
   the circulating radius is `R4`; for a right-turn movement the smallest right-turn radius is `R5`.
6. Speeds (`roundabout/speeds.js`), mph and ft: `V = 3.4415 R^0.3861` for +2% cross slope (R1, R3, R5) and
   `V = 3.4614 R^0.3673` for -2% (R2, R4) (672 Eq. 6-1, 6-2). Then `V1 = min(V1, sqrt((1.47 V2)^2 + 2 * 4.2 * d12) /
   1.47)` and `V3 = min(V3, sqrt((1.47 V2)^2 + 2 * 6.9 * d23) / 1.47)` where `d12`, `d23` are path distances between
   the midpoints of the fitted arcs (672 Eq. 6-3, 6-4; since 22 Dec 2026 V1 is the entry curve's own speed, not lowered by 6-3, and the constants are
   NCHRP 1043's). Every speed is capped at the leg's approach speed.
   All constants come from `rules.js`, each read in its source.

### Sight distance (`sight.js`)

Stopping sight distance `d = 1.468 t V + 1.087 V^2 / a` (t 2.5 s, a 11.2 ft/s2) for each approach speed, the circulating
speed and the exit. Intersection sight distance per entry: `d1 = 1.468 Vent tc` along the upstream entering path
(Vent = mean of that movement's V1 and V2) and `d2 = 1.468 V4 tc` along the circulating path, `tc` 5.0 s, eye 50 ft
back from the entrance line in the entry lane. Return the two triangles as polygons to draw. Status is `info` (the
tool does not know what blocks the view); the text says to keep the triangles clear.

### Checks in phase 1 (each its own file)

`geometry` (the shape can be built), `entry-speed` (V1 and V5 against `speed.entry.max`, 25 mph), `speed-consistency`
(V1 - V2, and V1 against the conflicting V4: warn above 10, fail above 15 mph), `exit-speed` (info), `sight-stopping`
(info, distances), `sight-intersection` (info, triangles), `land-take` (info, sq ft and acres). Since then: `truck-turns`,
`entry-angle`, `view-angle`, `crosswalks`, `right-of-way`, `grades` and `limits` (CONTRACT.md, 22 Dec 2026). `headline` = worst entry speed, worst speed drop, land
take, and the count of fails and warns.

### Tests the engine must have

Formula values (V at R = 100 and 200 ft; stopping distances 155, 200, 250, 360, 425 ft at 25, 30, 35, 45, 50 mph
after rounding up to 5 ft); every chain is continuous and tangent at its joints to 1e-6; a symmetric four-leg circle
gives the same numbers on every leg within 0.5 ft; every path point respects every clearance within 0.05 ft; R4 lies
within 15% of `Rc + 5`; bigger `entryRadius` never lowers R1 and bigger `offsetLeft` never raises it; bad input never
throws; the 15 ms budget.

## Server (`src/worker/`)

Port the patterns from the owner's `practice-hub` repo (cloned read-only at `/home/user/practice-hub`; read its
CLAUDE.md first). Same shape: keyed `/api/*`, the connector at `/mcp/<token>`, static assets otherwise.
`public/_routes.json` lists only `/api/*`, `/mcp/*` and `/tiles/*`, so static files are served straight from the edge
and never invoke the Worker (faster, and free on the plan). A worker test keeps that list in step with the router.

- D1 tables: `users` (id, name, key_hash, mcp_token_hash, admin: the person who runs First Pass, who sees everyone's
  problem reports), `projects`, `changes` (seq, project, batch_id, actor
  `user|claude`, summary, ops, inverse, undone), `settings`, `bug_reports`, `debug_traces`.
- Every write goes through `store/change.js applyChange(project, { ops, actor, summary })`: validates with the
  engine's params table, applies, stores the ops and their inverse, bumps `seq`. Ops: `set { option, path, value }`,
  `add_option { from? }`, `remove_option`, `rename_option`, `add_leg`, `remove_leg`, `set_rule`,
  `set_site { lat, lon, epsg? }` (her real site in California: the zone follows the place, every option moves by one
  shift so the one on screen lands there). Undo = apply inverse; undo without a seq takes the newest change by anyone
  and the answer names it (`undone: {seq, actor, summary}`).
- Routes: `GET/POST /api/projects`, `GET /api/projects/:id`, `POST /api/projects/:id/changes`,
  `GET /api/projects/:id/changes?since=seq`, `POST /api/projects/:id/undo`, the asks and maps routes (CONTRACT.md),
  `GET /api/selfcheck`, the bug routes as in practice-hub, `GET /tiles/naip/:z/:x/:y` (see Public data).
- Connector tools (few and coarse): `get_project`, `get_option` (parameters, checks, headline), `change_option`
  ({ option, changes: [{ path, value }], reason }, returns the new checks), `add_option`, `compare_options`, `sweep`
  ({ option, path, from, to, step }, a table of headline numbers, changes nothing), `undo`, `set_site`, `export_link`,
  `bugs` (list, get, close; the owner sees everyone's). Tool results are compact text plus JSON. The Worker holds no AI key.
- Debugging, ported from practice-hub: `public/js/shared/report.js` and `report-sheet.js` (button, breadcrumbs,
  traceparent, screenshot, Copy for Claude, offline queue), `debug/bugs.js`, `debug/trace.js`, the fix tools, a
  `fix-bugs` skill under `firstpass/claude/skills/`. Each report bundle also carries the full project JSON, so a
  geometry bug replays as a test fixture.

## Public data

- Aerial photos: USGS NAIP Plus ImageServer (public domain, about 0.3 m pixels, checked 11 Nov 2026):
  `https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox=..&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&f=image`.
  The Worker serves standard XYZ tiles at `/tiles/naip/z/x/y` by calling that with the tile's Web Mercator box and
  caching the answer (Cache API, 30 days), zoom 12 to 20. The tile rule: only to First Pass's own page (same origin,
  else 403) and only over California (a box at each zoom, else 404), with a 20 s limit on the service.
- `public/js/engine/crs.js`: WGS84 to and from CCS83 zones 1 to 6 (Lambert conformal conic, GRS80, US survey feet),
  written out, tested against proj4 (dev dependency only). Zone picked from the site with a manual override.
  Exports: `toLatLon(epsg, x, y) -> { lat, lon }`, `fromLatLon(epsg, lat, lon) -> { x, y }`,
  `zoneFor(lat, lon) -> epsg`. The page places each photo tile by sending its corners through `fromLatLon` and
  drawing the tile with the affine transform those corners give (a tile is small enough that this is exact to well
  under a pixel).
- Her own data (a later part of phase 1): a base drawing (DXF) or a photo she adds is read in her browser and kept in
  IndexedDB. It is never uploaded.

## The page: a small CAD workspace that behaves like the one she knows

Match Civil 3D's conventions exactly where they are behavior and layout. The owner (11 Nov 2026): "make the artwork
and everything as similar to it so that the function is aided by this". So the look follows it too: the same dark
theme, colors, proportions, fonts sizes and spacing; every button in the place she expects, with an icon of the same
subject and style as the tool it stands for (a magnifier for zoom, a hand for pan, stacked sheets for layers, and so
on) so it reads at a glance. The icons are drawn fresh as SVG: nothing is traced or extracted from Autodesk's files,
and the page never shows Autodesk's name, logo or product names as its own.

- Layout: ribbon tabs across the top (Home, Roundabout, Analyze, Output, Manage) with labeled panels and buttons; a
  Toolspace panel on the left (Prospector tree: project, options, roundabout, legs, paths, checks; a Settings tab with
  the rules table); a Properties palette on the right (category rows, name and value, editable in place); the drawing
  area in the middle, dark like model space, with crosshair cursor and a north arrow; a command line with history at
  the bottom and a status bar under it (northing and easting readout, toggles). A Panorama-style docked window lists
  the checks and compares options A, B, C in a table.
- Mouse and keys: wheel zooms about the cursor; middle button drag pans; double middle click zooms to extents; click
  selects; window and crossing selection; Esc cancels and clears; Enter or Space repeats the last command; Delete
  removes a selected leg; Ctrl+Z and U undo; right click opens a context menu. Selected objects show square grips;
  dragging a grip edits live, with a dynamic input box by the cursor where she can type the exact value and press Enter.
- Command line: commands and aliases from the registry, AutoCAD style prompts (`ICD <130.00>:`), for example `ICD`,
  `MOVE`, `LEG` (add), `ZOOM E`, `U`, `OPTION` (copy the current option), `EXPORT`, `CHECK`.
- Live: `evaluate` runs on every drag frame; fastest paths draw colored by speed with small speed labels; checks
  update in place. A drag commits one change on release.
- Speed: the drawing area is one 2D canvas (the browser draws it on the graphics card), sized for the screen's pixel
  ratio. Redraw only inside `requestAnimationFrame`, at most once per frame, and only when something changed (no idle
  loop). The photo tiles are drawn images, cached in memory. Panels update only the rows whose values changed. Budget:
  a drag frame (evaluate plus redraw) under 16 ms on a laptop; Check myself reports the measured time.
- Drawing sits behind one small face, `createLayers(canvas) -> { resize, request, draw(scene, camera), stats, destroy }`
  in `public/js/draw/`, the same idea as the Practice Hub map (`public/js/map/render.js` and `map/gl/layers.js` there).
  Phase 1 fills it with Canvas 2D. A WebGL2 drawer (the hub's pattern: lasting shapes uploaded once as buffers, a frame
  sends only the camera, drawn in a worker, falling back to 2D when the graphics context is lost) can replace it behind
  the same face without touching the rest of the page. Add it when the frame meter says a real drawing needs it (the
  likely first case is a large base drawing of hers), not before.
- Frame meter: port the hub's `public/js/map/frame-meter.js` idea. While she moves the drawing it times the gaps between
  frames (p50, p90, p99 in ms) and stops when idle. The numbers show in Check myself and go into every problem report
  (Copy for Claude). No new server route.
- Sync: after any commit, and every 1.5 s while visible, the page asks for changes since its `seq`; Claude's changes
  appear as named steps in the history and can be undone.
- Also: Check myself (data service reachable, connector linked, engine self-test, export valid, each line in plain
  words), Report a problem, a first-run sample roundabout on a real California site so the page is never empty.

## Parts, in build order

1. Engine (this file's Engine section) with its tests.
2. Server: store, change log and undo, API, connector, debugging port, dev server, tests, agent map, CLAUDE.md, CONTRACT.md.
3. Page: the CAD workspace above on the engine and the API.
4. DXF export, state plane conversion tests, Check myself.
5. Truck turns (swept path), her own base drawing or photo.
6. One fresh-eyes review; fixes; deploy.

## The entry and exit construction as built (11 Nov 2026, after four engine passes)

Per leg, entry side (the exit mirrors it with the exit radius and exit width):
- The curb line runs parallel to the leg's axis at `splitterWidth/2 + entryWidth`. The entry curb curve is tangent to it
  and to the inscribed circle. So a wider entry moves the outer curb out and raises the entry speed.
- The island's entry edge is its body line (at `splitterWidth/2`) down to where the curve starts, then the arc
  concentric with the curb curve (curb radius + entry width) to the inscribed circle. The entry width, measured square
  to the curb from where the island meets the circle, is exact by construction.
- Upstream, the lane flares from the approach width at the island's nose to the entry width, no steeper than 1 in
  `geom.noseTaper`; the island is built longer than asked when it needs to be, with a note.
- When one leg's entry curve and the next leg's exit curve overlap on the circle, both radii are shortened by one
  factor until they meet, the built radii are reported, and the geometry check warns in words.
- Levers checked on 11 Nov: entry width, entry radius, right offset and circulating width raise R1; left offset and a
  bigger circle lower it; approach width barely matters.

## Open items on the engine (11 Nov 2026)

- Not yet checked against anything outside the engine: a published worked example, or a roundabout she has already
  analyzed. Until then every speed is unproven, however sensible the trends look.
- Corners are tight: on a 130 ft circle a leg can turn about 18 degrees before it cannot be built, and legs closer
  than roughly 70 degrees do not fit. Real designs join such curbs directly; the engine does not yet.
- Islands grow long with wide entries (a 20 ft entry gives a 126 ft island) because of the 1 in 6 flare.
- A 10 ft approach lane leaves no room for the fastest path at the nose.
- Stopping sight factor: settled on 22 Dec 2026; every limit was read in its source and names the page.
- Six legs take about 20 ms per evaluate (the budget is set for four legs; the page evaluates in a worker).
- The data model's example values near the top of this file are the first defaults; the engine's parameter table holds
  the current ones.

## Live (11 Nov 2026)

First Pass is live at https://firstpass-9hg.pages.dev (Cloudflare added -9hg because another account holds the plain
name). Deployed by `scripts/deploy.sh` from the owner's Mac after Mo's own "yh go live". D1 database `firstpass`, id in
`wrangler.toml`. Two users: Mo (admin) and Semal. All six live checks passed: the page, health, a keyed write and read
with a DXF export, the connector (10 tools), the tile rule (an image for the page, 403 for another site), Check myself
all green. A sample project "Live check" stays in Mo's list (projects cannot be deleted yet).

**26 Dec 2026:** the rebuilt page is live (commit af401b0, migration 0003 applied; the version before it was da3d564). Every file
on the site was compared with the tested one (293 of 293). On the live page, without a key: drawing, both downloads (read by ezdxf
and valid against the LandXML 1.2 schema), 3D, Check myself, the photo, the refusals and the safety headers. Not checked there:
a signed-in session, which Check myself does when either user opens their link. To go back: Cloudflare, Pages, firstpass,
Deployments, the one before, Rollback (the new table and column do the old version no harm).

## Open items on the server (11 Nov 2026, from its builder's report; most are settled since, see CONTRACT.md)

- No limit yet on how often the connector can change a drawing. Projects cannot be deleted or renamed (options can).
  No key rotation. No page or route shows her the connector link. No `_headers` file or content security policy.
- `npm run test:workerd` runs the Worker under the real runtime (`wrangler pages dev`) and passes (11 Nov 2026). It
  does not fetch a real photo tile there, so the Cache API is exercised only by the tests' fake of it; check one tile on the live site after the first deploy.
- `wrangler.toml` holds a placeholder database id until the first deploy: `scripts/deploy.sh` makes the database and
  writes the id. The deploy script has never been run.
- The first `evaluate` after a cold start took 74 ms on the server (later runs 12 to 19 ms there).
- Settings are server-wide, and a removed key can keep working for up to 60 s (the user cache). Fine for one user.

## Phase 2: any object, and 3D (2 Dec 2026)

The owner (2 Dec 2026): "build this in a modular way and then i can add more to it ... her claude account subscription
should be able to build a 3d model and it should appear on her screen and she can either manipulate the 3d model or she
can prompt input on cluade in order to change it". And (13 Nov): she uses it for work, so "there can't be any sort of
like important bugs. Like, for example, the file doesn't open in Autodesk Civil 3D"; and he cannot maintain it, so her
own Claude Code must be able to fix and extend it from this repo alone.

So the drawing becomes general. Beside its roundabout options a project holds any number of **objects**, each of one
**kind**. A kind is one file. Everything else (Claude's tools, the Properties palette, the plan view, the 3D view, hit
testing, the downloads) is generic and reads the kinds registry, so a new kind never needs edits elsewhere.

Done, as a one minute test: in Claude she types "make a 200 by 200 ft surface that falls 2% to the east with a 5 ft
mound in the middle, and a closed shape round it". Within two seconds both appear on her page, the surface with contour
lines. She presses 3D, orbits it, drags one point up and sees the contours follow, presses undo. She asks Claude to
"lower the mound by 2 ft" and it changes. She exports: a DXF and a LandXML file download, and both pass our checkers.

### Data model

```js
project.objects = [object]     // shared by every option; a project without the field reads as []
object = { id: 'S1', kind: 'surface', name: 'Surface 1', ...the kind's own fields }
// the first three kinds
point   = { at: { x, y, z } }                                  // z in ft; null = no level
line    = { points: [{ x, y, z }], closed: false }             // 2 to 2,000 points; closed = a shape; z may be null
surface = { points: [{ x, y, z }] }                            // 3 to 5,000 points, every z a number; triangles are
                                                               // derived (Delaunay), never stored
```

Coordinates are the project's state plane feet, levels in feet. Ids are a kind's prefix and a number (`P1`, `L2`,
`S1`), unique in the project, never reused inside one change. Limits: 500 objects; the project JSON limit (`DOC_MAX`)
rises to 1,500,000 characters, with a plain refusal above it.

Roundabouts stay as options, unchanged. In 3D a roundabout lies on the highest surface under each of its points, and
at level 0 where there is none (`tin.js sample`). It still exports flat, and the file's note says so.

### Kinds (`public/js/engine/kinds/<kind>.js`, listed in `kinds/index.js`)

A kind default-exports:

```js
{ kind: 'surface', title: 'Surface', plural: 'surfaces', prefix: 'S', order,
  fields: [{ path, label, unit, type: 'number'|'text'|'bool'|'point'|'points', min, max, help }],
  describe,                                   // one or two plain sentences for Claude: what it is and how to give it
  create(partial, ctx) -> object fields,      // defaults; ctx.near = { x, y } (where she is looking)
  validate(raw) -> { ok, value, problems },   // never throws; problems are plain sentences with the label and unit
  shape(obj) -> { paths: [{ pts, closed, tag }], points: [{ x, y, z, label }], mesh: { pts, tris } | null,
                  contours: [{ z, pts }] },   // the one geometry everything draws, picks and exports from
  grips(obj) -> [{ path, x, y, z }],          // each grip is a path whose value is a point, such as 'points.3' or 'at'
  measures(obj) -> [{ id, label, value, unit }] }   // length, area, lowest and highest level, steepest slope ...
```

`shape` must be pure, deterministic and fast (a 5,000 point surface under 60 ms; a surface caches nothing outside the
call). `engine/tin.js` holds the triangulation (Delaunay, robust to duplicate and collinear points, deterministic for
the same points in the same order), `sample(mesh, x, y) -> z | null`, `contours(mesh, interval)` and the measures
(plan area, surface area, volume above a level). `engine/objects.js` holds what is shared: `kindOf`, `validateObject`,
`shapeOf`, `measuresOf`, `nextId`, `boundsOf`, path get and set.

Adding a kind later (an arc, a road line, a pad, a truck path) is: one file, one line in `kinds/index.js`, tests. The
recipe is written out in `CLAUDE.md` for her Claude.

### Changes

Four new ops in `store/ops.js` (and mirrored in the page's `app/ops.js`, as the others are), each resolved with `was`
so the inverse is exact and undo works the same for her and for Claude:

- `add_object { object: { kind, ...fields }, id?, name?, index? }`
- `remove_object { object: id }`
- `set_object { object: id, path, value }`: `name`, a field path, one point (`points.3`, `at`), or one number
  (`points.3.z`, `at.z`).
- `put_object { object: id, value: { ...fields } }`: the whole object replaced (many points moved, a point added or
  taken out). The kind cannot change.

Every value goes through the kind's `validate`. A change that names an unknown kind, path or object is refused in a
plain sentence that lists what exists.

### Claude's tools

General tools, generated from the registry (the tool descriptions list the kinds with their `describe` text and
fields, so a new kind is offered to Claude with no edit to the connector):

- `add_objects { objects: [{ kind, name?, ...fields }], reason }` up to 50 at once, one step in her history.
- `change_objects { changes: [{ object, path, value } | { object, value }], reason }`.
- `remove_objects { objects: [id], reason }`.
- `get_objects { objects?: [id], points?: bool }`: each object with its measures; the points only when asked for
  (a surface's points are long).
- `move_objects { objects: [id], dx, dy, dz, reason }`.
- `new_project { name, lat?, lon?, roundabout?: bool }`: a new design from a sentence; the page opens it.
- `change_legs { option, add?: [{ bearing, name? }], remove?: [leg], reason }`.

The existing tools keep working unchanged. `get_project` also lists the objects (id, kind, name, measures headline).
`export_link` offers every format. `tools/list` may grow to 32,000 characters. The instructions stay under 2,000.

### The page

- Plan view: objects draw with the roundabout (lines, shapes, points with their levels, surfaces as faint triangle
  edges with contour lines and labels). Click selects an object; its grips show; dragging a grip moves that point,
  with the dynamic input box for exact values. Window and crossing selection, Delete, MOVE and undo work on objects.
- Commands, one file each: `POINT`, `LINE` (click points, `C` closes, Enter ends), `SURFACE` (from the selected points
  and lines, or a grid: size, spacing, level), `LEVEL` (set the level of a selected point or of every point of an
  object), `3D` and `PLAN`. Each has a ribbon button on a new Draw panel, with an icon drawn fresh.
- Prospector lists the objects by kind. Properties shows the selected object's fields and measures from the kind's
  tables, editable in place.
- 3D view (`public/js/draw3d/`): the same drawing in three dimensions in the drawing area, switched with `3D` and
  `PLAN` or one button, the choice remembered. Parts, each its own file: `camera3.js` (pure: orbit camera, matrices,
  project a point, the ray under the cursor), `scene3.js` (pure: the buffers for a project: surfaces as shaded
  triangles tinted by level with contour lines, lines, points, the roundabout's curbs draped), `gl.js` (a WebGL2
  drawer with a depth buffer behind `createView3(canvas) -> { resize, request, draw(scene, camera), stats, destroy }`),
  `wire.js` (the same face on Canvas 2D, lines only, used when WebGL2 is missing or lost, with one plain line saying
  so), `pick3.js` (pure: the grip or object under the cursor). No library: nothing is downloaded from another site.
- 3D mouse and keys: wheel zooms about the cursor, middle drag pans, Shift and middle drag orbits, left drag on empty
  space orbits, click selects, Esc clears. Dragging a grip moves the point level with the ground; holding Alt while
  dragging changes its level instead; the dynamic input box takes exact numbers. View buttons: Top, Front, Side,
  Corner. A vertical scale of 1, 2, 5 or 10 times (stored as a preference; the numbers shown are always true).
- Budget: orbiting a 5,000 point surface at 16 ms a frame on a laptop; the frame meter covers the 3D view too. Draw
  only on change. Sync is unchanged: Claude's changes appear in both views within the poll.

### Downloads

- DXF (`export/dxf.js`): the option's roundabout as today, plus every object, generically from its `shape`: a point as
  POINT, a path with one level (or none) as LWPOLYLINE with that elevation, a path with differing levels as a 3D
  POLYLINE, a mesh as 3DFACE entities, on layers `FP-POINT`, `FP-LINE`, `FP-SURFACE`. `checkDxf` learns the new
  entities and still refuses anything it does not know.
- LandXML 1.2 (`export/landxml.js`): each surface as `<Surface>` with `<Pnts>` (northing easting level, in that
  order) and `<Faces>`, units US survey foot, the zone named. With `checkLandXml(text)`: well formed, every face's
  points exist, counts match, no number is NaN.
- The page's EXPORT asks which format. A file that fails its checker is not downloaded; she sees one plain sentence.
- Proof before she relies on it (the owner's rule, 13 Nov): `tests/golden/` holds reference files for a fixed sample
  drawing; a test fails when a writer's output changes by one byte without the reference being renewed on purpose.
  Each writer is also read back by an independent reader in the tests (ezdxf when `FP_EZDXF_PYTHON` is set, and a
  small reader of our own written apart from the writer) and the numbers compared with the drawing.

### Parts, in build order

1. Engine and store: kinds, `tin.js`, `objects.js`, the four ops on both sides, the limits, tests.
2. Claude's tools and the instructions, tests through the connector.
3. Downloads: DXF for objects, LandXML, checkers, golden files, the independent readers.
4. Page, plan view: paint, select, grips, commands, Prospector, Properties.
5. Page, 3D view.
6. One fresh-eyes review; fixes; `CLAUDE.md` recipe for a new kind; deploy.

## Her page works for the chat (22 Dec 2026)

The Worker has about 10 ms of computing for a call; truck turns, the finished surface, a search and a picture take from half a
second to a minute. Her own computer has the time, and First Pass is open on it while she talks to Claude. So a tool that needs
more puts a job down and her page does it:

1. The tool (`src/worker/mcp/page.js` `askPage`) writes a row to `asks` with the project, the kind and its arguments, then looks
   for the answer, less and less often.
2. An open page (`public/js/app/asks.js`) holds a long poll at `GET /api/asks`, so it hears within about a second, also in a tab
   she is not looking at. It takes the job (one page gets it), fetches the drawing as the server has it, and works it out in a
   worker of its own (`app/ask-worker.js`; the jobs are `app/asks/*.js`: checks, impact, design, commands, picture).
3. The answer goes back with the change number it was worked out at. The row is deleted when the call ends.

Nothing on her screen changes but one line in the command history. A job that changes the drawing (`commands`) runs on an unseen
copy (`app/unseen.js`) and answers with ops, which the server stores as one named change of Claude's that U takes back. When no
page takes the job within 8 seconds the tool gives the link to open one (`PageAway`). Tools that can answer without the page
(`get_option`, `change_option`) do so and leave the long parts out unless asked with `full`.

A new job: one file in `app/asks/`, its name in `app/asks/index.js` `JOBS` and `store/asks.js` `ASK_KINDS`, its line in
`app/asks.js` `SAYS`, and the tool that asks for it.
