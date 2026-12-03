// The offer of a project that appeared while the page was open (app/newer.js), such as one Claude just made: a bar over
// the top of the drawing, "A new project is ready: "Elm and 5th". Open it?", with Open and Not now. One offer at a
// time; a newer one takes the place of the last. Open opens it as OPEN does; Not now and Esc put the bar away.
//   const offer = createOffer(app, viewportEl);  offer.show({ id, name })  offer.hide()  offer.shown()
import { h } from './dom.js';

export function createOffer(app, host) {
  const text = h('span', { class: 'offer-text' });
  const open = h('button', { type: 'button', class: 'btn go', text: 'Open' });
  const later = h('button', { type: 'button', class: 'btn', text: 'Not now' });
  const bar = h('div', { class: 'offer', role: 'status', hidden: true }, text, open, later);
  host.append(bar);
  let project = null;

  function hide() { bar.hidden = true; project = null; }

  open.addEventListener('click', async () => {
    const p = project;
    hide();
    if (!p) return;
    const r = await app.openProject(p.id);
    if (!r.ok) app.echo(r.error, 'error');
    else app.echo(`Opened "${p.name}".`, 'done');
  });
  later.addEventListener('click', () => { hide(); app.echo('It is in your projects: OPEN shows them all.', 'note'); });
  bar.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); hide(); } });

  return {
    show(p) {
      project = { id: p.id, name: p.name || 'Untitled project' };
      text.textContent = `A new project is ready: "${project.name}". Open it?`;
      bar.hidden = false;
      app.echo(`A new project is ready: "${project.name}". Click Open at the top of the drawing, or use OPEN.`, 'note');
    },
    hide,
    shown: () => (project ? { ...project } : null),
  };
}
