// A small site as the files she brings: the same ground, two roads that cross and a few points as LandXML, as a point file and as
// a base drawing. Made here so the page's tests and the browser's open the same ones.
//   const f = siteFiles(X, Y);   f.xml  f.csv  f.dxf (each text)   f.roads: [{ name, bearing }]   f.corner(i): of the property line
//   dxfText({ header, layers: [[name, color, flags]], blocks, entities })   entity(type, layer, codes and values...)
const pairs = (list) => list.map((v, i) => (i % 2 ? String(v) : String(v).padStart(3))).join('\n');
export const dxfText = ({ header = [9, '$ACADVER', 1, 'AC1032', 9, '$INSUNITS', 70, 2], layers = [], entities = [] }) => `${pairs([0, 'SECTION', 2, 'HEADER', ...header, 0, 'ENDSEC',
  0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, layers.length, ...layers.flatMap(([name, c, f = 0]) => [0, 'LAYER', 100, 'AcDbLayerTableRecord', 2, name, 70, f, 62, c, 6, 'Continuous']), 0, 'ENDTAB', 0, 'ENDSEC',
  0, 'SECTION', 2, 'ENTITIES', ...entities.flat(), 0, 'ENDSEC', 0, 'EOF'])}\n`;
export const entity = (type, layer, ...codes) => [0, type, 8, layer, ...codes];
const poly = (layer, pts, closed = false) => entity('LWPOLYLINE', layer, 100, 'AcDbPolyline', 90, pts.length, 70, closed ? 1 : 0, ...pts.flatMap(([x, y]) => [10, x, 20, y]));

const ROADS = [{ name: 'Lake Wohlford Rd', bearing: 74 }, { name: 'Oak Hill Dr', bearing: 4 }];
const way = (bearing) => { const b = (bearing * Math.PI) / 180; return { x: Math.sin(b), y: Math.cos(b) }; };
const r3 = (v) => Math.round(v * 1000) / 1000;

export function siteFiles(X, Y) {
  const level = (x, y) => r3(620 + 0.02 * (x - X) - 0.01 * (y - Y) + 1.5 * Math.sin((x - X) / 90));
  const at = (road, d, side = 0) => { const u = way(road.bearing); return { x: r3(X + d * u.x + side * u.y), y: r3(Y + d * u.y - side * u.x) }; };
  const grid = [];
  for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) grid.push([X + i * 50, Y + j * 50]);
  const box = [[-380, -380], [380, -380], [380, 380], [-380, 380]].map(([x, y]) => [X + x, Y + y]);
  const pt = (p) => `${p.y} ${p.x}`;
  const xml = `<?xml version="1.0"?>
<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2" date="2026-12-22" time="09:00:00">
<Units><Imperial areaUnit="squareFoot" linearUnit="USSurveyFoot" volumeUnit="cubicYard" temperatureUnit="fahrenheit" pressureUnit="inHG"/></Units>
<CoordinateSystem epsgCode="2230"/><Application name="Survey" version="3"/>
<Surfaces><Surface name="EG"><Definition surfType="TIN"><Pnts>${grid.map(([x, y], i) => `<P id="${i + 1}">${y} ${x} ${level(x, y)}</P>`).join('')}</Pnts><Faces>${grid.map((_, k) => k).filter((k) => k % 17 < 16 && k < 272).map((k) => `<F>${k + 1} ${k + 2} ${k + 19}</F><F>${k + 1} ${k + 19} ${k + 18}</F>`).join('')}</Faces></Definition></Surface></Surfaces>
<Alignments>${ROADS.map((r) => `<Alignment name="${r.name}" length="1200" staStart="1000"><CoordGeom><Line><Start>${pt(at(r, -600))}</Start><End>${pt(at(r, 600))}</End></Line></CoordGeom></Alignment>`).join('')}</Alignments>
<CgPoints>${[1, 2, 3, 4].map((i) => { const p = at(ROADS[0], i * 80, 14); return `<CgPoint name="${100 + i}" code="EP">${pt(p)} ${level(p.x, p.y)}</CgPoint>`; }).join('')}</CgPoints>
</LandXML>`;
  const csv = `${grid.map(([x, y], i) => `${i + 1},${y},${x},${level(x, y)},GND`).join('\n')}\n`;
  const dxf = dxfText({
    layers: [['0', 7], ['V-ROAD-CNTR', 1], ['V-ROAD-EDGE', 3], ['V-PROP-ROW', 6], ['V-TOPO-MINR', 8], ['V-ANNO-TEXT', 7], ['X-OFF', -2]],
    entities: [
      ...ROADS.map((r) => { const a = at(r, -600), b = at(r, 600); return entity('LINE', 'V-ROAD-CNTR', 10, a.x, 20, a.y, 11, b.x, 21, b.y); }),
      ...ROADS.flatMap((r) => [-12, 12].map((o) => { const a = at(r, 90, o), b = at(r, 600, o); return entity('LINE', 'V-ROAD-EDGE', 10, a.x, 20, a.y, 11, b.x, 21, b.y); })),
      poly('V-PROP-ROW', box, true),
      // Contours that cross both roads, one of them 299 ft out along the first.
      ...[-420, -210, 299, 420].map((d) => poly('V-TOPO-MINR', Array.from({ length: 21 }, (_, i) => { const p = at(ROADS[0], d, (i - 10) * 40); return [r3(p.x + 3 * Math.sin(i - 10)), p.y]; }))),
      entity('TEXT', 'V-ANNO-TEXT', 10, X + 40, 20, Y + 200, 40, 6, 1, 'OAK HILL DR'),
      entity('LINE', 'X-OFF', 10, X - 100, 20, Y - 100, 11, X + 100, 21, Y - 100),
    ],
  });
  return { xml, csv, dxf, roads: ROADS, corner: (i) => ({ x: box[i][0], y: box[i][1] }), on: at };
}
