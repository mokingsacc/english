// The worker a file is opened in, so a big one never holds the page up. It keeps the one file of an import-session.js.
//   in:  { id, ask: 'read' | 'take' | 'thin', args }      out: { id, answer }      a drawing's numbers are handed over, not copied
import { createImport } from './import-session.js';

const session = createImport();

self.onmessage = (e) => {
  const { id, ask, args } = e.data || {};
  let answer;
  try { answer = session[ask](args); } catch (err) { answer = { ok: false, error: `First Pass could not read this file (${(err && err.message) || err}).` }; }
  self.postMessage({ id, answer }, answer && answer.sheet ? [answer.sheet.v.buffer, answer.sheet.p.buffer] : []);
};
