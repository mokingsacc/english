// Copy, cut and paste of drawing objects with Ctrl+C, Ctrl+X and Ctrl+V, between her projects and browser tabs. What is
// copied goes to the computer's clipboard as one line of text (a marker and the objects as JSON) and is kept in this
// browser, so the PASTECLIP command and the ribbon's Paste need no permission to read the clipboard. Text she has selected
// on the page, or is typing in a field, keeps the browser's own copy and paste. Several lines of text pasted while the
// drawing or the command line has the keyboard run one after another, as in the CAD original: a column of coordinates
// from a spreadsheet answers a drawing command's points.
//   clipOf(objects, project, base) -> data    clipText(data) -> text    readClip(text) -> data | null
//   installClipboard(app)  gives app.clip = { put(data), get(), write(data) }
import { isField } from './keys.js';
import { boundsOf } from '../engine/objects.js';
import { layerNamed } from '../engine/layers.js';

const MARK = 'First Pass objects: ';
const KEY = 'fp.clip';
const MOST = 2000;            // objects in one paste (a project holds as many)
const LINES_MOST = 5000;      // lines of text run at once

/**
 * What is copied: the objects without their ids and names, her own layers they are on (a project they are pasted into
 * may not have them), the zone they are in, and the point they are held by.
 */
export function clipOf(objects, project, base = null) {
  let b = base;
  if (!b) {
    // Held by the lower left corner of everything copied, as the CAD original's Ctrl+C.
    let x = Infinity, y = Infinity;
    for (const o of objects) { const w = boundsOf(o); if (w) { x = Math.min(x, w.minX); y = Math.min(y, w.minY); } }
    b = { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 };
  }
  const layers = [...new Set(objects.map((o) => o.layer).filter(Boolean))].map((n) => layerNamed(project, n)).filter((l) => l && l.own)
    .map(({ name, color, linetype }) => ({ name, color, linetype }));
  return { v: 1, epsg: project.epsg ?? null, base: { x: b.x, y: b.y }, ...(layers.length ? { layers } : {}), objects: objects.map((o) => { const { id, name, ...rest } = o; void id; void name; return rest; }) };
}
export const clipText = (data) => MARK + JSON.stringify(data);

/** The objects a text holds, or null when it is not a copy of ours. What is inside is checked again as it is added. */
export function readClip(text) {
  const t = String(text ?? '').trim();
  if (!t.startsWith(MARK.trim())) return null;
  try {
    const d = JSON.parse(t.slice(MARK.trim().length));
    if (!d || d.v !== 1 || !Array.isArray(d.objects) || !d.objects.length || d.objects.length > MOST) return null;
    if (!d.base || !Number.isFinite(d.base.x) || !Number.isFinite(d.base.y)) return null;
    if (!d.objects.every((o) => o && typeof o === 'object' && typeof o.kind === 'string')) return null;
    if (d.layers !== undefined && !Array.isArray(d.layers)) return null;
    return d;
  } catch { return null; }
}

/** Pasted text as command lines: a row of a spreadsheet's numbers (tabs between) becomes a point (commas between). */
export function pastedLines(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').slice(0, LINES_MOST)
    .map((l) => { const c = l.trim().split('\t').map((x) => x.trim()); return c.length > 1 && c.length <= 3 && c.every((x) => /^[-+]?[\d,]*\.?\d+$/.test(x)) ? c.map((x) => x.replace(/,/g, '')).join(',') : l.trim(); });
}

export function installClipboard(app) {
  let kept = null;
  app.clip = {
    /** Keeps what was copied, here and in this browser for its other tabs. */
    put(data) { kept = data; try { localStorage.setItem(KEY, clipText(data)); } catch { /* too big to keep: this tab still has it */ } },
    get() { let t = null; try { t = localStorage.getItem(KEY); } catch { /* storage off */ } return readClip(t) || kept; },
    /** Puts text on the computer's clipboard from a command (a button or a typed word), where the browser allows it. */
    async write(data) { app.clip.put(data); try { await navigator.clipboard.writeText(clipText(data)); } catch { /* kept in this browser all the same */ } },
  };

  /** Whether the browser's own copy or paste is what she means: text is selected, or she is in a field. */
  const browserOwn = (e, copying) => {
    if (document.querySelector('dialog[open]')) return true;
    const el = document.activeElement;
    if (isField(el) && el !== app.cmdline.input) return true;
    if (!copying) return false;
    if (el === app.cmdline.input && el.selectionStart !== el.selectionEnd) return true;
    const s = window.getSelection();
    return !!s && !s.isCollapsed && String(s).length > 0;
  };
  const copy = (e, cut) => {
    if (browserOwn(e, true)) return;
    const objects = app.selectedObjects();
    if (!objects.length) { if (app.selection().length) { e.preventDefault(); app.echo('The roundabout and its legs are copied with the option they are on: OPTION copies the whole option.', 'note'); } return; }
    const data = clipOf(objects, app.project());
    app.clip.put(data);
    if (e.clipboardData) { e.clipboardData.setData('text/plain', clipText(data)); e.preventDefault(); }
    if (cut) app.runCommand('CUTCLIP'); else { app.echoCommand('COPYCLIP'); app.echo(`${objects.length} found`, 'prompt'); }
  };
  document.addEventListener('copy', (e) => copy(e, false));
  document.addEventListener('cut', (e) => copy(e, true));
  document.addEventListener('paste', (e) => {
    if (browserOwn(e, false)) return;
    const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
    const data = readClip(text);
    if (data) { e.preventDefault(); app.clip.put(data); app.runCommand('PASTECLIP'); return; }
    if (/\n/.test(text.trim())) { e.preventDefault(); app.cmdline.pasteLines(pastedLines(text)); return; }
    if (document.activeElement !== app.cmdline.input && text.trim()) { e.preventDefault(); app.cmdline.typeText(text.trim()); }
  });
}
