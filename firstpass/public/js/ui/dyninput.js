// Dynamic input: what is asked and its values beside the cursor, as in the CAD original (F12).
// While a grip is dragged: the value being changed (its label from the parameters table) in a field she can type into.
// Enter takes the typed value, Tab moves to the next field (the center grip has easting and northing; an object's point
// has easting, northing and elevation, the elevation left empty for none), Esc puts the value back. A radius shows as it
// is built; when the radius asked for and the one built differ, a line under the field says both ("asked 250.00 ft,
// built 132.00 ft"). The box stays inside the drawing: near an edge it goes to the other side of the cursor (its size is
// measured when it opens and when the note shows or goes, never on every move).
// While a command asks (prompt()): its words and, at a point prompt, the place under the cursor: X and Y for a first
// point, a distance and an angle after it. What she types goes to the command line and shows here as she types it.
import { h, setText } from './dom.js';

export function createDynInput(app, host) {
  const box = h('div', { class: 'dyn', hidden: true, role: 'group', 'aria-label': 'Dynamic input' });
  host.append(box);
  let fields = [], active = 0, typed = false, spec = null, noteEl = null;
  let bw = 0, bh = 0;   // the box's size, measured when it opens and when the note shows or goes
  const measure = () => { bw = box.offsetWidth; bh = box.offsetHeight; };
  const EDGE = 8;

  // ---- the prompt by the cursor
  const pWords = h('span', { class: 'dynp-words' }), pA = h('span', { class: 'dynp-val on' }), pB = h('span', { class: 'dynp-val' }), pMore = h('span', { class: 'dynp-more', text: '\u25be' });
  const pbox = h('div', { class: 'dynp', hidden: true, 'aria-hidden': 'true' }, pWords, pA, pB, pMore);
  host.append(pbox);
  let pw = 0, ph = 0, pKey = '';

  /** The place under the cursor as a point prompt's two fields show it: X and Y, or a distance and an angle. */
  function placeWords(s, p) {
    const b = s.base;
    if (!b) return [p.x.toFixed(4), p.y.toFixed(4)];
    const dx = p.x - b.x, dy = p.y - b.y;
    // The angle as the CAD original shows it: from east, 0 to 180 either way.
    return [Math.hypot(dx, dy).toFixed(4), `< ${Math.round(Math.abs((Math.atan2(dy, dx) * 180) / Math.PI))}\u00b0`];
  }

  function prompt(s, c) {
    const show = !!s && !!c && box.hidden;
    if (pbox.hidden !== !show) { pbox.hidden = !show; pKey = ''; }
    if (!show) return;
    const typedNow = app.cmdline.value();
    setText(pWords, s.type === 'wait' ? s.text : `${String(s.text).replace(/:$/, '')}:`);
    const two = typedNow ? [typedNow, ''] : s.type === 'point' ? placeWords(s, c) : ['', ''];
    setText(pA, two[0]);
    setText(pB, two[1]);
    if (pA.hidden !== !two[0]) pA.hidden = !two[0];
    if (pB.hidden !== !two[1]) pB.hidden = !two[1];
    const more = !(s.keywords && s.keywords.length);
    if (pMore.hidden !== more) pMore.hidden = more;
    // Measured only when what it holds changes its width, so a move writes one transform.
    const key = `${s.text}|${two[0].length}|${two[1].length}|${more}`;
    if (key !== pKey) { pKey = key; pw = pbox.offsetWidth; ph = pbox.offsetHeight; }
    const W = app.camera.w, H = app.camera.h;
    // Under the words of a caught snap or a tracking line, which stand by the cursor themselves.
    let x = c.sx + 20, y = c.sy + (c.snap || c.track ? 46 : 24);
    if (x + pw > W - EDGE) x = c.sx - 20 - pw;
    if (y + ph > H - EDGE) y = c.sy - 24 - ph;
    pbox.style.transform = `translate(${Math.round(Math.max(EDGE, x))}px, ${Math.round(Math.max(EDGE, y))}px)`;
  }

  function open(s) {
    spec = s;
    box.textContent = '';
    fields = s.fields.map((f, i) => {
      const input = h('input', { type: 'text', class: 'dyn-in', 'aria-label': f.label, value: f.text });
      input.addEventListener('keydown', (e) => key(e));
      input.addEventListener('focus', () => { active = i; });
      const row = h('label', { class: 'dyn-row' }, h('span', { class: 'dyn-label', text: f.label }), input, h('span', { class: 'dyn-unit', text: f.unit || '' }));
      box.append(row);
      return { input, f };
    });
    noteEl = h('div', { class: 'dyn-note', hidden: true, role: 'status' });
    box.append(noteEl, h('div', { class: 'dyn-hint', text: 'Type a value, then Enter. Tab for the next field, Esc to put it back.' }));
    active = 0; typed = false;
    box.hidden = false;
    measure();
  }

  function key(e) {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    else if (e.key === 'Escape') { e.preventDefault(); app.cancelDrag(); }
    else if (e.key === 'Tab') { e.preventDefault(); active = (active + 1) % fields.length; fields[active].input.focus(); fields[active].input.select(); }
    else typed = true;
  }

  function commit() {
    // A field marked optional (an object point's elevation) may be left empty: its value is then null.
    const vals = fields.map(({ input, f }) => {
      const t = String(input.value).replace(/\s*(ft|mph|degrees?|deg)\s*$/i, '').trim();
      return f.optional && t === '' ? null : Number(t);
    });
    if (vals.some((v) => v !== null && !Number.isFinite(v))) { app.echo('Type a number in each field.', 'error'); return; }
    spec.onEnter(vals);
  }

  return {
    open, prompt,
    close() { box.hidden = true; spec = null; fields = []; if (box.contains(document.activeElement)) document.activeElement.blur(); },
    isOpen: () => !box.hidden,
    /** A key typed during the drag goes into the box: the first key replaces the value, as in the CAD original. */
    typeKey(ch) {
      if (!fields.length) return false;
      const input = fields[active].input;
      input.focus();
      if (!typed) { input.value = ''; typed = true; }
      input.value += ch;
      return true;
    },
    /** Move the box beside the cursor and show the values and the note, { values, note } (not while she is typing into
     * it); null keeps what is shown. */
    place(sx, sy, shown) {
      if (box.hidden) return;
      if (shown && !typed) {
        fields.forEach(({ input }, i) => { if (shown.values[i] !== undefined && input.value !== shown.values[i]) input.value = shown.values[i]; });
        if (noteEl) {
          setText(noteEl, shown.note || '');
          if (noteEl.hidden !== !shown.note) { noteEl.hidden = !shown.note; measure(); }
        }
      }
      const W = app.camera.w, H = app.camera.h;
      let x = sx + 20, y = sy + 22;
      if (x + bw > W - EDGE) x = sx - 20 - bw;
      if (y + bh > H - EDGE) y = sy - 22 - bh;
      x = Math.max(EDGE, Math.min(W - bw - EDGE, x));
      y = Math.max(EDGE, Math.min(H - bh - EDGE, y));
      box.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    },
    typing: () => typed,
    /** The next field (Tab from the drawing): focused with its value selected, so typing replaces it. */
    nextField() {
      if (!fields.length) return false;
      active = (active + 1) % fields.length;
      fields[active].input.focus();
      fields[active].input.select();
      typed = true;
      return true;
    },
  };
}
