// Every icon of the page, drawn fresh as SVG in the flat, small, many-coloured style of CAD ribbons, one entry per icon
// on a 32 by 32 grid so each reads at 16 px and at 32 px. Nothing here is traced or taken from any other product.
// icon('zoomExtents', 16) gives the SVG text. A new icon: one entry in ICONS (shapes only; no text, no outside files).

const C = {
  blue: '#3d8ee0', sky: '#8cc4ff', navy: '#1f5fa8', yellow: '#f2c84b', green: '#5fbf5f', dgreen: '#2f8f4e', red: '#e5534b',
  gray: '#c9d1da', mid: '#8a96a3', dark: '#39424e', white: '#f2f4f7', orange: '#f0963c', purple: '#a07cf0', cyan: '#4fd1d9',
  paper: '#e9edf2', brown: '#b07a45',
};

const sheet = (fill = C.paper) => `<path d="M7 3h13l6 6v20H7z" fill="${fill}" stroke="${C.mid}" stroke-width="1.5"/><path d="M20 3v6h6" fill="#cfd6de" stroke="${C.mid}" stroke-width="1.5"/>`;
const glass = (x = 13, y = 13) => `<circle cx="${x}" cy="${y}" r="8" fill="#cfe5ff" fill-opacity=".35" stroke="${C.gray}" stroke-width="2.6"/><path d="M${x + 6} ${y + 6}l7 7" stroke="${C.orange}" stroke-width="4" stroke-linecap="round"/>`;
const roundabout = (sw = 2.4) => `<path d="M16 1v8M16 23v8M1 16h8M23 16h8" stroke="${C.gray}" stroke-width="${sw + 1.4}"/><circle cx="16" cy="16" r="8.5" fill="none" stroke="${C.white}" stroke-width="${sw}"/><circle cx="16" cy="16" r="4" fill="${C.green}"/>`;
const node = (x, y) => `<rect x="${x - 2.5}" y="${y - 2.5}" width="5" height="5" fill="${C.blue}" stroke="${C.sky}"/>`;
const stack = `<path d="M13 9l10 4.6-10 4.6-10-4.6z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1.2"/><path d="M3 18.5l10 4.6 10-4.6" fill="none" stroke="${C.sky}" stroke-width="2.2"/><path d="M3 23.5l10 4.6 10-4.6" fill="none" stroke="${C.green}" stroke-width="2.2"/>`;
const bulb = (fill) => `<circle cx="24" cy="8" r="5.5" fill="${fill}" stroke="${C.dark}" stroke-width="1.2"/><path d="M22 15h4" stroke="${C.gray}" stroke-width="2.4"/>`;

export const ICONS = {
  fp: `<rect x="1" y="1" width="30" height="30" rx="3" fill="${C.navy}"/><rect x="1" y="1" width="30" height="30" rx="3" fill="none" stroke="${C.sky}" stroke-opacity=".5"/>`
    + `<path d="M6 8h9M6 8v17M6 16h7" stroke="${C.white}" stroke-width="3.2" fill="none"/><path d="M18 25V8h5a4.5 4.5 0 0 1 0 9h-5" stroke="${C.yellow}" stroke-width="3.2" fill="none"/>`,
  new: `${sheet()}<path d="M24 19l1.6 3.4 3.4 1.6-3.4 1.6L24 29l-1.6-3.4L19 24l3.4-1.6z" fill="${C.yellow}" stroke="#b9902a"/>`,
  open: `<path d="M3 8h9l3 3h12v4H3z" fill="#d9a441"/><path d="M3 27l4-12h23l-4 12z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1.2"/><path d="M3 8v19" stroke="#b9902a" stroke-width="1.2"/>`,
  save: `<path d="M4 4h20l4 4v20H4z" fill="${C.blue}" stroke="${C.navy}" stroke-width="1.4"/><rect x="9" y="4" width="13" height="8" fill="${C.paper}"/><rect x="17" y="5.5" width="3" height="5" fill="${C.dark}"/><rect x="8" y="17" width="16" height="11" fill="${C.white}"/><path d="M11 21h10M11 24.5h10" stroke="${C.mid}" stroke-width="1.4"/>`,
  undo: `<path d="M9 12h11a7 7 0 0 1 0 14h-6" fill="none" stroke="${C.sky}" stroke-width="3.4" stroke-linecap="round"/><path d="M3 12l8-7v14z" fill="${C.blue}"/>`,
  redo: `<path d="M23 12H12a7 7 0 0 0 0 14h6" fill="none" stroke="${C.sky}" stroke-width="3.4" stroke-linecap="round"/><path d="M29 12l-8-7v14z" fill="${C.blue}"/>`,
  export: `${sheet()}<path d="M11 14h9M11 18h6" stroke="${C.mid}" stroke-width="1.6"/><path d="M14 22h9v-4l7 6.5-7 6.5v-4h-9z" fill="${C.green}" stroke="${C.dgreen}" stroke-width="1.2" transform="translate(-3 -2)"/>`,
  import: `${sheet()}<path d="M11 14h9M11 18h6" stroke="${C.mid}" stroke-width="1.6"/><path d="M27 20h-9v-4l-7 6.5 7 6.5v-4h9z" fill="${C.sky}" stroke="${C.navy}" stroke-width="1.2" transform="translate(1 0)"/>`,
  importPoints: `<path d="M3 6h26v20H3z" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.5"/><path d="M3 12h26M3 19h26M12 6v20M21 6v20" stroke="${C.mid}" stroke-width="1.1"/><path d="M30 21h-8v-4l-7 6.5 7 6.5v-4h8z" fill="${C.sky}" stroke="${C.navy}" stroke-width="1.2" transform="translate(-1 0)"/>`,
  terrain: `<path d="M2 25l8-11 5 5 6-11 9 17z" fill="${C.brown}" stroke="#6e4a27" stroke-width="1.3"/><path d="M2 25l8-11 3 3-4 8z" fill="${C.green}" fill-opacity=".85"/><path d="M4 29c5-3 8 1 12-1s8-1 12 0" fill="none" stroke="${C.sky}" stroke-width="1.8"/>`,
  roads: `<rect x="2" y="2" width="28" height="28" rx="2" fill="#56713f"/><path d="M12 2c1 9-3 14-10 16M20 2c0 12-4 22-18 25M12 30c2-8 8-13 18-14" fill="none" stroke="${C.gray}" stroke-width="4"/><path d="M16 2c0 10-4 18-14 20.5" fill="none" stroke="${C.yellow}" stroke-width="1.2" stroke-dasharray="3 2"/>`,
  alignment: `<path d="M3 27C10 25 9 13 16 12S25 9 29 4" fill="none" stroke="${C.red}" stroke-width="2.6"/><path d="M6.5 22l5 4M10 14.5l6 3M20 8l3 5.5" stroke="${C.white}" stroke-width="1.8"/><circle cx="3.5" cy="27" r="2.3" fill="${C.yellow}"/><circle cx="28.5" cy="4.5" r="2.3" fill="${C.yellow}"/>`,
  profile: `<path d="M3 3v26h26" fill="none" stroke="${C.gray}" stroke-width="1.8"/><path d="M9 3v26M15 3v26M21 3v26M27 3v26M3 23h26M3 17h26M3 11h26M3 5h26" stroke="${C.mid}" stroke-width=".7"/><path d="M4 21l5-3 4 4 6-7 5 3 5-6" fill="none" stroke="${C.brown}" stroke-width="1.8"/><path d="M4 23c8-9 12-9 15-8s7 0 10-6" fill="none" stroke="${C.red}" stroke-width="2.4"/>`,
  icd: `<circle cx="16" cy="16" r="12" fill="none" stroke="${C.white}" stroke-width="2.4"/><circle cx="16" cy="16" r="5" fill="${C.green}"/><path d="M4 16h24" stroke="${C.yellow}" stroke-width="2"/><path d="M4 16l5-3.5v7zM28 16l-5-3.5v7z" fill="${C.yellow}"/>`,
  move: `<path d="M16 2l5 6h-3v6h6v-3l6 5-6 5v-3h-6v6h3l-5 6-5-6h3v-6H8v3l-6-5 6-5v3h6V8h-3z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1"/>`,
  rotate: `<path d="M16 16V3" stroke="${C.gray}" stroke-width="4"/><circle cx="16" cy="16" r="5" fill="none" stroke="${C.white}" stroke-width="2.2"/><path d="M27 18a11 11 0 0 1-21 3" fill="none" stroke="${C.sky}" stroke-width="2.6"/><path d="M26 9l3 9-8-2z" fill="${C.blue}"/>`,
  leg: `${roundabout(2)}<circle cx="25" cy="7" r="6" fill="${C.green}" stroke="${C.dgreen}"/><path d="M25 3.5v7M21.5 7h7" stroke="${C.white}" stroke-width="2.2"/>`,
  erase: `<path d="M4 22l12-13 11 10-8 9h-9z" fill="#f08aa0" stroke="#b55a6e" stroke-width="1.4"/><path d="M4 22l6-6 10 9-2 3h-8z" fill="${C.paper}" stroke="#b55a6e" stroke-width="1.4"/><path d="M15 29h13" stroke="${C.gray}" stroke-width="2"/>`,
  zoom: glass(),
  zoomExtents: `<path d="M2 9V2h7M23 2h7v7M30 23v7h-7M9 30H2v-7" fill="none" stroke="${C.sky}" stroke-width="2.4"/>${glass(14, 14)}`,
  zoomWindow: `<rect x="2" y="2" width="16" height="12" fill="${C.blue}" fill-opacity=".25" stroke="${C.sky}" stroke-width="2" stroke-dasharray="3 2"/>${glass(15, 16)}`,
  zoomObject: `<path d="M3 21l7-14 9 5z" fill="${C.green}" fill-opacity=".5" stroke="${C.green}" stroke-width="1.6"/>${glass(16, 16)}`,
  zoomPrevious: `${glass(16, 15)}<path d="M2 6h8l-3-3M10 6l-3 3" stroke="${C.sky}" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  zoomRealtime: `${glass(13, 14)}<path d="M26 3v13M22.5 6.5L26 3l3.5 3.5M22.5 12.5L26 16l3.5-3.5" stroke="${C.sky}" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  zoomAll: `<rect x="2" y="3" width="28" height="21" fill="${C.paper}" fill-opacity=".25" stroke="${C.sky}" stroke-width="1.8"/>${glass(15, 14)}`,
  zoomScale: `${glass(12, 13)}<path d="M22 3h8v8M30 3l-7 7" stroke="${C.sky}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
  zoomCenter: `${glass(15, 15)}<path d="M15 10v10M10 15h10" stroke="${C.yellow}" stroke-width="2"/><circle cx="15" cy="15" r="1.8" fill="${C.red}"/>`,
  zoomIn: `${glass(14, 14)}<path d="M14 10v8M10 14h8" stroke="${C.white}" stroke-width="2.4" stroke-linecap="round"/>`,
  zoomOut: `${glass(14, 14)}<path d="M10 14h8" stroke="${C.white}" stroke-width="2.4" stroke-linecap="round"/>`,
  pan: `<path d="M10 17V8a2 2 0 0 1 4 0v7V5a2 2 0 0 1 4 0v10V7a2 2 0 0 1 4 0v9-5a2 2 0 0 1 4 0v9c0 6-3.5 10-9 10-4 0-6-2-8-5l-4-6a2 2 0 0 1 3-2.5z" fill="#f5d2b0" stroke="#a8754e" stroke-width="1.4" stroke-linejoin="round"/>`,
  option: `<path d="M5 5h14v18H5z" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.4"/><path d="M11 10h14v18H11z" fill="${C.white}" stroke="${C.mid}" stroke-width="1.4"/><circle cx="18" cy="19" r="4.5" fill="none" stroke="${C.blue}" stroke-width="1.8"/><path d="M18 12.5v2.5M18 23v2.5M11.5 19H14M22 19h2.5" stroke="${C.blue}" stroke-width="1.8"/><circle cx="26" cy="7" r="5" fill="${C.green}"/><path d="M26 4v6M23 7h6" stroke="${C.white}" stroke-width="1.8"/>`,
  rename: `<rect x="2" y="9" width="28" height="14" rx="1" fill="${C.white}" stroke="${C.mid}" stroke-width="1.4"/><path d="M6 19l3-7 3 7M7 17h4M15 12v7h2.5a2 2 0 0 0 0-4H15h2a1.7 1.7 0 0 0 0-3.4H15" fill="none" stroke="${C.dark}" stroke-width="1.5"/><path d="M24 6v20M22 6h4M22 26h4" stroke="${C.blue}" stroke-width="1.8"/>`,
  properties: `<rect x="4" y="3" width="24" height="26" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.4"/><rect x="4" y="3" width="24" height="5" fill="${C.blue}"/><path d="M8 13h6M8 18h6M8 23h6" stroke="${C.mid}" stroke-width="2"/><path d="M17 13h7M17 18h7M17 23h7" stroke="${C.blue}" stroke-width="2"/><path d="M15.5 10v16" stroke="#b7c0ca"/>`,
  check: `<rect x="5" y="5" width="22" height="25" rx="1.5" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.4"/><rect x="11" y="2" width="10" height="6" rx="1" fill="${C.gray}" stroke="${C.mid}"/><path d="M9 18l5 5 9-11" fill="none" stroke="${C.green}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  plot: `<path d="M9 3h14v8H9z" fill="${C.white}" stroke="${C.mid}" stroke-width="1.3"/><path d="M3 11h26v11H3z" fill="${C.gray}" stroke="${C.mid}" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 18h16v11H8z" fill="${C.white}" stroke="${C.mid}" stroke-width="1.3"/><path d="M11 22h10M11 25.5h7" stroke="${C.blue}" stroke-width="1.7"/><circle cx="25" cy="14.6" r="1.6" fill="${C.green}"/>`,
  impact: `<path d="M3 26l8-9 6 5 11-14" fill="none" stroke="${C.gray}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="11" cy="17" r="3.4" fill="${C.orange}" stroke="${C.dark}"/><circle cx="27" cy="9" r="3.4" fill="${C.green}" stroke="${C.dark}"/><path d="M4 6h9M4 10h6" stroke="${C.sky}" stroke-width="2.2"/><path d="M20 27h9M23 23h6" stroke="${C.sky}" stroke-width="2.2"/>`,
  limits: `<path d="M3 5v22M29 5v22" stroke="${C.red}" stroke-width="3" stroke-linecap="round"/><path d="M7 16h18" stroke="${C.sky}" stroke-width="2.6"/><path d="M7 16l5-4v8zM25 16l-5-4v8z" fill="${C.sky}"/><circle cx="16" cy="16" r="4.4" fill="${C.green}" stroke="${C.dark}" stroke-width="1.2"/>`,
  findDesign: `<path d="M3 27V5M3 27h25" stroke="${C.gray}" stroke-width="2.2" stroke-linecap="round"/><path d="M6 9c4 0 5 13 10 13s6-9 11-13" fill="none" stroke="${C.sky}" stroke-width="2.4"/><circle cx="16" cy="21.8" r="4" fill="${C.green}" stroke="${C.dark}" stroke-width="1.2"/><path d="M16 3l1.4 3.1 3.3.3-2.5 2.2.8 3.3L16 10.2l-3 1.7.8-3.3-2.5-2.2 3.3-.3z" fill="${C.yellow}" stroke="#b9902a" stroke-width=".8"/>`,
  compare: `<rect x="2" y="4" width="13" height="24" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.3"/><rect x="17" y="4" width="13" height="24" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.3"/><path d="M5 22v-8M9 22v-12M20 22v-5M24 22v-11" stroke="${C.blue}" stroke-width="2.6"/><path d="M27 22v-14" stroke="${C.green}" stroke-width="2.6"/><path d="M12 22v-4" stroke="${C.orange}" stroke-width="2.6"/>`,
  layers: `<path d="M16 4l13 6-13 6-13-6z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1.2"/><path d="M3 15l13 6 13-6" fill="none" stroke="${C.sky}" stroke-width="2.4"/><path d="M3 21l13 6 13-6" fill="none" stroke="${C.green}" stroke-width="2.4"/>`,
  paths: `<path d="M3 29C8 20 6 12 16 11s11-4 13-9" fill="none" stroke="${C.green}" stroke-width="3.2" stroke-linecap="round"/><path d="M3 29C8 20 6 12 16 11" fill="none" stroke="${C.yellow}" stroke-width="3.2" stroke-linecap="round"/><path d="M3 29c2.5-4 3.5-8 5-11" fill="none" stroke="${C.red}" stroke-width="3.2" stroke-linecap="round"/>`,
  speeds: `<path d="M3 18a13 13 0 0 1 26 0" fill="none" stroke="${C.gray}" stroke-width="3"/><path d="M3 18a13 13 0 0 1 6-11" fill="none" stroke="${C.green}" stroke-width="3"/><path d="M23 7a13 13 0 0 1 6 11" fill="none" stroke="${C.red}" stroke-width="3"/><path d="M16 18l6-8" stroke="${C.white}" stroke-width="2.4" stroke-linecap="round"/><circle cx="16" cy="18" r="2.5" fill="${C.white}"/><rect x="8" y="23" width="16" height="6" rx="1" fill="${C.blue}"/>`,
  sight: `<path d="M3 28L29 28L29 6z" fill="${C.purple}" fill-opacity=".35" stroke="${C.purple}" stroke-width="2" stroke-linejoin="round"/><path d="M24 28v-5h5" fill="none" stroke="${C.white}" stroke-width="1.5"/><path d="M7 28l2-3M12 28l1.5-2.5M17 28l1-2" stroke="${C.white}" stroke-width="1.2"/><circle cx="5" cy="27" r="2.5" fill="${C.yellow}"/>`,
  landtake: `<path d="M5 9l9-5 13 6 1 13-9 6-14-4z" fill="#ff00ff" fill-opacity=".15" stroke="#ff4dff" stroke-width="2" stroke-dasharray="4 2.5" stroke-linejoin="round"/><circle cx="16" cy="16" r="5" fill="none" stroke="${C.white}" stroke-width="2"/>`,
  photo: `<rect x="2" y="5" width="28" height="22" fill="#7cc0f0" stroke="${C.gray}" stroke-width="1.5"/><path d="M2 27l9-11 6 7 4-4 9 8z" fill="${C.dgreen}"/><circle cx="23" cy="11" r="3" fill="${C.yellow}"/>`,
  view3d: `<path d="M16 3l12 6.5L16 16 4 9.5z" fill="${C.sky}"/><path d="M4 9.5L16 16v13L4 22.5z" fill="${C.blue}"/><path d="M28 9.5L16 16v13l12-6.5z" fill="${C.navy}"/>`
    + `<path d="M16 3l12 6.5v13L16 29 4 22.5v-13zM4 9.5L16 16l12-6.5M16 16v13" fill="none" stroke="${C.dark}" stroke-width="1.3" stroke-linejoin="round"/>`,
  orbit: `<circle cx="16" cy="16" r="9" fill="${C.navy}" fill-opacity=".45" stroke="${C.sky}" stroke-width="1.6"/><ellipse cx="16" cy="16" rx="14" ry="5.2" fill="none" stroke="${C.gray}" stroke-width="2.2" stroke-dasharray="30 9"/><path d="M4.5 12.5l-3 6.5 7-.8z" fill="${C.yellow}"/>`,
  compass: `<circle cx="16" cy="17" r="12" fill="${C.dark}" stroke="${C.gray}" stroke-width="2"/><path d="M16 6l4 11h-8z" fill="${C.red}"/><path d="M16 28l4-11h-8z" fill="${C.white}"/><circle cx="16" cy="17" r="1.8" fill="${C.dark}"/>`,
  navbar: `<rect x="10" y="2" width="12" height="28" rx="2" fill="${C.dark}" stroke="${C.gray}" stroke-width="1.6"/><circle cx="16" cy="8" r="3" fill="none" stroke="${C.sky}" stroke-width="2"/><path d="M16 13v6M13 16h6" stroke="${C.yellow}" stroke-width="2"/><ellipse cx="16" cy="24.5" rx="4" ry="2" fill="none" stroke="${C.gray}" stroke-width="1.8"/>`,
  cleanScreen: `<rect x="3" y="5" width="26" height="22" fill="${C.navy}" fill-opacity=".4" stroke="${C.gray}" stroke-width="1.8"/><path d="M12 14L7 9M7 13V9h4M20 14l5-5M25 13V9h-4M12 18l-5 5M7 19v4h4M20 18l5 5M25 19v4h-4" fill="none" stroke="${C.sky}" stroke-width="2"/>`,
  styleFlat: `<rect x="4" y="4" width="24" height="24" fill="none" stroke="${C.gray}" stroke-width="2"/><path d="M4 12h24M4 20h24M12 4v24M20 4v24" stroke="${C.sky}" stroke-width="1.4"/>`,
  styleWire: `<path d="M16 3l12 6.5v13L16 29 4 22.5v-13z" fill="none" stroke="${C.sky}" stroke-width="1.8" stroke-linejoin="round"/><path d="M16 16v13M16 16L4 9.5M16 16l12-6.5M16 3v13M16 16L4 22.5M16 16l12 6.5" stroke="${C.sky}" stroke-width="1.1"/>`,
  styleShaded: `<path d="M16 3l12 6.5L16 16 4 9.5z" fill="${C.sky}"/><path d="M4 9.5L16 16v13L4 22.5z" fill="${C.blue}"/><path d="M28 9.5L16 16v13l12-6.5z" fill="${C.navy}"/>`,
  styleEdges: `<path d="M16 3l12 6.5L16 16 4 9.5z" fill="${C.sky}"/><path d="M4 9.5L16 16v13L4 22.5z" fill="${C.blue}"/><path d="M28 9.5L16 16v13l12-6.5z" fill="${C.navy}"/><path d="M16 3l12 6.5v13L16 29 4 22.5v-13zM16 16v13M16 16L4 9.5M16 16l12-6.5" fill="none" stroke="${C.white}" stroke-width="1.7" stroke-linejoin="round"/>`,
  styleXray: `<path d="M16 3l12 6.5v13L16 29 4 22.5v-13z" fill="${C.blue}" fill-opacity=".35" stroke="${C.sky}" stroke-width="1.8" stroke-linejoin="round"/><path d="M16 16v13M16 16L4 9.5M16 16l12-6.5" stroke="${C.white}" stroke-width="1.6"/><path d="M16 3v13M16 16L4 22.5M16 16l12 6.5" stroke="${C.sky}" stroke-width="1.1" stroke-dasharray="2.5 2"/>`,
  plan: `<rect x="3" y="3" width="26" height="26" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.4"/><path d="M16 4v7M16 21v7M4 16h7M21 16h7" stroke="${C.gray}" stroke-width="3"/>`
    + `<circle cx="16" cy="16" r="5.5" fill="none" stroke="${C.blue}" stroke-width="2.2"/><circle cx="16" cy="16" r="2.4" fill="${C.green}"/>`,
  regen: `<path d="M26 12a11 11 0 0 0-19-3" fill="none" stroke="${C.sky}" stroke-width="2.8"/><path d="M5 3v8h8z" fill="${C.blue}"/><path d="M6 20a11 11 0 0 0 19 3" fill="none" stroke="${C.green}" stroke-width="2.8"/><path d="M27 29v-8h-8z" fill="${C.dgreen}"/>`,
  help: `<circle cx="16" cy="16" r="13" fill="${C.blue}" stroke="${C.navy}" stroke-width="1.4"/><path d="M11.5 12.5a4.5 4.5 0 1 1 6.5 4c-1.4.8-2 1.6-2 3.2" fill="none" stroke="${C.white}" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="24.5" r="2" fill="${C.white}"/>`,
  selfcheck: `<path d="M16 3l11 4v8c0 7-5 12-11 14C10 27 5 22 5 15V7z" fill="${C.dgreen}" stroke="#1f6b39" stroke-width="1.4"/><path d="M10.5 16l4 4 7-8" fill="none" stroke="${C.white}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  report: `<path d="M4 5h24v16H14l-6 6v-6H4z" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.4" stroke-linejoin="round"/><path d="M16 8v7" stroke="${C.red}" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="18.5" r="1.8" fill="${C.red}"/>`,
  toolspace: `<rect x="3" y="3" width="26" height="26" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.4"/><rect x="3" y="3" width="5" height="26" fill="${C.blue}"/><path d="M11 8h3M13 8v15M13 13h4M13 18h4M13 23h4" stroke="${C.mid}" stroke-width="1.5" fill="none"/><rect x="17" y="11" width="8" height="4" fill="${C.yellow}"/><rect x="17" y="16" width="8" height="4" fill="${C.green}"/><rect x="17" y="21" width="8" height="4" fill="${C.sky}"/>`,
  panorama: `<rect x="2" y="6" width="28" height="20" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.4"/><rect x="2" y="6" width="28" height="5" fill="${C.blue}"/><path d="M2 16h28M2 21h28M12 11v15" stroke="#aeb8c3" stroke-width="1.2"/><circle cx="7" cy="18.5" r="1.8" fill="${C.green}"/><circle cx="7" cy="23.5" r="1.8" fill="${C.red}"/>`,
  settings: `<path d="M16 9.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z" fill="none" stroke="${C.gray}" stroke-width="6" stroke-dasharray="3.4 1.7"/><circle cx="16" cy="16" r="8" fill="none" stroke="${C.gray}" stroke-width="2.6"/><circle cx="16" cy="16" r="3" fill="${C.blue}"/>`,
  deleteOption: `${sheet()}<path d="M12 14l9 9M21 14l-9 9" stroke="${C.red}" stroke-width="3" stroke-linecap="round"/>`,
  roundabout: roundabout(),
  // ---- the Draw commands
  line2: `<path d="M6 26L26 6" stroke="${C.white}" stroke-width="2.6"/>${node(6, 26)}${node(26, 6)}`,
  poly3d: `<path d="M5 24V14M14 27V10M22 25V13M28 23V5" stroke="${C.mid}" stroke-width="1.4" stroke-dasharray="2 2"/><path d="M5 14l9-4 8 3 6-8" fill="none" stroke="${C.sky}" stroke-width="2.6" stroke-linejoin="round"/>${node(5, 14)}${node(14, 10)}${node(22, 13)}${node(28, 5)}`,
  featureLine: `<path d="M2 28l8-6 9 2 11-8v12z" fill="${C.green}" fill-opacity=".35"/><path d="M2 22c5-9 9 1 14-6s8-6 14-11" fill="none" stroke="${C.green}" stroke-width="3" stroke-linecap="round"/>${node(16, 16)}`,
  rect: `<rect x="5" y="8" width="22" height="16" fill="none" stroke="${C.white}" stroke-width="2.4"/>${node(5, 24)}${node(27, 8)}`,
  polygon: `<path d="M16 4l11.4 8.3-4.3 13.4H8.9L4.6 12.3z" fill="none" stroke="${C.white}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="16" cy="16" r="2" fill="${C.blue}"/>`,
  arc: `<path d="M4 25C5 12 14 5 27 6" fill="none" stroke="${C.white}" stroke-width="2.6"/>${node(4, 25)}${node(11.5, 11)}${node(27, 6)}`,
  circle: `<circle cx="16" cy="16" r="11.5" fill="none" stroke="${C.white}" stroke-width="2.4"/><path d="M16 16l8-8" stroke="${C.sky}" stroke-width="1.8"/>${node(16, 16)}`,
  text: `<path d="M5 27L14.5 5h3L27 27h-4.6l-2-5h-8.9l-2 5zM13 18h6l-3-7.8z" fill="${C.white}"/>`,
  divide: `<path d="M3 24L29 8" stroke="${C.white}" stroke-width="2.4"/><path d="M7 16.5l5 5M12 16.5l-5 5M13.5 12.5l5 5M18.5 12.5l-5 5M20 8.5l5 5M25 8.5l-5 5" stroke="${C.yellow}" stroke-width="2"/>`,

  // ---- the Modify commands: what is there in white, what the command makes in blue, what goes in red
  copy: `<circle cx="11" cy="20" r="7.5" fill="none" stroke="${C.white}" stroke-width="2.4"/><circle cx="21" cy="12" r="7.5" fill="none" stroke="${C.sky}" stroke-width="2.4"/>`,
  scale: `<rect x="4" y="16" width="12" height="12" fill="none" stroke="${C.white}" stroke-width="2.4"/><path d="M4 12V4h24v24h-8" fill="none" stroke="${C.sky}" stroke-width="2.4"/><path d="M15 17l8-8M23 9v6M23 9h-6" stroke="${C.yellow}" stroke-width="2" fill="none"/>`,
  mirror: `<path d="M16 3v26" stroke="${C.yellow}" stroke-width="1.8" stroke-dasharray="4 2.5"/><path d="M12 7v18H3z" fill="none" stroke="${C.white}" stroke-width="2.2" stroke-linejoin="round"/><path d="M20 7v18h9z" fill="${C.blue}" fill-opacity=".45" stroke="${C.sky}" stroke-width="2.2" stroke-linejoin="round"/>`,
  stretch: `<path d="M16 9H4v14h12" fill="none" stroke="${C.white}" stroke-width="2.4"/><path d="M16 9h8v14h-8" fill="none" stroke="${C.sky}" stroke-width="2.4" stroke-dasharray="3 2.4"/><path d="M13 16h15M23.5 11.5L28.5 16l-5 4.5" fill="none" stroke="${C.yellow}" stroke-width="2.2"/>`,
  offset: `<path d="M4 28C5 14 13 6 28 5" fill="none" stroke="${C.white}" stroke-width="2.6"/><path d="M13 28c1-8 6-13 15-14" fill="none" stroke="${C.sky}" stroke-width="2.6"/><path d="M10 12.5l5.5 5.5M15.5 13.5V18H11" stroke="${C.yellow}" stroke-width="1.8" fill="none"/>`,
  trim: `<path d="M20 2v28" stroke="${C.sky}" stroke-width="2.4"/><path d="M2 19h18" stroke="${C.white}" stroke-width="2.6"/><path d="M22 19h8" stroke="${C.red}" stroke-width="2.4" stroke-dasharray="3 2"/><path d="M23.5 9l5 5M28.5 9l-5 5" stroke="${C.red}" stroke-width="2"/>`,
  extend: `<path d="M27 2v28" stroke="${C.sky}" stroke-width="2.4"/><path d="M2 16h11" stroke="${C.white}" stroke-width="2.6"/><path d="M13 16h11M19.5 11.5L24.5 16l-5 4.5" fill="none" stroke="${C.yellow}" stroke-width="2.2"/>`,
  fillet: `<path d="M4 6h10M27 29V18" stroke="${C.white}" stroke-width="2.6"/><path d="M14 6a13 12 0 0 1 13 12" fill="none" stroke="${C.sky}" stroke-width="2.8"/><path d="M17 6h10v9" fill="none" stroke="${C.mid}" stroke-width="1.4" stroke-dasharray="2.5 2"/>`,
  break: `<path d="M3 25L12 18M20 12l9-7" stroke="${C.white}" stroke-width="2.8"/><path d="M10 13l5 7M17 9l5 7" stroke="${C.yellow}" stroke-width="2"/>`,
  explode: `<path d="M12 4H4v8M20 4h8v8M12 28H4v-8M20 28h8v-8" fill="none" stroke="${C.white}" stroke-width="2.4"/><path d="M16 9l1.8 4.4L22.5 12l-2.2 4 3.7 2.6-4.6.4.4 4.6-3.8-3-3.8 3 .4-4.6-4.6-.4 3.7-2.6-2.2-4 4.7 1.4z" fill="${C.orange}"/>`,
  join: `<path d="M3 23l9-9" stroke="${C.white}" stroke-width="2.8"/><path d="M29 23l-9-9" stroke="${C.white}" stroke-width="2.8"/><path d="M12 14l4-4 4 4" fill="none" stroke="${C.sky}" stroke-width="2.8"/><circle cx="16" cy="10" r="4" fill="none" stroke="${C.yellow}" stroke-width="2"/>`,
  pedit: `<path d="M3 25l7-12 8 6 5-9" fill="none" stroke="${C.white}" stroke-width="2.4" stroke-linejoin="round"/>${node(10, 13)}${node(18, 19)}<path d="M20 25l8-8 3 3-8 8-4 1z" fill="${C.yellow}" stroke="#b9902a"/>`,
  reverse: `<path d="M4 10h20M19 5l5.5 5-5.5 5" fill="none" stroke="${C.mid}" stroke-width="2.4"/><path d="M28 22H8M13 17l-5.5 5 5.5 5" fill="none" stroke="${C.sky}" stroke-width="2.6"/>`,

  // ---- the clipboard
  paste: `<rect x="4" y="5" width="19" height="24" rx="1.5" fill="${C.brown}" stroke="#7d5530" stroke-width="1.3"/><rect x="9" y="2.5" width="9" height="5.5" rx="1" fill="${C.gray}" stroke="${C.mid}"/><path d="M12 12h11l5 5v12H12z" fill="${C.white}" stroke="${C.mid}" stroke-width="1.3"/><path d="M15 19h8M15 22h10M15 25h7" stroke="${C.mid}" stroke-width="1.5"/>`,
  cutclip: `<path d="M9 3l10 17M23 3L13 20" stroke="${C.gray}" stroke-width="2.6" stroke-linecap="round"/><circle cx="9.5" cy="24" r="4.2" fill="none" stroke="${C.red}" stroke-width="2.6"/><circle cx="22.5" cy="24" r="4.2" fill="none" stroke="${C.red}" stroke-width="2.6"/>`,
  copyclip: `<path d="M4 3h11l5 5v14H4z" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.3"/><path d="M12 10h11l5 5v14H12z" fill="${C.white}" stroke="${C.mid}" stroke-width="1.3"/><path d="M15 18h9M15 21.5h9M15 25h6" stroke="${C.blue}" stroke-width="1.6"/>`,
  matchProp: `<path d="M19 3l9 9-6 4-7-7z" fill="${C.brown}" stroke="#7d5530" stroke-width="1.2"/><path d="M14.5 9.5l7 7-3 4-8-8z" fill="${C.gray}" stroke="${C.mid}" stroke-width="1.2"/><path d="M10 13l8 8c-3 5-9 8-15 8 3-3 2-6 3-9s2-5 4-7z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1.2"/>`,

  // ---- Inquiry
  dist: `<path d="M4 6v20M28 6v20" stroke="${C.white}" stroke-width="2"/><path d="M5 16h22" stroke="${C.yellow}" stroke-width="2.2"/><path d="M5 16l6-3.5v7zM27 16l-6-3.5v7z" fill="${C.yellow}"/>`,
  area: `<path d="M4 24L9 6l14 2 5 15z" fill="${C.blue}" fill-opacity=".45" stroke="${C.sky}" stroke-width="2.2" stroke-linejoin="round"/><path d="M8 28h18M8 28l4-2.4v4.8zM26 28l-4-2.4v4.8z" stroke="${C.yellow}" stroke-width="1.4" fill="${C.yellow}"/>`,
  list: `${sheet()}<path d="M11 13h11M11 17h11M11 21h11M11 25h7" stroke="${C.blue}" stroke-width="1.8"/>`,
  id: `<path d="M12 3v26M3 20h26" stroke="${C.mid}" stroke-width="1.6"/><circle cx="12" cy="20" r="4" fill="none" stroke="${C.red}" stroke-width="2.2"/><path d="M18 6h11v8H18z" fill="${C.paper}" stroke="${C.mid}"/><path d="M20 9h7M20 11.5h5" stroke="${C.dark}" stroke-width="1.3"/>`,

  // ---- layers: the stack, and what is done to it
  layerOff: `${stack}${bulb('#5a6470')}`,
  layerOn: `${stack}${bulb(C.yellow)}`,
  layerIso: `<path d="M13 5l10 4.6-10 4.6L3 9.6z" fill="none" stroke="${C.mid}" stroke-width="1.5" stroke-dasharray="2.5 2"/><path d="M13 13l10 4.6-10 4.6-10-4.6z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1.2"/><path d="M3 24l10 4.6L23 24" fill="none" stroke="${C.mid}" stroke-width="1.5" stroke-dasharray="2.5 2"/>`,
  layerUniso: `${stack}<path d="M29 8a6 6 0 1 0 1 6" fill="none" stroke="${C.green}" stroke-width="2.4"/><path d="M31 5v7h-6z" fill="${C.green}"/>`,
  layerCurrent: `${stack}<path d="M18 10l4 4 8-9" fill="none" stroke="${C.green}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  layerMatch: `${stack}<path d="M18 7h12M18 12h12" stroke="${C.white}" stroke-width="2.6"/>`,

  project: `<path d="M3 7h10l3 3h13v17H3z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1.3"/><circle cx="16" cy="19" r="5" fill="none" stroke="${C.dark}" stroke-width="2"/>`,
  folder: `<path d="M3 8h10l3 3h13v16H3z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1.3"/>`,
  path: `<path d="M3 27C10 18 8 9 29 5" fill="none" stroke="${C.green}" stroke-width="3.2" stroke-linecap="round"/><circle cx="3.5" cy="26.5" r="2.5" fill="${C.yellow}"/>`,
  drive: `<path d="M4 29C4 17 10 12 24 12" fill="none" stroke="${C.gray}" stroke-width="2" stroke-dasharray="3 2.4"/><path d="M22 6l8 6-8 6z" fill="${C.green}" stroke="${C.dgreen}" stroke-width="1.2" stroke-linejoin="round"/><g transform="rotate(-52 10 18)"><rect x="2" y="14" width="12" height="8" fill="${C.sky}" stroke="${C.navy}" stroke-width="1.3"/><rect x="15" y="14.5" width="5" height="7" fill="${C.blue}" stroke="${C.navy}" stroke-width="1.3"/></g>`,
  truck: `<rect x="2" y="9" width="17" height="13" fill="${C.sky}" stroke="${C.navy}" stroke-width="1.3"/><path d="M19 13h6l4 5v4H19z" fill="${C.blue}" stroke="${C.navy}" stroke-width="1.3"/><rect x="21" y="14.5" width="4" height="3" fill="${C.white}"/><circle cx="8" cy="24" r="3" fill="${C.dark}" stroke="${C.gray}" stroke-width="1.4"/><circle cx="24" cy="24" r="3" fill="${C.dark}" stroke="${C.gray}" stroke-width="1.4"/>`,
  grid: `<path d="M4 8h24M4 16h24M4 24h24M8 4v24M16 4v24M24 4v24" stroke="${C.gray}" stroke-width="1.6"/>`,
  snap: `<path d="M8 8h0M16 8h0M24 8h0M8 16h0M24 16h0M8 24h0M16 24h0M24 24h0" stroke="${C.gray}" stroke-width="3.4" stroke-linecap="round"/><path d="M16 10v12M10 16h12" stroke="${C.sky}" stroke-width="2.4"/>`,
  ortho: `<path d="M8 4v20h20" fill="none" stroke="${C.gray}" stroke-width="3"/><path d="M8 17h7v7" fill="none" stroke="${C.green}" stroke-width="2"/>`,
  polar: `<circle cx="16" cy="16" r="12" fill="none" stroke="${C.gray}" stroke-width="1.6" stroke-dasharray="2.5 2.5"/><path d="M16 16L28 9" stroke="${C.green}" stroke-width="2.4"/><path d="M16 16h12" stroke="${C.gray}" stroke-width="1.6"/><circle cx="16" cy="16" r="2.2" fill="${C.white}"/>`,
  osnap: `<rect x="9" y="9" width="14" height="14" fill="none" stroke="${C.yellow}" stroke-width="2.6"/><path d="M16 3v6M16 23v6M3 16h6M23 16h6" stroke="${C.gray}" stroke-width="1.6"/>`,
  dyn: `<path d="M5 27V5l17 13-8 1z" fill="${C.white}" stroke="${C.dark}" stroke-width="1.3" stroke-linejoin="round"/><rect x="16" y="20" width="14" height="9" fill="${C.blue}" stroke="${C.sky}"/><path d="M19 24.5h8" stroke="${C.white}" stroke-width="1.6"/>`,
  bulbOn: `<path d="M16 3a8.5 8.5 0 0 0-5 15.4V22h10v-3.6A8.5 8.5 0 0 0 16 3z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1.4"/><rect x="11.5" y="23" width="9" height="5" rx="1" fill="${C.gray}"/>`,
  bulbOff: `<path d="M16 3a8.5 8.5 0 0 0-5 15.4V22h10v-3.6A8.5 8.5 0 0 0 16 3z" fill="#4c6178" stroke="#7d93aa" stroke-width="1.4"/><rect x="11.5" y="23" width="9" height="5" rx="1" fill="${C.mid}"/>`,
  pass: `<circle cx="16" cy="16" r="13" fill="#2fae5c"/><path d="M9.5 16.5l4.5 4.5 8.5-9.5" fill="none" stroke="${C.white}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  warn: `<path d="M16 3l14 25H2z" fill="#f2c200" stroke="#a88600" stroke-width="1.2" stroke-linejoin="round"/><path d="M16 11v8" stroke="#2b2b2b" stroke-width="3.4" stroke-linecap="round"/><circle cx="16" cy="23.5" r="2" fill="#2b2b2b"/>`,
  fail: `<circle cx="16" cy="16" r="13" fill="#e0443a"/><path d="M10.5 10.5l11 11M21.5 10.5l-11 11" stroke="${C.white}" stroke-width="3.6" stroke-linecap="round"/>`,
  info: `<circle cx="16" cy="16" r="13" fill="#3d8ee0"/><circle cx="16" cy="9.5" r="2.2" fill="${C.white}"/><path d="M16 14v10" stroke="${C.white}" stroke-width="3.6" stroke-linecap="round"/>`,
  close: `<path d="M8 8l16 16M24 8L8 24" stroke="${C.gray}" stroke-width="3" stroke-linecap="round"/>`,
  caretDown: `<path d="M8 12h16l-8 9z" fill="${C.gray}"/>`,
  caretUp: `<path d="M8 21h16l-8-9z" fill="${C.gray}"/>`,
  caretLeft: `<path d="M20 8v16l-9-8z" fill="${C.gray}"/>`,
  tick: `<path d="M6 17l7 7L26 8" fill="none" stroke="${C.green}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
  layerNew: `<path d="M3 13l12-6 12 6-12 6z" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.4" stroke-linejoin="round"/><path d="M3 18l12 6 5-2.5" fill="none" stroke="${C.gray}" stroke-width="2" stroke-linejoin="round"/><path d="M25 18v10M20 23h10" stroke="${C.green}" stroke-width="3.2" stroke-linecap="round"/>`,
  layerDelete: `<path d="M3 13l12-6 12 6-12 6z" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.4" stroke-linejoin="round"/><path d="M3 18l12 6 4-2" fill="none" stroke="${C.gray}" stroke-width="2" stroke-linejoin="round"/><path d="M21 19l8 8M29 19l-8 8" stroke="${C.red}" stroke-width="3.2" stroke-linecap="round"/>`,
  quickSelect: `<path d="M4 3v18l5-5 3 7 3.4-1.5-3.2-7H19z" fill="${C.white}" stroke="${C.dark}" stroke-width="1.2" stroke-linejoin="round"/><path d="M17 20h12l-4.5 5v5l-3-2v-3z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1.2" stroke-linejoin="round"/>`,
  pickAdd: `<path d="M4 3v18l5-5 3 7 3.4-1.5-3.2-7H19z" fill="${C.white}" stroke="${C.dark}" stroke-width="1.2" stroke-linejoin="round"/><path d="M24 18v11M18.5 23.5h11" stroke="${C.green}" stroke-width="3" stroke-linecap="round"/>`,
  caretRight: `<path d="M12 8v16l9-8z" fill="${C.gray}"/>`,
  plus: `<path d="M16 6v20M6 16h20" stroke="${C.gray}" stroke-width="3.2" stroke-linecap="round"/>`,
  select: `<path d="M7 4v22l6-6 4 9 4-2-4-9h8z" fill="${C.white}" stroke="${C.dark}" stroke-width="1.4" stroke-linejoin="round"/>`,
  cmd: `<path d="M4 9l7 7-7 7" fill="none" stroke="${C.gray}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 24h14" stroke="${C.gray}" stroke-width="3" stroke-linecap="round"/>`,
  model: `<rect x="3" y="5" width="26" height="22" fill="none" stroke="${C.gray}" stroke-width="2"/><path d="M8 22l8-12 8 12" fill="none" stroke="${C.sky}" stroke-width="2"/>`,
  layout: `<rect x="6" y="3" width="20" height="26" fill="${C.paper}" stroke="${C.mid}" stroke-width="1.4"/><rect x="9" y="6" width="14" height="13" fill="none" stroke="${C.blue}" stroke-width="1.4"/><path d="M9 23h14M9 26h8" stroke="${C.mid}" stroke-width="1.4"/>`,
  // Objects (Draw panel): a point with its cross, a line through its points, ground as triangles with a contour, a level mark.
  point: `<circle cx="13" cy="19" r="6" fill="none" stroke="${C.yellow}" stroke-width="2.6"/><path d="M13 9v20M3 19h20" stroke="${C.yellow}" stroke-width="2"/><rect x="18" y="3" width="12" height="8" rx="1" fill="${C.blue}"/><path d="M20.5 7h7" stroke="${C.white}" stroke-width="1.6"/>`,
  line: `<path d="M4 26L11 9l9 12 8-16" fill="none" stroke="${C.yellow}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/><rect x="1.5" y="23.5" width="5" height="5" fill="${C.blue}" stroke="${C.navy}"/><rect x="8.5" y="6.5" width="5" height="5" fill="${C.blue}" stroke="${C.navy}"/><rect x="17.5" y="18.5" width="5" height="5" fill="${C.blue}" stroke="${C.navy}"/><rect x="25.5" y="2.5" width="5" height="5" fill="${C.blue}" stroke="${C.navy}"/>`,
  surface: `<path d="M3 26L8 6l12 3 9-2v19z" fill="${C.brown}" fill-opacity=".35" stroke="${C.sky}" stroke-width="1.8" stroke-linejoin="round"/><path d="M8 6l4 20M20 9L12 26M20 9l9 17M20 9l-8 17" stroke="${C.gray}" stroke-width="1.1"/><path d="M4 21c5-3 9 1 14-1.5s8-5 11-5" fill="none" stroke="${C.orange}" stroke-width="2.4" stroke-linecap="round"/>`,
  grading: `<path d="M2 24c5-5 9 1 15-3s8-6 13-6v15H2z" fill="${C.brown}" fill-opacity=".5" stroke="${C.brown}" stroke-width="1.4" stroke-linejoin="round"/><path d="M3 20L22 14" stroke="${C.white}" stroke-width="3.6" stroke-linecap="round"/><path d="M12 13V3M8.5 6.5L12 2.5l3.5 4" fill="none" stroke="${C.green}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M25 3v9M21.8 9L25 12.5 28.2 9" fill="none" stroke="${C.orange}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  level: `<path d="M3 23h18" stroke="${C.gray}" stroke-width="2.2"/><path d="M6 13h12l-6 9z" fill="${C.yellow}" stroke="#b9902a" stroke-width="1.2" stroke-linejoin="round"/><path d="M26 28V5" stroke="${C.green}" stroke-width="2.6"/><path d="M21.5 10l4.5-5.5 4.5 5.5M21.5 23l4.5 5.5 4.5-5.5" fill="none" stroke="${C.green}" stroke-width="2.4" stroke-linejoin="round"/>`,
};

/** The SVG text of an icon at a size in px (16 or 32 usually). Unknown names draw an empty square. */
export function icon(name, size = 16) {
  const body = ICONS[name] || `<rect x="4" y="4" width="24" height="24" fill="none" stroke="${C.mid}" stroke-width="2"/>`;
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true" focusable="false">${body}</svg>`;
}
