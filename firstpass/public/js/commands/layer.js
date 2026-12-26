// The layer commands, as in the CAD original (engine/layers.js holds the layers, app/main.js which are off):
//   LAYER (LA)   opens the Layer Properties Manager; with an option it works on the command line ("-LAYER" always does):
//                Make, New, Set, ON, OFF, Color, Ltype, Rename, Delete, ? (the list), or a layer's name turns it on or off
//   LAYOFF, LAYISO, LAYUNISO, LAYON    off by picking an object on it; only the picked objects' layers on; back; all on
//   LAYMCUR, CLAYER                    the current layer: of a picked object, or by name (LAYER Type: each kind on its own)
//   LAYMCH, MATCHPROP (MA)             objects moved to another object's layer; every shared property copied from one
//   SHOW, GEOMAP                       the ribbon's display buttons (paths, speed labels, sight triangles, photo ...); the photo
import { layersOf, layerNamed, layerOf, sameName, parseColor, colorName, LINETYPES, DESIGN_LAYERS } from '../engine/layers.js';
import { typeNameOf } from '../engine/objects.js';
import { TRUCK_LAYERS } from '../draw/layer-view.js';
import { objKey } from '../app/selection.js';
import { matchKeyword } from './parser.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The layer names typed at a prompt ("C-ROAD,C-CURB", or a pattern with * and ?). */
export function layersNamed(doc, text) {
  const all = layersOf(doc), out = [];
  for (const part of String(text || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const re = /[*?]/.test(part) ? new RegExp(`^${part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i') : null;
    for (const l of all) if ((re ? re.test(l.name) : sameName(l.name, part)) && !out.includes(l.name)) out.push(l.name);
  }
  return out;
}

/** Asks for layer names until some are found, or she ends it. */
async function askLayers(ctx, text, def) {
  const v = await ctx.text({ text, ...(def ? { def } : {}) });
  if (!v) return null;
  const names = layersNamed(ctx.project(), v);
  if (!names.length) { ctx.echo(`There is no layer called "${v}".`, 'error'); return null; }
  return names;
}

const layer = {
  name: 'LAYER',
  aliases: ['LA', '-LAYER'],
  description: 'Opens the Layer Properties Manager: layers on and off, their color and linetype, the current one.',
  transparent: true,
  ribbon: [
    { tab: 'home', panel: 'Layers', label: 'Layer Properties', icon: 'layers', size: 'large' },
    { tab: 'view', panel: 'Palettes', label: 'Layer Properties', icon: 'layers' },
  ],
  async run(ctx) {
    if (!ctx.noWindow && !ctx.moreTyped()) { ctx.ui.layers.open(); return; }
    // "-LAYER" asks again after each answer until Enter, as in the CAD original; "LAYER ON EX-CURB" is one answer.
    while ((await layerOption(ctx)) !== false && ctx.noWindow);
  },
};

/** One answer at "Enter an option or a layer name": false when it was Enter alone. */
async function layerOption(ctx) {
  const keywords = ['?', 'Make', 'New', 'Set', 'ON', 'OFF', 'Color', 'Ltype', 'Rename', 'Delete', 'Type'];
  // A name after LAYER turns that layer on or off ("LAYER FP-PATH"), so a script or a quick word needs no window.
  const v = await ctx.text({ text: 'Enter an option or a layer name', keywords });
  if (!v) return false;
  const kw = matchKeyword(keywords, v), op = ctx.op;
  const style = (n) => layerNamed(ctx.project(), n);
  if (kw === '?') { const lv = ctx.app.layerView(); for (const l of layersOf(ctx.project())) ctx.echo(`${l.name}  ${lv.on(l.name) ? 'on' : 'off'}  ${colorName(l.color)}  ${l.linetype}`, 'help'); return; }
  if (kw === 'Make' || kw === 'New') {
    const typed = await ctx.text({ text: kw === 'Make' ? 'Enter name for new layer (becomes the current layer)' : 'Enter name list for new layer(s)' });
    const names = (typed || '').split(',').map((n) => n.trim()).filter(Boolean), fresh = names.filter((n) => !layerNamed(ctx.project(), n));
    const r = fresh.length ? ctx.change(fresh.map((n) => op.putLayer({ name: n, color: 7, linetype: 'Continuous' }))) : { ok: true };
    if (kw === 'Make' && names.length && r && r.ok) { const l = layerNamed(ctx.project(), names[names.length - 1]); if (l) { ctx.app.setCurrentLayer(l.name); ctx.echo(`Current layer: ${l.name}.`, 'done'); } }
    return;
  }
  if (kw === 'Set') { await clayer.run(ctx); return; }
  if (kw === 'Type') { ctx.app.setCurrentLayer(null); ctx.echo('New objects now go on the layer of their own kind.', 'done'); return; }
  if (kw === 'ON' || kw === 'OFF') { const names = await askLayers(ctx, `Enter name of layer(s) to turn ${kw.toLowerCase()}`); if (names) { ctx.app.showLayers(names, kw === 'ON'); ctx.echo(`${names.join(', ')}: ${kw.toLowerCase()}.`, 'done'); } return; }
  if (kw === 'Color') {
    const c = await ctx.text({ text: 'New color (a number from 1 to 255, or its name)' }), n = parseColor(c || '');
    if (!n) { if (c) ctx.echo(`"${c}" is not a color. Type a number from 1 to 255, or red, yellow, green, cyan, blue, magenta or white.`, 'error'); return; }
    const names = await askLayers(ctx, 'Enter name of layer(s) for the color', ctx.app.currentLayer());
    if (names) ctx.change(names.map((x) => op.putLayer({ name: x, color: n, linetype: style(x).linetype })));
    return;
  }
  if (kw === 'Ltype') {
    const t = await ctx.keyword({ text: 'Enter linetype', join: ' ', keywords: LINETYPES, def: 'Continuous' });
    const names = t ? await askLayers(ctx, 'Enter name of layer(s) for the linetype', ctx.app.currentLayer()) : null;
    if (names) ctx.change(names.map((x) => op.putLayer({ name: x, color: style(x).color, linetype: t })));
    return;
  }
  if (kw === 'Rename') { const n = await askLayers(ctx, 'Enter old name of layer'); if (!n) return; const to = await ctx.text({ text: 'Enter new name of layer' }); if (to) ctx.change([op.renameLayer(n[0], to)]); return; }
  if (kw === 'Delete') { const names = await askLayers(ctx, 'Enter name of layer(s) to delete'); if (names) ctx.change(names.map((x) => op.removeLayer(x))); return; }
  const names = layersNamed(ctx.project(), v);
  if (!names.length) { ctx.echo(`There is no layer called "${v}".`, 'error'); return; }
  const on = !names.every((n) => ctx.app.layerView().on(n));
  ctx.app.showLayers(names, on);
  ctx.echo(`${names.join(', ')}: ${on ? 'on' : 'off'}.`, 'done');
}

const clayer = {
  name: 'CLAYER',
  aliases: [],
  description: 'Sets the layer new lines, arcs, circles and texts go on.',
  transparent: true,
  async run(ctx) {
    const v = await ctx.text({ text: 'Enter layer name to make current', def: ctx.app.currentLayer() || 'by object type' });
    if (v === null || v === 'by object type') return;
    const l = layerNamed(ctx.project(), v);
    if (!l) { ctx.echo(`There is no layer called "${v}". LAYER makes a new one.`, 'error'); return; }
    ctx.app.setCurrentLayer(l.name);
    ctx.echo(`${l.name} is now the current layer.`, 'done');
  },
};

const layoff = {
  name: 'LAYOFF',
  aliases: [],
  description: 'Turns off the layer of an object you pick.',
  ribbon: [{ tab: 'home', panel: 'Layers', label: 'Off', icon: 'layerOff' }],
  async run(ctx) {
    const gone = [];
    for (const k of ctx.selection()) { const o = ctx.objectAt({ key: k }); if (o && !gone.includes(layerOf(o))) gone.push(layerOf(o)); }
    if (gone.length) { ctx.app.showLayers(gone, false); ctx.echo(`Layer ${gone.join(', ')} has been turned off.`, 'done'); return; }
    for (;;) {
      const v = await ctx.entity({ text: 'Select an object on the layer to be turned off', keywords: ['Undo'] });
      if (v === null) return;
      if (v === 'Undo') { const n = gone.pop(); if (n) { ctx.app.showLayers([n], true); ctx.echo(`Layer ${n} is on again.`); } else ctx.echo('Nothing to undo.'); continue; }
      const n = ctx.layerOfPick(v);
      if (!n) continue;
      ctx.app.showLayers([n], false);
      gone.push(n);
      ctx.echo(`Layer "${n}" has been turned off.`, 'done');
    }
  },
};

const layon = {
  name: 'LAYON',
  aliases: [],
  description: 'Turns every layer on.',
  ribbon: [{ tab: 'home', panel: 'Layers', label: 'Turn All Layers On', icon: 'layerOn' }],
  async run(ctx) {
    const n = ctx.app.store.get().layersOff.length;
    ctx.app.setLayersOff([]);
    ctx.echo(n ? 'All layers have been turned on.' : 'All layers are already on.', 'done');
  },
};

const layiso = {
  name: 'LAYISO',
  aliases: [],
  description: 'Shows only the layers of the objects you pick. LAYUNISO brings the others back.',
  ribbon: [{ tab: 'home', panel: 'Layers', label: 'Isolate', icon: 'layerIso' }],
  menu: { when: 'object', label: 'Isolate Layer' },
  async run(ctx) {
    const set = await ctx.pickSet({ text: 'Select objects on the layer(s) to be isolated', legs: 'leg' });
    if (!set) return;
    const keep = [...new Set(set.objects.map(layerOf))];
    // The roundabout is drawn on many layers: picking it keeps its lines, and leaves out the paths and triangles over it.
    if (set.round || set.legs.length) keep.push(...DESIGN_LAYERS.filter((l) => !['landtake', 'sight', 'path', 'pathText', 'truck', 'note'].includes(l.id)).map((l) => l.name));
    const before = ctx.app.store.get().layersOff.slice();
    ctx.app.picks.isolated = before;
    ctx.app.setLayersOff(layersOf(ctx.project()).map((l) => l.name).filter((n) => !keep.some((k) => sameName(k, n))));
    ctx.echo(`${keep.length === 1 ? `Layer ${keep[0]} has` : `${plural(keep.length, 'layer')} have`} been isolated. LAYUNISO brings the others back.`, 'done');
  },
};

const layuniso = {
  name: 'LAYUNISO',
  aliases: [],
  description: 'Brings back the layers LAYISO turned off.',
  ribbon: [{ tab: 'home', panel: 'Layers', label: 'Unisolate', icon: 'layerUniso' }],
  async run(ctx) {
    const was = ctx.app.picks.isolated;
    if (!was) { ctx.echo('No layers were isolated. LAYON turns every layer on.'); return; }
    ctx.app.picks.isolated = null;
    ctx.app.setLayersOff(was);
    ctx.echo('Layers isolated by LAYISO command have been restored.', 'done');
  },
};

const laymcur = {
  name: 'LAYMCUR',
  aliases: [],
  description: 'Makes the layer of an object you pick the current one.',
  ribbon: [{ tab: 'home', panel: 'Layers', label: 'Make Current', icon: 'layerCurrent' }],
  async run(ctx) {
    const picked = ctx.selectedObjects();
    const v = picked.length ? { key: objKey(picked[0].id) } : await ctx.entity({ text: 'Select object whose layer will become current' });
    const o = ctx.objectAt(v);
    if (!o) { if (v) ctx.echo("Pick a line, an arc, a circle or a text: the roundabout's own layers are its design lines, so nothing is drawn on them.", 'error'); return; }
    ctx.app.setCurrentLayer(layerOf(o));
    ctx.echo(`${layerOf(o)} is now the current layer.`, 'done');
  },
};

const laymch = {
  name: 'LAYMCH',
  aliases: [],
  description: 'Moves objects to the layer of another object.',
  ribbon: [{ tab: 'home', panel: 'Layers', label: 'Match Layer', icon: 'layerMatch' }],
  async run(ctx) {
    const set = await ctx.pickSet({ text: 'Select objects to be changed', without: "the roundabout's lines keep their own layers" });
    if (!set) return;
    const v = await ctx.entity({ text: 'Select object on destination layer', keywords: ['Name'] });
    if (v === null) return;
    let to = null;
    if (v === 'Name') { const n = await ctx.text({ text: 'Enter layer name' }); const l = n && layerNamed(ctx.project(), n); if (n && !l) ctx.echo(`There is no layer called "${n}".`, 'error'); to = l ? l.name : null; } else { const o = ctx.objectAt(v); if (o) to = layerOf(o); else ctx.echo("The roundabout's lines keep their own layers.", 'error'); }
    if (!to) return;
    const list = set.objects.filter((o) => !sameName(layerOf(o), to));
    if (!list.length) { ctx.echo(`They are already on layer ${to}.`); return; }
    ctx.changeAll(list.map((o) => ctx.op.setObject(o.id, 'layer', to)), `${plural(list.length, 'object')} changed to layer "${to}"`);
  },
};

/** What MATCHPROP copies between two objects: the layer always, and between objects of one kind its look and its use. */
const SHARED = { line: ['use'], text: ['height', 'rotation'], surface: ['interval'] };
export function matchedProps(from, to) {
  const out = {};
  if (from.kind !== 'point' && from.kind !== 'surface' && to.kind !== 'point' && to.kind !== 'surface' && !sameName(layerOf(from), layerOf(to))) out.layer = layerOf(from);
  if (from.kind === to.kind) for (const k of SHARED[from.kind] || []) if (JSON.stringify(from[k] ?? null) !== JSON.stringify(to[k] ?? null)) out[k] = from[k] ?? null;
  return out;
}

const matchprop = {
  name: 'MATCHPROP',
  aliases: ['MA', 'PAINTER'],
  description: "Copies one object's layer, and between objects of one kind its height, rotation or interval, to others.",
  ribbon: [{ tab: 'home', panel: 'Clipboard', label: 'Match Properties', icon: 'matchProp' }],
  async run(ctx) {
    const picked = ctx.selectedObjects();
    const v = picked.length === 1 ? { key: objKey(picked[0].id) } : await ctx.entity({ text: 'Select source object' });
    const from = ctx.objectAt(v);
    if (!from) { if (v) ctx.echo("The roundabout's lines keep their own layers. Pick an object.", 'error'); return; }
    ctx.select([]);
    ctx.echo(`Source: ${typeNameOf(from)} on layer ${layerOf(from)}`);
    const set = await ctx.pickSet({ text: 'Select destination object(s)', fresh: true, without: "the roundabout's lines keep their own layers" });
    if (!set) return;
    const ops = [];
    for (const o of set.objects) { if (o.id === from.id) continue; for (const [k, val] of Object.entries(matchedProps(from, o))) ops.push(ctx.op.setObject(o.id, k, val)); }
    if (!ops.length) { ctx.echo('Nothing changed: they match already.'); return; }
    ctx.changeAll(ops, `Matched ${plural(set.objects.length, 'object')} to ${from.name}`);
  },
};

/** The display buttons of the ribbon: a word, what it is called, and the layers it turns on and off (or the photo). */
export const SHOWN = [
  { kw: 'Paths', label: 'Fastest Paths', icon: 'paths', layers: ['FP-PATH'] },
  { kw: 'Speeds', label: 'Speed Labels', icon: 'speeds', layers: ['FP-PATH-TEXT'] },
  { kw: 'Triangles', label: 'Sight Triangles', icon: 'sight', layers: ['FP-SIGHT'] },
  { kw: 'Landtake', label: 'Land Take', icon: 'landtake', layers: ['FP-LANDTAKE'] },
  { kw: 'tRucks', label: 'Truck Turns', icon: 'truck', layers: TRUCK_LAYERS },
  { kw: 'pHoto', label: 'Aerial Photo', icon: 'photo', display: 'photo' },
  { kw: 'Contours', label: 'Contours', icon: 'surface', display: 'contours' },
  { kw: 'Mesh', label: 'Surface Triangles', icon: 'surface', display: 'mesh' },
];

const show = {
  name: 'SHOW',
  aliases: [],
  description: 'Shows or hides the fastest paths, speed labels, sight triangles, land take, truck turns, the photo, contours or triangles.',
  ribbon: SHOWN.map((s) => ({ tab: s.display ? 'view' : 'analyze', panel: 'Show', label: s.label, icon: s.icon, args: [s.kw] })),
  async run(ctx) {
    const kw = await ctx.keyword({ text: 'Show or hide', join: ' ', keywords: SHOWN.map((s) => s.kw) });
    const s = SHOWN.find((x) => x.kw === kw);
    if (!s) return;
    let on;
    if (s.display) on = ctx.toggleDisplay(s.display);
    else { on = !s.layers.every((n) => ctx.app.layerView().on(n)); ctx.app.showLayers(s.layers, on); }
    ctx.echo(`${s.label}: ${on ? 'on' : 'off'}.`);
  },
};

const geomap = {
  name: 'GEOMAP',
  aliases: [],
  description: 'Shows the aerial photo of the site under the drawing, or hides it.',
  async run(ctx) {
    const on = () => ctx.app.store.get().display.photo, was = on();
    const kw = await ctx.keyword({ text: 'Select a map type', join: ' ', keywords: ['Aerial', 'oFf'], def: was ? 'oFf' : 'Aerial' });
    if (kw && (kw === 'Aerial') !== was) ctx.toggleDisplay('photo');
    if (kw) ctx.echo(`Aerial photo: ${on() ? 'on' : 'off'}.`);
  },
};

export default [layer, clayer, layoff, layon, layiso, layuniso, laymcur, laymch, matchprop, show, geomap];
