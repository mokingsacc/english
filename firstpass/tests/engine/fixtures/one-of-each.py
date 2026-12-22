# Makes tests/engine/fixtures/one-of-each.dxf and .json with ezdxf 1.4.5: one of every entity the reader takes, each on a layer of
# its own, and what ezdxf says each comes to (the length of its lines, its box, its texts). Run by hand: python one-of-each.py out.dxf out.json;
# the kept drawing has its CLASSES and OBJECTS sections taken out, and its numbers rounded.
import json, math, sys
import ezdxf
from ezdxf import disassemble, bbox
from ezdxf.math import Vec3, Matrix44
from ezdxf.enums import TextEntityAlignment
out, facts = sys.argv[1], sys.argv[2]
doc = ezdxf.new('R2018', setup=True)
doc.header['$INSUNITS'] = 2
msp = doc.modelspace()
X, Y = 6638900.0, 1987300.0
made = []
def on(name, color=7):
    doc.layers.add(name, color=color); made.append(name); return {'layer': name}
msp.add_line((X, Y, 1), (X+100, Y+50, 3), on('LINE', 1))
msp.add_circle((X+10, Y+10), 25, on('CIRCLE', 2))
msp.add_arc((X, Y), 40, 30, 300, dxfattribs=on('ARC'))
msp.add_arc((-X, Y), 40, 30, 120, dxfattribs={**on('ARC-UNDER'), 'extrusion': (0,0,-1)})
msp.add_ellipse((X, Y), (60, 20), 0.4, 0.3, 4.0, on('ELLIPSE'))
msp.add_ellipse((X+5, Y), (30, 0), 0.5, dxfattribs=on('ELLIPSE-WHOLE'))
msp.add_spline(dxfattribs=on('SPLINE')).control_points = [(X,Y,0),(X+20,Y+40,0),(X+60,Y-20,0),(X+90,Y+10,0),(X+120,Y+60,0)]
msp.add_open_spline([(X,Y,0),(X+20,Y+40,0),(X+60,Y-20,0),(X+90,Y+10,0),(X+120,Y+60,0)], degree=3, dxfattribs=on('SPLINE-OPEN'))
msp.add_rational_spline([(X,Y),(X+50,Y+80),(X+100,Y)], [1, 3, 1], degree=2, dxfattribs=on('SPLINE-RATIONAL'))
msp.add_lwpolyline([(X,Y,0,0,0),(X+50,Y,0,0,0.6),(X+90,Y+40,0,0,-0.4),(X+20,Y+70,0,0,0)], close=True, dxfattribs={**on('LWPOLYLINE'), 'elevation': 7})
msp.add_polyline2d([(X,Y),(X+30,Y+5),(X+60,Y+40)], dxfattribs=on('POLYLINE2D'))
msp.add_polyline3d([(X,Y,1),(X+30,Y+5,2),(X+60,Y+40,3)], dxfattribs=on('POLYLINE3D'))
mesh = msp.add_polymesh((3, 3), dxfattribs=on('POLYMESH'))
for i in range(3):
    for j in range(3): mesh.set_mesh_vertex((i, j), (X+i*10, Y+j*10, i+j))
pf = msp.add_polyface(on('POLYFACE')); pf.append_face([(X,Y,0),(X+10,Y,0),(X+10,Y+10,2),(X,Y+10,2)])
msp.add_solid([(X,Y),(X+10,Y),(X,Y+10),(X+12,Y+10)], on('SOLID'))
msp.add_3dface([(X,Y,1),(X+10,Y,2),(X+10,Y+10,3),(X,Y+10,4)], on('3DFACE'))
h = msp.add_hatch(color=3, dxfattribs=on('HATCH-POLY')); h.paths.add_polyline_path([(X,Y,0.5),(X+40,Y,0),(X+40,Y+30,0)], is_closed=True)
h = msp.add_hatch(color=3, dxfattribs=on('HATCH-EDGE')); e = h.paths.add_edge_path(); e.add_line((X,Y),(X+30,Y)); e.add_arc((X+30,Y+15), 15, -90, 90, True); e.add_line((X+30,Y+30),(X,Y+30)); e.add_arc((X,Y+15), 15, 90, 270, True)
h = msp.add_hatch(color=3, dxfattribs=on('HATCH-CW')); e = h.paths.add_edge_path(); e.add_line((X,Y),(X+30,Y)); e.add_arc((X+30,Y+15), 15, 90, 270, False); e.add_line((X+30,Y+30),(X,Y+30)); e.add_line((X,Y+30),(X,Y))
b = doc.blocks.new('INNER', base_point=(5, 5)); b.add_line((0,0),(10,0)); b.add_lwpolyline([(0,0,0,0,1),(10,0,0,0,1)], close=True); b.add_circle((5,5), 3)
o = doc.blocks.new('OUTER'); o.add_blockref('INNER', (20, 0), {'rotation': 30, 'xscale': 2, 'yscale': 2}); o.add_line((0,0),(20,0)); o.add_text('In a block', height=2, dxfattribs={'insert': (3, 3)})
msp.add_blockref('OUTER', (X, Y), {**on('INSERT'), 'rotation': 45})
msp.add_blockref('OUTER', (X, Y), {**on('INSERT-MIRROR'), 'rotation': 20, 'xscale': -1})
msp.add_blockref('OUTER', (X, Y), {**on('INSERT-UNEVEN'), 'rotation': 20, 'xscale': 3, 'yscale': 1})
msp.add_blockref('INNER', (X, Y), {**on('INSERT-ARRAY'), 'rotation': 10, 'column_count': 3, 'row_count': 2, 'column_spacing': 30, 'row_spacing': 25})
msp.add_blockref('INNER', (-X, Y), {**on('INSERT-UNDER'), 'rotation': 10, 'extrusion': (0,0,-1)})
msp.add_leader([(X,Y),(X+20,Y+20),(X+40,Y+20)], dxfattribs=on('LEADER'))
d = msp.add_linear_dim(base=(X, Y+30), p1=(X, Y), p2=(X+80, Y+5), dxfattribs=on('DIMENSION')); d.render()
msp.add_text('Right of way', height=4, rotation=30, dxfattribs=on('TEXT')).set_placement((X+7, Y+9))
msp.add_text('MID', height=4, rotation=90, dxfattribs=on('TEXT-MIDDLE')).set_placement((X+7, Y+9), align=TextEntityAlignment.MIDDLE_CENTER)
msp.add_mtext('{\\fArial|b1;First} line\\PSecond %%c12', {**on('MTEXT'), 'char_height': 3, 'attachment_point': 5, 'rotation': 15, 'insert': (X, Y)})
from ezdxf.render import mleader
from ezdxf.math import Vec2
ml = msp.add_multileader_mtext('Standard', dxfattribs=on('MLEADER'))
ml.set_content('A note\\Pin two lines', char_height=3)
ml.add_leader_line(mleader.ConnectionSide.left, [Vec2(X-40, Y-30)])
ml.build(insert=Vec2(X+50, Y+40))
doc.saveas(out)
res = {}
for name in made:
    ents = [e for e in msp if e.dxf.layer == name]
    L = 0.0; bb = [1e99, 1e99, -1e99, -1e99]; texts = []
    for e in disassemble.recursive_decompose(ents):
        t = e.dxftype()
        if t in ('TEXT', 'MTEXT', 'ATTRIB'):
            texts.append({'type': t, 'x': e.dxf.insert.x, 'y': e.dxf.insert.y, 'rot': (e.dxf.rotation if e.dxf.hasattr('rotation') else 0), 'h': e.dxf.height if t != 'MTEXT' else e.dxf.char_height})
            continue
        if t == 'POINT': continue
        for prim in disassemble.to_primitives([e], max_flattening_distance=0.0005):
            if prim.is_empty: continue
            paths = []
            if prim.path is not None: paths = prim.path.sub_paths() if prim.path.has_sub_paths else [prim.path]
            if prim.path is not None:
                for p in paths:
                    v = list(p.flattening(0.0005, segments=16))
                    L += sum(math.hypot(b.x-a.x, b.y-a.y) for a, b in zip(v, v[1:]))
                    for q in v: bb = [min(bb[0], q.x), min(bb[1], q.y), max(bb[2], q.x), max(bb[3], q.y)]
            else:
                for q in prim.vertices(): bb = [min(bb[0], q.x), min(bb[1], q.y), max(bb[2], q.x), max(bb[3], q.y)]
                L = None if L is None else L
                if t in ('POLYLINE',): L = -1
    res[name] = {'length': L, 'box': bb, 'texts': texts}
json.dump(res, open(facts, 'w'), indent=1)
print(len(made), 'layers')
