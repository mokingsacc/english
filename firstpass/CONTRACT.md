# First Pass: the contract (each behavior as built)

`docs/design.md` is the plan; this file records what was built and how it behaves, one dated section per area. A
behavior change adds or edits a section here, with its tests.

## The project document (11 Nov 2026)

A project is stored as one JSON document in `projects.doc`, with `seq` (its newest change number) beside it:

```
{ name, epsg, site: {lat, lon} | null, rules: {<rule id>: value}, options: [{ id, name, kind: "roundabout",
  round: { center: {x, y}, icd, circWidth, apronWidth, legs: [{ id, name, bearing, ...the leg fields of params.js }] } }] }
```

The API answers it as `{id, ...doc, seq, updated_at}`. Keys are stored in a fixed order (the params table's order;
rule keys sorted), so the same drawing is always the same text. Coordinates are state plane feet (`epsg`, 2226 by
default: CCS83 zone 2, US survey feet). The sample (`POST /api/projects {sample: true}`, and the page's own sample
with no key) sits on the middle of a crossing of two paved two-lane county roads in Yolo County, between Davis and
Woodland: 38.618855, -121.729697, x 6638894.89, y 1987310.58 in zone 2 (from `crs.js`), with its legs turned along the
roads: bearings N 0.7, E 90.6, S 180.7, W 270.6 (grid bearings; true north there is 359.83). See "The aerial photo on
the page" for how it was measured. `SAMPLE` (`src/worker/store/projects.js`) and `SAMPLE_SITE`
(`public/js/app/sample.js`) hold the same values (`tests/page/sample-site.test.mjs`). At most 12 options, 500 projects
per user. `epsg` is one of California's zones, 2225 to 2230; anything else is refused. `POST /api/projects {site:
{lat, lon}}` places the new project there as `set_site` does (below), unless a `round` with its own center is given.

## Changes, undo and redo (11 Nov 2026)

Every write, from the page or the connector, is `store/change.js applyChange(db, project, {ops, actor, summary?,
base_seq?, batch_id?})`. Ops (`store/ops.js`):

- `set {option, path, value}`: path `icd`, `circWidth`, `apronWidth`, `center.x`, `center.y`,
  `legs.<leg id or index>.<field>`, `legs.*.<field>` (every leg) or `legs.<leg>.name` (text).
- `add_option {from?, id?, name?, index?}` (a copy of `from`, or the default roundabout), `remove_option {option}`,
  `rename_option {option, name}`.
- `add_leg {option, bearing?, id?, name?, leg?, index?}`, `remove_leg {option, leg}`.
- `set_rule {rule, value}` (value null puts the standard value back).
- `set_site {lat, lon, epsg?, option?}`: see "Placing the drawing at a site".

Each op is checked against the engine's params and rules tables and refused in plain words that name the parameter by
its label and unit. Stored ops are resolved (explicit, each carrying `was`, the value it replaced), so the inverse is
exact: applying a change and then its undo gives back the same document text, byte for byte (a property test runs 60
random rounds). Up to 400 ops in one change.

- The summary is the step name she sees: the given one, or one written from the ops ("Inscribed circle diameter set to
  140 ft (was 130 ft)").
- A change that alters nothing is not stored: `{ok, nothing: true, seq, summary: "Nothing changed: ..."}`.
- `batch_id` (the page sends `id`) makes a resend safe: the same id answers the stored change with `replay: true`.
- `base_seq`: the seq the sender's copy was at. When later changes touched the same parts, the change is refused
  (409 `{error, conflict: true, seq}`); changes to other parts go through.
- Undo is a new change with the inverse ops, summary "Undo: <step>", `undo_of` its seq, and the original marked
  `undone`. Undo without a seq takes the newest change that is neither undone nor an undo, by anyone: hers or
  Claude's. Undoing an undo is a redo ("Redo: <step>") and clears the mark. When a later change touched the same
  values, undo is refused: "That was changed again since; undo the later change first."
- The undo answer names the change it took back (11 Nov 2026, from the review: the page's U after Claude's change
  undoes Claude's, so the page must be able to say so): `POST /api/projects/:id/undo` and the connector's `undo` both
  carry `undone: {seq, actor, summary}` (actor `user` or `claude`), on a resend too. The connector's text adds ", her
  change" when it took back hers: "Undo: Her circle (change 1, her change). To put it back, call undo with seq N."
  (`tests/worker/polling.test.mjs`).
- Two writers at once: the changes table's key (project, seq) is the lock; the loser retries (up to 4 times).

## The poll (11 Nov 2026)

`GET /api/projects/:id/changes?since=<seq>`, about every 1.5 s, is one indexed database read. Nothing new:
`{"seq":n,"changes":[]}` and nothing else. News: `{seq, changes: [...], project}` (the whole current project, so the
page never has to replay ops). More than 50 changes behind, or a seq ahead of the project: `{seq, reset: true,
changes: [], project}`.

## Keys, users and links (11 Nov 2026)

Each user has a key (the page) and a connector token, 32 random bytes each, stored only as SHA-256 hashes and compared
in constant time. The page's link is `https://<site>/#k=<key>`; the page keeps the key in localStorage `fp.key` and
sends it as the `X-Key` header. The connector's address is `https://<site>/mcp/<token>`. `scripts/add-user.mjs` makes
both and prints them once. A missing or wrong key answers 401: "This needs your First Pass link, the one with #k= in
it. Open First Pass from that link again."

The owner (11 Nov 2026, migration 0002): `users.admin`, 0 unless `add-user.mjs --admin` made the user. The person who
runs First Pass is the admin; it only widens what the problem reports show (see "Problem reports and traces").
`GET /api/me` answers `{user, connector, admin}`.

Other page links: `#p=<project id>&o=<option id>` opens an option; `&do=export-dxf` runs EXPORT once the option is
open, so the DXF downloads (the connector's export_link gives this link; see "The DXF export"). The page then drops
`do=` from the address, so a reload does not download again.

## Routes (11 Nov 2026)

`public/_routes.json` sends only `/api/*`, `/mcp/*` and `/tiles/*` to the Worker; every other path is a static file
from the edge. `routes.test.mjs` fails when a route the router handles is outside that list. Every `/api` answer is
JSON with `Cache-Control: no-store`; errors are `{error: "<plain sentence>"}` (500s never show the database's words).
The full list with handlers is in `docs/agent-map.md`.

The route table lives in `src/worker/routes.js` (`KEY_HEADER`, `WORKER_PREFIXES`, `ROUTES`, `routeTable`, `findRoute`)
and the entry `src/worker/index.js` exports only `default` (11 Nov 2026, from the review: workerd refuses a Pages
entry module with other exports). `tests/worker/bundle.test.mjs` builds the bundle as `scripts/build.mjs` does and
checks that `default` is its only export and `node:async_hooks` its only import, then calls `/api/health` on it. When
the Worker hands a request to the static files (a path outside `_routes.json` that reached it anyway) the answer
carries `X-FP-Via: worker`, so a test can tell the edge's files from the Worker's.

## The connector (11 Nov 2026)

MCP over HTTP, JSON-RPC, stateless, at `/mcp/<token>`. Tools: `get_project`, `get_option`, `change_option`,
`add_option`, `compare_options`, `sweep`, `undo`, `set_site`, `export_link`, `bugs`. Each result is a short summary sentence then
the data as compact JSON. The tools that change the drawing take `reason`, which becomes the step name she sees;
`change_option` answers the headline before and after. `sweep` changes nothing (at most 25 values). `undo` without a
seq undoes Claude's own newest change. Instructions stay under 2,000 characters and tools/list under 12,000 (tests).
Changes made through the connector have actor `claude` and reach the page through the poll.

- `export_link` (11 Nov 2026, from the review): "Open this in the browser where First Pass is open: <link> . It opens
  <option> and downloads it as a DXF for Civil 3D.", data `{link, project, option, export_ready: true}`; the link is
  `#p=<id>&o=<option>&do=export-dxf` (see "Keys, users and links").
- `set_site {lat, lon, epsg?, option?, reason, project?}` (11 Nov 2026): the `set_site` op as one change Claude can
  undo: "Placed the drawing at 34.0522, -118.2437 in California zone 5 (EPSG 2229); its coordinates were in zone 2.
  Say "undo" to put it back." Data: the site, the epsg and every option's new center (`tests/worker/site.test.mjs`).

`get_option`'s legs (`mcp/common.js legsView`, 11 Nov 2026): each leg's R1 to R5 and V1 to V5, and `as_built` when the
engine built the leg other than asked: `entryRadius`, `exitRadius`, `entryWidth`, `exitWidth`, `splitterLength` as
`{asked, built}` (ft, built to one place), and `splitterWidthAtCircle` as a number (ft), the island's width where it
meets the circle, which is another place than the body width she asks for. Only values the engine reports that differ
by more than 0.05 ft are listed; a leg built as asked has no `as_built` (`tests/worker/legs-view.test.mjs`).

## Aerial tiles (11 Nov 2026)

`GET /tiles/naip/:z/:x/:y` (no key; `.jpg` on y allowed) gives a 256 px JPEG of the Web Mercator tile from the USGS
NAIP Plus image service (public domain). Zoom 12 to 20 only (400 otherwise). Tiles are kept 30 days in the Cache API
(`X-Tile-Cache: hit|miss`, `Cache-Control: public, max-age=2592000, immutable`). When the service fails, answers something other
than an image, or takes over 20 s: 502 with a plain sentence and `no-store`. The route does not depend on the engine's
coordinate code.

The tile rule (11 Nov 2026, from the review: an open tile proxy anyone could use costs the owner's Worker requests):
the checks run in this order, before any fetch.

1. A bad address is 400.
2. Only First Pass's own page: when the browser sends `Sec-Fetch-Site` it must be `same-origin`; without it, an
   `Origin` or `Referer` on the same host as the request. Anything else is 403 "Aerial photos are served to First
   Pass's own page only."
3. Only over California: the tile must overlap the box lat 32.4 to 42.1, lon -124.6 to -114.0, worked out at each
   zoom from the box's corner tiles. Anything else is 404 "Aerial photos are served over California only."
4. The cache, then the service with a 20 s limit (the service sometimes takes over 8 s; the page retries after 2, 6 and
   20 s).

Tests: `tests/worker/tiles.test.mjs` (403 for no header, `cross-site`, `same-site`, `none`, another site's Origin or
Referer and Origin `null`; the California box at every zoom from 12 to 20, never asking the service outside it; the
20 s limit).

## The map conversion (11 Nov 2026)

`public/js/engine/crs.js`, pure JS with no dependencies, exports exactly `toLatLon(epsg, x, y) -> {lat, lon}`,
`fromLatLon(epsg, lat, lon) -> {x, y}` and `zoneFor(lat, lon) -> epsg`, for EPSG 2225 to 2230 (CCS83 zones 1 to 6,
NAD83 Lambert conformal conic with two standard parallels on GRS80, US survey feet, false easting 6,561,666.667 ft and
northing 1,640,416.667 ft as EPSG gives them). The formulas are written out (EPSG Guidance Note 7-2, method 9802); the
inverse latitude is iterated to 1e-15. Any other epsg, or a value that is not a finite number, throws a plain sentence.

- Datum: NAD83 is treated as WGS84 (they differ by about a meter in California). The photo service publishes its
  images in Web Mercator on WGS84 with no datum shift of its own, so taking the two as one keeps the photo and the
  drawing together; a true NAD83 to WGS84 shift would move the drawing off the photo by that meter.
- Accuracy against proj4 (dev dependency only; a test keeps it out of `public/` and `src/`): an 11 by 11 grid over each
  zone, forward within 0.001 ft (largest 2.5e-8 ft), inverse within 1e-9 degree (largest 4.2e-13), round trips, and
  twelve points from PROJ's own EPSG definitions. No published control values are used, since none could be checked.
- `zoneFor` uses the counties, not latitude bands: the five lines between the zones are the boundaries between their
  county groups (California Public Resources Code 8801 to 8819; TIGER/Line 2024 county outlines, simplified to 0.0001
  degree, kept in the file as encoded polylines), each carried due west and due east past the state, and the 5 and 6
  line hooks south of Catalina and San Clemente so both islands stay in zone 5. A point is in zone 1 plus the number of
  lines it lies south of. Against TIGER: 23,200 random points in California with one wrong 1.4 m from a county line,
  and 43,035 points 150 m either side of every line with none wrong. The error case: within about 15 m of a county line
  between two zones the answer can be the neighbor; outside California the answer means nothing. The project's `epsg`
  is the override: set it and the zone guessed from the site is not used.
- Tests: `tests/engine/crs.test.mjs` (named places in every zone, the islands, the counties' inside points, points
  near the lines, bad input).

## The DXF export (11 Nov 2026)

`public/js/engine/export/dxf.js` (pure) writes an option's `evaluate` result as an ASCII DXF, version R2000 (AC1015):
the oldest version with drawing units ($INSUNITS) and light polylines with true arc bulges, which every CAD program in
use opens without converting. CRLF line ends, group codes right-aligned in 3 columns, every table with its standard
entries, both block records and layouts, handles and owners on every object, `$HANDSEED` past the last handle.

- Units and header: `$MEASUREMENT` 0, `$LUNITS` 2 with 3 places, `$EXTMIN`/`$EXTMAX` and `$LIMMIN`/`$LIMMAX` the
  drawing's extents, the active view zoomed to them. `$INSUNITS` (11 Nov 2026, from the review): `units: 'survey'`, the
  default, marks the drawing in US survey feet (21), the unit of the state plane grid, so it inserts at scale 1 into a
  drawing set to US survey feet; `units: 'international'` marks it in feet (2), for a drawing set to feet, and the note
  says so. The numbers are the same either way. (Before, the file always said feet, and inserting it into a drawing
  set to US survey feet scaled it by 0.999998, about 13 ft at state plane distances from the origin.)
- Coordinates are state plane feet exactly as the engine gives them (no shift, no scale), each written as the shortest
  decimal that reads back to the same double.
- Layers (CAD color index): FP-LANDTAKE 6, FP-SIGHT 200, FP-INSCRIBED 9, FP-APRON 30, FP-ISLAND 4, FP-SPLITTER 3,
  FP-CURB 7, FP-EDGE 8, FP-CENTERLINE 2, FP-YIELD 7, FP-EXIT 8, FP-PATH 1, FP-PATH-TEXT 7, FP-NOTE 7; all Continuous.
- Entities: curbs, edge, center, yield and exit lines and the inscribed circle as one true LINE or ARC per primitive of
  the engine's chains (DXF arcs run counterclockwise in degrees, so a clockwise arc is written end to start; its ends
  are the chain's ends to 1e-6 ft); the central island, apron edge, splitter islands and land take as closed light
  polylines with bulges (exact arcs, one object each, so area and hatching work); each fastest path as a light polyline
  through the engine's points with "R1 99.6 ft, V1 20.3 mph" labels (2 ft text) at each fitted arc, the same text close
  together shown once and overlapping labels stacked; the sight triangles as closed polylines; and a three line note
  above the drawing: "First Pass roundabout sketch: <option> of <project>.", "Coordinates: California state plane,
  CCS83 zone N (EPSG e), US survey feet, exactly as First Pass gives them, with no shift or scale.", "Made <date>.
  Layers start with FP. A first look for testing ideas: check it before you build on it." Text is ASCII (other
  characters as \U+XXXX).
- A shape that cannot be built is refused: "This option cannot be built, so there is no drawing to export. <the
  engine's problem>". The same result and date give the same bytes.
- `exports` registry (`public/js/engine/export/index.js`): `EXPORTS` lists `{id, label, ext, mime, build, check}`; a
  new format (LandXML) is one file plus one line there. `exportFileName` makes `<project>-<option>.<ext>` (letters,
  digits and dashes; "First-Pass" when the name has none).
- The page: EXPORT (EXP; ribbon Output, Export, DXF; DXFOUT and LANDXMLOUT ask nothing) builds the file in her browser from the option on
  screen and downloads it: "Saved Sample-roundabout-A.dxf: Option A, CCS83 Zone 2, US survey feet." or "Not exported:
  <why>". Nothing is sent anywhere. The link `#p=<id>&o=<option>&do=export-dxf` does the same once the option is open.
  It asks which file type only when the registry has more than one.
- The server (this route is gone since 22 Dec 2026): `GET /api/projects/:id/export/<option>.dxf` answered the same text with
  `Content-Type: application/dxf`, `Content-Disposition: attachment; filename="<project>-<option>.dxf"`, `no-store`.
  `?units=survey` (the default) or `?units=international` is passed to the writer; anything else is 400 "Units are
  survey (US survey feet, the usual for California state plane drawings) or international (international feet)."
  404 "Ask for an option's drawing as <option id>.dxf, such as A.dxf." or "There is no option X in this project."; 422
  for a shape that cannot be built; 401 without a key; another user's project is 404. The server's date is UTC, the
  page's her own. Built in the same JS engine the text is byte for byte the page's; between a browser and the server
  the last digits can differ (browsers round sines, powers and arctangents differently in the last bit, and the fastest
  path solver carries that on): measured on the sample, Chromium 153 against Node 22, 1,215 numbers differ, the largest
  by 0.00013 ft, and no text.
- Check myself (page): "The DXF export works on this page: the default roundabout made a well formed drawing (N lines,
  N arcs, N outlines and paths, N labels) in X ms. EXPORT saves Option A as <file>." `checkDxf` reads the file back:
  code and value pairs, the sections in order, EOF, handles unique and below `$HANDSEED`, every layer used in the
  layer table, numbers finite, something drawn; and counts the entities.
- Tests: `tests/engine/dxf.test.mjs` parses the file back for the sample, a skewed four-leg and a three-leg shape and
  compares every LINE, ARC and bulge to the engine's result to 1e-6 ft (arc ends on chain ends, sweeps, island center on
  the roundabout center, land take area to 0.01 sq ft), the header, layers, handles, note, byte stability and refusals;
  `FP_EZDXF_PYTHON=<python with ezdxf> node --test tests/engine/dxf.test.mjs` also runs ezdxf's audit.
  `tests/worker/export.test.mjs` covers the route. ezdxf 1.4.5 on the sample's file as the page saved it: audit 0
  errors and 0 fixes, recover 0 and 0, 104 entities on 14 layers.

## The aerial photo on the page (11 Nov 2026)

`public/js/draw/underlay.js` draws NAIP tiles (zoom 12 to 20, the zoom whose photo pixel is about a screen pixel) under
the drawing. Each tile's corners go through `crs.js fromLatLon` and the tile is drawn with the affine transform the
corners give, exactly on its square; its last row and column are stretched 0.75 pixel under the next tile so no seam
shows. The tiles are drawn at full strength and one veil of the background color at 0.4 dims them all to 0.6, so
nothing is darker where tiles meet. A tile still loading is stood in for by the matching part of a coarser tile already
in memory (up to 4 zooms up). A tile the service did not give (it sometimes takes over 8 s) is asked for again after 2,
6 and 20 s. Tiles are kept in memory (400) and the browser and the Worker cache them (`immutable`, 30 days). The status
says "Photo not available" when `crs.js` cannot load or three tiles failed before any came; a later tile turns it back
on.

Measured on the dev server in Chromium (1440 by 900, pixel ratio 2), 11 Nov 2026:

- Placement: the page's photo against the same tiles placed independently (pyproj, NAD83 as WGS84), compared in 70
  windows per view by phase correlation: median 0.00 and 90th percentile 0.03 device pixel, in four views (zoom 18, 19
  and 20 tiles, before and after a pan). The service's tiles match its own single picture of the site to 0.02 tile
  pixel. Drawing each tile 256.5 px wide instead of exactly on its square (the first version) moved the picture by up to
  half a photo pixel; that is why the edges are stretched instead.
- The sample against the crossing: the crossing's center, from the pavement edges of both roads in the page's photo
  (the widest view, 230 m of road each way), is 0.57 ft from the roundabout's center (0.38 ft east, 0.42 ft south);
  the method's own uncertainty is about 3 ft (1 m: road edges with shoulders, 0.6 m photo pixels). Views showing only
  short stretches of road give 3 to 4 ft by the same method; the photo itself did not move between them (above). The
  roads run at grid bearings 0.6 to 0.7 and 90.4 to 90.6 by two measurements; the legs are at 0.7 and 90.6.
- Caching: after a pan away and back no tile already loaded is asked for again (the only repeats are retries of tiles
  that failed); a second session over the same views took 169 of 178 tiles from the Worker's cache.
- Tests: `tests/page/underlay.test.mjs` (tile maths, transform, exact squares and edge strips, retries, stand-ins, the
  veil, the quiet fallback), `tests/page/sample-site.test.mjs`.

## Self check (11 Nov 2026)

`GET /api/selfcheck` answers `{ok, lines: [{id, ok, text}]}`, one plain line each for: the database, users, the
engine (evaluates the default roundabout), aerial tiles and the connector (whether this user has a connector link).
Each failing line says what to do, in her words (11 Nov 2026, from the review): no file names, commands or error
text, which go only into the request trace, kept as failed (`why: 'error'`) though the answer is 200.

- Database: "The database answers. You have N projects." or "The database is not set up. Tell the person who runs
  First Pass."
- Users: "N people have a key, and yours works." or "No one has a key yet. ..." or "The list of people with keys could
  not be read. ..." (each ending "Tell the person who runs First Pass.").
- Engine: "The maths engine works out the default roundabout: N checks in X ms." or "The maths engine could not work
  out the default roundabout. Use Report a problem so it can be fixed."
- Tiles: the sample site's zoom 16 tile, through the same cache as the page's tiles (`cachedTile`, 6 s limit), so a
  check costs the service nothing once the tile is cached: "Aerial photos load (USGS NAIP)." or "The aerial photo
  service did not answer just now. The drawing works without photos; try again later."
- Connector: "Your Claude connector link is set up." or "You have no Claude connector link yet. Ask the person who
  runs First Pass for one, then add it in Claude under Settings, Connectors."

Tests: `tests/worker/selfcheck.test.mjs` (the raw error is in the kept trace and in no line; no line names a file or
a command; a second check takes the tile from the cache).

## Problem reports and traces (11 Nov 2026)

Ported from practice-hub. The page loads `public/js/shared/report.js`: breadcrumbs (taps, page changes, console
errors, failed calls; the 1.5 s poll only when it fails), a W3C `traceparent` on its own `/api` calls, and
`window.fpState()`, which merges every `window.fpParts.<name>()` with the address (the key cut out). The page adds a
part that returns `{project_id, option, selection, project}`, `project` being the full current project JSON. Any
element with `data-report-btn` (or `window.fpReport()`) opens the sheet (`report-sheet.js`): her words, an optional
screenshot, Save, Copy for Claude. Reports that cannot be sent wait in localStorage `fp.bugq` and go later.

- `POST /api/bugs {id, note?, shot?, page, state, calls, crumbs, errors, app}`: words or a screenshot are required;
  screenshots JPEG, PNG or WebP up to about 1 MB. Saved with the traces it names, the page's project and the server's
  (doc, seq, last 10 changes; `{same_as_server_project: true}` when equal). Secrets are scrubbed: header and key fields
  dropped, `#k=` and `/mcp/<token>` cut out of every string. The same id twice answers `duplicate: true`.
- `GET /api/bugs`, `GET /api/bugs/:id`, `GET /api/bugs/:id/shot`, `POST /api/bugs/:id/close {fix, state?}`; the
  connector's `bugs {action: list | get | close}` does the same (get attaches the screenshot as an image).
- Who sees which (11 Nov 2026, from the review: she reports, the owner's Claude Code fixes): everyone sees only their
  own reports. The admin (see "Keys, users and links") sees everyone's: `GET /api/bugs?all=1` (403 "Only the person
  who runs First Pass sees everyone's reports." for anyone else) lists them with `reporter` (the name); get, shot and
  close take any report's id; get answers `reporter: {id, name}` and close `reporter` (the name); the traces in a
  report are the reporter's. The
  connector's `bugs` for the admin lists everyone's ("N open reports from everyone; M listed."), and get and close
  name the reporter ("Report X from Bob is now fixed.").
- Traces: every `/api` and `/mcp` call gets an `X-Trace-Id`. A trace (route, SQL text without values, times, error) is
  kept 7 days when the call failed, took over 3 s, or the sheet asked (`X-Trace-Keep: 1`, only for a valid key); a
  report pins the ones it names.
- `PUT /api/settings {debug_capture: false}` turns traces off (no `X-Trace-Id`; report.js then stops sending
  traceparent for an hour). The setting is for the whole server.
- Fixing: `claude/skills/fix-bugs/SKILL.md`.

## Placing the drawing at a site (11 Nov 2026)

From the review: there was no way to put the drawing at her own site; every project sat at the sample's crossing.

The op `set_site {lat, lon, epsg?, option?}` (one definition, `placeSite` in `public/js/app/ops.js`, which the
server's `store/ops.js` imports, so the page and the server place it the same way):

- The site is a latitude and longitude in degrees as Google Maps copies them. The zone is `crs.js zoneFor(lat, lon)`
  unless `epsg` is given, and must be 2225 to 2230. `doc.site` becomes `{lat, lon}` to 6 decimals and `doc.epsg` the zone.
- Every option's center moves by one shift, so the option named (default the first; the page sends the one on screen)
  lands exactly on the site (`fromLatLon(zone, lat, lon)`, to 0.01 ft). The offsets between options are kept; bearings,
  sizes and legs are not touched. Bearings are grid bearings, so after a move to another zone she turns the legs to
  her roads as usual.
- A place outside California is refused, from a polygon of the state with a small margin (`CALIFORNIA` in ops.js),
  checked before any conversion: "36.1699, -115.1398 is outside California. First Pass draws on California's state
  plane grid, so give a place in California, such as 34.0522, -118.2437." Other refusals: no numbers ("Give the site
  as a latitude and a longitude in degrees, such as ..."), the numbers swapped ("A latitude is between -90 and 90
  degrees. Give the latitude first, then the longitude, such as ..."), another zone ("The zone must be one of
  California's state plane zones, EPSG 2225 to 2230 (zones 1 to 6).") and an unknown option.
- Stored resolved with `was: {site, epsg, centers}`, so undo puts back the site, the zone and every center exactly. The
  step name: "Placed the drawing at 34.0522, -118.2437 in California zone 5 (EPSG 2229), was zone 2". The same site
  again is "Nothing changed". It touches `site` and each option's center, so once a later change moved a center or
  added an option, its undo is refused (409, "That was changed again since; undo the later change first.").
- The page: SITE (alias LOCATE; ribbon Home, Modify, Site) asks "Enter the site as latitude, longitude", reads decimal
  degrees, hemisphere letters or degrees, minutes and seconds (a lone number asks "Enter the longitude"), asks again
  with the reason when it is refused, applies the op for the option on screen, zooms to the roundabout and the command
  line gives the step name with the zone. NEW asks the same after the name; Enter keeps the sample site.
- The connector: `set_site` (see "The connector"). The instructions say to use it with the place she gives.
- Tests: `tests/worker/site.test.mjs` (Los Angeles is zone 5 and San Francisco zone 3, offsets and bearings kept,
  undo step by step, refusals for Las Vegas, Reno, Tijuana, Portland, New York, a bad epsg, swapped numbers), and
  `tests/page/ops.test.mjs` and `commands.test.mjs` (the page and the server agree; SITE, LOCATE and NEW).

## The entry and exit construction (11 Nov 2026, after four engine passes)

As built in `public/js/engine/roundabout/`. Per leg, entry side; the exit mirrors it with the exit radius and width:

- The outer curb runs parallel to the leg's axis at `splitterWidth/2 + entryWidth`. The entry curb curve is tangent to
  it and to the inscribed circle, so a wider entry moves the outer curb out and raises the entry speed.
- The splitter island's entry edge is its body line (at `splitterWidth/2`) down to where the curve starts, then the arc
  concentric with the curb curve (curb radius plus entry width) to the inscribed circle. The entry width, measured
  square to the curb from where the island meets the circle, is exact by construction.
- Upstream, the lane flares from the approach width at the island's nose to the entry width, no steeper than 1 in
  `geom.noseTaper`. The island is built longer than asked when it needs to be, and the geometry check says so.
- When one leg's entry curve and the next leg's exit curve overlap on the circle, both radii are shortened by one
  factor until they meet; the built radii are reported (the connector's `as_built`) and the geometry check warns in
  words.
- Levers checked: entry width, entry radius, right offset and circulating width raise R1; left offset and a bigger
  circle lower it; approach width barely matters.

Rules added with it (`rules.js`, method values, not from a manual):

- `geom.noseMargin` 10 ft: the least distance a splitter island runs on past where the farther of its entry and exit
  curb curves begins.
- `geom.noseTaper` 6 ft per ft: the least taper length beyond that point for each foot an outer curb or the island's
  edge shifts sideways.
- `fp.station.sag` 0.038 ft: the largest sag of a fastest path between two of its points on a curve just clear of the
  central island; it spaces the points out on larger circles.

`converged` (each movement's `solver: {iterations, converged, stopReason, gradNorm, gradTol}` in `evaluate`'s result):
true when the fastest path's last pass stopped on one of its own stopping tests: the gradient test (`gradient`), the
bending energy no longer falling (`objective`), or no descent left in floating point (`no descent`) with the projected
gradient within 100 times its tolerance, where the solve has reached rounding. False after running out of iterations
or any other stop. It says the path is solved as tightly as the stopping rules ask, not that the speeds are right
(`tests/engine/paths.test.mjs`).

## Speeds and counts in the check text (11 Nov 2026)

From the review: "enters at 25 mph, above the limit of 25 mph" when the speed was 25.2.

- Wherever a speed is set against a limit or another speed it has one decimal (`format.js mph1`): the headline's
  fastest entry and largest difference, the entry speed check (V1 and V5), the exit speed check, and both sentences
  of the speed consistency check (the speeds and their difference). When one decimal would read the same as the number
  it is compared with while the two differ, two decimals: "25.04 mph, above the limit of 25 mph". Limits and figures
  that are not compared stay whole (`mph`).
- The geometry check's value and unit count what it found: "1 warning" or "2 warnings" when it only warns, "1 problem"
  or "N problems" when it fails.
- Tests: `tests/engine/text.test.mjs` (every compared speed has a decimal; a difference reads on the same side of its
  limit as its status; the warning count).

## Running under workerd, and the deploy (11 Nov 2026)

`npm run test:workerd` (`scripts/test-workerd.mjs`; not part of `npm test`, since it needs wrangler 4 from npx or
`FP_WRANGLER`): builds, makes a fresh local D1 in `.wrangler/test-workerd` (git-ignored) with the migrations and one
test owner (`d1 execute --local` with `add-user`'s SQL; the key and token are never printed), starts `wrangler pages
dev` on port 8791 (`FP_PORT`) with no directory and no `--d1`, and checks: `/api/health`; `/api/me` with the key (so
DB is bound); the sample made, changed and read back; the connector's initialize, tools/list and a tools/call of
`get_project`; a tile outside California 404 and one asked by another site 403; `/` served as the page without
`X-FP-Via` (the Worker did not run) while an unknown `/api` path gets the Worker's JSON 404. Then it stops the server.
Run on 11 Nov 2026 with wrangler 4.160.1: 6 of 6 pass.

What the run showed about the D1 binding: `pages dev` reads `wrangler.toml` from the folder it runs in; from
`firstpass/` it binds `env.DB (firstpass)` from `[[d1_databases]]` with or without a directory argument, so no
`--d1` is needed there (run from another folder there is no config, which is where `--d1` was needed). `wrangler
pages deploy` reads the same file (it has `pages_build_output_dir`) and sends its bindings, compatibility date and
flags with the Worker, so production binds DB with no dashboard setting, as long as `database_id` is the real one.

`scripts/deploy.sh` (from the review: it must work the first time from one command on the owner's Mac). Never run from
a session. In order: Node 22.13 or newer, `npm ci` when the build tools are missing; the Cloudflare sign-in
(`wrangler whoami --json`; not signed in: "Wrangler is not signed in to Cloudflare, or Cloudflare could not be
reached. Sign in with: npx wrangler@4 login"; more than one account: it lists them and asks for
`CLOUDFLARE_ACCOUNT_ID`); the project and database names from `wrangler.toml` (the project name must be lowercase
letters, digits and dashes and must not hold the Mac's user name, since it becomes `<name>.pages.dev`); `npm test`
and the build, before anything changes in Cloudflare; the D1 database made if none has that name (location western
North America) and its id written over the placeholder in `wrangler.toml` (an id that differs from the account's
stops it); the Pages project made if missing, production branch `main`; the remote migrations; `pages deploy
--branch main`; and the production address, read back from the project's domains.

## The page after the review (11 Nov 2026)

Fixes from the independent review of 11 Nov, before the first deploy. Mo chose "Go live first, trucks after".

- An ok answer that is not First Pass's JSON (a network sign-in page, a proxy notice, a cut-off answer) counts as no
  server. The change waits and is sent again, the poll carries on, and the status bar says "A sign-in page on this
  network may be in the way." Saving and polling always reschedule, whatever an answer holds.
- The poll runs every 1.5 s for 2 minutes after her last input or the last change, then every 5 s, then every 15 s
  after 10 quiet minutes. Input, focus, the tab showing again or a poll that brings a change put it back to 1.5 s.
  A hidden tab does not poll.
- DXF `$INSUNITS` is 21 (US survey feet) by default; Settings, DXF units, International feet writes 2 with the same
  coordinates. The page says "Saved <file> in US survey feet, California zone N (EPSG E). Insert it at 0,0 with scale
  1." Value 21 in an R2000 file passes ezdxf's audit but still needs one check in Civil 3D.
- Zoomed out, R1 to R5 label the paths the checks read: the through movement with the highest V1, V2 and V3; the left
  turn with the highest V4; the right turn with the highest V5.
- Touch: one finger taps, drags a grip or drags out a window; two fingers pinch-zoom and pan and never select; a
  cancelled touch puts the grip back.
- Trackpad and mouse: Ctrl+wheel (a pinch) zooms gently; small or sideways pixel steps pan; a wheel notch zooms at the
  pointer; Space plus a left drag pans; a middle drag pans. Settings has Scrolling on the drawing: Auto, Zoom, Pan.
- A curb radius grip sits where the curve starts on the curb line and moves at most 1 ft per pixel. The box shows the
  built radius, and "asked X ft, built Y ft" when they differ.
- On release, a radius built smaller than asked is stored as built, rounded down to a whole foot. So is the next leg's
  curve that the engine shrank in the same corner, in the same change, so one undo takes both back. A line names each
  other radius that moved by more than 1 ft.
- Check myself judges speed on frame time p90 under 34 ms, and every line is in her words.
- `index.html` preloads every module the page starts with (`scripts/module-graph.mjs`; the build runs it, and a test
  fails when the list is stale).
- Under 700 px high the ribbon folds to its tabs, and a tab opens its panels over the drawing. On narrow screens the
  status bar hides the photo, zone and MODEL before Check myself.
- Undo says whose change it undid: "Undid Claude's change: ..." or "Undid your change: ...".
- After saving a report: "Saved. The person who runs First Pass can read it." Copy for Claude starts "First Pass problem
  report <id>:" and works wherever it is pasted: Claude Code in this code follows the fix-bugs skill; any other Claude
  tells her to send it on. A key in the page address is replaced with `<key>`.
- The aerial photo is drawn into its own bitmap, so a grip drag does not redraw the tiles, and it is placed again
  when the project's zone changes.

## The photo, the trackpad and the bottom panel after the first live look (11 Nov 2026)

Mo opened the live page on his Mac: "the map takes so long to load", "the map only loads the top bit", "the bottom bit
just cuts off", and "now im lost, like i cant get back to the roundabout".

- Photo source by zoom (`src/worker/api/tiles.js`): zoom 10 to 16 from USGS The National Map's ready-made imagery
  tiles (USGSImageryOnly, under a second), zoom 17 to 20 from the NAIP Plus image service (an uncached tile took 18 s).
  Both public domain. The route serves zoom 10 to 20 (400 otherwise), California only, own page only, as before.
- The page asks for zoom 18 at most (the photo's pixels are about 0.6 m; finer tiles only enlarge them), asks for the
  zoom 16 tiles of the view first so the whole view has a photo at once, then the sharp ones from the middle out. A view
  that needs more than 80 tiles takes a coarser zoom instead of leaving rows out; wider than zoom 10, no photo and the
  status bar says "Zoom in to see the photo".
- A Mac trackpad's flick is told from a mouse wheel by `wheelDeltaY` (exactly -3 times `deltaY` for a trackpad in Chrome
  and Safari), so two-finger scrolling pans instead of zooming the drawing away.
- "Show the roundabout" (`ui/findme.js`): a button over the top of the drawing while the roundabout is off screen or
  under 24 px across; it zooms back to the first view.
- The Panorama's first height shows every check row when the window is at least 860 px high (five rows from 700 px,
  three below). Values, limits and check names do not wrap.

## Objects, surfaces and their changes (2 Dec 2026)

Phase 2, part 1 (docs/design.md, "Phase 2: any object, and 3D"): the engine and the store. The owner: "build this in a
modular way and then i can add more to it". The page's drawing, its commands and the connector's tools do not show
objects yet; later parts do.

- Kinds: `engine/kinds/point.js` (P), `line.js` (L), `surface.js` (S), listed in `kinds/index.js`; `kinds/fields.js`
  holds the checks they share. Each has the design's whole contract. A surface has one field the design did not list:
  `interval`, the contour interval in ft (0.1 to 100, 1 when left out); every fifth level is a major contour, and a
  surface with more than 200 levels at its interval draws every 2nd, 5th, 10th ... level (`shape(obj).interval`).
- Every coordinate and level is kept to 0.001 ft. Points may be given as `{x, y, z}` or `[x, y, z]`; they are stored
  as `{x, y, z}`. A line's level may be null; a surface's may not. A closed line given with its first point again at
  the end keeps one copy.
- Refusals are plain sentences with the label and unit: "Level of point 4 must be between -1,000 and 20,000 ft; 25000
  ft is outside that range." In her words points count from 1, so `points.3` is "point 4". At most three bad points
  are spelled out, then a count. validate, shapeOf, measuresOf, gripsOf, boundsOf and pathInfo never throw.
- `engine/tin.js`: Delaunay triangulation, exact (coordinates snapped to 0.001 ft from the middle of the points, exact
  orientation and in-circle tests), so duplicate, near-duplicate (within 0.001 ft: the first is kept, the others are
  listed as unused), collinear and cocircular points never break it, and the same points in the same order give the
  same triangles. `sample`, `contours` (joined lines, the higher ground on the left; a level counts as above where the
  ground is at it or higher, so the lowest level of a surface draws no line), `boundary`, `surfaceMeasures` (plan and
  surface area, lowest, highest, steepest slope) and `volumeAbove`.
- Measured (this machine, warm, median): 5,000 random points triangulated in about 8 ms; a 5,000 point surface of
  smooth ground shaped and measured in 22 ms, rough ground (7,000 contour pieces at 1 ft) in 46 ms. Under the 60 ms
  budget (`tests/speed/tin.test.mjs`). The first call after loading takes 50 to 110 ms.
- `engine/objects.js`: kindOf, validateObject, shapeOf, measuresOf, gripsOf, nextId (the prefix and one more than the
  highest of that kind), boundsOf, pathInfo, getPath, setPath. Paths: `name`, a field (`points`, `closed`,
  `interval`, `at`), one point (`points.3`, `at`), one number (`points.3.z`, `at.z`, and `.x`, `.y`).
- The four ops (`add_object`, `remove_object`, `set_object`, `put_object`) are one shared file,
  `public/js/app/object-ops.js`, run by the server (`store/ops.js`) and the page (`app/ops.js`) alike, as placeSite
  is. Resolved ops carry `was`; applying one whose `was` no longer holds is a conflict ("That was changed again
  since; undo the later change first."). `add_object` also takes `near: {x, y}` for its defaults (the first option's
  center otherwise). `put_object` takes the fields given over the object's own; a field it does not know is refused.
- `project.objects` is left out of the document while it is empty: the first object adds it at the end and removing
  the last takes it away, so a project from before objects keeps its text and every undo gives back the same JSON in
  any order.
- Placing the drawing on a site (`set_site`) now moves every object by the same shift as the option on screen, to
  0.001 ft, so the move back is exact. Its resolved op carries `shift` only when there are objects.
- Touch keys: `#objects/S1` and `#objects/S1/points.3.z`, so a change from an old copy is refused only when it touches
  the same object or point; a site move touches every object.
- Step names: "Added Surface 1", "Added Surface 1, Edge and Point 1", "Level of point 4 of Surface 1 set to 102.5 ft
  (was 100 ft)", "Moved 12 points of Surface 1", "Moved Surface 1 by 10 ft east and 5 ft south", "Lowered Surface 1 by
  2 ft", "Closed Line 1", "Renamed Surface 1 to "Existing ground"". The page names a change as the server does.
- Limits: 500 objects; 2,000 points in a line, 5,000 in a surface; `DOC_MAX` is 1,500,000 characters ("The project
  would be too large to keep: at most 1,500,000 characters. Remove an object or an option first."), checked on the page
  before sending and by the store. A change's ops and inverse together must fit one D1 row (1,800,000 bytes): "That
  change is too large to keep in one step. Make it in smaller parts, such as one surface at a time." Six full surfaces
  added in one change are refused; one at a time they go. A change holds at most 400 ops (60 until 22 Dec 2026). The changes route
  takes a body of up to 1,600,000 bytes.

## Claude's tools for objects (2 Dec 2026)

Phase 2, part 2 (docs/design.md, "Phase 2: any object, and 3D", Claude's tools). The owner (2 Dec 2026): "her claude
account subscription should be able to build a 3d model and it should appear on her screen and she can either
manipulate the 3d model or she can prompt input on cluade in order to change it".

- Tools, one file each in `src/worker/mcp/tools/`, in `mcp/registry.js` in this order: `get_project`, `get_option`,
  `get_objects`, `change_option`, `change_legs`, `add_option`, `add_objects`, `change_objects`, `move_objects`,
  `remove_objects`, `compare_options`, `sweep`, `undo`, `set_site`, `new_project`, `export_link`, `bugs`. Every write
  goes through `applyChange` with actor `claude` and her reason as the step name. Each answer is a plain summary (what
  changed in the words of her history, then one line per object with its measures, then "Say "undo" to put it back.")
  and compact JSON: `{project: {id, seq}, change: {seq, summary, what}, objects: [...], measures_key}`.
- Built from the registries when read (getters; `listTools()` builds tools/list on each request): add_objects lists
  every kind as "<kind> (ids P1, P2 ...): <describe> Fields: <path> (<label>, <range and unit>) ..." and its schema
  takes the kind names as an enum and every kind's fields (`mcp/kinds.js`); change_objects lists the paths ("name; a
  whole field (at, points, closed or interval); one point (at or points.N) ...; N counts from 0, so her "point 4" is
  points.3"); export_link offers every format in `EXPORTS`. A kind or a format added to its registry reaches Claude
  with no edit to the connector (tests push a made-up kind and a made-up format and use them through every tool).
- `add_objects {objects: [{kind, name?, ...fields}], reason, project?}`, at most 50: the kind's own words refuse a bad
  one ("Surface 1 cannot be added. Level of point 2 must be a number in ft. Every point of a surface needs a level.");
  the schema refuses an unknown kind ("objects[0].kind must be one of "point", "line", "surface" (got "blob")."). Six
  5,000 point surfaces at once are refused as too large for one change; three at a time go.
- `change_objects {changes: [{object, path, value} | {object, value: {fields}}], reason}`, at most 60: `set_object`
  with a path, `put_object` without. A level is taken away with value null. "Nothing changed: the objects already have
  those values." when nothing would.
- `remove_objects {objects: [id], reason}`, at most 60: "Removed Edge and Spot. The objects left are S1 (Ground)."
- `get_objects {objects?, points?}`: every object (or those named, in the order named) as `{id, kind, name, ...fields,
  counts: {points}, box: {minX, minY, maxX, maxY, minZ, maxZ}, measures: {id: value}, contours?: {lines, every_ft}}`,
  with `measures_key: {id: "Label, unit"}` (the unit left out when the label says it). A list of points only with
  `points: true`, each as [x, y, z], at most 5,000 points in one answer: "Those objects hold 5,045 points, more than
  5,000 in one answer. Ask for the points of fewer objects at once."
- `move_objects {objects: [id], dx?, dy?, dz?, reason}`, at most 60 objects, each shift within 1,000,000 ft: one
  `move_object` op per object (below), so three 5,000 point surfaces and more move in one step of under 3,000 bytes.
  "Say how far to move them: dx east, dy north or dz up, in feet, not all 0." Step names: "Lowered Surface 1 by 2 ft",
  "Moved 6 objects: Surface 1, Surface 2, Surface 3 and 3 more by 25.5 ft east and 10 ft south".
- The op `move_object {object, dx?, dy?, dz?}` (`public/js/app/object-ops.js`, so the page runs it too; `store/ops.js`
  now routes every object op in `OBJECT_OPS` to the shared code): every point moved by the shift to 0.001 ft; dz only
  where a point has a level (a line with no levels moved only up or down changes nothing). Resolved as `{op:
  'move_object', object, dx, dy, dz, was, now}`, where was and now are fingerprints of the object's JSON (its length
  and a 53 bit hash), about 100 bytes however large the object. The inverse is the opposite shift with was and now
  swapped. Applying either checks was first and then that the result's fingerprint is now, so a move that would not
  give back the same JSON is a conflict, never stored. Moved and moved back is the same text byte for byte (200 random
  rounds). Touch key `#objects/<id>`. Out of range: "Ground cannot be moved there. Level of point 1 must be between
  -1,000 and 20,000 ft; 20100 ft is outside that range."
- `new_project {name, lat?, lon?, roundabout?}`: made as `POST /api/projects` makes one (not a change, so undo does not
  take it away), with the standard roundabout as Option A at the place given, else at the site and zone of her latest
  project, else at the sample's site. Both or neither of lat and lon. `roundabout: false` still has Option A ("since
  every project has one for now; she can leave it aside"): the page and the store need one option. The answer gives
  the link `#p=<id>&o=A`, which opens it on her page, and asks Claude to name the project in its next calls.
- `change_legs {option, add?: [{bearing, name?}], remove?: [leg id], reason}`: `add_leg` and `remove_leg` in one change,
  the additions first unless that would pass 6 legs; answers with the legs and the checks before and after.
- `get_project` also gives each option's center (where new objects go) and the objects (the first 50: id, kind, name,
  measures; `objects_total` beyond), and a line "3 objects: Ground (S1, surface), ...".
- `export_link {option, format?}`: one link per format, `#p=<id>&o=<option>&do=export-<format id>`, with the file name
  the page gives (the registry's `fileNameFor`); `link` is the first (DXF). "Open this in the browser where First Pass is
  open: <link> . It opens Option A and downloads the DXF drawing, Sample-roundabout-A.dxf. For the LandXML surfaces
  instead (Sample-roundabout-surfaces.xml): <link> ."
- A conflict now says "Call get_option or get_objects again to see the drawing as it is now."
- Sizes: tools/list may grow to 20,000 characters (`LIST_MAX`; 17,548 with three kinds and two formats); the
  instructions are 1,691 of 2,000 and name the object tools, the center as the place for new objects, and "her point 4
  is points.3". Measured on the D1 fake: three 5,000 point surfaces added in 325 ms, moved in 175 to 215 ms.
- Not done here (the page's part): her open page polls only its own project, so it does not switch to a project Claude
  made; she opens it from the link. And the page runs a `do=export-` link only for DXF so far.
- Tests: `tests/worker/mcp-objects.test.mjs` (every tool, good and bad input, limits, undo after each write giving back
  the same text, the made-up kind and format), `mcp-one-minute.test.mjs` (the design's one minute test through the
  connector: the ground and the shape in one step seen by the poll with contour lines, her drag and undo on the page,
  "lower the mound by 2 ft" as 45 level changes, undo), `move-object.test.mjs`, `mcp.test.mjs` (the list).

## Downloads: every object in the DXF, LandXML, the checks and the golden files (2 Dec 2026)

Phase 2, part 3 (docs/design.md, "Phase 2: any object, and 3D", Downloads). The owner (13 Nov 2026): she uses it for
work, so "there can't be any sort of like important bugs. Like, for example, the file doesn't open in Autodesk Civil 3D".
Nobody could open the files in Civil 3D 2024 here: they are checked against the file formats, by our own checkers, by
readers written apart from the writers, by ezdxf and by the LandXML 1.2 schema.

- DXF (`engine/export/dxf.js`, R2000 AC1015 as before): the option's roundabout exactly as before, then every object of
  the project in its order, from its kind's `shape` (so a new kind needs no change), then the note. A shape point is a
  POINT at its level (0 when it has none). A path whose points all have one level is an LWPOLYLINE with that level as
  its elevation (group 38, written even for level 0); with no levels, no group 38. A path whose levels differ is a 3D
  POLYLINE: flag 8 (9 closed), group 66 1, dummy point 0,0,0, one VERTEX per point (AcDbVertex, AcDb3dPolylineVertex,
  flag 32, owned by the polyline) and a SEQEND owned by the polyline, with handles straight after the polyline's. A mesh
  is one 3DFACE (AcDbFace) per triangle, counterclockwise from above, the third corner written again as the fourth.
  Layers `FP-POINT` (color 40), `FP-LINE` (140), `FP-SURFACE` (82), added to the layer table after the roundabout's
  only when there are objects; an object with a mesh puts all of it on FP-SURFACE, its outer edge (a closed 3D
  polyline) too. Contour lines are not written: Civil 3D makes its own from the triangles.
- With objects, `$EXTMIN` and `$EXTMAX` (and the model layout's extents) carry the lowest and highest level, the
  roundabout and the text lying at 0, and the note gains a fourth line: "The roundabout is drawn flat at level 0. Points,
  lines and surfaces are drawn at their own levels in feet, on the layers FP-POINT, FP-LINE and FP-SURFACE." A project
  without objects gives the same bytes as before (`tests/golden/roundabout.dxf` was written by the writer as it was
  before this part, and still matches).
- Not in the design, decided here: a line with a level on some points and not others cannot be written truthfully
  (a drawing has no "no level" for one vertex, and 0 would make a false spike in her surface), so it is refused: "Ditch
  flow line has a level on 3 of its 4 points. A drawing needs a level on every point of a line or on none, so give the
  other points a level or clear the levels, then export again." An object of a kind First Pass does not know, or one
  that draws nothing, is refused too, never left out quietly.
- `checkDxf` now refuses any entity type it does not write (LINE, ARC, LWPOLYLINE, TEXT, POINT, POLYLINE, VERTEX, SEQEND,
  3DFACE are known), and checks each entity's handle, owner (the model space record; a VERTEX or SEQEND its polyline),
  layer, subclass markers in order and required group codes; 3D polyline flags (8 or 9), vertex flags (32), at least 2
  vertices and the SEQEND; a light polyline's vertex count and flags; every point, vertex and corner inside the extents,
  levels too; as before the pairs, sections, EOF, unique handles below `$HANDSEED`, layers in the table, finite numbers.
  Counts: `{LINE, ARC, LWPOLYLINE, TEXT, POINT, POLYLINE, VERTEX, 3DFACE}`.
- LandXML 1.2 (`engine/export/landxml.js`, `toLandXml(result, {name, epsg, date?, time?, units?, objects})`, the
  roundabout not used): `<?xml version="1.0" encoding="UTF-8"?>`, root `LandXML` in
  `http://www.landxml.org/schema/LandXML-1.2` with `xsi:schemaLocation`, `date`, `time` and `version="1.2"`; `<Units>
  <Imperial areaUnit="squareFoot" linearUnit="USSurveyFoot" volumeUnit="cubicYard" temperatureUnit="fahrenheit"
  pressureUnit="inHG" angularUnit="decimal degrees" directionUnit="decimal degrees"/>` (`linearUnit="foot"` when her DXF
  units setting is international feet, the numbers the same); `<CoordinateSystem name="NAD83 / California zone 2
  (ftUS)" epsgCode="2226" horizontalDatum="NAD83" horizontalCoordinateSystemName="CA83-IIF" desc=...>` (CA83-IF to
  CA83-VIF for zones 1 to 6; another code gives only `name="EPSG <code>"` and `epsgCode`); `<Project name>`;
  `<Application name="First Pass">`; `<Surfaces>` with every object whose shape has triangles as `<Surface name desc>
  <Definition surfType="TIN" area2DSurf area3DSurf elevMax elevMin>`, `<Pnts>` of `<P id>northing easting level</P>`
  (ids from 1, the surface's own order, only the points the triangles use: one on top of another is left out) and
  `<Faces>` of `<F>a b c</F>`, counterclockwise. Surface names lose the characters a Civil 3D name cannot hold (`< > / \
  " : ; ? * | , =` and the backquote), are unique in the file (the schema asks: "ground (S2)"), the full name kept in
  `desc` ("S2: ground: north"); all text is XML escaped and anything outside ASCII written as a character reference,
  so the file is plain ASCII. The page gives her local date and time; the server the time it made the file, in UTC.
- No surface: "This project has no surface, so there is nothing to put in a LandXML file. Make a surface first, or save
  a DXF drawing instead." A surface with no triangles (only possible in a damaged project): refused by name.
- `checkLandXml(text)`: well formed (its own reader: one root, tags closed in order, quoted attributes not repeated, known
  entities, no characters XML forbids), the 1.2 namespace and version, a date and time, units, at least one surface,
  each a TIN with a unique name, 3 points or more and a face; each point a whole id from 1, unique, with three finite
  numbers; each face three different ids that exist, counterclockwise and not flat in plan (northing and easting
  swapped would turn every face clockwise, so that is caught), no edge run the same way twice (overlap), every point
  used by a face. `{ok, problems, counts: {surfaces, points, faces}, surfaces: [{name, points, faces}]}`.
- The registry (`export/index.js`): `EXPORTS = [dxf, landxml]`; a part may say `scope: 'project'` with a `fileTag` (the
  file is the same for every option: `<project>-surfaces.xml`) and `how` (the sentence after "Saved ..."); `fileNameFor
  (format, project, option)` names every file for the page, the server and the connector.
- The page's EXPORT asks "Enter a file type, DXF for the DXF drawing or XML for the LandXML surfaces [DXF/XML] <DXF>:";
  Enter takes DXF; "EXPORT XML" answers at once. The Output tab has DXF and LandXML buttons that answer for her. The link
  `do=export-<format>` takes the format's id or ending (`export-dxf`, `export-landxml`, `export-xml`) and saves at once
  (`exportLinkAnswers` in commands/export.js, used by app/main.js). Every file goes through its own check before the
  browser gets it; one that fails is not saved: "Not exported: The DXF drawing failed its own check, so it was not
  saved. <the problem> Use Report a problem so it can be fixed." Saved: "Saved Sample-roundabout-surfaces.xml in US
  survey feet, California zone 2 (EPSG 2226). Import it as a LandXML file." The LandXML does not need the roundabout:
  an option that cannot be built still gives its surfaces.
- The server (gone since 22 Dec 2026): `GET /api/projects/:id/export/<option>.xml` (the option must exist; same file for every option); `?units`
  as before; 422 with the refusal's words; 500 "The file failed its own check, so it was not sent. <the problem> Use
  Report a problem so it can be fixed." when the check fails, and no part of the file goes out. An ending it does not
  make: "Ask for a file as <option id>.dxf for the DXF drawing or <option id>.xml for the LandXML surfaces, such as
  A.dxf."
- Check myself's line is now "DXF and LandXML export": a test drawing (the default roundabout, a point, a 3D line, a
  flat shape and a 9 point surface) written as both and read back by both checks, then whether the option on screen can
  be saved as a drawing and, when the project has surfaces, as LandXML.
- Proof: `tests/golden/` holds `roundabout.dxf`, `sample.dxf` and `sample.xml` for one fixed drawing
  (`tests/golden/sample-drawing.mjs`: the sample roundabout, a point, an open 3D line, a closed flat shape and a 10
  point surface); `tests/engine/golden.test.mjs` fails on any byte of difference and names the first line that differs.
  Renew on purpose with `FP_GOLDEN_RENEW=1 node --test tests/engine/golden.test.mjs`, then read `git diff tests/golden/`
  (`tests/golden/.gitattributes` keeps git off their line endings). `tests/engine/readers/` holds a DXF reader (group
  codes, tables, POLYLINE with its VERTEX and SEQEND) and a LandXML reader (its own tokenizer and entity decoding),
  sharing no code with the writers; `export-readback.test.mjs` reads the golden files back and compares every point,
  vertex, level, corner, count, flag, layer, handle, owner and extent with the drawing, judges the triangles as any
  correct triangulation must be (2n - 2 - h of them, all points used, counterclockwise, covering the hull exactly, no
  point inside another's circle), finds the same triangles in the DXF and the LandXML, and the roundabout in
  `sample.dxf` entity for entity as in `roundabout.dxf` and as the engine's chains and paths. Other cases:
  `dxf-objects.test.mjs`, `landxml.test.mjs`, `tests/worker/export.test.mjs`, `tests/page/export-command.test.mjs`,
  `selfcheck.test.mjs`.
- Outside checks, run on 2 Dec 2026 with ezdxf 1.4.5 and lxml 6.2.1 in a virtual environment outside the repo, and the
  schema file from landxml.org kept outside the repo: ezdxf audits and recovers the drawing with objects with no errors
  and no fixes, and its own reading of every POINT, 3D polyline vertex, light polyline elevation and 3DFACE corner equals
  the drawing (`FP_EZDXF_PYTHON=... node --test tests/engine/dxf.test.mjs`); Python's XML parser reads the LandXML files
  and lxml finds them valid against LandXML-1.2.xsd (`FP_EZDXF_PYTHON=... FP_LANDXML_XSD=... node --test
  tests/engine/landxml.test.mjs`). In Chromium, `do=export-landxml`, `do=export-dxf` and a typed "EXPORT XML" each
  downloaded a file that passed its check.
- Measured here: a 5,000 point surface is a 2.75 MB DXF written in about 100 ms and checked in about 200 ms, and a
  0.58 MB LandXML file written in about 30 ms and checked in about 60 ms.
- Open items: the first real import into Civil 3D 2024 is still to be done (open the DXF; Insert, LandXML for the XML;
  check a surface's points and the units). The LandXML leaves out `elevationUnit`, as Civil 3D's own files do, though
  the schema's default for it is meters. `horizontalCoordinateSystemName` uses the Civil 3D code names (CA83-IIF and so
  on), not checked against her install. A very large project (tens of thousands of surface points) makes a DXF of tens
  of megabytes: fine in her browser, but the server route may run past the Worker's time limit, so the page's own
  export is the one to use. `docs/agent-map.md` and the page's preload list (`js/engine/export/landxml.js`) need
  `npm run map` and `node scripts/module-graph.mjs` once the parts working now are merged.

## Objects in the plan view (2 Dec 2026)

Phase 2, part 4 (docs/design.md, "Phase 2: any object, and 3D"): the page draws, picks, drags and edits objects. Bugs
cost her more than missing features, so the drag draws a cheap preview and commits one change on release.

- Drawing (`draw/paint-objects.js`, `draw/object-paint.js`): lines and closed shapes as drawn; a point as a small mark
  with its level ("104.25", nothing when it has no level); a surface as faint triangle edges, each edge once, its border,
  minor contours, and major contours (every fifth level) stronger and labeled with their level along the line, never
  upside down, never over another label, never off the screen. Layer display has Contours and Surface triangles.
- `app/shapes.js` keeps one entry per object (its shape, box, Path2D lists in local feet, pick data), built again only
  when that object changes; `shapes.version` moves only then. The model bitmap is repainted only when the drawing, the
  view, the display or the dragged object changes.
- Picking (`draw/object-hit.js`): a point beats a line just as near; a surface is picked near its border or contours
  (26 Dec: no longer by a click between them, which starts a window). A window takes objects wholly inside it; a crossing
  window takes what it touches, but not the ground the design stands on (26 Dec). Shift adds, as for legs. Delete
  and ERASE remove them, MOVE moves them (the roundabout too only when it is selected), U and REDO work on them. ERASE
  past 60 objects sends several changes of at most 60 ops.
- Grips (`app/object-scene.js`): every point of each selected object, shown only where there is 20 px of room
  (`GRIP.room`); the rest are counted in one quiet line ("1,234 more grips are hidden here. Zoom in to see them.").
  The dragged grip always shows. Object points are snap points (a circle with a cross); a point taken from one keeps
  its level.
- Dragging a grip (`app/object-drag.js`): the point moves live, the dynamic input box shows Easting, Northing and Level
  (Tab moves between them, a typed value is exact), and release sends one `set_object` (one change, one U). Esc puts
  it back and sends nothing. A change from Claude arriving mid drag shows on everything else, but the point under her
  hand stays where her hand has it; her change is sent on release.
- Frame budget, measured in headless Chromium on this machine with a 5,000 point surface on screen
  (`tests/web/objects.test.mjs`): drag frame work p50 1.0, p90 1.3, p99 7.5 ms over 55 frames. A whole
  re-triangulation with contours takes 27 to 33 ms, over the 16 ms budget, so the drag never does it: it draws the old
  triangles round the point (its star) worked out again with their contours, clipped over the cached surface; the
  whole surface is built once, on release.
- Commands, one file each, on a new Draw panel on the Home tab with new icons: POINT (PO; a point, then its level,
  last level offered; "x,y,z" gives both; Enter ends; each point one change), LINE (L; click points, C closes, U takes
  back the last point, Enter ends; the line so far is drawn while it asks; one change for the line; "A line needs at
  least 2 points, so none was drawn."), SURFACE (SURF; from the points with a level of the selected objects, or a
  Grid: center, size, spacing, level, contour interval; "That makes 10,201 points; a surface takes at most 5,000. Make
  the spacing at least 1.45 ft."), LEVEL (LEV, ELEV; one point's level, None or Raise; for a line or surface Every
  point, one Point by its number, or Raise by an amount; an object with no levels is said and left). ZOOM Object and
  RENAME take objects too. Selecting objects opens a contextual tab ("Surface: Ground") with Move, Erase, Level, Rename
  and Zoom to.
- Prospector: an Objects folder with a folder per kind and their counts; a click selects; right click gives Rename,
  Set level and Delete. Properties (`ui/object-rows.js`): General (Name, Kind, Id), the kind's fields (a number, Yes or
  No, a point's Easting, Northing and Level, a list's count and, up to 30 points, each point's three values), and
  Measures (read only). Every edit is one `set_object` per selected object; values that differ show *VARIES*.
- The first view and zoom extents take in every object. Claude's object changes show within the poll (1.5 s), and the
  selection keeps the objects that are still there.
- A project Claude makes (`new_project`): the page asks for her project list when she comes back to it (focus, the tab
  showing again) and every minute while it shows (`app/newer.js`); a project that was not there when the page opened
  is offered once at the top of the drawing ('A new project is ready: "Name". Open it?' with Open and Not now).
- A narrow window: the ribbon folds panels from the right end into one button each, named for the panel, that lists
  its buttons, until the tab fits; the page never scrolls sideways (the Draw panel had made the Home tab 972 px wide).
- Room for 3D: the selection (`app/selection.js`), the shape cache, the scene (`app/object-scene.js`) and the grip drag
  hold no DOM and take a camera, so a second view can share them. `draw3d/` is not wired here, and there are no 3D or
  PLAN commands yet.
- Open items: the new project watch reads `GET /api/projects`, which parses every project's document to list them; a
  cheaper list (or a newest id) on the server would suit a minute's poll better. A line or surface with more than 30
  points shows only its count in Properties; its grips and LEVEL change the rest.

## The connector after the review of its object tools (2 Dec 2026)

From an independent review of Phase 2, part 2 (the owner, 13 Nov 2026: she uses it for work, so "there can't be any sort
of like important bugs"). All in `src/worker/mcp/`; tests in `tests/worker/mcp-review.test.mjs`, and
`mcp-objects.test.mjs` brought in line.

- Her edits are never undone by a list Claude read earlier. `change_objects` takes `seq`, the project's seq in the answer
  Claude read the objects from (`get_objects`, `get_project` or its last change), and hands it to the store as `base_seq`,
  so a later change of hers to the same parts is refused as a conflict ("That part was changed meanwhile ("<her step>").
  Bring the drawing up to date and make the change again. Call get_option or get_objects again ..."). A change that gives
  a whole list of points (`{object, value: {points}}`, or the path `points`) is refused without it: "Give seq: the
  project's seq in the get_objects answer you read the points of Ground from. A whole list of points replaces every
  point, so without it a change she made since would be undone. Or change the points one by one (points.N), which keeps
  the rest as they are now." A seq ahead of the project is refused. A set_site since the read touches every object, so an
  old list sent back after it is a conflict too.
- Many points without a whole list: `change_objects` takes up to 1,000 changes. Up to 60 go to the store as before, one
  op each. More than 60 are made from each object as it is now: every change to one object applied in order to a copy of
  it, then one `put_object` per object (so the step name is the store's, such as "Changed the level of 81 points of
  Ground", and one undo takes it back), sent with the seq read here (or Claude's), so a change of hers landing meanwhile
  is a conflict. A bad path or value is refused in the store's words; more than 60 objects in one call: "Those changes
  touch 61 objects; one step changes at most 60. Make it in two steps."
- `export_link` makes each file first, as the page and the download route do (the export's `build`, then its `check`
  when the file is at most 3,000,000 characters, `CHECK_MAX`: one full surface as a DXF; a larger file is built, which is
  where every refusal comes from, and the page still checks it before saving). A file that cannot be made gets no link,
  and the reason is in her words: one asked for, "There is no link for the DXF drawing: it cannot be made. Ditch has a
  level on 3 of its 4 points. ..."; with format left out, the others are offered and the answer adds "The LandXML
  surfaces cannot be made: This project has no surface, ..." (`not_ready: [{format, label, reason}]` in the data); none:
  "No file can be made from Option A yet. The DXF drawing: ... The LandXML surfaces: ...". Measured here: three 5,000
  point surfaces take about 0.5 s for both files.
- A field sent as null in a new object (`add_objects`) or in a `{fields}` value (`change_objects`) counts as left out,
  one level down (`args.js dropNullFields`): another kind's field (`"points": null` on a point) is no longer refused, and
  a field of its own sent as null keeps its value. A level taken away with a path (`points.0.z`, null) is as before.
- `set_site` says the objects moved: "... its coordinates were in zone 2. Ground moved with it, by 151,047.89 ft west and
  145,842.33 ft south, so points read before this are out of date: read them again with get_objects before changing
  them." ("All 3 objects moved with it" for several), with `shift: {dx, dy}` and `objects_moved` in the data. No line
  when there are no objects.
- `change_legs` checks the leg count the change ends with first: "Option A would have 7 legs after this change (it has 3,
  adding 4); a roundabout here has at most 6." and "... (it has 3, taking away 2); a roundabout needs at least 3.". The
  additions and removals are interleaved (an addition while there is room, else a removal), so a legal end, such as 3
  legs with 4 added and 1 taken away, goes through. A leg named twice is taken away once; an unknown one: "Option A has
  no leg "Q". Its legs are N, E and S."
- `get_objects` answers stay small for Claude's context: at most 50 objects (`OBJECTS_MAX`; with none named, the first
  50 and the other ids in `more_ids` with `objects_total`, and a line naming them), and at most 1,000 points
  (`POINTS_MAX`, about 34,000 characters). One object's longer list comes in parts: `from` (counting from 0) is the
  first point given; the object carries `points_from` and `points_next` (left out after the last part), and its line
  says "Points 1 to 1,000 of 5,000 of Surface 1 are listed (points.0 to points.999). Ask again with from: 1000 for the
  next." Several objects over 1,000 points: "Ask for the points of one object at a time; a long list comes in parts
  (from)."
- An object far from the drawing is named. After `add_objects`, `change_objects` or `move_objects`, each object of the
  change that now lies more than 3 miles (`FAR_FT`, 15,840 ft) from every option's center, measured to its box, and did
  not before (or is new), gets a line: "Pad (S1) is about 1,312 miles from the nearest option's center (Option A, at x
  6638894.89, y 1987310.58), far outside the drawing she sees. Coordinates are the project's state plane feet. If it
  belongs near the roundabout, undo this and give it again in those coordinates." (`far: [{id, name, miles, option}]`).
  At most three lines, then a count. A long road line passing the roundabout is near.
- `new_project` cannot be undone and projects cannot be deleted yet, so the same name (spaces and capitals aside) again
  within 10 minutes (`AGAIN_MS`), at the same site when one is given, gives back the project already made: "A project
  called "Elm and 5th" (p_...) was made less than a minute ago, so no second copy was made. ... To start another
  project, give it a different name." (`again: true`). Its annotations are `ADDING_WRITE` (not destructive, idempotent),
  no longer those of a write that can be undone, and its description says it cannot be undone.
- The instructions add "Changing points you read: pass that answer's seq." (1,741 of 2,000 characters); tools/list is
  about 18,300 of 20,000 characters.
- Not done here: a route to delete a project (the API's part); the page offers a project Claude made (see "Objects in
  the plan view"), but until she opens it Claude's calls without `project` go to the new one.

## Downloads after their review (2 Dec 2026)

A review of the downloads part found eight problems; the owner's rule for her (13 Nov 2026): "there can't be any sort of
like important bugs. Like, for example, the file doesn't open in Autodesk Civil 3D". What changed:

- `checkLandXml` judges each face's turn exactly (`export/mesh.js turn`): a quick floating point test with a bound on its
  error settles nearly every face, and a face too thin for that is worked out exactly from the decimal text as written,
  in whole numbers (BigInt). Before, a correct long thin face on a corridor-wide surface (a point a hair off a hull edge
  thousands of feet long) read as "flat or turns clockwise" and the page refused to save the file: 58 of 300 such
  surfaces in the new test, and the review's own case (`Corridor ground`, faces 1 2 4, 4 2 3, 2 1 3). A face really turned
  or flat is still refused. A point's numbers must be decimal, as the schema's xs:double writes them (no hex, no INF).
- No more refusal for a line with a level on some points and not others (the review: one such line, which the design
  allows, stopped every DXF of the project, the roundabout's too, and nothing warned when it was made). It is drawn flat
  (a light polyline with no elevation) on a new layer, `FP-LINE-NO-LEVEL`, without its levels, and named in the drawing's
  note and on the page: "Ditch has a level on 1 of its 3 points, so it is drawn flat at level 0 on the layer
  FP-LINE-NO-LEVEL, without its levels. Give the other points a level to draw it in 3D." Three are named, then "2 more
  lines have a level on only some of their points, and are drawn the same way."
- Things with no level are kept apart from things at level 0, so a surface she builds from FP-POINT or FP-LINE never takes
  one for ground at 0: a point with no level is a POINT at 0 on `FP-POINT-NO-LEVEL`, a line with no level at all a light
  polyline with no elevation on `FP-LINE-NO-LEVEL` (both color 8, in the layer table only when used), and the note says
  "Points and lines with no level are drawn at level 0 on the layers FP-POINT-NO-LEVEL and FP-LINE-NO-LEVEL. Leave those
  layers out when you build a surface from this drawing." (or the one layer used). Points and lines with levels, and
  surfaces, are as before; the golden files did not change.
- A surface's points are written as she stored them (`export/mesh.js exportMesh`), in both files: the triangulation snaps
  to 0.01 ft when the points span more than about 6.35 miles, and the files had carried that copy (0.003 ft off in the
  review's case, up to 0.005 ft). Only when her own points would turn a thin face the wrong way (each face is checked
  exactly) are the grid's points kept, and the surface's LandXML `desc`, the DXF note and the page say so: "Long is
  written with its points to the nearest 0.01 ft, the grid its triangles were worked out on, so every triangle stays
  valid. The largest move is 0.005 ft." A mesh that is not made from the object's points (a future kind's own) is
  written as it is. The outer edge in the DXF uses the same points as the faces.
- LandXML text: U+FFFE and U+FFFF (which XML forbids even as a reference) become a question mark in `desc` and the project
  name and are left out of a surface's name (a question mark cannot be in a Civil 3D name). `checkLandXml` refuses a
  reference to any character XML forbids ("The file refers to a character XML does not allow."), in text and in
  attributes, and never throws on one (a reference past U+10FFFF used to throw).
- EXPORT's file type question takes LANDXML too, in any case (the ribbon's button is called LandXML, so typing it is
  natural). Its options are now `[DXF/landXML]`: in the CAD way the capitals are what she types (XML, as before) and the
  whole word works too. An export part may name its `keyword` (`landXML`); otherwise its ending in capitals. It stays a
  keyword prompt, so Space still answers it as Enter does, and a word that names neither file is refused by the command
  line as any option is ("Choose one of the options in square brackets."). Single letters (x, d) are not taken: the
  capitals are the shortcut, as in her CAD program.
- The export parts take `notes` (a list) in their options and add a plain sentence for anything in the file she should
  know; `buildExport` returns them and EXPORT echoes each on its own line after "Saved ...". The server's route needs no
  change: the file's own note says it.
- Tests: `tests/engine/landxml.test.mjs` (the corridor case, 300 random thin faces 3,000 to 30,000 ft long against a
  BigInt reference written apart, `turn` on 2,000 near-collinear cases, U+FFFE and U+FFFF, every forbidden reference,
  decimal numbers, the wide surface and the grid's fallback), `dxf-objects.test.mjs` (the no-level layers and note, the
  half levelled line and five of them, the wide surface's faces and edge, the fallback), `dxf.test.mjs` (ezdxf reads the
  no-level layers, the flat line and a 7 mile surface at her points, audit clean), `tests/page/export-command.test.mjs`
  (the words she may type, matched by the command line's own matchKeyword; the note after the saved line), `tests/worker/export.test.mjs` (the route saves the half
  levelled drawing), and a new browser test, `tests/web/export.test.mjs`: a typed EXPORT DXF, the Output tab's LandXML
  button, a typed EXPORT LANDXML, and pages opened from `do=export-dxf` and `do=export-landxml` links each make Chromium
  save a file, which then passes its own check. Run on 2 Dec 2026 with ezdxf 1.4.5 and lxml 6.2.1: the files with the
  awkward names and the corridor surface are valid against LandXML-1.2.xsd.
- Touched outside the downloads' own files, each the smallest edit: `tests/page/selfcheck.test.mjs` (a half levelled line
  now leaves Option A savable) and `tests/worker/mcp-review.test.mjs` (export_link's "cannot be made" case now uses a
  shape that cannot be built, since a half levelled line no longer stops the drawing). Measured: a 5,000 point surface's
  LandXML is written in about 30 ms and checked in about 55 ms, its DXF written in about 100 ms and checked in about
  190 ms, as before.
- Not fixed here, for the page's builder: a `do=export-` link pasted into the tab where First Pass is already open on that
  project does nothing (`app/main.js`'s hashchange handler returns early for the same project and never reads `do`), so
  the links save at once only when they open the page. And nothing warns when a line is given a level on only some
  points (the store, the connector and the page): the file now copes, but a warning at edit time would help her. The new
  module `export/mesh.js` needs `npm run map` and `node scripts/module-graph.mjs` once the parts working now are merged.

## The plan view after the review of its object parts (2 Dec 2026)

From an independent review of Phase 2, part 4 (the owner, 13 Nov 2026: she uses it for work, so "there can't be any sort
of like important bugs"). Each finding was reproduced in Chromium against the real routes, then fixed with a test that
failed first.

- Claude changing the object she is dragging (`app/object-drag.js` `holdOver`, `drag.follow(project)` from `app/main.js`
  on every new copy of the project, and again in `commit()`). Before, her release sent the point as it was when she took
  it, so it put back a level Claude had set, left a 2 ft dip after he raised the ground, or moved another point after he
  took one out. Now the drag is held against the object as it is now: when his change left her point alone, the drag
  goes on drawn over his object and her release keeps his other changes; when he changed only that point's level and
  she had not, she keeps his level ("Point 13 of Ground was given a level of 106 ft by another change while you held it.
  Your move keeps that level."); when he moved her point ("Point 13 of Ground was moved by another change while you held
  it, so your move was not made. Take its grip again to move it from where it is now."), changed a level she was
  changing, added or took out points ("While you held point 13 of Ground, points were added to it or taken out, so its
  points are numbered differently and your move was not made. ...") or removed the object, the drag stops and nothing of
  hers is sent. A change of his that reaches the server after the poll and before her release is still refused there, as
  before (her change goes with the seq the page had, and the store's touch keys overlap).
- Names with a space at an object or leg prompt (`commands/parser.js` `nameMatch`, `nameGoesOn`, `nameWords`;
  `commands/runner.js`; `ui/cmdline.js`). Before, "Point 1" typed at LEVEL's prompt picked Point 1 by its first word and
  the "1" set its level to 1 ft. Now Space at an object or leg prompt goes on with the name while what she typed is the
  start of a longer name ("Point" of "Point 1"), and still answers at once after an id or a whole name; a typed line gives
  an object or leg prompt the longest run of its words that names one ("LEVEL Point 1 120"); a line that names nothing is
  quoted whole ("There is no object called "Point 3". ...") and none of its words answers a later prompt (a bad answer
  drops the words typed after it). A name is found by id or whole name in any case, else by the one name that starts so,
  and a start never ends inside a number ("Point 1" is not "Point 10"). ERASE and ZOOM Object take names the same way.
- Many ops as changes the server takes (`app/ops.js` `changeParts`, `opBytes`, `OPS_PER_CHANGE` 60, `CHANGE_BYTES`
  1,400,000; since 22 Dec 2026 the 60 is 400, here and below; `app.changeAll` in `app/main.js`, which `ctx.changeAll` and the Properties palette use). A change is cut at
  60 ops and at about 1,400,000 bytes of ops and undo data (each op as sent plus what it replaces, twice: under the
  store's 1,800,000 byte row), and a list of ops given as one item is never cut. So MOVE sends the center's easting and
  northing together, after the objects (59 objects and the roundabout: 59, then the center; one U never leaves the
  roundabout half moved); LEVEL Every on four 5,000 point surfaces is four changes, one per surface, all kept (it was
  refused as too large after the page said it was done); ERASE counts the surfaces it removes. A Properties edit of more
  than 60 selected objects goes in several changes (it was refused with the store's words for the connector). More than
  one change says "That took 4 changes, since one change can hold only so much. U takes them back one at a time." With
  60 objects or more one U still takes back one part of a MOVE; the store's 60 op limit is the reason. `sync.change`
  refuses more than 60 ops before anything shows ("Nothing was changed: that is 61 changes in one step, and one step holds
  at most 60."), so the page never shows a change it then drops.
- LINE keeps what she clicked on Esc (`commands/line.js`), as the CAD original keeps the segments drawn before Esc: two
  points or more make the line (one change), then "*Cancel*", its step name, and "Esc kept the line through the 4 points
  you clicked. U takes it back."; starting another command mid line does the same. One point is not a line: Esc keeps
  nothing.
- Contour labels stay wholly on the screen (`draw/object-paint.js` `contourLabels`, `LABEL_HALF_H` 8 px): the box of the
  label turned along its line (half its width along the line, half its height across) must fit, not only its middle, so
  a label up a north-south line keeps half its width from the top and bottom. Labels keep clear of each other by that
  same turned box.
- Tests: `tests/page/objects-view.test.mjs` (the four drag cases, the turned labels at every angle near every edge),
  `draw-commands.test.mjs` (names, MOVE with 58 to 130 objects, LEVEL Every and ERASE on four full surfaces measured with
  the store's own resolve and inverse, LINE and Esc), `commands.test.mjs` (the name matching), `sync.test.mjs` (the 60 op
  refusal), and in Chromium `tests/web/objects.test.mjs` (the drag cases against the real routes, "Point 1" typed with its
  space, 61 objects in Properties, MOVE of 59 and one U, LINE and Esc).
- Not changed here: the `do=export-` link pasted into a tab already open on that project (named by the downloads review)
  is still not read; `docs/agent-map.md` and the page's preload list are left for `npm run map` and
  `node scripts/module-graph.mjs` once the parts working now are merged (no new file was added here).

## The 3D view on the page (2 Dec 2026)

Phase 2, part 5 (docs/design.md, "3D view" and "3D mouse and keys"; the owner: a bug costs her more than a missing
feature). The finished 3D modules (`public/js/draw3d/`) are joined to the real page; `public/dev/view3.html` stays as
their demo.

- Switching (`commands/view3d.js` 3D, also 3DO and 3DORBIT; `commands/plan.js` PLAN; `ui/view3.js` the view bar, replaced by the corner controls on 22 Dec).
  The Plan and 3D buttons at the top right of the drawing, the two commands, and their buttons on the Home tab's Draw
  panel all switch the one drawing area. The choice is remembered on this browser (`prefs` `view`) and the page opens
  in it. The first time on a page: "3D view. Drag on empty space to turn it, the wheel zooms, a click selects. PLAN goes
  back." A word after 3D picks a view: 3D Top, Front, Side, Corner or Fit (any other word: ""Up" is not a view. Type 3D
  with Top, Front, Side, Corner or Fit.", and the view still switches).
- 3D and PLAN are transparent (`commands/runner.js`: a command's `transparent: true`, its words in `ctx.args`). Typed
  at a prompt, or clicked while a command waits, they run beside it and it asks again: "3D, while LINE waits", then
  "Resuming LINE command." At a text prompt the word is the answer; 'PLAN with an apostrophe is the command. They ask
  nothing, never become the command Enter repeats, and win over an object's name at an object prompt (an object called
  Plan is then typed by its id or clicked). So switching never loses the selection, a running command or the points it
  has taken. A grip drag under way is put back first, with "The point went back where it was: changing the view ends a
  grip drag."
- The same page underneath: one selection (a click in 3D picks an object, or a draped roundabout line as `round` or
  `leg:<id>`; Shift takes away), one object drag (`app/object-drag.js`: one change on release, "** STRETCH ** Level of
  point 92 of Ground set to 103.62 ft (was 99.8 ft)", Claude's change to the held object handled as in plan), undo,
  Properties, Prospector, the right-click menu, the dynamic input box (Easting, Northing, Level), Esc, Delete. A running
  command's point prompt takes a click in 3D: a grip gives its exact point, a surface the point on it with its level, and
  anywhere else the ground grid's level is taken as plan only. Object and leg prompts take a click on the object or line.
  `app.dragging()`, `app.cancelDrag(quiet)`, `app.view()` and `app.setView()` cover both views (`app/main.js`).
- Mouse and keys (`ui/view3.js`), as the design says: the wheel zooms about the cursor (about the surface point under
  it), a trackpad's two fingers pan, a middle drag pans, Shift and a middle drag orbits, a double middle click fits, a
  left drag on empty space orbits (with Space held, or in PAN, it pans), a click selects, a double click opens
  Properties, Esc clears. A selected object's grip dragged moves its point level with the ground; with Alt held it
  changes the level instead (the browser's own use of Alt is kept off during a drag); a grip clicked without moving
  follows the cursor until the next click, as in plan. Touch: one finger as the left button, two to zoom and pan.
- View bar (3D only): Top, Front, Side, Corner, Fit, and Vertical scale True, 2 times, 5 times, 10 times (`prefs`
  `view3.vscale`). Levels are drawn taller; every number shown stays true: the status bar's "N ... ft   E ... ft   Level
  ... ft" (the level only over a surface), the box by the cursor, the labels, Properties.
- The camera (`ui/view3.js`): the first time a project is shown in 3D it looks from the south west corner, framed as the
  plan view's first view is (the roundabout and the objects, every level in); after that it is kept for that project on
  this browser (`prefs` `view3.cam.<project>`, saved 0.4 s after a move) and is never moved by a change: Claude's changes
  arriving by the poll redraw the 3D view in place, and a new object out of sight is named as in plan ("Mound is off the
  screen. ZOOM Extents shows it."). Fit and ZOOM Extents show everything; ZOOM Window, Object (and Prospector's Zoom to),
  Scale and Previous work in 3D; a new object with no place given goes where she is looking.
- The scene (`app/view3-scene.js`, pure): each object from the shape cache both views share (`app/shapes.js`), the
  roundabout on screen as lines draped on the highest surface under each point and at level 0 where there is none
  (`roundDrapes`, `groundOf`), point labels on the overlay canvas, the line LINE is drawing. Built again only when the
  drawing, the selection or the display layers change. A grip drag builds the surface once without the triangles round
  the moving point and, each frame, only that piece with its contour lines and edges (`splitSurface`, drawn as
  `scene.extra` by `draw3d/gl.js` and `wire.js` with one depth buffer). Measured in Chromium on a 5,000 point surface:
  the whole scene built once in about 27 ms; the moving piece in 0.1 to 0.5 ms; a drag frame's work 0.8 ms at p90 and an
  orbit frame's 0.3 ms, the frames 16.7 ms apart. `draw3d/scene3.js` learned flat triangle lists (`flatTris`, as
  `engine/tin.js` gives them), `span`, `grid: false`, `outline: false`, and a ground from `opts.ground` alone.
- Lines only (WebGL2 missing, turned off or the card lost): the drawer writes its one plain line on the drawing itself,
  the command line says it ("Lines only. This browser cannot draw shaded 3D here."), the frame meter's summary names the
  view and the line (`createFrameMeter({ about })`: `{ view: '3d', line }`, in every problem report), and Check myself has
  a new line, 3D view: green "The 3D view draws shaded surfaces here with the graphics card.", or red "The 3D view shows
  lines only, because this browser cannot draw shaded 3D here. Everything else works. Turn on hardware acceleration in
  the browser settings, or use another browser." (or, after a lost card, that it comes back by itself or on a reload).
  In 3D the speed line times the 3D picture ("Drawing a frame of the 3D view takes about ...").
- Problem reports keep big projects (`src/worker/debug/bugs.js`). `BUG.projectMax` rises from 400,000 to 1,500,000
  characters (`DOC_MAX`), and the page's project is no longer cut by the bundle scrubber, which kept 60 items of any list:
  a 5,000 point surface came as 60 points, never matched the server's copy, and both were stored (`scrubProject` drops
  secret-named fields and keys in text but keeps every list). A report is one D1 row, so `fitReport` keeps it under
  `BUG.rowMax` (1,900,000 bytes with the screenshot): the page's copy is trimmed first, then the server's, each long list
  of points cut to its first 200 (`trimProject`, with `trimmed.cut` naming each and "This project was too large to keep
  whole with the report, so each long list of points is cut to its first 200. The whole project is on the server."), and
  only then left out with a note. Without a screenshot a 1.4 million character project is kept whole.
- `CLAUDE.md` has the recipe for a new kind of object and the new places (objects, kinds, tin, draw3d, the connector's
  object tools, the report's row).
- Tests: `tests/page/view3-scene.test.mjs` (drapes on the highest surface and at 0, keys, labels, rebuilt only on change,
  the split surface's triangles, contours and border add up, a drag builds once, the 5,000 point piece under 4 ms),
  `commands.test.mjs` (transparent commands), `draw-commands.test.mjs` (the Draw panel), `selfcheck.test.mjs` (the 3D
  line), `tests/worker/bugs.test.mjs` (a big project whole, trimmed beside a screenshot, `fitReport` in order), and in
  Chromium `tests/web/page3d.test.mjs`: the one minute test (Claude's surface, pad and spot through the connector, shown
  in plan, the 3D button, an orbit that changes the picture, a click that selects, a grip raised with Alt in one change,
  U, both downloads passing their checks), the lines-only view with Check myself and the meter, switching with LINE
  running, the view and camera remembered across a reload, the vertical scale's true numbers, Claude's change keeping the
  camera, and the 5,000 point drag and orbit timed.
- Not here: the roundabout's own grips (circle size, entry radius) are dragged in plan only; LINE shows no rubber band
  line to the cursor in 3D.

## The 3D view after its check (3 Dec 2026)

A skeptic checked the 3D view on the page and found nine problems. Each was reproduced, then fixed with a test that failed
first. The check's own numbers were kept only for the last two; the seven fixed first (F1 to F6 and F9, all in the
commit of 2 Dec) are:

- A grip at 2, 5 or 10 times vertical scale stays under the cursor (`draw3d/pick3.js` `levelPoint`: the flatness test
  now uses the ray as drawn; at 10 times every ray counted as flat and the point slid 20 to 40 px from the cursor).
- A click at a point prompt takes a level only from a surface or a point that has one (`pick3.js` `promptPoint`, the
  plan view's rule). A grip's drawn level or a curb's draped level was taken: a line from the surface to a curb dropped
  103 ft, and POINT on a grip with no level saved 0. POINT now asks for the level there.
- Ground at a real site level: the roundabout off every surface lies at the level of the nearest surface edge, never
  at 0 (`app/view3-scene.js`; with no surface, at the drawing's lowest level), and the first view frames it (it was 97
  by 32 px).
- ZOOM Object, Window and Prospector's Zoom to frame by the levels inside the box (`draw3d/scene3.js` `levelsIn`). A
  surface at 1,480 ft beside ground at 100 ft was drawn 70 by 22 px, half under the view bar.
- A grip taken by a click waits through a middle drag pan or turn, then follows again; a double middle click fits the
  view and no longer places the grip (it put it 661 ft away). Esc and PLAN put it back.
- "3D Front" typed while LINE waits turns the view and LINE asks again; the word answers nothing.
- A problem report never says a list was cut when none was long enough to cut (`fitReport`, 190 lines of 150 points).

The last two:

- F7, the vertical scale list after opening another project (`ui/view3.js`, `app/prefs.js`). The scale is one for the
  browser, but each tab kept its own old copy of every preference and wrote all of it back on any change. So a tab still
  at 5 times wrote 5 back over the 10 times chosen in another tab, and opening another project kept the old 5 in the
  list and the picture. Now a tab reads the preferences again when another tab changes them, a change writes only its
  own setting into what is stored, and opening another project takes the browser's vertical scale.
- F8, the one minute browser test failing now and then after U (Ctrl+Z, then EXPORT DXF typed at once). The cause was
  in the page, not the test. Words typed while U waited for the server ran as a command of their own ("Unknown command
  "DXF"", and EXPORT then waited at its question); they now go to the next command (`commands/runner.js`, in the
  commit of 2 Dec). And a poll while U waited showed the undo before U had its answer, named "Changed in another window:
  Undo: ..."; now the poll waits for an undo or redo answer, and its id counts as hers before it is sent (`app/sync.js`
  `sendUndo`). The test now holds U's answer until EXPORT DXF and Enter are typed, so it takes this path every run, and
  checks the lines said, that nothing shows early, and both downloads.
- Tests: `tests/web/page3d.test.mjs` (two tabs and OPEN for the scale; the one minute test with U's answer held),
  `tests/page/sync.test.mjs` (an undo answered late, with polls in between), `tests/page/commands.test.mjs` (words
  typed while a command winds down).

## Drawing as the CAD original does it (22 Dec 2026)

The rebuild of the drawing side so her hands need learn nothing new: the prompts, option words, keys, defaults and
answers follow the CAD original's own (its help pages, read in December 2026). Where this section and an older one
disagree, this one holds.

- Objects (`engine/kinds/`). New kinds: arc `{center, radius, start, end}` (degrees counterclockwise from east), circle
  `{center, radius}`, text `{at, text, height, rotation}`. A line's points may carry a `bulge` (tan of a quarter of the
  arc's sweep, minus when clockwise), so one polyline holds arcs. A line has `use`: `null`, `right_of_way` or `truck_path`.
  Every object may name a `layer`. `engine/curves.js` flattens, measures and splits them; `engine/transform.js` moves,
  turns, scales and mirrors any kind; `engine/edit.js` and `fillet.js` trim, extend, offset, break, join, fillet.
- Layers (`engine/layers.js`, `project.layers`, ops `put_layer`, `remove_layer`, `rename_layer`). The roundabout's parts
  and each kind of object have a layer from the start; she adds her own with a color (1 to 255) and a linetype. Which are
  off, and the current one, are kept on this browser for each project (`prefs` `layers.off.<id>`, `layer.now.<id>`), so
  turning one off is no change to the drawing. At first FP-SIGHT, FP-LANDTAKE and the truck layers are off.
- Typed points (`commands/point-words.js`): `x,y`, `x,y,z`, `@dx,dy`, `distance<angle`, `@distance<angle`, a bare distance
  toward the cursor, `#x,y` for true coordinates while dynamic input makes them relative, `45d30'15"` angles, `'BD` and
  the snap words (END, MID, CEN, INT, PER, TAN, NEA, NON) at any point prompt.
- Picking (`app/snaps.js`, `draw/region.js`): object snaps with their markers, on or off each in OSNAP; a window set off
  to the right takes what lies inside (blue), one to the left what it touches (green); a drag draws a lasso the same way;
  Shift takes away. Pointing at a line anywhere shows its nearest end or middle.
- Commands: LINE, PLINE (arc options), 3DPOLY, FEATURELINE, RECTANG, POLYGON, ARC (its eleven ways), CIRCLE, TEXT, MTEXT,
  TEXTEDIT, POINT, DIVIDE, MEASURE, CREATESURFACE, MOVE, COPY, ROTATE, SCALE, MIRROR, STRETCH, OFFSET, TRIM, EXTEND, FILLET,
  BREAK, JOIN, EXPLODE, PEDIT, REVERSE, ERASE, DIST, AREA, LIST, ID, UNITS, LAYER and its family, MATCHPROP, SELECT, QSELECT,
  SELECTSIMILAR, COPYCLIP, COPYBASE, CUTCLIP, PASTECLIP, PASTEORIG, OSNAP, DSETTINGS, ZOOM (all its options), PAN,
  EDITELEVATIONS, RAISELOWERFEATURES. A verb works before or after the selection, and Enter runs the last command again.
- One U takes back one command. A change's id is `g_<command>-<step>-<part>`; the server undoes a `group` together
  (`undoChange(db, project, { group })`, POST `/undo` with `group`), the page counts one step for it, and REDO puts it back.
  A command that writes more than 400 ops cuts them (`changeParts`); the parts still undo as one.
- `app/core.js` is the drawing without the page (store, layers, picks, changes), so the commands are tested without a
  browser (`tests/page/command-page.mjs`).
- Properties edits each kind's own fields, a list of its vertices, and several objects at once ("*VARIES*").
- The golden `sample.dxf` changed in one word: its note says "elevation" where it said "level".
- Tests: `tests/engine/{curves,edit,fillet,kinds}.test.mjs`, `tests/page/{draw-commands,modify-commands,other-commands,snaps,
  page-server,runtime}.test.mjs`, `tests/worker/{objects,polling}.test.mjs`, `tests/web/drawing.test.mjs`.

## Trucks, angles, crosswalks and right of way (22 Dec 2026)

Her answers of 11 Nov: the slowest checks are truck turns, the entry angle and the crossings; designs come back for right
of way. These are worked out for every shape, with fourteen checks in all once the finished surface and her own limits joined (`engine/checks/index.js`).

- **Every limit read at its source.** All numbers in `engine/rules.js` were read in NCHRP Report 672 and NCHRP Research
  Report 1043 themselves on 22 Dec 2026; each row names its page and the old `verify` mark is gone. Corrected on the way:
  the speed equations are 1043's (9.3 and 9.4), the acceleration to the crosswalk 6.9 ft/s2, the intersection headway
  5.0 s. The entry speed is the speed of the entry curve itself: 672's Equation 6-3 (slowing from the entry to the
  circle) is not used to lower it, which 672 advises against on page 6-58. So entry speeds read a little higher than before.
- **The default roundabout** passes every check, WB-40 and WB-50 turns included: 130 ft circle, 18 ft entry with a 55 ft
  curb radius, 21 ft exit with 65 ft, a 150 ft splitter island 16 ft wide, a crosswalk 10 ft wide 20 ft back.
- **Legs close together.** Two curbs that would cross before they reach the circle may now meet a little outside it, at the
  smallest radii (30 and 40 ft), with a warning saying where and at what radii. Legs build down to about 71 degrees apart
  at a 130 ft circle, 65 at 150 ft, 60 at 170 ft. Beyond that the refusal names the circle that would take them.
- **Trucks** (`engine/vehicles.js`: SU-30, SU-40, BUS-40, WB-40, WB-50, WB-62, WB-67, AASHTO sizes; `roundabout/truck-fit.js`,
  `truck-turns.js`). Each ticked truck is steered through every turn along the best line a careful driver could take: the
  wheel path that keeps every tire farthest from every curb, the wheels never past their lock and never turned faster than
  about 1 degree a foot, the trailer following. The apron is the trailer's to use, not the cab's. A tire within 1 ft of a
  curb fails; under 2 ft it passes and the words say so; a cab on the apron or wheels hard over warns. A line with the use
  `truck_path` is driven as drawn. Which trucks are checked: the limits `truck.<name>` (1 or 0). WB-40 and WB-50 at first.
- **Entry angle** (phi) both ways the guides measure it, by how near the next exit is; 20 to 40 degrees. **View angle** to
  the left at most 105 degrees. **Crosswalks**: setback, refuge width, island length, the speed cars cross at. **Right of
  way**: the room between every outer curb and her lines with that use, and the ground beyond them, by area and by leg.
- `evaluate(round, rules, { objects, trucks })`: `objects` are the project's lines with a use; `trucks` is true, `'later'`
  (null in the answer, the check says so) or `{ legs, vehicles, outline }`. The answer has `rightOfWay`, `trucks`,
  `geometry.crosswalks`, `geometry.layers.crossing`, and for each leg `entryAngle`, `viewAngle`, `crosswalk`.
- The page (`app/evaluator.js`): the quick answer (about 12 ms) as before; the truck turns come from a second worker
  (about 250 ms) once a drag is over, and the drawing takes them in when they arrive. The Compare window, Check myself and
  EXPORT use the same answer.
- On the drawing: crosswalks; the tightest turn of each truck while FP-TRUCK or FP-TRUCK-BODY is on or while the Truck
  turns check is chosen; ground beyond the right of way in red; the lines and figures of the chosen check.
- **Truck Turns** (TRUCKTURNS, TT), a tab of the Panorama window: a box for each truck, a row for each turn, worst first, a
  click to draw it, Ctrl to add another, Drive (DRIVE) to run the truck along it. Esc stops it.
- **The DXF** has the crosswalks (their edges as lines, each painted bar a closed polyline, FP-CROSSWALK), and the turns on
  show: tires, tractor and trailer at the tightest place and a line of text on FP-TRUCK, the swept ground on FP-TRUCK-BODY.
  Layers she has off arrive turned off. The three golden DXF files were renewed for the new default roundabout and the
  crosswalks, and `full.dxf` is new: every kind of object, her layers, layers off and trucks.
- Settings groups the limits, folds the ones that are method settings, and shows the trucks as check boxes.
- The connector's list answers may be 32,000 characters (`LIST_MAX`), as fourteen checks for several options need. Change
  answers leave the truck turns out ("not part of this answer"), for the Worker's processor time.
- Tests: `tests/engine/trucks.test.mjs` (published turning radii, clearance against brute force, step and rotation
  independence), `site-checks.test.mjs`, `geometry.test.mjs` (legs close together), `rules.test.mjs` (every number against
  its page), `export-readback.test.mjs` and the ezdxf check of `full.dxf` in `dxf.test.mjs`.

## The finished surface: grades, cut and fill (22 Dec 2026)

The 3D she asked for: a surface with elevations that opens in her CAD program, worked out for every shape.

- **The ground** is one surface: the one marked Existing ground, else the first not marked Drawing only (`engine/ground.js`).
  EXISTINGGROUND marks the selected one and takes the mark off the one that had it.
- **The model** (`engine/roundabout/grading.js`, `design-surface.js`, `graded.js`). The circle is one plate fitted to the
  ground, each leg a profile on two vertical curves to its tie-in, side slopes run out to where they meet the ground. The
  parameters `elevation`, `tilt`, `tiltBearing`, and each leg's `grade` and `tieIn` are `null` ("By ground") until she gives a
  number, which is then held. With no ground, everything lies at 0 and the check says so. A project kept from before a
  parameter existed is read with that parameter's standard value.
- `evaluate(round, rules, { objects, trucks, grading })`: `grading` is true, `'later'` or left out. The answer's
  `grading` has the mesh, its lines, the profiles, the volumes in cubic yards, and the room the slopes leave to the right
  of way. The page works it out beside itself; until it is there the last surface stands, faded, and the panels keep the last
  verdicts (`app/last-verdict.js`), so nothing blinks. `evaluate(..., { paths: false })` leaves the fastest paths out.
- **GRADING**: Elevation, Raise, Tilt, Leg, Balance (cut equal to fill), Ground. Each answer is one step for U.
- **On the plan** (`engine/roundabout/grade-marks.js`): contours over the ground's, where the slopes meet the ground, slope
  ticks (red in cut, green in fill), spot elevations and grade arrows, each on its own layer. FP-FG-LINE and FP-FG-SURFACE
  start off (`START_OFF`). A click on the finished surface takes the roundabout, not the ground under it (25 Dec).
- **In the files.** DXF: the same marks at their elevations, the surface's lines as 3D polylines and its triangles as 3D
  faces. LandXML: the finished surface, her points, each leg's center line with the ground and finished profiles, and her
  alignments. Both are read back by their own checks before they are handed over.
- **A surface** may have a `boundary` and a `longest` edge (ADDSURFACEBOUNDARIES), and breaklines hold its triangles along
  lines (`engine/breaklines.js`).
- Points carry a mark, and beside it their number, elevation and description on FP-POINT-TEXT; the DXF sets $PDMODE and
  $PDSIZE. The golden DXF files changed for this, for the new checks and for the finished surface.

## Impact, limits of her own, Find a Design, Plot (22 Dec 2026)

- **Every figure in one list** (`engine/measures.js`); Impact, limits, the search, the plot and the connector read it.
- **IMPACT** (`engine/impact.js`): before and after for every figure, better or worse, and what was changed. It measures from
  the last change, the drawing as opened, a moment she marked, an earlier change or another option (`app/moments.js`).
- **LIMITS** (`engine/limits.js`): any figure at most or at least a value of hers, on every leg or on one, kept in the
  project's rules as `own.max.<figure>[@leg]` and `own.min...`. They are a check of their own, and a broken one is named.
- **FINDDESIGN** (`engine/search.js`, in a worker): she says what may change and how far, and what to make best; it answers
  with shapes that keep every check and limit, trucks included. Earthwork limits are looked at on the answers, once the
  search ends. The ranges fold away behind "What may change..." when the answers come.
- **PLOT** (Ctrl+P): sheets at a true engineering scale with a title block, from the DXF's own entities
  (`engine/export/svg.js`), then what the change affects, the checks, the figures and the limits with their sources.

## The page's frame (22 Dec 2026)

- The corner of the drawing says and changes the view and the style, as [-][Top][2D Wireframe]; a compass of our own and a
  navigation bar beside it. Views Top to SE Isometric, parallel or perspective, five visual styles (`draw3d/styles.js`). The
  view bar of 2 Dec is gone. The compass is not the CAD original's cube, neither its picture nor its way of turning.
- The 3D view has the roundabout as a solid in the ground, colored by what it is made of, with the trucks on it; the ground
  it replaces is cut away (`engine/cut-hole.js`).
- ZOOM, PAN, 3DORBIT and the other transparent commands ask their questions in the middle of another command.
- Toolspace: Prospector in the CAD original's order with a sortable list under it (40 rows of a kind in the tree, all in the
  list), palettes that hide and slide out, the ribbon's layer list, an application menu that searches every command.
- Bearings are shown as N 89°24'00" E and typed as N 89d24' E. -LAYER loops until Enter, with Make. GEOMAP turns the photo on and off.
- **What is typed goes to the command line** (`ui/keys.js`): after a window closes, after a tick box, and after a list picked
  with the mouse outside a window. A double click whose second click falls on a grip opens what was chosen (25 Dec).

## Road center lines and profiles (22 Dec 2026)

- The alignment kind (`engine/kinds/alignment.js`): points of intersection with a radius each, a start station, a design speed
  and, when it has one, a profile of PVIs with curve lengths. CREATEALIGNMENTLAYOUT, CREATEALIGNMENTENTITIES,
  REVERSEALIGNMENTDIRECTION, STATIONOFFSET, `'SO`, CREATEPROFILELAYOUT (Fit, Points, Remove), CREATEPROFILEVIEW. OFFSET,
  EXPLODE and REVERSE take them too. Selecting one shows its own ribbon tab.
- Each curve, grade and vertical curve is held to the design speed (`engine/road-criteria.js`, each row with its page). A design
  speed of 0 means a road that is there already: nothing is judged. The page shows these beside the fourteen checks.
- They are true alignments with profiles in the LandXML, and lines with their stations in the DXF.

## Files of hers, and drawings under the design (22 Dec 2026)

- LANDXMLIN, IMPORTPOINTS, DXFIN, IMPORT, or a file dropped on the page. What the file is, is told by its first bytes. It is
  read in a worker, up to 400 MB; the Import window shows what is in it before anything comes in, says when it lies far from
  the roundabout, and can move the roundabout to it. Everything one file brings is one step for U.
- A surface over 5,000 points is thinned to the part around the roundabout, and the largest difference is measured and told
  (`engine/import/thin.js`). A surface is triangulated by the file's own faces where it has them.
- XATTACH keeps a DXF under the design, faded, to snap to and copy from (NCOPY); XREF lists them. It stays in this browser
  (`app/keep.js`), is never sent to the server, is printed in gray and counts in Zoom Extents.
- FITLEGS points the legs along the roads (alignments, lines, or an attached drawing's center-line layers first) and grows the
  circle when they stand too close. The op `add_leg` may carry the leg's fields.
- EXPORTPOINTS writes a point file (PNEZD and other orders) of her points and the roundabout's layout points.
- Two objects that a change does not touch are shared, not copied. The connector's points may be [x, y, z, description].

## A site from the public maps (22 Dec 2026)

- SITEDATA, and SITE and NEW with the same words: an address, two roads that cross, or a latitude and longitude. The ground
  comes from the US Geological Survey, the roads from the Census Bureau, the roundabout goes where the roads cross with its
  legs along them; one step for U. When one map does not answer the other still comes in, and the words say it is a first
  look, not a survey.
- `GET /api/maps/place?q=`, `/api/maps/roads?epsg=&x=&y=&side=`, `/api/maps/ground?...&n=` (`src/worker/api/maps.js`): asked by
  the server, kept 30 days in the cache, refused outside California. Only the place asked about is sent, nothing of hers.
- A command waits for something slow with `ctx.wait`; Esc leaves it. A prompt with `rest: true` takes all that was typed ahead.

## Projects, and the chat's work on her page (22 Dec 2026)

- Projects: rename (op `rename_project`), copy, delete and put back within 30 days, in the Open window; SAVEAS opens a copy.
- One change holds at most 400 ops (it was 60). A change of many parts is made whole or not at all.
- What takes more computing than one call to the server has is worked out by her open page: design.md, "Her page works for the
  chat". `GET /api/asks?wait=`, `POST /api/asks/:id/take`, `/answer`; `migrations/0003_asks.sql`.
  `GET /api/projects/:id?at=<seq>` gives the drawing as it was at a change.
- New connector tools: `run_commands`, `find_design`, `impact`, `see_drawing`, `change_settings`, `edit_project`,
  `site_from_maps`. `get_option` takes `full` for the truck turns and earthwork. In `run_commands` an object can carry the place it is picked at: `L1@x,y`.
- The server's download route (`api/export.js`) is gone: it could not make the finished surface in its time limit. The page
  makes every file, and `export_link` gives the link that does it.

## Safety headers and Check myself (25 Dec 2026)

- `public/_headers`: no page may frame First Pass, and `/` may load only its own files. The dev server, the browser tests and the
  workerd check read or see the same file (`scripts/headers.mjs`). `questions.html` has its own inline script and no such rule.
- A change's answer sends the project text the store just wrote, without reading it into objects and out again.
- **Check myself** has two more lines. Public maps: the server asks both services for a small square and names the one that
  does not answer (`mapsDown`, 12 seconds at most). Work for Claude: whether the page listens for the chat's jobs, and a job of
  its own worked out as they are and sent nowhere (`asks.test`).

## After the fresh-eyes review (26 Dec 2026)

- **Saving.** Every answer that is not First Pass's own (any 5xx, 429, 408, or no JSON of ours) counts as "not reached": the
  change waits and is sent again. After five faults of the server at one change she is told, and it still waits. A change keeps
  the number of the drawing it was made on (`base_seq`), and one sent after others of hers names those in `own`, so only what
  someone else changed can clash.
- **Two adding at once.** The page writes the id of each new object, option or leg into its op. When that id was taken meanwhile,
  hers gets the next free one, in that change and in all that wait behind it, and so do the option on screen and the selection.
  A command or drag in progress is then stopped and says so (`onStop` in `app/sync.js`), as when its option is removed.
- **A command belongs to its drawing.** Opening another project or option ends it first; what LINE has drawn stays where it was
  drawn. The browser asks before the page closes while a command runs. A link pasted into the open tab obeys its `o` and `do` too.
- **The ground stays put.** A click between contours starts a window. A crossing window leaves the ground the design stands on
  (the CAD original takes it; here the ground lies under everything and has no lock): click a line of it, or draw a window round all
  of it. STRETCH moves a surface whole or not at all. Alignments stretch like polylines. At "Select objects:" a typed corner
  starts a window.
- **Imports.** With ground in the drawing, a file's surface is the new ground only when its name says so or she picks it, and points
  make no surface unless ticked. When the ground does change, the history says which it is now.
- **Profiles.** LandXML holds a profile as far as its road goes (`within` in `engine/profile.js`: a curve cut short stays the same
  parabola) and says when it cut one. A new start station moves the profile with it. In the table a station past the road's end
  and a length below 0 are refused.
- **Figures.** Fastest entry is the greater of the through path (V1) and the right turn (V5) everywhere. The Grades row shows the value
  and limit of the line that decides. A right of way line exactly through the center counts as crossed.
- **Other chips.** An Apple chip rounds a sine differently from an Intel one in the 16th digit, so the golden files are now
  compared byte for byte except for the last digits of a long number (`tests/engine/golden.test.mjs`, under 0.001 ft).
- **Networks that carry six requests at once.** Where the page came over HTTP/1.1 (an office's inspection of the line can do that)
  it asks for 3 photo tiles at a time, so a save and the chat's jobs never wait behind a slow photo (`tilesAtOnce`).
- **Speed tests** all live in `tests/speed/`, which runs after the rest, and keep trying for a quiet moment (`quickest`).
- **The connector.** Its quick answers say that truck turns, grades and earthwork are not in them. `sweep` counts the right of way.
  `compare_options` names the options it left out. `find_design` with `use: "option"` changes nothing when the option was
  changed while it searched.
- Small: -LAYER Color and Ltype offer the current layer; DRIVE's Tightest is the least room of all trucks; %%d, %%c and %%p become
  their signs; a change that sets one thing twice is named by its last value.
