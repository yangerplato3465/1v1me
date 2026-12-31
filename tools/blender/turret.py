"""
The lane turret, built from code like the champions (see champkit.py):

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      -P tools/blender/turret.py -- --out public/models/turret.glb --blend art/turret.blend

A masonry tower on a stepped plinth, four buttresses, a banner on each side between them, and a
crown whose claws hold a floating crystal. 1 m here is 100 units in the game, so its radius and
height match the turret in src/sim/defs.ts and theme.ts.

Nodes the game looks for (src/client/three/turretModel.ts):
  pedestal          always there
  tower             gone once the turret is destroyed
  rubble            only there once it is
  crystal, shards   turned about their own origin, the crystal's center
Materials 'Team' (cloth) and 'Glow' (crystal and runes) take the team's colors.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import champkit as ck
from champkit import *

OPTS = ck.cli()
ck.reset()
rnd = random.Random(11)

ck.material('Stone', '#a9b0b4', rough=0.9)
ck.material('StoneDark', '#666f7a', rough=0.92)
ck.material('Trim', '#d8a848', rough=0.42, metal=0.25)
ck.material('Team', '#3d7be0', rough=0.8)
ck.material('Glow', '#8fd0ff', rough=0.2, emit=1.0)

TOP = 4.5
CRYSTAL_Z = 4.04
T8 = math.tan(PI / 8)


def spot(phi, r, side=0.0, z=0.0):
    """r out from the axis toward phi (0 is the front, -Y), `side` across, z up."""
    return V((math.sin(phi) * r + math.cos(phi) * side, -math.cos(phi) * r + math.sin(phi) * side, z))


def octa(profile, seg=3, bm=None):
    """An eight-sided body with flat sides to the front, back, left, right and between. profile:
    (distance from the axis to the middle of a side, z). Each side is cut into `seg` for the baked light."""
    bm = bm or bmesh.new()
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new(spot(k * PI / 4, r, (2 * s / seg - 1) * r * T8, z)) for k in range(8) for s in range(seg)])
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def hexa(pts):
    """A solid from 8 corners: four around the bottom, then the four above them."""
    bm = bmesh.new()
    v = [bm.verts.new(p) for p in pts]
    for f in ((0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        bm.faces.new([v[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def block(phi, s0, s1, r0, r1, z0, z1, depth=0.2, bevel=0.028, shade=1.0):
    """One stone of a course: from s0 to s1 (-1..1) across the side facing phi, leaning from r0 to r1."""
    pts = []
    for r, z in ((r0, z0), (r1, z1)):
        for q, s in ((r, s0), (r, s1), (r - depth, s1), (r - depth, s0)):
            pts.append(spot(phi, q, s * q * T8, z))
    bm = ck.bevel_edges(hexa(pts), bevel, seg=1)
    warm = rnd.uniform(-0.03, 0.03)
    return ck.tint(bm, lambda co, n: (shade * (1 + warm), shade, shade * (1 - warm)))


def fin(phi, outline, width, bevel=0.03):
    """An upright slab standing out toward phi. outline: (distance from the axis, z), counterclockwise."""
    bm = bmesh.new()
    sides = [[bm.verts.new(spot(phi, r, s * width / 2, z)) for r, z in outline] for s in (-1, 1)]
    n = len(outline)
    bm.faces.new(sides[0])
    bm.faces.new(list(reversed(sides[1])))
    for i in range(n):
        bm.faces.new((sides[0][i], sides[0][(i + 1) % n], sides[1][(i + 1) % n], sides[1][i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return ck.bevel_edges(bm, bevel, seg=1) if bevel else bm


def girth(z):
    """How far the tower's sides are from its axis at height z."""
    u = clamp((z - 0.45) / 2.25)
    return 0.56 + 0.24 * (1 - u) ** 1.7


# ---------------------------------------------------------------- pedestal

steps = ck.bevel_edges(octa([(0.4, 0.0), (1.17, 0.0), (1.17, 0.17), (1.05, 0.19), (1.05, 0.36), (0.94, 0.38), (0.94, 0.47), (0.3, 0.47)]), 0.022, seg=1)
ck.part('steps', steps, 'StoneDark', sharp=32)
ck.part('stepline', octa([(1.052, 0.255), (1.068, 0.265), (1.068, 0.305), (1.052, 0.315)], seg=1), 'Trim', sharp=32)

# ---------------------------------------------------------------- tower

ck.part('core', octa([(girth(z) - 0.05, z) for z in (0.4, 1.0, 1.6, 2.2, 2.75)]), 'StoneDark', group='tower', sharp=32)
COURSES = 6
z0, zh = 0.46, (2.68 - 0.46) / COURSES
for j in range(COURSES):
    a, b = z0 + zh * j + 0.012, z0 + zh * (j + 1) - 0.012
    for k in range(8):
        cuts = [-1, 1] if (j + k) % 2 else [-1, rnd.uniform(-0.25, 0.25), 1]
        for s0, s1 in zip(cuts, cuts[1:]):
            push = rnd.uniform(-0.008, 0.014)
            gap = 0.018
            ck.part('stone', block(k * PI / 4, s0 + gap * (s0 > -1), s1 - gap * (s1 < 1), girth(a) + push, girth(b) + push, a, b, shade=rnd.uniform(0.84, 1.0)), 'Stone', group='tower', sharp=25)

for k in range(4):
    phi = PI / 4 + k * PI / 2
    rib = fin(phi, [(0.5, 0.44), (1.08, 0.44), (1.08, 0.72), (0.97, 0.84), (0.86, 1.45), (0.79, 2.15), (0.8, 2.5), (0.88, 2.78), (0.5, 2.78)], 0.27)
    ck.part('rib', ck.tint(rib, lambda co, n: 0.92), 'StoneDark', group='tower', sharp=25)
    # A shoe and a collar of gold on each, and a line of light up its back.
    ck.part('shoe', fin(phi, [(0.98, 0.70), (1.105, 0.70), (1.105, 0.76), (0.98, 0.90)], 0.31, 0.012), 'Trim', group='tower', sharp=25)
    ck.part('collar', fin(phi, [(0.6, 2.10), (0.83, 2.10), (0.83, 2.22), (0.6, 2.22)], 0.31, 0.014), 'Trim', group='tower', sharp=25)
    ck.part('vein', fin(phi, [(0.9, 0.98), (0.957, 0.98), (0.878, 1.45), (0.816, 2.0), (0.76, 2.0)], 0.07, 0), 'Glow', group='tower', flat=True)

# Banners between the buttresses, on a gold rod, cut to a point.
for k in range(4):
    phi = k * PI / 2
    ck.part('rod', ck.tube([spot(phi, 0.75, s, 2.52) for s in (-0.27, 0.27)], 0.028, n=6), 'Trim', group='tower', sharp=60)
    for s in (-0.27, 0.27):
        ck.part('knob', ck.ellipsoid(spot(phi, 0.75, s, 2.52), (0.05, 0.05, 0.05), u=6, v=4), 'Trim', group='tower')

    def cloth(w, z_top, z_side, z_tip, lift):
        rows = []
        for i in range(8):
            t = i / 7
            row = []
            for j in range(5):
                s = j / 2 - 1
                z = lerp(z_top, lerp(z_tip, z_side, abs(s)), t)
                wave = 0.022 * math.sin(t * 7 + s * 1.4 + k * 1.9) * t
                row.append(spot(phi, max(girth(z) + 0.055, 0.735 - 0.02 * t) + wave + lift, s * w, z))
            rows.append(row)
        return rows
    flag = ck.sheet(cloth(0.215, 2.52, 1.34, 1.08, 0.0), thickness=0.018)
    ck.part('banner', ck.tint(flag, lambda co, n: lerp(0.72, 1.0, smooth(1.1, 2.4, co.z))), 'Team', group='tower', sharp=60)
    # Its sign: a crystal between two claws.
    gem = [(0, 0.17), (0.075, 0.0), (0, -0.17), (-0.075, 0.0)]
    bm = bmesh.new()
    f = [bm.verts.new(spot(phi, 0.80, x, 1.93 + z)) for x, z in gem]
    mid = bm.verts.new(spot(phi, 0.825, 0, 1.93))
    for i in range(4):
        bm.faces.new((f[i], f[(i + 1) % 4], mid))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ck.part('sign', bm, 'Glow', group='tower', flat=True)
    for m in (-1, 1):
        ck.part('horn', ck.tube([spot(phi, 0.805, m * x, z) for x, z in ((0.03, 1.66), (0.12, 1.74), (0.15, 1.9), (0.11, 2.06))], [0.008, 0.02, 0.017, 0.005], n=4), 'Trim', group='tower', sharp=60)

# The crown: a wide stone bowl with gold around it and a light at its heart.
ck.part('neck', octa([(0.60, 2.66), (0.66, 2.70), (0.66, 2.78), (0.60, 2.82)]), 'Trim', group='tower', sharp=25)
bowl = octa([(0.58, 2.78), (0.66, 2.86), (0.84, 2.98), (1.0, 3.06), (1.03, 3.10), (1.03, 3.30), (0.99, 3.34), (0.80, 3.34), (0.74, 3.28), (0.58, 3.20), (0.40, 3.17)])
ck.part('bowl', ck.bevel_edges(bowl, 0.014, seg=1, angle=40), 'Stone', group='tower', sharp=30)
ck.part('rim', octa([(1.028, 3.135), (1.06, 3.15), (1.06, 3.235), (1.028, 3.25)], seg=1), 'Trim', group='tower', sharp=25)
ck.part('heart', octa([(0.27, 3.175), (0.16, 3.20), (0.02, 3.21)], seg=1), 'Glow', group='tower', flat=True)
ck.part('hearth', octa([(0.40, 3.165), (0.385, 3.215), (0.30, 3.215), (0.27, 3.175)], seg=1), 'Trim', group='tower', sharp=25)
for k in range(4):
    phi = k * PI / 2
    ck.part('merlon', ck.tint(ck.move(ck.rotate(ck.rbox((0, 0, 0), (0.42, 0.2, 0.22), 0.03, seg=1), 'Z', phi), spot(phi, 0.91, 0, 3.43)), lambda co, n: 0.95), 'Stone', group='tower', sharp=25)
    bm = bmesh.new()
    f = [bm.verts.new(spot(phi, 1.065, x, 3.19 + z)) for x, z in ((0, 0.12), (0.1, 0), (0, -0.12), (-0.1, 0))]
    mid = bm.verts.new(spot(phi, 1.115, 0, 3.19))
    for i in range(4):
        bm.faces.new((f[i], f[(i + 1) % 4], mid))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ck.part('stud', bm, 'Glow', group='tower', flat=True)

# Four claws around the crystal, tipped with gold.
for k in range(4):
    phi = PI / 4 + k * PI / 2
    way = [(0.90, 3.16), (1.04, 3.42), (1.10, 3.70), (1.05, 3.98), (0.90, 4.22), (0.70, 4.38)]
    wide = [(0.15, 0.17), (0.145, 0.145), (0.125, 0.115), (0.10, 0.09), (0.07, 0.065), (0.045, 0.04)]
    ck.part('claw', ck.tint(ck.tube([spot(phi, r, 0, z) for r, z in way], wide, n=8, p=3.2, up=spot(phi, 1), cap1=None), lambda co, n: lerp(0.86, 1.0, smooth(3.2, 4.2, co.z))), 'StoneDark', group='tower', sharp=40)
    ck.part('tip', ck.tube([spot(phi, r, 0, z) for r, z in ((0.93, 4.185), (0.70, 4.38), (0.55, 4.46))], [(0.09, 0.083), (0.055, 0.05), (0.02, 0.018)], n=8, p=3.2, up=spot(phi, 1), cap1='point'), 'Trim', group='tower', sharp=40)
    ck.part('cuff', ck.tube([spot(phi, r, 0, z) for r, z in ((1.085, 3.60), (1.10, 3.72))], (0.142, 0.132), n=8, p=3.2, up=spot(phi, 1), cap0='flat', cap1='flat'), 'Trim', group='tower', sharp=40)

# ---------------------------------------------------------------- crystal and its shards, about the origin

def gem(r, h, n=6, waist=0.16, turn=0.0, c=V((0, 0, 0))):
    """A cut crystal: a narrow belt between two points."""
    bm = bmesh.new()
    ring = lambda z, q, o: [bm.verts.new(V(c) + V((math.cos(turn + (i + o) * 2 * PI / n) * q, math.sin(turn + (i + o) * 2 * PI / n) * q, z))) for i in range(n)]
    lo, hi = ring(-h * waist, r, 0), ring(h * waist, r, 0)
    cap = ring(h * 0.62, r * 0.52, 0)
    foot = ring(-h * 0.66, r * 0.46, 0)
    top, bottom = bm.verts.new(V(c) + V((0, 0, h))), bm.verts.new(V(c) + V((0, 0, -h)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
        bm.faces.new((hi[i], hi[j], cap[j], cap[i]))
        bm.faces.new((cap[i], cap[j], top))
        bm.faces.new((foot[i], foot[j], lo[j], lo[i]))
        bm.faces.new((bottom, foot[j], foot[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


ck.part('crystal', gem(0.37, 0.66), 'Glow', group='crystal', flat=True)
for i in range(3):
    a = i * 2 * PI / 3
    ck.part('shard', gem(0.075, 0.2, n=4, turn=i, c=V((math.cos(a) * 0.60, math.sin(a) * 0.60, (-0.08, 0.1, 0.0)[i]))), 'Glow', group='shards', flat=True)

# ---------------------------------------------------------------- what is left of it

for k in range(8):
    for j in range(rnd.choice((0, 1, 1, 2))):
        a, b = 0.46 + zh * j + 0.012, 0.46 + zh * (j + 1) - 0.012 - (rnd.uniform(0.02, 0.16))
        cut = rnd.uniform(-0.3, 0.5)
        ck.part('stump', block(k * PI / 4, -1, 1 if j == 0 else cut, girth(a), girth(b), a, b, depth=0.24, shade=rnd.uniform(0.7, 0.9)), 'Stone', group='rubble', sharp=25)
for i in range(26):
    a, r = rnd.uniform(0, 2 * PI), rnd.uniform(0.0, 1.0) ** 0.6 * 1.12
    s = rnd.uniform(0.09, 0.2)
    ground = 0.46 if r < 0.85 else 0.18 if r < 1.08 else 0.0
    bm = ck.rbox((0, 0, 0), (s * 1.5, s, s * 0.9), 0.02, seg=1)
    bm = ck.rotate(ck.rotate(bm, 'X', rnd.uniform(-0.6, 0.6)), 'Z', rnd.uniform(0, PI))
    shade = rnd.uniform(0.65, 0.95)
    ck.part('chunk', ck.tint(ck.move(bm, spot(a, r, 0, ground + s * 0.42)), lambda co, n: shade), rnd.choice(('Stone', 'Stone', 'StoneDark')), group='rubble', sharp=25)
fallen = ck.tube([V((x, 0, z)) for x, z in ((0, 0), (0.14, 0.26), (0.2, 0.54), (0.15, 0.82), (0, 1.06))], [(0.15, 0.17), (0.145, 0.145), (0.125, 0.115), (0.10, 0.09), (0.05, 0.05)], n=8, p=3.2)
ck.part('fallen', ck.move(ck.rotate(ck.rotate(fallen, 'X', rad(76)), 'Z', rad(28)), (0.42, -0.02, 0.66)), 'StoneDark', group='rubble', sharp=40)

# ---------------------------------------------------------------- light, one mesh per node, export

objs = list(ck.PARTS.objects)
ck.bake_shading(objs, TOP, reach=0.42, floor=0.62, top=0.7)
NODES = {'core': 'pedestal', 'tower': 'tower', 'rubble': 'rubble', 'crystal': 'crystal', 'shards': 'shards'}
nodes = []
by_group = {g: [o for o in objs if o['group'] == g] for g in NODES}
for group, name in NODES.items():
    members = by_group[group]
    for o in bpy.context.view_layer.objects:
        o.select_set(o in members)
    bpy.context.view_layer.objects.active = members[0]
    with bpy.context.temp_override(active_object=members[0], selected_editable_objects=members, object=members[0]):
        if len(members) > 1:
            bpy.ops.object.join()
    o = members[0]
    for key in ('bind', 'group', 'ao'):
        del o[key]
    o.name = o.data.name = name
    with bpy.context.temp_override(active_object=o, object=o, selected_editable_objects=[o]):
        bpy.ops.object.material_slot_remove_unused()
    o.data.color_attributes.active_color = o.data.color_attributes['Color']
    if name in ('crystal', 'shards'):
        o.location.z = CRYSTAL_Z
    nodes.append(o)
    print('NODE %s tris=%d materials=%d' % (name, sum(len(p.vertices) - 2 for p in o.data.polygons), len(o.data.materials)))
bpy.context.view_layer.update()

if OPTS['preview']:
    nodes[2].hide_render = True
    ck.preview(OPTS['preview'], nodes, TOP)
    nodes[2].hide_render = False
if OPTS['out']:
    os.makedirs(os.path.dirname(os.path.abspath(OPTS['out'])), exist_ok=True)
    for o in bpy.context.view_layer.objects:
        o.select_set(o in nodes)
    bpy.context.view_layer.objects.active = nodes[0]
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(OPTS['out']), export_format='GLB', use_selection=True, export_animations=False, export_skins=False,
        export_normals=True, export_texcoords=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
        export_materials='EXPORT', export_cameras=False, export_lights=False, export_yup=True, export_extras=False)
    print('EXPORT %s %d bytes' % (OPTS['out'], os.path.getsize(OPTS['out'])))
if OPTS['blend']:
    ck.save_blend(OPTS['blend'])
