// The keyboard, as in the CAD original: typing anywhere outside a text field goes to the command line without a click
// (or into the box by the cursor while a grip is dragged); Esc cancels the running command and clears the selection;
// Enter or Space repeats the last command; Delete erases what is selected. F1 help, F2 the larger history, F3 object
// snap, F7 grid, F8 ortho, F9 snap, F10 polar tracking, F12 dynamic input. Ctrl with Z undo, Y redo, A everything,
// S save (Shift+S under another name), O open, P plot, 1 Properties, 0 the full drawing area; with C, X and V copy, cut and paste (ui/clipboard.js), and with
// Shift+C a copy by a base point. Tab during a grip drag moves to the box's next field.
// Space held down with a left drag pans the drawing; a Space let go without a drag does what Space always did.
// A button pressed with the mouse never takes the keyboard from the command line; one reached with Tab works with Enter
// and Space as any button does. A new shortcut: one entry in FKEYS or CTRL.
const FKEYS = {
  F1: (a) => a.runCommand('HELP'), F2: (a) => a.cmdline.toggleExpand(), F3: (a) => a.toggle('osnap'), F7: (a) => a.toggle('grid'), F8: (a) => a.toggle('ortho'),
  F9: (a) => a.toggle('snap'), F10: (a) => a.toggle('polar'), F12: (a) => a.toggle('dyn'),
};
const CTRL = {
  z: (a) => a.runCommand('U'), y: (a) => a.runCommand('REDO'), a: (a) => a.selectAll(), s: (a) => a.runCommand('QSAVE'), o: (a) => a.runCommand('OPEN'),
  p: (a) => a.runCommand('PLOT'), 1: (a) => a.ui.properties.toggle(), 0: (a) => a.look.clean(), 'shift+s': (a) => a.runCommand('SAVEAS'), 'shift+c': (a) => a.runCommand('COPYBASE'), 'shift+v': (a) => a.runCommand('PASTECLIP'),
};
// The keys a text field keeps for itself (its own undo, select all, copy and paste).
const FIELD_KEEPS = new Set(['z', 'y', 'a', 'shift+c', 'shift+v']);

/** Something she types or picks a value in. A tick box is not: what is typed after ticking one is for the command line. */
export const isField = (el) => !!el && ((el.tagName === 'INPUT' && !isTick(el)) || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
const isTick = (el) => el.type === 'checkbox' || el.type === 'radio';

export function installKeys(app) {
  const windowOpen = () => !!document.querySelector('dialog[open]');

  // The mouse leaves the keyboard where it is: pressing a button first ends what is being typed in a field (so its value
  // is taken), and the command line goes on hearing the keys.
  document.addEventListener('mousedown', (e) => {
    byMouse = true;
    if (!e.target.closest || !e.target.closest('button') || e.target.closest('dialog')) return;
    const el = document.activeElement;
    if (isField(el) && el !== app.cmdline.input) el.blur();
    e.preventDefault();
  });
  // A list she picked from with the mouse gives the keyboard back too: left with it, the L of LINE would pick another value.
  let byMouse = false;
  document.addEventListener('keydown', () => { byMouse = false; }, true);
  document.addEventListener('change', (e) => { if (byMouse && e.target.tagName === 'SELECT' && !e.target.closest('dialog')) e.target.blur(); });

  // Space with nothing typed: held, it pans with a left drag (viewport.js); let go without a drag, it is Space as before.
  // This listens first (capture), before the command line's own Space.
  const spaceFree = (e) => {
    const t = e.target;
    if (windowOpen() || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (t === app.cmdline.input) { const w = app.runner.waiting(); return !app.cmdline.value() && !(w && w.type === 'text'); }
    return !isField(t) && !isPressable(t);
  };
  document.addEventListener('keydown', (e) => {
    if (e.key !== ' ' || !(app.viewport.spaceHeld() || spaceFree(e))) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat && !app.viewport.spaceHeld()) app.viewport.spaceDown();
  }, true);
  document.addEventListener('keyup', (e) => {
    if (e.key !== ' ' || !app.viewport.spaceHeld()) return;
    e.preventDefault();
    e.stopPropagation();
    if (!app.viewport.spaceUp()) app.cmdline.submit('');
  }, true);
  window.addEventListener('blur', () => { if (app.viewport.spaceHeld()) app.viewport.spaceUp(); });

  // When a window closes, the browser gives the keyboard back to the command line that had it. After a click on a button of that
  // window, though, what is typed there is lost until the command line takes the focus anew.
  document.addEventListener('close', () => {
    const line = app.cmdline.input;
    if (document.activeElement !== line || windowOpen()) return;
    line.blur();
    line.focus({ preventScroll: true });
  }, true);

  document.addEventListener('keydown', (e) => {
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey ? `${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}` : null;
    // The browser's own Save and Print never open over the drawing, even while a window of the page is open.
    if (windowOpen()) { if (ctrl === 's' || ctrl === 'shift+s' || ctrl === 'p' || ctrl === 'o') e.preventDefault(); return; }
    if (e.defaultPrevented) return;
    const t = e.target;
    const inCmd = t === app.cmdline.input;
    if (FKEYS[e.key] && !e.ctrlKey && !e.altKey && !e.shiftKey) { e.preventDefault(); FKEYS[e.key](app); return; }
    if (ctrl && Object.hasOwn(CTRL, ctrl)) {
      if (isField(t) && FIELD_KEEPS.has(ctrl) && !(inCmd && !app.cmdline.value())) return;
      e.preventDefault();
      if (isField(t) && !inCmd) t.blur();   // what she typed there is taken first
      CTRL[ctrl](app);
      return;
    }
    if (inCmd && e.key === 'Delete' && !app.cmdline.value() && !app.runner.running()) { e.preventDefault(); erase(app); return; }
    if (isField(t)) return;
    if (e.key === 'Escape') { e.preventDefault(); app.escape(); return; }
    if (app.dragging() && app.dyn.isOpen() && /^[-0-9.]$/.test(e.key)) { e.preventDefault(); app.dyn.typeKey(e.key); return; }
    if (app.dragging() && app.dyn.isOpen() && e.key === 'Tab') { e.preventDefault(); app.dyn.nextField(); return; }
    if (e.key === 'Delete') { e.preventDefault(); erase(app); return; }
    if (e.key === 'Enter' || e.key === ' ') {
      if (isPressable(t)) return;
      e.preventDefault();
      app.cmdline.submit('');
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      app.cmdline.typeKey(e.key);
    }
  });
}

/** Something the keyboard can press where it is: a button, a link, or a row that says it answers to Enter. */
const isPressable = (el) => !!el && !!el.closest && (isTick(el) || !!el.closest('button, a[href], [data-enter]'));

/** Delete: erases what is selected, or says nothing when nothing is. */
function erase(app) {
  if (app.selection().length) app.runCommand('ERASE');
}
