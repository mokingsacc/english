// What a file she opens is, told from its first bytes and not from its name, and its text in the right alphabet. Pure.
//   openFile(bytes) -> { ok: true, type: 'dxf' | 'landxml' | 'points', text } | { ok: false, error }
const starts = (b, s) => [...s].every((c, i) => b[i] === c.charCodeAt(0));
const OTHER = [
  ['AC10', 'This is a DWG drawing, which only the CAD program itself can open. In Civil 3D, open it and use the application menu, Export, DXF, which also turns surfaces, alignments and labels into lines. Then open that DXF here.'],
  ['%PDF', 'This is a PDF. First Pass opens drawings (DXF), LandXML and point files.'],
  ['PK', 'This is a zip or an Office file. Take the drawing, LandXML or point file out of it (a table of points can be saved as CSV), then open that.'],
  ['\x89PNG', 'This is a picture. First Pass opens drawings (DXF), LandXML and point files.'],
  ['\xff\xd8\xff', 'This is a picture. First Pass opens drawings (DXF), LandXML and point files.'],
  ['II*\0', 'This is a picture. First Pass opens drawings (DXF), LandXML and point files.'],
];
const PAGES = { 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' };

/** The bytes as text: by the mark at their start, else UTF-8 where they are that, else the file's own code page. */
function decoded(b, page) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder(page).decode(b); }
}

export function openFile(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!b.length) return { ok: false, error: 'The file is empty.' };
  for (const [mark, error] of OTHER) if (starts(b, mark)) return { ok: false, error };
  const head = decoded(b.subarray(0, 4096).slice(), 'windows-1252').replace(/^\ufeff/, '');
  const page = /\$DWGCODEPAGE\s+3\s+ANSI_(\d+)/i.exec(head), text = decoded(b, (page && PAGES[page[1]]) || 'windows-1252');
  if (/^\s*</.test(head)) return { ok: true, type: 'landxml', text };
  if (/^AutoCAD Binary DXF/.test(head) || /^\s*(999\s*\r?\n[^\n]*\n\s*)*0\s*\r?\n\s*SECTION/.test(head)) return { ok: true, type: 'dxf', text };
  if (/\0/.test(head)) return { ok: false, error: 'First Pass does not know this kind of file. It opens drawings (DXF), LandXML and point files.' };
  return { ok: true, type: 'points', text };
}
