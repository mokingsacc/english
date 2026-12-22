// The worker that does the jobs of app/asks/, so her page stays quick while the chat has something worked out.
//   in: { id, kind, project, before, args }     out: { id, answer } or { id, error }
import { workOut } from './asks/index.js';

self.onmessage = async (e) => {
  const { id, ...job } = e.data || {};
  try { self.postMessage({ id, answer: await workOut(job) }); } catch (err) { self.postMessage({ id, error: (err && err.message) || String(err) }); }
};
