// The Open window (OPEN): her projects, the one changed last first. A click opens one; the buttons at the end of its row
// rename it (one more change she can undo) or delete it. A deleted project is under Deleted Projects for 30 days, where Put Back
// brings it back. The project open now can be renamed here but not deleted.
//   openProjects(app, projects)     projects: GET /api/projects
import { h, ico } from './dom.js';
import { modal } from './modal.js';
import { newChangeId } from '../app/api.js';
import { op } from '../app/ops.js';

const FILTER_FROM = 8, NAME_MAX = 60;      // a box to find one by name shows once there are more than a few
const DAY = 86_400_000, KEPT_DAYS = 30;
const when = (s) => new Date(s).toLocaleString();

export function openProjects(app, projects) {
  const w = modal('Open', 'open'), list = h('div', { class: 'proj-list' }), problem = h('p', { class: 'dlg-problem', role: 'alert' });
  const find = h('input', { type: 'search', class: 'proj-find', placeholder: 'Find by name', 'aria-label': 'Find a project by name' });
  const cur = () => (app.store.get().project || {}).id;
  let deleted = null;                      // the deleted ones while they show; null: her projects

  const say = (text) => { problem.textContent = text || ''; };
  const small = (label, run) => { const b = h('button', { type: 'button', class: 'btn', text: label }); b.addEventListener('click', run); return b; };

  async function open(p) {
    w.close();
    const r = await app.openProject(p.id);
    app.echo(r.ok ? `Opened "${p.name}".` : r.error, r.ok ? 'done' : 'error');
  }

  function row(p) {
    const main = h('button', { type: 'button', class: 'proj' }, ico('project', 32), h('span', {}, h('b', { text: p.name }),
      h('small', { text: `${p.id === cur() ? 'Open now. ' : ''}${p.options.map((o) => o.name).join(', ')}. Changed ${when(p.updated_at)}.` })));
    main.addEventListener('click', () => open(p));
    const el = h('div', { class: 'proj-row', 'data-project': p.id }, main, small('Rename', () => rename(el, p)), small('Delete', () => remove(el, p)));
    return el;
  }

  function rename(el, p) {
    say('');
    const input = h('input', { type: 'text', value: p.name, maxlength: String(NAME_MAX), 'aria-label': `New name for ${p.name}` });
    const back = () => el.replaceWith(row(p));
    const save = async () => {
      const name = input.value.replace(/\s+/g, ' ').trim();
      if (!name) { say('A project name cannot be empty.'); input.focus(); return; }
      if (name !== p.name) {
        const ops = [op.renameProject(name)], r = p.id === cur() ? app.change(ops) : await app.api.postChange(p.id, { ops, id: newChangeId() });
        if (!r.ok) { say(r.error); input.focus(); return; }
        p.name = name;
      }
      say('');
      back();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Enter') save(); else back();
    });
    el.replaceChildren(ico('project', 32), input, small('Save', save), small('Cancel', back));
    input.focus();
    input.select();
  }

  function remove(el, p) {
    say('');
    if (p.id === cur()) { say(`"${p.name}" is open now. Open another project first, then delete it.`); return; }
    const go = small('Delete', async () => {
      const r = await app.api.deleteProject(p.id);
      if (!r.ok) { say(r.error); return; }
      projects.splice(projects.indexOf(p), 1);
      app.echo(`Deleted "${p.name}". It is under Deleted Projects in OPEN for ${KEPT_DAYS} days.`, 'done');
      show();
    });
    el.replaceChildren(ico('project', 32), h('span', { class: 'proj-ask', text: `Delete "${p.name}"? You can put it back for ${KEPT_DAYS} days.` }), go, small('Keep', () => el.replaceWith(row(p))));
    go.focus();
  }

  const goneRow = (p) => {
    const left = Math.max(0, Math.ceil((Date.parse(p.deleted_at) + KEPT_DAYS * DAY - Date.now()) / DAY));
    return h('div', { class: 'proj-row' }, h('div', { class: 'proj gone' }, ico('project', 32), h('span', {}, h('b', { text: p.name }), h('small', { text: `Deleted ${when(p.deleted_at)}. Kept for ${left} more day${left === 1 ? '' : 's'}.` }))),
      small('Put Back', async () => {
        const r = await app.api.restoreProject(p.id);
        if (!r.ok) { say(r.error); return; }
        app.echo(`"${p.name}" is back among your projects.`, 'done');
        const all = await app.api.listProjects();
        if (all.ok) projects = all.data.projects;
        deleted.splice(deleted.indexOf(p), 1);
        show();
      }));
  };

  function show() {
    const words = find.value.trim().toLowerCase(), all = deleted || projects, some = all.filter((p) => p.name.toLowerCase().includes(words));
    find.hidden = all.length <= FILTER_FROM;
    w.dlg.querySelector('h2').textContent = deleted ? 'Deleted Projects' : 'Open';
    swap.textContent = deleted ? 'Back to Projects' : 'Deleted Projects';
    list.replaceChildren(...(some.length ? some.map(deleted ? goneRow : row)
      : [h('p', { text: all.length ? `No project is called "${find.value.trim()}".` : deleted ? 'Nothing has been deleted in the last 30 days.' : 'You have no projects yet. NEW makes one.' })]));
  }

  const swap = w.button('Deleted Projects', async () => {
    say('');
    find.value = '';
    if (deleted) deleted = null;
    else {
      const r = await app.api.deletedProjects();
      if (!r.ok) { say(r.error); return; }
      deleted = r.data.projects;
    }
    show();
  });
  w.button('Cancel');
  find.addEventListener('input', show);
  w.body.append(find, list, problem);
  show();
}
