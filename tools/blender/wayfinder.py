"""
The Wayfinder: a young rune-explorer with spiky blond hair, a teal tunic with gold trim, a leather
harness holding a glowing amulet, a studded pauldron and gold gauntlet on his left arm, a layered
leather bracer on his right, and a team-colored cape and cowl. Modeled from a turnaround sheet.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/wayfinder.py -- \
      --out public/models/wayfinder.glb --blend art/wayfinder.blend

Game spec (src/client/three/gltfChampion.ts):
fileHeight 1.8, Attack lands at frame 9, Cast at frame 8, runSpeed 325, team material 'Cape'.
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import champkit as ck
import anatomy as an
import motion as mo
from champkit import V, rad, smooth, lerp, clamp, gauss, PI
from mathutils import Matrix, Quaternion

OPTS = ck.cli()
ck.reset()

HEIGHT = 1.8
RUN_SPEED = 325 * HEIGHT / 170  # metres per second in the file, so planted feet don't slide

# ---------------------------------------------------------------- palette (brightest up top)
ck.material('Tunic', '#3a8782', rough=0.82)
ck.material('Cream', '#d8c19a', rough=0.9)  # tan enough that the collar can't pass for a beard from above
ck.material('Pants', '#454a62', rough=0.85)
ck.material('Leather', '#a86a46', rough=0.5, spec=0.45)
ck.material('DarkLeather', '#734732', rough=0.55, spec=0.45)
ck.material('Gold', '#e0a63e', rough=0.32, spec=0.9)
ck.material('Rune', '#2fc9e2', emit=0.3)
ck.material('Skin', '#ffd2a8', rough=0.6)
ck.material('Hair', '#ffd163', rough=0.5, spec=0.4)
ck.material('Brow', '#9c722f')
ck.material('EyeWhite', '#f6f2ec', rough=0.3)
ck.material('Eye', '#3aa0ea', rough=0.25)
ck.material('Ink', '#241a1c', rough=0.5)
ck.material('Mouth', '#7d4238')
ck.material('Sole', '#5c3b29', rough=0.9)
ck.material('Cape', '#b53b30', rough=0.85)

# skin holds a little light of its own, so the face still reads when the sun is behind him
_skin = next(n for n in ck.MATS['Skin'].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
_skin.inputs['Emission Color'].default_value = _skin.inputs['Base Color'].default_value
_skin.inputs['Emission Strength'].default_value = 0.12

# ---------------------------------------------------------------- skeleton
J = dict(hips=(0, 0, 0.92), spine=(0, 0, 1.04), chest=(0, 0, 1.18), neck=(0, 0, 1.43),
         head=(0, -0.004, 1.52), crown=(0, -0.004, 1.92),
         clav=(0.035, -0.012, 1.405), shoulder=(0.186, 0.0, 1.398), elbow=(0.286, 0.012, 1.135),
         wrist=(0.368, -0.03, 0.905), hand=(0.402, -0.05, 0.745),
         hip=(0.095, 0, 0.92), knee=(0.1, -0.012, 0.52), ankle=(0.1, 0.0, 0.1),
         ball=(0.1, -0.13, 0.03), toe=(0.1, -0.205, 0.03))
BONES = ck.humanoid(J)
CAPE = {}
for s, x in (('l', 0.105), ('r', -0.105)):
    pts = [(x, 0.142, 1.34), (x * 1.15, 0.185, 1.11), (x * 1.35, 0.225, 0.87), (x * 1.6, 0.262, 0.63)]
    names = ['cape_%s.%d' % (s, i) for i in range(3)]
    for i in range(3):
        BONES.append((names[i], pts[i], pts[i + 1], 'chest' if i == 0 else names[i - 1]))
    CAPE[s] = names
rig = ck.armature('Wayfinder', BONES)
BP = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}


# painted edge wear per material: how much darker flats and creases are than ridges, how sharply, how warm
PAINT = {'Gold': (0.62, 2.0, 0.35), 'Leather': (0.55, 2.6, 0.25), 'DarkLeather': (0.45, 2.6, 0.2), 'Sole': (0.4, 2.0, 0.2), 'Cream': (0.30, 3.0, 0.2),
         'Tunic': (0.42, 5.5, 0.0), 'Pants': (0.50, 6.0, 0.0), 'Cape': (0.45, 5.0, 0.0)}


def P(name, bm, mat=None, bind='chest', group='core', tone=1.0, **kw):
    """A part, painted for its material; tone darkens it (one leather serves pauldron and belt)."""
    if tone != 1.0:
        ck.tint(bm, lambda co, n: tone)
    if mat in PAINT:
        ck.edge_tint(bm, *PAINT[mat])
    return ck.part(name, bm, mat, bind=bind, group=group, **kw)


def chain(*bones, blend=0.05):
    return {'chain': list(bones), 'blend': blend}


def polar(q, axis):
    """Turns a part built around +Z onto `axis` at q."""
    return Matrix.Translation(V(q)) @ V((0, 0, 1)).rotation_difference(V(axis).normalized()).to_matrix().to_4x4()


def framed(q, normal, up=V((0, 0, 1))):
    """Placement for a part built facing -Y (its front) with +Z up: front along `normal` at q."""
    y = -V(normal).normalized()
    z = (V(up) - y * V(up).dot(y)).normalized()
    x = y.cross(z)
    m = Matrix((x, y, z)).transposed().to_4x4()
    return Matrix.Translation(V(q)) @ m


# ---------------------------------------------------------------- the tunic's blouse
TORSO = [  # z, half width, half depth, centre y: it blouses out over the belt
    (0.985, 0.142, 0.114, 0.0), (1.030, 0.146, 0.117, 0.0), (1.050, 0.160, 0.129, -0.002), (1.072, 0.170, 0.137, -0.004), (1.100, 0.169, 0.137, -0.005),
    (1.145, 0.160, 0.131, -0.006), (1.200, 0.158, 0.130, -0.008), (1.255, 0.166, 0.134, -0.010), (1.310, 0.177, 0.136, -0.010),
    (1.355, 0.183, 0.129, -0.007), (1.395, 0.180, 0.117, -0.003), (1.428, 0.157, 0.100, 0.0),
    (1.455, 0.122, 0.084, 0.004), (1.478, 0.090, 0.072, 0.006), (1.496, 0.068, 0.062, 0.006)]


def gathers(a, z):
    """Cloth pulled in under the belt: -1 in a crease, 1 on a fold, by angle and height."""
    return (math.sin(a * 6 + 0.6 + (z - 1.0) * 10) + 0.8 * math.sin(a * 4 - 1.1 - (z - 1.0) * 18)) / 1.8


def torso_shape(p):
    x, y, z = p
    a = math.atan2(x, -y)
    if y < 0:
        y -= 0.010 * gauss(z - 1.285, 0.06) * gauss(abs(x) - 0.08, 0.07)
    else:
        y += 0.008 * gauss(z - 1.3, 0.08) * gauss(abs(x) - 0.09, 0.06)
    g = 1 + 0.052 * smooth(1.24, 1.08, z) * smooth(1.02, 1.06, z) * gathers(a, z)
    return V((x * g, y * g, z))


torso = ck.loft([ck.ring(V((0, cy, z)), V((1, 0, 0)), V((0, 1, 0)), rx, ry, 40, p=2.25) for z, rx, ry, cy in TORSO],
                pole0=V((0, 0, 0.98)), pole1=V((0, 0.006, 1.50)))
ck.deform(torso, torso_shape)
TS = an.Surface(torso)
ck.deform(torso, lambda p: p - V((0, 0, 0.022 * smooth(1.458, 1.480, p.z))))  # sunk out of the way of the bare neck


def torso_bind(co):
    w = ck.chain_weights(co, ['hips', 'spine', 'chest', 'neck'], BP, 0.06)
    for s, sx in (('L', 1), ('R', -1)):
        k = 0.65 * smooth(0.10, 0.175, co.x * sx) * smooth(1.29, 1.38, co.z)
        if k > 0:
            w = {b: v * (1 - k) for b, v in w.items()}
            w['shoulder.' + s] = w.get('shoulder.' + s, 0) + k
    return w


torso
ck.tint(torso, lambda co, n: 1 - 0.42 * smooth(1.29, 1.10, co.z) * (0.5 - 0.5 * gathers(math.atan2(co.x, -co.y), co.z)) - 0.10 * gauss(co.x, 0.03) * gauss(co.z - 1.22, 0.07))
P('torso', torso, 'Tunic', bind=torso_bind)

# hips of the trousers, seen at the sides between the tunic's panels
hips = ck.loft([ck.ring(V((0, 0, z)), V((1, 0, 0)), V((0, 1, 0)), rx, ry, 24, p=2.3) for z, rx, ry in
                ((0.845, 0.07, 0.07), (0.862, 0.128, 0.100), (0.90, 0.148, 0.112), (0.95, 0.145, 0.112), (1.02, 0.138, 0.108))], pole0=V((0, 0, 0.835)))
P('hips', hips, 'Pants', bind=chain('hips', 'spine', blend=0.05))

# ---------------------------------------------------------------- the tunic's skirt: a front panel with scooped corners, and a back one
SCOOP = (0.868, 0.806)  # the front panel's corner notch, top and bottom


def skirt_pt(ph, z, inflate=0.0):
    """The skirt's surface at angle ph (0 front, + toward his left) and height z."""
    k = clamp((1.0 - z) / 0.285)
    rx, ry = lerp(0.159, 0.196, k ** 0.8) + inflate, lerp(0.127, 0.158, k ** 0.8) + inflate
    wob = 1 + 0.022 * k * math.sin(ph * 5 + 0.7) + 0.012 * k * math.sin(ph * 9)
    e = 2 / 2.2
    cx, cy = math.sin(ph), -math.cos(ph)
    return V((rx * wob * math.copysign(abs(cx) ** e, cx), ry * wob * math.copysign(abs(cy) ** e, cy), z))


def front_half(z):
    """Half the front panel's angle at height z: narrow, then a quarter-circle scoop out to the corner."""
    a, b = SCOOP
    u = clamp((a - z) / (a - b))
    return rad(lerp(46, 69, 1 - math.sqrt(1 - u * u)))


def skirt_bind(share):
    def f(co):
        k = share * smooth(0.95, 0.82, co.z)
        wl = smooth(-0.12, 0.12, co.x)  # wide, so the cloth drapes from knee to knee
        return {'hips': 1 - k, 'thigh.L': k * wl, 'thigh.R': k * (1 - wl)}
    return f


def panel(name, zs, half, mid, n, sag, share, trim_from):
    def pt(z, u, lift=0.0):
        zz = z + (sag * u * u if z == zs[-1] else 0)
        return skirt_pt(mid + half(z) * u, zz, lift)
    rows = [[pt(z, 2 * j / (n - 1) - 1) for j in range(n)] for z in zs]
    bm = ck.sheet(rows, thickness=0.010)
    ck.tint(bm, lambda co, nn: lerp(0.86, 1.0, smooth(0.99, 0.90, co.z)) * (0.90 + 0.10 * math.sin(math.atan2(co.x, -co.y) * 11 + 0.8)))
    P('panel_' + name, bm, 'Tunic', bind=skirt_bind(share))
    # gold trim down both edges and along the hem
    edge = [pt(z, -1) for z in zs if z <= trim_from] + [pt(zs[-1], 2 * j / (n - 1) - 1) for j in range(1, n - 1)] + [pt(z, 1) for z in reversed(zs) if z <= trim_from]
    mean = sum(edge, V()) / len(edge)
    path, nrm = [], []
    for q in edge:
        r = V((q.x, q.y, 0)).normalized()
        path.append(q + r * 0.001)
        nrm.append(r)
    P('trim_' + name, an.strap(path, nrm, 0.017, 0.0085, under=0.012), 'Gold', bind=skirt_bind(share), sharp=50)


fz = [0.998, 0.95, 0.905, SCOOP[0], 0.860, 0.847, 0.832, 0.818, 0.809, SCOOP[1], 0.78, 0.748, 0.714]
panel('front', fz, front_half, 0.0, 21, 0.020, 0.94, SCOOP[0])
panel('back', [0.998, 0.94, 0.88, 0.82, 0.77, 0.728], lambda z: rad(lerp(98, 93, smooth(1.0, 0.72, z))), PI, 25, 0.004, 0.72, 0.95)
for sx in (-1, 1):
    q = skirt_pt(sx * rad(55), 0.766)
    r = V((q.x, q.y, 0)).normalized()
    P('panel_stud', ck.xform(ck.ellipsoid(V(), (0.0085, 0.0085, 0.006), u=8, v=6), polar(q + r * 0.006, r)), 'Gold', bind=skirt_bind(0.94))

# ---------------------------------------------------------------- belt, buckle and pouch
BELT_Z, BRX, BRY = 1.012, 0.158, 0.130
bp_, bn_ = an.superellipse_path(BELT_Z, BRX, BRY, n=40, p=2.3)
P('belt', an.strap(bp_, bn_, 0.074, 0.013, closed=True, under=0.01), 'Leather', tone=0.5, bind='hips', sharp=50)


def belt_pt(x, lift=0.0):
    y = -BRY * (1 - abs(x / BRX) ** 2.3) ** (1 / 2.3)
    p_, n_ = V((x, y, BELT_Z)), V((abs(x / BRX) ** 1.3 * math.copysign(1, x) / BRX, -abs(y / BRY) ** 1.3 / BRY, 0)).normalized()
    return p_ + n_ * lift, n_


tip = [belt_pt(x, 0.012) for x in (0.044, 0.06, 0.08, 0.102, 0.118, 0.132)]
P('belt_tip', an.strap([a for a, _ in tip], [b for _, b in tip], 0.062, 0.007, taper=lambda t: 1.0 if t < 0.6 else lerp(1.0, 0.08, (t - 0.6) / 0.4)), 'Leather', tone=0.74, bind='hips', sharp=50)
for x in (-0.088, -0.066, 0.072, 0.092):
    q, nn = belt_pt(x, 0.0135 if x < 0 else 0.0195)
    P('belt_hole', ck.xform(ck.ellipsoid(V(), (0.0045, 0.0045, 0.0015), u=8, v=4), polar(q, nn)), 'Ink', bind='hips')
bz = V((0.0, -BRY - 0.020, BELT_Z))
frame = [(-0.043, -0.037), (0.043, -0.037), (0.043, 0.037), (-0.043, 0.037)]
fp = []
for i, (a, b) in enumerate(frame):  # rounded corners
    c_, d_ = frame[(i + 1) % 4]
    fp += [bz + V((lerp(a, c_, t), 0.004 * (abs(lerp(a, c_, t)) / 0.043) ** 2, lerp(b, d_, t))) for t in (0.035, 0.10, 0.5, 0.90)]
P('buckle', an.strap(fp, [V((0, -1, 0))] * len(fp), 0.0155, 0.010, closed=True, under=0.006), 'Gold', bind='hips', sharp=45)
P('buckle_pin', ck.rbox(bz + V((-0.018, -0.006, 0)), (0.040, 0.010, 0.010), bevel=0.003), 'Gold', bind='hips', sharp=45)

PA = rad(-62)
pn = V((math.sin(PA), -math.cos(PA), 0))
pq = V((pn.x * 0.166, pn.y * 0.142, 0.982))
PM = framed(pq + pn * 0.030, pn)
pouch = ck.rbox(V(), (0.084, 0.052, 0.128), bevel=0.016, seg=3)
ck.deform(pouch, lambda p: V((p.x * (1 + 0.9 * -p.z), p.y * (1 + 1.6 * -p.z), p.z)))
P('pouch', ck.xform(pouch, PM), 'Leather', tone=0.5, bind='hips')
flap = ck.sheet([[V((-0.046 * k + 0.092 * k * i / 8, y - 0.004 * (1 - (2 * i / 8 - 1) ** 2), z)) for i in range(9)] for y, z, k in
                 ((0.024, 0.066, 1), (-0.012, 0.071, 1), (-0.031, 0.058, 1), (-0.036, 0.030, 1), (-0.036, 0.010, 0.97), (-0.036, -0.004, 0.84), (-0.035, -0.013, 0.58), (-0.034, -0.017, 0.22))], thickness=0.007)
P('pouch_flap', ck.xform(flap, PM), 'Leather', tone=0.56, bind='hips', sharp=60)
P('pouch_stud', ck.xform(ck.ellipsoid(V((0, -0.045, 0.006)), (0.008, 0.005, 0.008), u=8, v=6), PM), 'Gold', bind='hips')

# ---------------------------------------------------------------- neckline: cream shirt inside a gold-trimmed keyhole
NECK = [(0.0, 0.078, 1.490), (0.055, 0.066, 1.486), (0.096, 0.018, 1.474), (0.100, -0.036, 1.459), (0.084, -0.076, 1.440), (0.060, -0.104, 1.417), (0.047, -0.113, 1.404),
        (0.039, -0.118, 1.386), (0.028, -0.126, 1.360), (0.017, -0.130, 1.334)]
OPEN = [(0.0, 0.066, 1.500), (0.045, 0.054, 1.497), (0.070, 0.012, 1.488), (0.070, -0.036, 1.472), (0.052, -0.074, 1.453), (0.030, -0.092, 1.442), (0.015, -0.099, 1.436), (0.008, -0.106, 1.416)]


def opening(ctrl, n):
    """An outline on the blouse from the back of the neck down his left side to the front."""
    return [TS.nearest(q) for q in an.spline(ctrl, n)]


def around(half):
    """The whole outline from its left half: (points, normals), closed at the front."""
    lp = [(V((-a.x, a.y, a.z)), V((-n.x, n.y, n.z))) for a, n in reversed(half)][:-1] + half
    return [a for a, _ in lp], [n for _, n in lp]


def fill(half, lift, cols=8):
    """Cloth or skin stretched over the blouse inside an outline."""
    rows = []
    for a, n in half[1:]:
        rows.append([(lambda h: h[0] + h[1] * lift)(TS.nearest((lerp(-a.x, a.x, j / cols), a.y - 0.02 * (a.y < 0), a.z + 0.01 * (a.y > 0)))) for j in range(cols + 1)])
    return ck.sheet(rows)


half, hole = opening(NECK, 20), opening(OPEN, 15)
P('shirt', ck.tint(fill(half, 0.0022), lambda co, n: lerp(0.84, 1.0, smooth(1.33, 1.42, co.z))), 'Cream', bind=torso_bind, ao=0.35)
pts, nrm = around(half)
P('neck_trim', an.strap([a + n * 0.001 for a, n in zip(pts, nrm)], nrm, 0.0165, 0.0075, closed=True, under=0.004), 'Gold', bind=torso_bind, sharp=50)
pts, nrm = around(hole)
P('collar', an.strap([TS.nearest(a + V((a.x * 0.10, a.y * 0.10, -0.006)))[0] + n * 0.003 for a, n in zip(pts, nrm)], nrm, 0.026, 0.0055, closed=True, under=0.004,
                     taper=lambda t: lerp(0.42, 1.0, smooth(0.0, 0.11, min(t, 1 - t)))), 'Cream', bind=torso_bind, ao=0.5)

# the neck runs into the collar's opening as one piece of skin
nrows = [[], [], [], [], [], [], []]
for q in pts:
    d = V((q.x, q.y - 0.006, 0)).normalized()
    top_, mid_, base_ = V((0, 0.0, 1.61)) + d * 0.051, V((0, 0.006, 1.545)) + d * 0.0525, V((0, 0.006, 1.508)) + d * 0.057
    for k, p_ in enumerate((top_, mid_, base_)):
        nrows[k].append(p_)
    for k, t in enumerate((0.25, 0.5, 0.75, 1.0)):
        p_ = base_.lerp(q, t) - V((0, 0, 0.010 * math.sin(PI * t)))
        loc, nn = TS.nearest(p_)
        if (p_ - loc).dot(nn) < 0.0034:
            p_ = loc + nn * 0.0034
        nrows[3 + k].append(p_)
P('neck', ck.tint(ck.loft(nrows), lambda co, n: tuple(lerp(b, e, smooth(1.500, 1.400, co.z + 0.25 * co.y)) for b, e in ((0.48, 0.74), (0.29, 0.54), (0.22, 0.43)))),
  'Skin', bind=lambda co: torso_bind(co) if co.z < 1.47 else ck.chain_weights(co, ['chest', 'neck', 'head'], BP, 0.035), group='core', ao=0.2)

# ---------------------------------------------------------------- the harness: right shoulder to left hip through the amulet, and up to the pauldron
STRAP_W = 0.040


def chest_strap(ctrl, n, lift=0.004):
    pts, nrm = [], []
    for q in an.spline([V((x, 0, z)) for x, z in ctrl], n):
        loc, nn = TS.front(q.x, q.z)
        pts.append(loc)
        nrm.append(nn)
    for _ in range(3):  # leather bridges the cloth's folds instead of following them
        sm = [pts[0]] + [(pts[i - 1] + pts[i] * 2 + pts[i + 1]) / 4 for i in range(1, n - 1)] + [pts[-1]]
        pts = [a if a.y < b.y else V((a.x, b.y, a.z)) for a, b in zip(sm, pts)]
        nrm = [nrm[0]] + [(nrm[i - 1] + nrm[i] * 2 + nrm[i + 1]).normalized() for i in range(1, n - 1)] + [nrm[-1]]
    return [p + n_ * lift for p, n_ in zip(pts, nrm)], nrm


s1, n1 = chest_strap([(-0.142, 1.436), (-0.108, 1.385), (-0.062, 1.312), (0.002, 1.232), (0.078, 1.145), (0.146, 1.040)], 24)
s2, n2 = chest_strap([(-0.062, 1.312), (0.02, 1.348), (0.098, 1.388), (0.150, 1.420), (0.178, 1.440)], 14)
P('strap', an.strap(s2, n2, STRAP_W * 0.9, 0.008, under=0.006), 'Leather', tone=0.52, bind=torso_bind, sharp=50)
P('strap', an.strap(s1, n1, STRAP_W, 0.0095, under=0.006), 'Leather', tone=0.52, bind=torso_bind, sharp=50)


def keeper(p, n, along, size, mat, bind, name='keeper'):
    """A block sleeved over a strap at p: size is (across, along, out)."""
    bm = ck.rbox(V(), (size[0], size[2], size[1]), bevel=min(size) * 0.28)
    P(name, ck.xform(bm, framed(p, n, up=along)), mat, bind=bind, sharp=45, tone=0.62 if mat == 'Leather' else 1.0)


for k in (13,):
    keeper(s1[k] + n1[k] * 0.004, n1[k], s1[k + 1] - s1[k - 1], (0.053, 0.024, 0.021), 'Leather', torso_bind)
keeper(s2[7] + n2[7] * 0.004, n2[7], s2[8] - s2[6], (0.045, 0.012, 0.017), 'Leather', torso_bind)
keeper(V((-0.139, 0, 1.412)) + V((0, TS.front(-0.139, 1.412)[0].y, 0)) + n1[2] * 0.027, n1[2], s1[3] - s1[0], (0.078, 0.025, 0.058), 'Gold', torso_bind, 'clip')
am, a_n = s1[8] + n1[8] * 0.010, (n1[8] + V((0, -0.35, 0.12))).normalized()
AM = polar(am, a_n)
P('amulet_ring', ck.xform(ck.lathe([(0.030, 0.010), (0.034, 0.017), (0.041, 0.017), (0.047, 0.009), (0.047, -0.008)], seg=28), AM), 'Gold', bind='chest', sharp=40)
P('amulet_gem', ck.xform(ck.ellipsoid(V((0, 0, 0.006)), (0.033, 0.033, 0.017), u=20, v=8), AM), 'Rune', bind='chest')
P('amulet_glint', ck.xform(ck.ellipsoid(V((-0.010, 0.012, 0.0205)), (0.0065, 0.0045, 0.0020), u=8, v=4), AM), 'EyeWhite', bind='chest')
P('amulet_hook', ck.torus(am + V((0.030, -0.004, -0.040)), 0.0085, 0.0035, seg=10, rseg=5, axis=a_n), 'Gold', bind='chest')

# ---------------------------------------------------------------- head
HS = 0.99   # the head itself, about 1.1 times the concept's so the face still reads from the game camera
HAIR = 1.07  # how far the clumps' tips stand from it
HC = V((0, -0.012, 1.690))
head, HSURF = an.sculpted_head(HC, HS)


def scalp(co, n):
    """Hair color where the scalp could show between clumps: above the brow, and behind the temples."""
    p = (co - HC) / HS
    az = math.degrees(math.atan2(abs(p.x), -p.y))
    k = max(smooth(0.104, 0.116, p.z), smooth(60, 70, az) * smooth(0.02, 0.05, p.z))
    return tuple(lerp(1.0, c, k) for c in (0.62, 0.54, 0.13))


P('head', ck.tint(ck.tint(head, an.face_tint(HC, HS)), scalp), 'Skin', bind='head', group='head', ao=0.3)
for bm, m in an.sculpted_face(HC, HSURF, s=HS):
    P('face', bm, m, bind='head', group='head', ao=0.25)

# hair: a dark cap hides the scalp; broad leaf-shaped clumps radiate from the crown over it
SK = HC + V((0, 0.004, 0.012)) * HS
SR = V((0.1055, 0.106, 0.142)) * HS


def cap_fn(un, p):
    az = math.degrees(math.atan2(abs(un.x), -un.y))
    keep = 1 - smooth(62, 50, az) * smooth(0.70, 0.58, un.z)              # forehead and temples
    keep *= 1 - smooth(0.02, -0.12, un.z) * smooth(104, 92, az)           # cheeks and ears
    keep *= 1 - smooth(-0.50, -0.72, un.z)                                # under the nape
    return p * lerp(0.82, 1.055, keep)


P('hair_cap', ck.tint(ck.ellipsoid(SK, SR, u=22, v=14, fn=cap_fn), lambda co, n: (0.66, 0.58, 0.46)), 'Hair', bind='head', group='head')


def hair(az, el, tip, width, thick=0.028, bulge=0.0, lift=(0, 0, 0), flick=0.0, sink=0.93, name='hair', **kw):
    """A clump from the scalp at azimuth az (0 front, + his left), elevation el, to a tip given
    where the concept sheet puts it (metres from the eye line's centre). bulge arcs it away from the
    head, lift moves the arc anywhere, flick turns the point up and out."""
    a, e = rad(az), rad(el)
    un = V((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    root = SK + V((un.x * SR.x, un.y * SR.y, un.z * SR.z)) * sink
    t = HC + V(tip) * HAIR
    up = ((root + t) / 2 - SK).normalized()
    P(name, an.leaf(root, t, width * HAIR, thick * HAIR, bulge=up * bulge + V(lift), up=up, hook=up * -flick, **kw), 'Hair', bind='head', group='head', sharp=70, ao=0.8)


# the crown: the tall crest over his right brow, its partner on the left, and the ones behind
hair(-10, 50, (-0.062, 0.030, 0.272), 0.086, 0.036, 0.016, lift=(-0.004, -0.030, 0.0), flick=0.006, belly=0.40)
hair(18, 48, (0.084, -0.048, 0.234), 0.080, 0.034, 0.014, lift=(0, -0.026, 0.0), flick=0.006, belly=0.40)
hair(10, 66, (0.012, 0.050, 0.232), 0.072, 0.030, 0.004)
hair(-46, 44, (-0.154, 0.000, 0.194), 0.092, 0.034, 0.012, flick=0.010)
hair(48, 42, (0.178, 0.000, 0.132), 0.092, 0.034, 0.018, flick=0.012)
hair(80, 60, (0.118, 0.070, 0.190), 0.082, 0.032, 0.006, flick=0.006)
hair(-84, 60, (-0.098, 0.078, 0.212), 0.082, 0.032, 0.006, flick=0.006)
hair(-76, 40, (-0.166, 0.070, 0.128), 0.088, 0.034, 0.010, flick=0.010)
hair(150, 70, (0.036, 0.122, 0.214), 0.092, 0.034, 0.004, flick=0.008)
hair(-150, 64, (-0.045, 0.184, 0.168), 0.100, 0.036, 0.006, flick=0.012)
hair(130, 56, (0.082, 0.158, 0.150), 0.094, 0.034, 0.006, flick=0.012)
# the sides: wide clumps sweeping from the temples back over the ears
hair(-62, 26, (-0.188, 0.074, 0.040), 0.094, 0.036, 0.014, lift=(-0.004, 0, 0.012), flick=0.014)
hair(62, 26, (0.184, 0.072, 0.026), 0.094, 0.036, 0.014, lift=(0.004, 0, 0.012), flick=0.014)
hair(-94, 10, (-0.156, 0.104, -0.046), 0.080, 0.032, 0.012, flick=0.012)
hair(94, 10, (0.154, 0.104, -0.046), 0.080, 0.032, 0.012, flick=0.012)
# the back: overlapping scales, each row pointing further down
hair(176, 46, (0.012, 0.222, 0.066), 0.112, 0.040, 0.014, flick=0.016)
hair(136, 38, (0.112, 0.182, 0.078), 0.100, 0.036, 0.010, flick=0.014)
hair(-138, 38, (-0.104, 0.190, 0.060), 0.100, 0.036, 0.010, flick=0.014)
hair(154, 22, (0.066, 0.204, -0.004), 0.096, 0.036, 0.012, flick=0.014)
hair(-160, 24, (-0.050, 0.214, 0.004), 0.096, 0.036, 0.012, flick=0.014)
hair(120, 16, (0.134, 0.146, -0.012), 0.088, 0.034, 0.010, flick=0.012)
hair(-120, 16, (-0.134, 0.146, -0.022), 0.088, 0.034, 0.010, flick=0.012)
hair(180, 8, (0.010, 0.184, -0.062), 0.092, 0.034, 0.012, flick=0.012)
hair(144, -2, (0.086, 0.148, -0.070), 0.080, 0.030, 0.010, flick=0.010)
hair(-146, -2, (-0.078, 0.150, -0.080), 0.080, 0.030, 0.010, flick=0.010)
hair(112, -8, (0.112, 0.086, -0.100), 0.064, 0.026, 0.008, flick=0.008)
hair(-112, -8, (-0.110, 0.086, -0.098), 0.064, 0.026, 0.008, flick=0.008)
hair(166, -18, (0.034, 0.122, -0.118), 0.068, 0.028, 0.008, flick=0.008)
hair(-164, -18, (-0.030, 0.122, -0.124), 0.068, 0.028, 0.008, flick=0.008)
hair(132, -20, (0.076, 0.086, -0.128), 0.056, 0.024, 0.006, flick=0.006)
hair(-132, -20, (-0.074, 0.086, -0.124), 0.056, 0.024, 0.006, flick=0.006)
# the fringe: parted in the middle, arching up off the brow and falling to either side
hair(-4, 44, (-0.074, -0.114, 0.048), 0.046, 0.022, lift=(-0.012, -0.052, 0.060), name='bang')
hair(4, 44, (0.070, -0.114, 0.046), 0.046, 0.022, lift=(0.012, -0.052, 0.060), name='bang')
hair(-16, 46, (-0.122, -0.078, 0.022), 0.066, 0.026, lift=(-0.036, -0.052, 0.050), name='bang')
hair(16, 46, (0.146, -0.066, 0.014), 0.070, 0.026, lift=(0.032, -0.052, 0.054), name='bang')
hair(-64, 24, (-0.106, -0.044, -0.068), 0.050, 0.022, 0.014, name='bang')
hair(64, 24, (0.106, -0.044, -0.070), 0.050, 0.022, 0.014, name='bang')

# ---------------------------------------------------------------- arms
for s, sx in (('L', 1), ('R', -1)):
    def m(p):
        return V((p[0] * sx, p[1], p[2]))
    S_, E_, W_, H_ = m(J['shoulder']), m(J['elbow']), m(J['wrist']), m(J['hand'])
    up_dir = (E_ - S_).normalized()
    lo_dir = (W_ - E_).normalized()
    L_ = (W_ - E_).length
    g = 'arm' + s
    # sleeve: starts inside the shoulder, rounds over it and ends in a gold band above the elbow
    sp_ = an.spline([S_ + V((-0.062 * sx, 0, 0.004)), S_ + V((-0.018 * sx, 0, 0.003)), S_ + V((0.014 * sx, 0.001, -0.030)), S_.lerp(E_, 0.52), E_ - up_dir * 0.030], 12)
    sr_ = [tuple(q) for q in an.spline([(0.066, 0.056, 0), (0.071, 0.064, 0), (0.071, 0.068, 0), (0.067, 0.063, 0), (0.066, 0.063, 0)], 12)]

    def folds(t, th, x, y):
        k = 0.075 * smooth(0.25, 0.65, t) * smooth(1.02, 0.90, t)
        f = 1 + k * (math.sin(t * 19 + 1.9 * math.cos(th + 0.6)) * (0.6 + 0.4 * math.sin(th * 2 + 0.7)))
        return x * f, y * f
    sleeve = ck.tube(sp_, [r[:2] for r in sr_], n=18, cap0=None, cap1=None, fn=folds)
    P('sleeve', sleeve, 'Tunic', bind=chain('shoulder.' + s, 'upper_arm.' + s, 'forearm.' + s, blend=0.045), group=g)
    cuff = ck.lathe([(0.055, 0.0), (0.0685, -0.001), (0.0715, 0.004), (0.0710, 0.016), (0.0675, 0.020)], seg=22)
    P('cuff', ck.xform(cuff, polar(E_ - up_dir * 0.032, -up_dir)), 'Gold', bind=chain('upper_arm.' + s, 'forearm.' + s, blend=0.03), group=g, sharp=50)
    P('arm', ck.tube([E_ - up_dir * 0.06, E_ - up_dir * 0.02, E_ + lo_dir * 0.015, E_.lerp(W_, 0.4), E_.lerp(W_, 0.85)], [0.048, 0.047, 0.046, 0.042, 0.026], n=14, cap0=None, cap1=None), 'Skin',
      bind=chain('upper_arm.' + s, 'forearm.' + s, 'hand.' + s, blend=0.03), group=g)

    # a frame down the forearm for the armor: +Z toward the wrist, phi 0 facing outward
    out = (V((sx, 0, 0)) - lo_dir * lo_dir.x * sx).normalized()
    yl = -out
    xl = yl.cross(lo_dir)
    FA = Matrix.Translation(E_) @ Matrix((xl, yl, lo_dir)).transposed().to_4x4()
    front = 90 if (FA.to_3x3() @ V((1, 0, 0))).y < 0 else -90  # the phi that faces forward

    if s == 'R':
        # leather bracer: two overlapping wraps at the elbow, a laced sleeve, two rings at the wrist
        prof = [(0.050, 0.05), (0.0655, 0.045), (0.0690, 0.065), (0.0670, 0.200), (0.0640, 0.212), (0.0600, 0.212),
                (0.0655, 0.222), (0.0640, 0.335), (0.0605, 0.345), (0.0560, 0.345), (0.0530, 0.560), (0.0520, 0.590),
                (0.0570, 0.595), (0.0565, 0.685), (0.0520, 0.695), (0.0560, 0.705), (0.0550, 0.800), (0.0510, 0.812), (0.0450, 0.815), (0.0420, 0.960)]
        br = ck.lathe([(r, u * L_) for r, u in prof], seg=22, fn=lambda ph, j, x, y, z: (x, y * 0.95, z - 0.012 * max(0.0, math.cos(ph)) * smooth(0.10, 0.0, z)))
        P('bracer', ck.xform(br, FA), 'Leather', tone=0.55, bind='forearm.R', group=g, sharp=38)
        seam = [V((math.sin(rad(front)) * r, -math.cos(rad(front)) * r, u * L_)) for r, u in ((0.0690, 0.05), (0.0690, 0.13), (0.0670, 0.21), (0.0655, 0.28), (0.0630, 0.345), (0.0560, 0.40), (0.0540, 0.50), (0.0530, 0.585))]
        P('bracer_seam', ck.xform(an.strap(seam, [V((math.sin(rad(front)), 0, 0))] * len(seam), 0.013, 0.0035, under=0.01), FA), 'DarkLeather', bind='forearm.R', group=g, sharp=40)
        for bm, mt in an.glove('R', W_ + lo_dir * 0.002, H_ - W_, s=1.30, mat='DarkLeather', plate='Leather', palm_in=V((1, 0.10, 0))):
            P('hand', bm, mt, bind='hand.R', group=g)
    else:
        # the gauntlet: one smooth gold vambrace, its cuff rising in a wing over the elbow, a raised
        # band at the wrist and a plate on the back of the hand
        def rise(ph, z):
            return 0.054 * max(0.0, math.cos(ph - rad(8 * front / 90))) ** 1.6 * smooth(0.42 * L_, 0.0, z)

        def gfn(ph, j, x, y, z):
            w = max(0.0, math.cos(ph)) ** 1.6 * smooth(0.42 * L_, 0.0, z)
            return x * (1 + 0.17 * w), y * (0.93 + 0.10 * w), z - rise(ph, z)

        BODY = ck.K([(-0.30, 0.0745), (0.0, 0.0735), (0.16, 0.0715), (0.36, 0.0630), (0.58, 0.0545), (0.78, 0.0500), (0.95, 0.0500)])

        def on_gauntlet(ph, u, lift=0.0):
            r, z = BODY(u) + lift, u * L_
            x, y, z = gfn(ph, 0, math.sin(ph) * r, -math.cos(ph) * r, z)
            return FA @ V((x, y, z))

        prof = [(0.060, 0.035), (0.0745, 0.030), (0.0800, 0.040), (0.0800, 0.125), (0.0770, 0.140), (0.0725, 0.142)]
        prof += [(BODY(u), u) for u in (0.20, 0.30, 0.40, 0.52, 0.65, 0.765)]
        prof += [(0.0565, 0.770), (0.0605, 0.785), (0.0615, 0.830), (0.0600, 0.925), (0.0560, 0.945), (0.0420, 0.945)]
        gl = ck.lathe([(r, u * L_) for r, u in prof], seg=26, fn=gfn)
        ck.tint(gl, lambda co, n: ck.burn(0.62 + 0.38 * (0.5 + 0.5 * math.cos(3 * math.atan2(co.x, -co.y) - 0.7)) ** 1.4))
        P('gauntlet', ck.xform(gl, FA), 'Gold', bind='forearm.L', group=g, sharp=38)
        # engraved lines standing proud: a V down the outside with a boss either side, a scroll front and back
        def relief(path, r=0.0030):
            P('gauntlet_relief', ck.tube([on_gauntlet(rad(ph), u, 0.0012) for ph, u in path], r, n=5), 'Gold', bind='forearm.L', group=g)
        relief([(-34, 0.155), (-24, 0.26), (-12, 0.37), (0, 0.47), (12, 0.37), (24, 0.26), (34, 0.155)])
        for ph in (-46, 46):
            q = on_gauntlet(rad(ph), 0.42, 0.001)
            c_ = FA @ V((0, 0, 0.42 * L_))
            P('gauntlet_boss', ck.xform(ck.ellipsoid(V(), (0.0105, 0.0105, 0.0055), u=12, v=6), polar(q, q - c_)), 'Gold', bind='forearm.L', group=g)
        for side_ in (-1, 1):
            # the wing plate's edge runs down from the cuff to the wrist band, a scroll curling off it
            sc = []
            for k in range(17):
                t = k / 16
                ang = side_ * (t * 3.0 * PI + 0.2)
                rr = 0.0045 + 0.0170 * (1 - t)
                sc.append((side_ * 58 + math.degrees(rr * math.cos(ang) / 0.072), 0.30 + rr * math.sin(ang) * side_ / L_))
            relief(sc, 0.0032)
            relief([(side_ * 88, 0.15), (side_ * 86, 0.24), (side_ * 84, 0.36), (side_ * 78, 0.55), (side_ * 74, 0.76)], 0.0034)
        for bm, mt in an.glove('L', W_ + lo_dir * 0.002, H_ - W_, s=1.34, mat='DarkLeather', plate='Gold', palm_in=V((-1, 0.10, 0))):
            P('hand', bm, mt, bind='hand.L', group=g)

# ---------------------------------------------------------------- the pauldron: a riveted leather shell with a gold rim, over a second lame
PC = V((0.128, 0.004, 1.436))   # foot of its inner edge, beside the neck
APEX = V((0.142, 0.004, 1.556))
PRX, PRY = 0.196, 0.142
PB = [('shoulder.L', 0.62), ('upper_arm.L', 0.38)]


def rim_z(ph):
    """Height of the shell's lower edge: it drops to a point at the front and back corners."""
    a = abs(math.degrees(ph))
    return lerp(1.436, 1.378, clamp(a / 52)) if a < 52 else lerp(1.378, 1.440, clamp((a - 52) / 38))


def shell(ph, t, lift=0.0):
    """Pauldron surface: ph -90 front .. 0 outward .. 90 back, t 0 apex .. 1 rim."""
    zb = rim_z(ph)
    rh, zz = math.sin(t * PI / 2) ** 0.92, math.cos(t * PI / 2) ** 0.86
    d = V((math.cos(ph), math.sin(ph), 0))
    c_ = PC.lerp(APEX, zz)
    n_ = V((d.x * rh / PRX * 0.14, d.y * rh / PRY * 0.14, max(zz, 0.02))).normalized()
    return V((c_.x + d.x * PRX * rh, c_.y + d.y * PRY * rh, lerp(zb, APEX.z, zz))) + n_ * lift, n_


PHI = [-90, -80, -71, -61, -52, -42, -32, -21, -10, 0, 10, 21, 32, 42, 52, 61, 71, 80, 90]
rows = [[shell(rad(a), t)[0] for a in PHI] for t in (0.05, 0.16, 0.28, 0.41, 0.54, 0.67, 0.80, 0.91, 1.0)]
pa = ck.sheet(rows)
top_v = [v for v in pa.verts][:len(PHI)]
ctr = pa.verts.new(shell(0, 0.0)[0] - V((0.004, 0, 0)))
for a, b in zip(top_v, top_v[1:]):
    pa.faces.new((ctr, b, a))
ck.solid(pa, 0.012)
ck.tint(pa, lambda co, n: lerp(0.62, 1.0, smooth(0.0, 0.085, co.z - rim_z(math.atan2((co.y - PC.y) / PRY, max(1e-4, (co.x - PC.x) / PRX))))))
P('pauldron', pa, 'Leather', bind=PB, group='armL', sharp=60)
lame_rows = []
for k in range(4):
    row = []
    for a in PHI[2:-2]:
        ph = rad(a)
        t = k / 3
        low = lerp(1.328, 1.410, clamp(abs(a) / 71) ** 1.6)
        d = V((math.cos(ph), math.sin(ph), 0))
        rr = lerp(0.92, 1.07, t ** 0.8)
        row.append(V((PC.x + d.x * PRX * rr, PC.y + d.y * PRY * 0.96 * rr, lerp(1.455, low, t))))
    lame_rows.append(row)
LB = [('shoulder.L', 0.42), ('upper_arm.L', 0.58)]
P('pauldron_lame', ck.sheet(lame_rows, thickness=0.010), 'Leather', bind=LB, group='armL', sharp=60)


def rim_trim(name, path, center, width, thick, bind, closed=False, under=0.013):
    nrm = [(q - center).normalized() for q in path]
    P(name, an.strap(path, nrm, width, thick, closed=closed, under=under, bevel=0.45), 'Gold', bind=bind, group='armL', sharp=45)


rim_trim('lame_rim', [q + V((0, 0, 0.004)) for q in lame_rows[-1]], V((0.15, 0.004, 1.40)), 0.017, 0.007, LB)
# the rim runs round the lower edge and up over the shoulder, where it stands up as a collar
low = [shell(rad(a), 0.985)[0] for a in PHI]
arch = [shell(rad(90), t)[0] for t in (0.90, 0.74, 0.56, 0.38, 0.20)] + [shell(0, 0.0)[0]] + [shell(rad(-90), t)[0] for t in (0.20, 0.38, 0.56, 0.74, 0.90)]
nl = [(q - V((0.19, 0.004, 1.42))).normalized() for q in low]
na = [(q - V((0.165, 0.004, 1.44))).normalized() for q in arch]
P('pauldron_rim', an.strap(low + arch, nl + na, 0.022, 0.012, closed=True, under=0.014, bevel=0.45), 'Gold', bind=PB, group='armL', sharp=45)
for a, t, r in ((-60, 0.76, 0.0170), (-30, 0.52, 0.0200), (-8, 0.76, 0.0170), (-74, 0.42, 0.0145), (60, 0.76, 0.0170), (30, 0.52, 0.0200), (18, 0.80, 0.0160), (74, 0.42, 0.0145)):
    q, nn = shell(rad(a), t, 0.001)
    stud = ck.lathe([(r * 1.05, -0.004), (r * 1.05, 0.003), (r * 0.80, 0.0065), (r * 0.42, 0.0125)], seg=8, pole1=True)
    P('stud', ck.xform(stud, polar(q, nn)), 'Gold', bind=PB, group='armL', flat=True)

# ---------------------------------------------------------------- legs: loose trousers bunching into folded-over boots
for s, sx in (('L', 1), ('R', -1)):
    def m(p):
        return V((p[0] * sx, p[1], p[2]))
    H_, K_, A_ = m(J['hip']), m(J['knee']), m(J['ankle'])
    g = 'leg' + s
    pp = an.spline([H_ + V((0, 0, 0.03)), H_ + V((0, 0, -0.06)), H_.lerp(K_, 0.5), K_ + V((0, 0, 0.05)), K_ + V((0, 0.002, -0.03)), K_.lerp(A_, 0.22), V((A_.x, A_.y, 0.394))], 17)
    pr = [q.x for q in an.spline([(0.060, 0), (0.069, 0), (0.077, 0), (0.071, 0), (0.069, 0), (0.0755, 0), (0.054, 0)], 17)]

    def leg_folds(t, th, x, y):
        k = 0.105 * smooth(0.50, 0.70, t) + 0.030 * smooth(0.05, 0.2, t)
        f = 1 + k * math.sin(t * 25 + 1.8 * math.sin(th + 0.5)) * (0.55 + 0.45 * math.cos(th * 2 + 0.6))
        return x * f, y * f
    pants = ck.tube(pp, pr, n=18, cap0='round', cap1=None, fn=leg_folds)
    P('pants', pants, 'Pants', bind=chain('hips', 'thigh.' + s, 'shin.' + s, blend=0.075), group=g)

    def foot_bind(co, s=s):
        A = BP['foot.' + s][0]
        Bl = BP['toe.' + s][0]
        up = smooth(A.z + 0.02, A.z + 0.09, co.z)
        toe = smooth(Bl.y + 0.025, Bl.y - 0.02, co.y) * (1 - up)
        return {'shin.' + s: up, 'foot.' + s: (1 - up) * (1 - toe), 'toe.' + s: toe}

    ax = A_.x
    shaft_p = an.spline([V((ax, 0.004, 0.412)), V((ax, 0.006, 0.30)), V((ax, 0.008, 0.20)), V((ax, 0.004, 0.13)), V((ax, 0.0, 0.075))], 12)
    shaft_r = [tuple(q)[:2] for q in an.spline([(0.066, 0.064, 0), (0.061, 0.060, 0), (0.054, 0.053, 0), (0.054, 0.052, 0), (0.052, 0.050, 0)], 12)]
    shaft = ck.tube(shaft_p, shaft_r, n=18, cap0=None, cap1=None,
                    fn=lambda t, th, x, y: (x * (1 + 0.05 * gauss(t - 0.80, 0.05) - 0.03 * gauss(t - 0.70, 0.05)), y * (1 + 0.05 * gauss(t - 0.80, 0.05) - 0.03 * gauss(t - 0.70, 0.05))))
    FOOT = [  # y, half width, top z: heel to toe
        (0.074, 0.016, 0.060), (0.066, 0.034, 0.088), (0.050, 0.046, 0.115), (0.022, 0.052, 0.142), (-0.012, 0.054, 0.150), (-0.045, 0.055, 0.138),
        (-0.082, 0.061, 0.114), (-0.118, 0.067, 0.100), (-0.152, 0.068, 0.092), (-0.180, 0.060, 0.080), (-0.198, 0.045, 0.064), (-0.208, 0.026, 0.048)]
    BOT = 0.016
    foot = ck.loft([ck.ring(V((ax, y, (top_ + BOT) / 2)), V((1, 0, 0)), V((0, 0, 1)), hw, (top_ - BOT) / 2, 16, p=2.5) for y, hw, top_ in FOOT],
                   pole0=V((ax, 0.077, 0.036)), pole1=V((ax, -0.211, 0.030)))
    BS = an.Surface(ck.join(shaft.copy(), foot.copy()))
    P('boot', shaft, 'Leather', tone=0.58, bind=foot_bind, group=g)
    P('boot', foot, 'Leather', tone=0.58, bind=foot_bind, group=g)
    # the sole: a welt around the boot, with a heel block
    def outline(z, grow, y0=0.080, y1=-0.216):
        ks = an.spline([(hw, y, 0) for y, hw, _ in FOOT], 15)
        lf = [V((ax + (q.x + grow), clamp(q.y * 1.02 + (grow if q.y > 0 else -grow) * 0.8, y1, y0), z)) for q in ks]
        return lf + [V((2 * ax - q.x, q.y, z)) for q in reversed(lf)]
    sole = ck.loft([outline(0.0, 0.002), outline(0.004, 0.0065), outline(0.019, 0.0080), outline(0.024, 0.0050), outline(0.025, -0.004)], close0=True)
    P('sole', sole, 'Sole', bind=foot_bind, group=g, sharp=50)
    # toe cap seam, ankle strap with buckles, folded cuff split at the front
    seam = [V((q.x, -0.124 - 0.014 * math.sin(a), q.z)) for a, q in
            [(a, V((ax + 0.0685 * math.copysign(abs(math.cos(a)) ** 0.8, math.cos(a)), 0, 0.058 + 0.0415 * math.copysign(abs(math.sin(a)) ** 0.8, math.sin(a))))) for a in [PI * (-0.12 + 1.24 * i / 14) for i in range(15)]]]
    P('boot_seam', ck.tube(seam, 0.0034, n=5), 'DarkLeather', bind=foot_bind, group=g)
    gp, gn = an.girdle(BS, V((ax, -0.004, 0.142)), V((0, 0.30, 1)), 22, lift=0.001, reach=0.12)
    P('boot_strap', an.strap(gp, gn, 0.026, 0.0075, closed=True, under=0.006), 'DarkLeather', bind=foot_bind, group=g, sharp=50)
    for i, big in ((6, sx > 0), (16, sx < 0)):
        q, nn = gp[i], gn[i]
        sz = 0.017 if big else 0.013
        sq = [framed(q + nn * 0.010, nn) @ V((a * sz, 0, b * sz)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        P('boot_buckle', an.strap(sq, [nn] * 4, 0.0075, 0.005, closed=True, under=0.004), 'Gold', bind=foot_bind, group=g, sharp=40)

    def cuff_fn(ph, j, x, y, z):
        k = j / 5
        gap = rad(lerp(1.0, 21, smooth(0.10, 1.0, k)))
        a = gap + (2 * PI - 2 * gap) * ph / (2 * PI)
        r = math.hypot(x, y)
        near = max(gauss(a - gap, 0.55), gauss(2 * PI - gap - a, 0.55))
        return math.sin(a) * r, -math.cos(a) * r, z - 0.022 * near * k - 0.004 * math.sin(a * 3 + 1) * k
    cprof = [(0.066, 0.408), (0.074, 0.421), (0.0815, 0.411), (0.0835, 0.382), (0.0870, 0.346), (0.0935, 0.312)]
    cf = ck.lathe(cprof, seg=20, phi0=0.0, phi1=2 * PI - 1e-4, c=V((ax, 0.004, 0)), fn=cuff_fn)
    ck.solid(cf, 0.007)
    P('boot_cuff', cf, 'Leather', tone=0.66, bind=foot_bind, group=g, sharp=55)

# ---------------------------------------------------------------- cape (team color): gold down both edges and along the hem
NR, NC = 15, 19
CW = ck.K([(0.70, 0.340), (0.90, 0.290), (1.10, 0.243), (1.27, 0.208), (1.40, 0.172)])


def cape_pt(u, t):
    z = lerp(1.425, 0.600 + 0.078 * abs(u) ** 1.7 + 0.008 * math.sin(u * 8), t)
    x = u * CW(clamp(z, 0.70, 1.40))
    f = t ** 1.15 * 0.026 * (math.sin(u * PI * 3.2 + 0.5) + 0.45 * math.sin(u * PI * 5.6 + 1.9))
    return V((x, lerp(0.140, 0.292, t ** 1.05) - lerp(2.3, 1.15, t ** 0.7) * x * x + f, z))


crow = [[cape_pt(2 * j / (NC - 1) - 1, i / (NR - 1)) for j in range(NC)] for i in range(NR)]


def cape_bind(co):
    wl = smooth(-0.13, 0.13, co.x)
    out = {}
    for s, ws in (('l', wl), ('r', 1 - wl)):
        if ws < 1e-4:
            continue
        for b, w in ck.chain_weights(co, CAPE[s], BP, 0.09).items():
            out[b] = out.get(b, 0) + w * ws
    pin = smooth(1.20, 1.33, co.z)  # held down by the harness
    out = {b: w * (1 - pin) for b, w in out.items()}
    out['chest'] = out.get('chest', 0) + pin
    return out


cape = ck.sheet(crow, thickness=0.007)
CS = an.Surface(cape)


def cape_paint(co, n):
    """Dark lining toward the legs, folds painted deeper than they're modeled."""
    u = co.x / CW(clamp(co.z, 0.70, 1.40))
    t = clamp((1.425 - co.z) / 0.82)
    fold = (0.5 + 0.5 * math.sin(u * PI * 3.2 + 0.5)) ** 0.8 * (0.82 + 0.18 * math.sin(u * PI * 9.0))
    return 0.42 if n.y < 0 else lerp(1.0, lerp(0.52, 1.0, fold), smooth(0.03, 0.45, t)) * lerp(1.0, 0.86, smooth(0.4, 1.0, t))


P('cape', ck.tint(cape, cape_paint), 'Cape', bind=cape_bind, group='cape')
edge = [crow[i][0] for i in range(1, NR)] + crow[-1][1:-1] + [crow[i][-1] for i in range(NR - 1, 0, -1)]
inner = [crow[i][1] for i in range(1, NR)] + crow[-2][1:-1] + [crow[i][-2] for i in range(NR - 1, 0, -1)]
en = []
for i, q in enumerate(edge):
    t_ = edge[min(len(edge) - 1, i + 1)] - edge[max(0, i - 1)]
    en.append((inner[i] - q).cross(t_).normalized())  # outward: the edge runs down, across and back up
P('cape_trim', an.strap([q + (inner[i] - q).normalized() * 0.007 for i, q in enumerate(edge)], en, 0.022, 0.012, under=0.012), 'Gold', bind=cape_bind, group='cape', sharp=50)

# ---------------------------------------------------------------- the cowl: cape cloth gathered over his right shoulder and draped across the back
IN_ = an.spline([(-0.121, -0.098, 1.436), (-0.114, -0.070, 1.464), (-0.098, -0.004, 1.500), (-0.074, 0.056, 1.502), (0.0, 0.090, 1.486), (0.078, 0.062, 1.488), (0.112, 0.006, 1.478)], 23)
OUT_ = an.spline([(-0.163, -0.084, 1.433), (-0.188, -0.058, 1.450), (-0.206, 0.012, 1.452), (-0.176, 0.090, 1.408), (-0.010, 0.166, 1.318), (0.168, 0.094, 1.392), (0.196, 0.010, 1.430)], 23)
crows = []
NP = 17
for i, (a, b) in enumerate(zip(IN_, OUT_)):
    s_ = i / 22
    mid = (a + b) / 2
    n_ = (mid - V((0, 0.0, 1.36))).normalized()
    fat = lerp(0.016, 0.034, smooth(0.0, 0.18, s_)) * lerp(1.0, 0.65, smooth(0.45, 0.9, s_))
    pinch = lerp(0.25, 1.0, smooth(0.02, 0.22, s_))  # gathered flat where the clip holds it
    row = []
    for j in range(NP):
        v = j / (NP - 1)
        env = math.sin(PI * clamp(v * 0.96 + 0.02)) ** 0.6
        pleat = 0.5 + 0.5 * math.cos(v * PI * 2 * 3.5 + 0.9 * math.sin(s_ * 5))
        row.append(a.lerp(b, v) + n_ * (fat * env + 0.0115 * (pleat - 0.35) * env) * pinch)
    crows.append(row)
cowl = ck.sheet(crows, thickness=0.008)


def cowl_bind(co):
    w = torso_bind(co)
    k = smooth(0.12, 0.02, co.y)
    out = {b: v * k for b, v in w.items()}
    out['chest'] = out.get('chest', 0) + 1 - k
    return out


CWS = an.Surface(ck.join(cowl.copy(), cape_ref := ck.sheet(crow, thickness=0.010)))
P('cowl', cowl, 'Cape', bind=cowl_bind)


def back_strap(ctrl, n):
    pts, nrm = [], []
    for q in an.spline([V((x, 0, z)) for x, z in ctrl], n):
        loc, nn = CWS.ray(V((q.x, 0.6, q.z)), V((0, -1, 0)))
        if loc is None:
            loc, nn = CWS.nearest(V((q.x, 0.12, q.z)))
        pts.append(loc)
        nrm.append(V((q.x * 2.2, 1, 0.25)).normalized())
    for _ in range(4):
        sm = [pts[0]] + [(pts[i - 1] + pts[i] * 2 + pts[i + 1]) / 4 for i in range(1, n - 1)] + [pts[-1]]
        pts = [a if a.y > b.y else V((a.x, b.y, a.z)) for a, b in zip(sm, pts)]
    return [p + n_ * 0.002 for p, n_ in zip(pts, nrm)], nrm


b1, m1 = back_strap([(0.182, 1.420), (0.09, 1.366), (0.02, 1.336), (-0.048, 1.306)], 12)
b2, m2 = back_strap([(-0.048, 1.306), (-0.080, 1.352), (-0.112, 1.398), (-0.142, 1.436)], 10)
for p_, n_ in ((b1, m1), (b2, m2)):
    P('strap_back', an.strap(p_, n_, STRAP_W, 0.009, under=0.010), 'Leather', tone=0.52, bind='chest', sharp=50)
keeper(b2[0] + m2[0] * 0.008, m2[0], V((0.35, 0, 1)), (0.058, 0.058, 0.020), 'Leather', 'chest', 'plate')
P('plate_stud', ck.xform(ck.ellipsoid(V(), (0.011, 0.011, 0.008), u=10, v=6), polar(b2[0] + m2[0] * 0.018, m2[0])), 'Gold', bind='chest')
keeper(b2[8] + m2[8] * 0.008, m2[8], b2[9] - b2[7], (0.062, 0.022, 0.024), 'Gold', 'chest', 'clip')

body, TRIS, TOP = ck.assemble('Wayfinder', rig, HEIGHT)

if OPTS['skip_anim']:
    if OPTS['out']:
        ck.export(rig, body, OPTS['out'])
    print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
    raise SystemExit

# ---------------------------------------------------------------- motion
CAPSULES = [('capsule', 'hips', 0.2), ('capsule', 'spine', 0.15), ('capsule', 'chest', 0.15),
            ('capsule', 'thigh.L', 0.1), ('capsule', 'thigh.R', 0.1), ('capsule', 'shin.L', 0.075), ('capsule', 'shin.R', 0.075)]
PLANES = [('chest', (0, 0.128, 1.3), (0, 1, 0), 0.0), ('hips', (0, 0.178, 0.9), (0, 1, 0), 0.0), (None, None, None, 0.02)]


def capes(drag=0.03, stiff=0.05, damp=0.08, flutter=None):
    R = ck.Rig(rig)
    return [ck.Chain(R, CAPE[s], stiff=stiff, damp=damp, drag=drag, falloff=0.55, colliders=CAPSULES, planes=PLANES,
                     flutter=flutter, seed=1.9 * i) for i, s in enumerate(('l', 'r'))]


arm, bend, clav, side = mo.arm, mo.bend, mo.clav, mo.side
STANCE_L = (0.14, -0.045, 0.1, 0.0, 0.0, 9.0)
STANCE_R = (-0.13, 0.065, 0.1, 0.0, 0.0, -16.0)
IDLE = mo.pose(None,
               at_hips=(0.004, 0.012, -0.036), hips=(3, 0, -7), spine=(2, 0, 3), chest=(3, 0, 4), neck=(-1, 0, 0), head=(0, 0, 0),
               shoulder_L=clav('L', 0, 2), shoulder_R=clav('R', 0, 0),
               upper_arm_L=arm('L', 12, 4, 12), forearm_L=bend('L', 38), hand_L=bend('L', -6, 4),
               upper_arm_R=arm('R', -4, 3, -4), forearm_R=bend('R', 16), hand_R=bend('R', 6),
               leg_L=STANCE_L, leg_R=STANCE_R)
LAG = {'forearm.L': 0.7, 'forearm.R': 0.7, 'hand.L': 1.3, 'hand.R': 1.3, 'head': 0.8, 'neck': 0.4}
# strikes stay crisp: the blow must be fully extended on its release frame
LAG_HIT = {'forearm.L': 0.25, 'forearm.R': 0.25, 'hand.L': 0.5, 'hand.R': 0.5, 'head': 0.6, 'neck': 0.3}

IDLE_N = 72


def idle_fn(f):
    ph = 2 * PI * f / IDLE_N
    b = math.sin(ph)
    layer = mo.pose(None,
                    at_hips=(0.007 * math.sin(ph + 0.3), 0, 0.004 * math.cos(2 * ph)),
                    hips=(0, 1.0 * math.sin(ph + 0.3), 0),
                    spine=(0.6 * b, 0, 0), chest=(1.4 * b, 0, 0),
                    shoulder_L=clav('L', 1.3 * math.sin(ph - 0.4)), shoulder_R=clav('R', 1.3 * math.sin(ph - 0.4)),
                    upper_arm_L=arm('L', 1.6 * math.sin(ph - 0.7), 1.0 * math.sin(ph - 0.6)),
                    upper_arm_R=arm('R', 1.3 * math.sin(ph - 0.8), 1.0 * math.sin(ph - 0.6)),
                    forearm_L=bend('L', 2.5 * math.sin(ph - 1.0)), forearm_R=bend('R', 2 * math.sin(ph - 1.1)),
                    hand_L=bend('L', 4 * math.sin(2 * ph - 0.5), 0, 6 * math.sin(ph)),
                    head=(-1.2 * math.sin(ph - 0.9), 0.8 * math.sin(ph), 4 * math.sin(ph + 0.5) + 1.5 * math.sin(2 * ph)))
    return mo.split(mo.add(IDLE, layer))


RUN_N = 20


def run_fn(f):
    f = f + 3  # the loop seam falls at mid-stance and mid-swing, the calmest moments
    c = math.cos(2 * PI * f / RUN_N)
    ca = math.cos(2 * PI * (f - 1) / RUN_N)
    sa = math.sin(2 * PI * (f - 1) / RUN_N)
    legs = mo.run_gait(f, RUN_N, RUN_SPEED, stance_x=0.092, contact=-0.22, duty=0.3, kick=0.3, knee_drive=0.17)
    p = mo.pose(None,
                at_hips=(0, -0.03, mo.bob(f, RUN_N, mid=-0.062, amp=0.065, lowest=0.12)),
                hips=(10, -3 * math.cos(2 * PI * (f - 3) / RUN_N), -9 * c), spine=(5, 0, 4 * c), chest=(5, 0, 9 * c),
                neck=(-4, 0, -3 * c), head=(-7, 0, -4 * c),
                shoulder_L=clav('L', 2, -5 * ca), shoulder_R=clav('R', 2, 5 * ca),
                upper_arm_L=arm('L', 8 - 40 * ca, 14, 8), forearm_L=bend('L', 82 - 14 * ca), hand_L=bend('L', -4 + 8 * sa),
                upper_arm_R=arm('R', 8 + 40 * ca, 14, 8), forearm_R=bend('R', 82 + 14 * ca), hand_R=bend('R', -4 - 8 * sa))
    p.update(legs)
    return mo.split(p)


# Attack: a palm strike with the gauntlet, the bolt leaving at frame 9.
A4 = mo.pose(IDLE, at_hips=(0.0, 0.035, -0.055), hips=(1, 0, 6), spine=(-2, 0, 10), chest=(-4, 0, 18), neck=(0, 0, -6), head=(2, 0, -16),
             shoulder_L=clav('L', 4, -10), upper_arm_L=arm('L', -32, 22, 0), forearm_L=bend('L', 100), hand_L=bend('L', -50),
             upper_arm_R=arm('R', 36, 10, 18), forearm_R=bend('R', 64), hand_R=bend('R', 10),
             leg_L=(0.14, -0.06, 0.1, 0, 0, 10), leg_R=(-0.135, 0.075, 0.1, 0, 0, -18))
A6 = mo.pose(A4, chest=(-5, 0, 22), spine=(-2, 0, 12), upper_arm_L=arm('L', -38, 24, 0), forearm_L=bend('L', 104), leg_L=(0.15, -0.11, 0.135, -6, 0, 10))
A9 = mo.pose(IDLE, at_hips=(0.0, -0.06, -0.07), hips=(5, 0, -16), spine=(4, 0, -8), chest=(8, 0, -14), neck=(-2, 0, 6), head=(-2, 0, 18),
             shoulder_L=clav('L', 4, 12), upper_arm_L=arm('L', 86, 8, 0), forearm_L=bend('L', 4), hand_L=bend('L', -78),
             upper_arm_R=arm('R', -38, 22, 0), forearm_R=bend('R', 70), hand_R=bend('R', 0),
             leg_L=(0.155, -0.2, 0.1, -2, 0, 12), leg_R=(-0.13, 0.11, 0.135, 24, 22, -16))
A11 = mo.pose(A9, upper_arm_L=arm('L', 95, 8, 0), hand_L=bend('L', -84), chest=(8, 0, -17))
A15 = mo.pose(A9, at_hips=(0, -0.05, -0.065), chest=(6, 0, -10), upper_arm_L=arm('L', 76, 10, 4), forearm_L=bend('L', 14), hand_L=bend('L', -60))
A19 = mo.pose(IDLE, at_hips=(0, -0.01, -0.045), chest=(4, 0, -2), upper_arm_L=arm('L', 30, 8, 8), forearm_L=bend('L', 40),
              leg_L=(0.145, -0.11, 0.135, -4, 0, 10))
ATTACK = mo.Timeline([(0, IDLE), (4, A4), (6, A6, 'e'), (9, A9), (11, A11), (15, A15, 'e'), (19, A19), (24, IDLE, 'e')], lag=LAG_HIT)

# Cast: gather the charge at the chest with both hands, then a braced two-handed push at frame 8.
C3 = mo.pose(IDLE, at_hips=(0, 0.03, -0.055), hips=(0, 0, 8), spine=(-2, 0, 9), chest=(-5, 0, 18), head=(2, 0, -16),
             shoulder_L=clav('L', 3, -8), shoulder_R=clav('R', 2, 8),
             upper_arm_L=arm('L', -28, 18, 8), forearm_L=bend('L', 88), hand_L=bend('L', -45),
             upper_arm_R=arm('R', 32, -14, 34), forearm_R=bend('R', 72), hand_R=bend('R', -10),
             leg_L=(0.14, -0.06, 0.1, 0, 0, 10), leg_R=(-0.135, 0.08, 0.1, 0, 0, -18))
C5 = mo.pose(C3, chest=(-7, 0, 22), at_hips=(0, 0.04, -0.065), upper_arm_L=arm('L', -32, 20, 8), forearm_L=bend('L', 92), leg_L=(0.15, -0.1, 0.13, -6, 0, 10))
C8 = mo.pose(IDLE, at_hips=(0, -0.08, -0.08), hips=(6, 0, -10), spine=(5, 0, -5), chest=(10, 0, -8), head=(-4, 0, 10),
             shoulder_L=clav('L', 5, 10), shoulder_R=clav('R', 4, 10),
             upper_arm_L=arm('L', 90, 4, 0), forearm_L=bend('L', 2), hand_L=bend('L', -80),
             upper_arm_R=arm('R', 72, -28, 30), forearm_R=bend('R', 28), hand_R=bend('R', -20),
             leg_L=(0.15, -0.21, 0.1, -3, 0, 12), leg_R=(-0.135, 0.13, 0.14, 26, 24, -16))
C10 = mo.pose(C8, upper_arm_L=arm('L', 99, 4, 0), chest=(6, 0, -10), at_hips=(0, -0.065, -0.075))
C13 = mo.pose(C8, at_hips=(0, -0.06, -0.07), upper_arm_L=arm('L', 84, 6, 2), forearm_L=bend('L', 10), upper_arm_R=arm('R', 50, -14, 20), forearm_R=bend('R', 50))
C16 = mo.pose(IDLE, at_hips=(0, -0.01, -0.045), upper_arm_L=arm('L', 34, 8, 8), forearm_L=bend('L', 40), leg_L=(0.145, -0.12, 0.135, -4, 0, 10))
CAST = mo.Timeline([(0, IDLE), (3, C3), (5, C5, 'e'), (8, C8), (10, C10), (13, C13, 'e'), (16, C16), (20, IDLE, 'e')], lag=LAG_HIT)

# Death: struck, the knees go, and a fall forward onto the chest, face turned to the side.
# Legs are posed directly (no IK) and the body is lifted onto the floor by probes.
IDLE_FK = {k: v for k, v in IDLE.items() if not k.startswith('leg.')}


def legs_fk(tL, sL, fL, tR, sR, fR, outL=4, outR=4):
    return {'thigh.L': side('L', tL, -outL), 'shin.L': side('L', sL), 'foot.L': side('L', fL),
            'thigh.R': side('R', tR, -outR), 'shin.R': side('R', sR), 'foot.R': side('R', fR)}


D0 = mo.merge(IDLE_FK, legs_fk(-8, 12, -4, 4, 10, -6, 5, 7))
D3 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.05, -0.03), hips=(-8, 0, -4), spine=(-6, 0, 0), chest=(-12, 0, 6), neck=(-6, 0, 0), head=(-20, 6, 8),
                      upper_arm_L=arm('L', 25, 40, 0), forearm_L=bend('L', 30), upper_arm_R=arm('R', 20, 35, 0), forearm_R=bend('R', 35)),
              legs_fk(-4, 8, -2, 8, 14, -4, 5, 7))
D8 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.06, -0.12), hips=(-4, 4, -6), spine=(-2, 0, 0), chest=(-6, 0, 4), head=(-10, 10, 6),
                      upper_arm_L=arm('L', 10, 25, 0), forearm_L=bend('L', 25), upper_arm_R=arm('R', 8, 22, 0), forearm_R=bend('R', 30)),
              legs_fk(-24, 40, 10, -14, 36, 8, 6, 8))
D14 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.02, -0.7), hips=(10, 3, -4), spine=(8, 0, 0), chest=(12, 0, 0), neck=(6, 0, 0), head=(16, 8, 0),
                       upper_arm_L=arm('L', 14, 12, 0), forearm_L=bend('L', 20), upper_arm_R=arm('R', 18, 10, 0), forearm_R=bend('R', 22)),
               legs_fk(-28, 108, 55, -22, 104, 55, 8, 8))
D22 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.2, -0.85), hips=(46, 4, -8), spine=(10, 0, 0), chest=(12, 0, 0), neck=(2, 0, 0), head=(4, 0, 20),
                       upper_arm_L=arm('L', 78, 28, 0), forearm_L=bend('L', 24), hand_L=bend('L', -40), upper_arm_R=arm('R', 72, 24, 0), forearm_R=bend('R', 26), hand_R=bend('R', -40)),
               legs_fk(-6, 82, 50, 2, 78, 50, 8, 8))
LIE = mo.pose(IDLE_FK, at_hips=(0, -0.4, -1.2), hips=(88, 6, -10), spine=(2, 0, 0), chest=(-2, 0, 0), neck=(-10, 0, 0), head=(-18, 0, 72),
              shoulder_L=clav('L', 8, 0), upper_arm_L=arm('L', 128, 40, 10), forearm_L=bend('L', 34), hand_L=bend('L', -20),
              upper_arm_R=arm('R', 12, 26, 0), forearm_R=bend('R', 20), hand_R=bend('R', 0))
D29 = mo.merge(mo.pose(LIE, hips=(92, 6, -10), chest=(-6, 0, 0)), legs_fk(4, 30, 40, -2, 24, 40, 10, 10))
D33 = mo.merge(mo.pose(LIE, at_hips=(0, -0.4, -1.14), hips=(85, 6, -10)), legs_fk(0, 22, 35, -4, 18, 35, 10, 10))
D40 = mo.merge(LIE, legs_fk(2, 18, 35, -4, 14, 35, 10, 10))
DEATH = mo.Timeline([(0, D0), (3, D3), (8, D8), (14, D14), (22, D22), (29, D29), (33, D33), (40, D40, 'e')], lag=LAG)
GROUND = [('hips', 0.3, 0.13), ('chest', 0.5, 0.15), ('chest', 1.0, 0.1), ('head', 0.45, 0.13), ('shin.L', 0, 0.06), ('shin.R', 0, 0.06),
          ('shin.L', 1, 0.06), ('shin.R', 1, 0.06), ('toe.L', 1, 0.02), ('toe.R', 1, 0.02), ('hand.L', 0.9, 0.03), ('hand.R', 0.9, 0.03),
          ('forearm.L', 0, 0.05), ('forearm.R', 0, 0.05), ('thigh.L', 0.5, 0.09), ('thigh.R', 0.5, 0.09)]

ck.bake_clip(rig, 'Idle', IDLE_N, idle_fn, loop=True, chains=capes())
ck.bake_clip(rig, 'Run', RUN_N, run_fn, loop=True, velocity=(0, -RUN_SPEED, 0), chains=capes(drag=0.025, stiff=0.008, damp=0.03, flutter=(14.0, RUN_N / 30)))
ck.bake_clip(rig, 'Attack', 24, lambda f: mo.split(ATTACK(f)), chains=capes())
ck.bake_clip(rig, 'Cast', 20, lambda f: mo.split(CAST(f)), chains=capes())
ck.bake_clip(rig, 'Death', 40, lambda f: mo.split(DEATH(f)), chains=capes(), ground=GROUND)

if OPTS['out']:
    ck.export(rig, body, OPTS['out'])
if OPTS['blend']:
    ck.save_blend(OPTS['blend'])
print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
