// A file dropped anywhere on the page opens the Import window on it (IMPORT, commands/import.js): the same as picking it there. While
// a file is held over the page a frame round the drawing says so; anything else dragged over it is left alone.
import { h } from './dom.js';

export function installFileDrop(app, host) {
  let shade = null, over = 0;
  const files = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const off = () => { over = 0; if (shade) { shade.remove(); shade = null; } };
  window.addEventListener('dragenter', (e) => {
    if (!files(e)) return;
    e.preventDefault();
    over++;
    if (!shade) { shade = h('div', { class: 'drop-shade' }, h('b', { text: 'Drop a LandXML, point or DXF file here' })); host.append(shade); }
  });
  window.addEventListener('dragover', (e) => { if (files(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  window.addEventListener('dragleave', (e) => { if (files(e) && --over <= 0) off(); });
  window.addEventListener('drop', (e) => {
    if (!files(e)) return;
    e.preventDefault();
    off();
    const list = [...e.dataTransfer.files];
    if (!list.length || document.querySelector('dialog[open]')) return;
    if (list.length > 1) app.echo(`Only the first file is opened (${list[0].name}). Drop the others one at a time.`, 'note');
    if (app.runner.running()) app.runner.cancel();
    app.runCommand('IMPORT', [], { file: list[0] });
  });
}
