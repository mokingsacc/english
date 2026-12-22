// public/_headers as Cloudflare Pages reads it, for the servers that stand in for Pages (the dev server, the browser tests):
//   headersFor('/')  -> { 'X-Frame-Options': 'DENY', ... }     every rule that matches the path, a later one winning
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/_headers');

/** [{ path, headers }] of a _headers text: a path at the line's start, then its headers indented under it. */
export function readHeaders(text) {
  const rules = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (/^\s/.test(line)) { const at = line.indexOf(':'); rules[rules.length - 1].headers[line.slice(0, at).trim()] = line.slice(at + 1).trim(); } else rules.push({ path: line.trim(), headers: {} });
  }
  return rules;
}

const RULES = readHeaders(fs.readFileSync(FILE, 'utf8'));
const fits = (rule, p) => (rule.endsWith('*') ? p.startsWith(rule.slice(0, -1)) : p === rule);

export const headersFor = (pathname) => Object.assign({}, ...RULES.filter((r) => fits(r.path, pathname)).map((r) => r.headers));
