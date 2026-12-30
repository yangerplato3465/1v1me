"""
The Exiled Blade: a wandering swordsman under a wide straw hat. A slate-blue robe crossed by two
charcoal bands, a red scarf (the team color) with one long tail, a lacquered three-lame pauldron on
the left shoulder, bandaged forearms and shins, a long black ponytail, and a katana drawn from the
scabbard at the left hip.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/exiledblade.py -- \
      --out public/models/exiledblade.glb --blend art/exiledblade.blend

Game spec (src/client/three/gltfChampion.ts): fileHeight 1.85, Attack lands at frame 9, Cast at
frame 9, runSpeed 345, team material 'Scarf'. Dash holds its last frame while dashing; Ult (Final
Gale) lands at frame 60.

Positions come from the turnaround sheet (1 px = 2.02 mm at 2576 px wide, ground at y 1030).
"""
import os
import sys
import math
import random

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import champkit as ck
import anatomy as an
import motion as mo
import body as bd
from champkit import V, rad, smooth, lerp, clamp, gauss, PI
from mathutils import Matrix, Quaternion

OPTS = ck.cli()
ck.reset()

HEIGHT = 1.85
RUN_SPEED = 345 * HEIGHT / 170

# ---------------------------------------------------------------- palette
ck.material('Straw', '#e8c98c', rough=0.85)
ck.material('StrawDark', '#b08a55', rough=0.9)
ck.material('HatCord', '#c8413d', rough=0.7)
ck.material('Coat', '#627d94', rough=0.82)
ck.material('CoatTrim', '#7690a5', rough=0.8)
ck.material('CoatDark', '#4b494b', rough=0.75)
ck.material('Shirt', '#e2ddd0', rough=0.85)
ck.material('Stitch', '#8d7466', rough=0.85)
ck.material('Plate', '#4b4d70', rough=0.52, spec=0.45)
ck.material('Rivet', '#d8433c', rough=0.3, spec=0.7)
ck.material('Scarf', '#d0423e', rough=0.8)
ck.material('Skin', '#f0b68e', rough=0.55)
ck.material('Hair', '#3b393f', rough=0.42, spec=0.55)
ck.material('Brow', '#2b282b')
ck.material('Ink', '#1d1a1c')
ck.material('EyeWhite', '#f0ebe2', rough=0.3)
ck.material('Eye', '#6d8ba6', rough=0.25)
ck.material('Mouth', '#7d4238')
ck.material('Steel', '#dfe6ee', rough=0.25, spec=0.9)
ck.material('Edge', '#c8f1ff', rough=0.15, spec=1.0, emit=0.35)
ck.material('Sheath', '#3b3b4a', rough=0.50, spec=0.8)
ck.material('Gold', '#dca544', rough=0.40, spec=0.75)
ck.material('Leather', '#7d5138', rough=0.6, spec=0.45)
ck.material('DarkLeather', '#634536', rough=0.65, spec=0.4)
ck.material('Rope', '#8f6744', rough=0.8)
ck.material('Wrap', '#d2bd95', rough=0.88)
ck.material('Pants', '#505056', rough=0.88)
ck.material('Boot', '#594637', rough=0.7)
ck.material('Sole', '#4b382a', rough=0.9)

# skin holds a little light of its own, so the face still reads under the hat
_skin = next(n for n in ck.MATS['Skin'].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
_skin.inputs['Emission Color'].default_value = _skin.inputs['Base Color'].default_value
_skin.inputs['Emission Strength'].default_value = 0.10

# ---------------------------------------------------------------- skeleton
J = dict(hips=(0, 0, 0.92), spine=(0, 0, 1.04), chest=(0, 0, 1.18), neck=(0, 0, 1.43),
         head=(0, -0.004, 1.52), crown=(0, -0.004, 1.92),
         clav=(0.035, -0.012, 1.405), shoulder=(0.200, 0.004, 1.398), elbow=(0.298, 0.012, 1.125),
         wrist=(0.380, -0.026, 0.905), hand=(0.408, -0.048, 0.748),
         hip=(0.098, 0, 0.92), knee=(0.124, -0.012, 0.52), ankle=(0.138, 0.0, 0.1),
         ball=(0.138, -0.13, 0.03), toe=(0.138, -0.205, 0.03))
BONES = ck.humanoid(J)

# the hands: the right one is closed round the hilt; the left opens and closes on finger bones
HAND_S = 1.36
an.POSES['hilt'] = ((50, 76, 58), (52, 78, 58), (54, 80, 58), (57, 80, 58), (26, 40), 0)
HAND_AT = {}
for s, sx in (('L', 1), ('R', -1)):
    e_, w_, h_ = (V((J[k][0] * sx, J[k][1], J[k][2])) for k in ('elbow', 'wrist', 'hand'))
    HAND_AT[s] = (s, w_ + (w_ - e_).normalized() * 0.004, h_ - w_, V((-sx, 0.10 if s == 'L' else 0.0, 0)))


def hp(s, x, y, z):
    """A point of the hand, in the canonical left hand's frame (fingers -Z, palm -X, thumb -Y)."""
    return an.hand_point(*HAND_AT[s], V((x, y, z)) * HAND_S)


BONES += [('fingers.L', hp('L', -.001, 0, -.086), hp('L', -.0155, 0, -.120), 'hand.L'), ('fingertips.L', hp('L', -.0155, 0, -.120), hp('L', -.050, 0, -.146), 'fingers.L'),
          ('thumb.L', hp('L', -.009, -.033, -.032), hp('L', -.030, -.072, -.090), 'hand.L')]

# the katana's grip in the right hand: the handle runs across the palm, the edge faces down
HAND_DIR = HAND_AT['R'][2].normalized()
GRIP = hp('R', -.0300, 0, -.0835)
BAX = HAND_DIR.cross(V((1, 0, 0))).normalized()
if BAX.y > 0:
    BAX = -BAX
EDGE = (HAND_DIR - BAX * HAND_DIR.dot(BAX)).normalized()
BONES.append(('weapon', tuple(GRIP), tuple(GRIP + BAX * 0.25), 'hand.R'))
# the scabbard hangs from the sash on its own bone, so a fall can lay it flat
MOUTH = V((0.180, -0.140, 0.992))
SDIR = V((0.263, 0.784, -0.562)).normalized()
BONES.append(('sheath', tuple(MOUTH), tuple(MOUTH + SDIR * 0.3), 'hips'))

CHAINS = {}


def add_chain(name, pts, parent):
    names = ['%s.%d' % (name, i) for i in range(len(pts) - 1)]
    for i in range(len(names)):
        BONES.append((names[i], pts[i], pts[i + 1], parent if i == 0 else names[i - 1]))
    CHAINS[name] = names


add_chain('scarf', [(0.098, 0.098, 1.450), (0.104, 0.170, 1.300), (0.110, 0.180, 1.150), (0.119, 0.186, 1.005), (0.130, 0.198, 0.868)], 'chest')
for s, sx in (('l', 1), ('r', -1)):
    add_chain('coat_' + s, [(sx * 0.105, 0.128, 0.940), (sx * 0.125, 0.156, 0.740), (sx * 0.145, 0.186, 0.535)], 'hips')
add_chain('flap', [(0.002, -0.152, 0.950), (0.006, -0.168, 0.790), (0.012, -0.176, 0.617)], 'hips')
add_chain('charm', [(0.168, -0.152, 0.956), (0.171, -0.166, 0.870), (0.171, -0.168, 0.786)], 'hips')
add_chain('pony', [(0, 0.120, 1.598), (0, 0.196, 1.535), (0, 0.222, 1.410), (0.002, 0.224, 1.290), (0.020, 0.258, 1.165)], 'head')
rig = ck.armature('ExiledBlade', BONES)
BP = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}
chain = bd.chain

# painted wear per material: how much darker flats and creases are than ridges, how sharply, how warm
PAINT = {'Gold': (0.62, 2.0, 0.35), 'Leather': (0.52, 2.6, 0.25), 'DarkLeather': (0.45, 2.6, 0.2), 'Boot': (0.45, 3.0, 0.2), 'Sole': (0.4, 2.0, 0.2), 'Rope': (0.5, 2.0, 0.3),
         'Coat': (0.42, 5.0, 0.0), 'CoatTrim': (0.30, 3.0, 0.0), 'CoatDark': (0.40, 3.0, 0.0), 'Scarf': (0.40, 4.0, 0.0), 'Pants': (0.50, 5.5, 0.0), 'Wrap': (0.32, 3.0, 0.25),
         'Plate': (0.42, 2.5, 0.0), 'StrawDark': (0.4, 2.5, 0.3), 'Rivet': (0.45, 1.2, 0.0), 'Sheath': (0.35, 2.0, 0.0), 'Shirt': (0.3, 3.0, 0.1)}


def lit(n):
    """Painted light on bare skin: sides and undersides fall into warm shade."""
    return lerp(.56, 1.0, smooth(-.50, .62, .62 * n.z + .56 * abs(n.y)))


def P(name, bm, mat=None, bind='chest', group='core', tone=1.0, **kw):
    """A part, painted for its material; tone darkens it."""
    if tone != 1.0:
        ck.tint(bm, lambda co, n: tone)
    if mat in PAINT:
        ck.edge_tint(bm, *PAINT[mat])
    if mat == 'Gold':
        ck.tint(bm, lambda co, n: ck.burn(lerp(.58, 1.0, smooth(-.45, .55, n.z)), .3))
    return ck.part(name, bm, mat, bind=bind, group=group, **kw)


def ribbon(path, normals, width, thick, closed=False, under=0.0, taper=None):
    """an.strap without its underside, for trims that lie on a surface: half the triangles."""
    bm = ck.bmesh.new()
    n = len(path)
    rings = []
    for i in range(n):
        a = V(path[(i - 1) % n] if closed else path[max(0, i - 1)])
        b = V(path[(i + 1) % n] if closed else path[min(n - 1, i + 1)])
        tng = (b - a).normalized()
        nr = V(normals[i])
        nr = (nr - tng * nr.dot(tng)).normalized()
        across = nr.cross(tng).normalized()
        h = width / 2 * (taper(i / (n - 1)) if taper else 1.0)
        c = min(.8 * thick, h * .45)
        rings.append([bm.verts.new(V(path[i]) + across * x + nr * z) for x, z in ((-h, -under), (-h + c, thick), (h - c, thick), (h, -under))])
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(3):
            bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    ck.bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    if sum(f.normal.dot(V(normals[min(i // 3, n - 1)])) for i, f in enumerate(bm.faces) if i % 3 == 1) < 0:
        ck.bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


def polar(q, axis):
    """Turns a part built around +Z onto `axis` at q."""
    return Matrix.Translation(V(q)) @ V((0, 0, 1)).rotation_difference(V(axis).normalized()).to_matrix().to_4x4()


def pleat(x):
    """Folds one after another along x: 1 on the broad rolls, -1 in the narrow creases at whole numbers."""
    return 1 - 2 * (1 - abs(math.sin(PI * x))) ** 1.8


def framed(q, normal, up=V((0, 0, 1))):
    """Placement for a part built facing -Y (its front) with +Z up: front along `normal` at q."""
    y = -V(normal).normalized()
    z = (V(up) - y * V(up).dot(y)).normalized()
    return Matrix.Translation(V(q)) @ Matrix((y.cross(z), y, z)).transposed().to_4x4()


# ---------------------------------------------------------------- the robe's upper half, bloused over the sash
TORSO = [  # z, half width, half depth, centre y
    (0.985, 0.142, 0.122, -0.006), (1.030, 0.148, 0.127, -0.006), (1.050, 0.160, 0.135, -0.008), (1.072, 0.171, 0.143, -0.009), (1.100, 0.174, 0.145, -0.009),
    (1.145, 0.171, 0.140, -0.008), (1.200, 0.172, 0.135, -0.008), (1.255, 0.183, 0.135, -0.009), (1.310, 0.196, 0.134, -0.009),
    (1.355, 0.210, 0.124, -0.006), (1.392, 0.221, 0.112, -0.002), (1.418, 0.226, 0.100, 0.001),
    (1.436, 0.220, 0.090, 0.003), (1.453, 0.185, 0.083, 0.004), (1.471, 0.142, 0.076, 0.006), (1.486, 0.098, 0.070, 0.006), (1.498, 0.068, 0.062, 0.006)]
TORSO = [(a.x, a.y, a.z, b.y) for a, b in zip(an.spline([t[:3] for t in TORSO], 27), an.spline([(t[0], t[3], 0) for t in TORSO], 27))]


def gathers(a, z):
    """Cloth pulled in under the sash: -1 in a crease, 1 on a fold, by angle and height."""
    return (math.sin(a * 6 + 0.6 + (z - 1.0) * 10) + 0.8 * math.sin(a * 4 - 1.1 - (z - 1.0) * 18)) / 1.8


def torso_shape(p):
    x, y, z = p
    a = math.atan2(x, -y)
    if y < 0:
        y -= 0.007 * gauss(z - 1.285, 0.06) * gauss(abs(x) - 0.08, 0.07)
    else:
        y += 0.008 * gauss(z - 1.3, 0.08) * gauss(abs(x) - 0.09, 0.06)
    g = 1 + 0.050 * smooth(1.24, 1.08, z) * smooth(1.02, 1.06, z) * gathers(a, z)
    return V((x * g, y * g, z))


def loft_torso():
    # the section squares up at the shoulders, to meet the sleeves
    return ck.loft([ck.ring(V((0, cy, z)), V((1, 0, 0)), V((0, 1, 0)), rx, ry, 40, p=2.25 + .95 * smooth(1.26, 1.36, z) * smooth(1.48, 1.45, z)) for z, rx, ry, cy in TORSO],
                   pole0=V((0, 0, 0.98)), pole1=V((0, 0.006, 1.50)))


FLAT = an.Surface(loft_torso())  # without the folds, for the straps that lie across them
torso = loft_torso()
ck.deform(torso, torso_shape)
TS = an.Surface(torso)
ck.deform(torso, lambda p: p - V((0, 0, 0.022 * smooth(1.458, 1.480, p.z))))  # sunk out of the way of the bare neck


def crisp(d, w):
    """A painted fold: a hard dark edge on one side of the line, fading out on the other."""
    return smooth(-.18 * w, .10 * w, d) * smooth(w, .1 * w, d)


def robe_paint(co, n):
    x, y, z = co
    c = 1 - 0.42 * smooth(1.27, 1.10, z) * (0.5 - 0.5 * gathers(math.atan2(x, -y), z))
    c *= 1 - 0.34 * smooth(.130, .180, abs(x)) * gauss(z - 1.225, .065)                      # the armpits
    ax_ = abs(x)
    if y < 0:  # pulls running from the armpit toward the sash
        c *= 1 - .36 * crisp((z - 1.225) + .95 * (.175 - ax_), .030) * smooth(.060, .120, ax_)
        c *= 1 - .32 * crisp((z - 1.165) + .55 * (.175 - ax_), .026) * smooth(.075, .130, ax_)
    else:  # and across the back from shoulder to spine
        c *= 1 - .32 * crisp((z - 1.215) - .75 * (ax_ - .175), .034) * smooth(.020, .100, ax_)
        c *= 1 - .30 * crisp((z - 1.135) + .50 * (ax_ - .060), .028) * smooth(.180, .100, ax_)
        c *= 1 - .20 * gauss(x + .012, .018) * smooth(1.36, 1.28, z) * smooth(1.08, 1.16, z)  # the spine
    return c


torso_bind = bd.torso_bind(BP)
P('torso', ck.tint(torso, robe_paint), 'Coat', bind=torso_bind)


def chest_pt(x, z, lift):
    """On the front of the robe: outside both the folded surface and the smooth one."""
    a, n = TS.front(x, z)
    b, m = FLAT.front(x, z)
    q = a if a.y < b.y else b
    return V((x, q.y, z)) + m * lift, m


def chest_strap(name, pts, n, width, thick, lift, mat, tone=1.0, stitch=None, **kw):
    f = [chest_pt(q.x, q.y, lift) for q in an.spline([(x, z, 0) for x, z in pts], n)]
    bm = ribbon([a for a, _ in f], [b for _, b in f], width, thick, under=0.010, **kw)
    if stitch:
        ck.tint(bm, stitch)
    P(name, bm, mat, bind=torso_bind, tone=tone, sharp=55)
    return f


# what shows in the V: a charcoal collar and a sliver of white shirt
rows = []
for i in range(15):
    z = lerp(1.425, 1.150, i / 14)
    x0, x1 = lerp(-.108, -.080, i / 14), lerp(.080, -.045, min(1, i / 10.5))
    rows.append([chest_pt(lerp(x0, x1, j / 6), z, .0040)[0] for j in range(7)])
P('inner', ck.sheet(rows, thickness=0.004), 'CoatDark', bind=torso_bind, tone=0.78)
rows = []
for i in range(7):
    z = lerp(1.415, 1.322, i / 6)
    w = lerp(.046, .001, (i / 6) ** .9)
    rows.append([chest_pt(w * (j / 3 - 1), z, .0085 + .0025 * (1 - abs(j / 3 - 1)))[0] for j in range(7)])
P('shirt', ck.sheet(rows, thickness=0.003), 'Shirt', bind=torso_bind)
P('shirt_fold', ck.tube([chest_pt(x, z, .0118)[0] for x, z in ((.001, 1.395), (.002, 1.365), (.000, 1.334))], .0013, n=5), 'CoatDark', bind=torso_bind)

# the robe's open edges: a stitched facing down each side
for pts in ([(.107, 1.434), (.098, 1.400), (.087, 1.300), (.078, 1.191), (.058, 1.060)], [(-.121, 1.436), (-.101, 1.328), (-.088, 1.240), (-.0786, 1.168), (-.073, 1.060)]):
    chest_strap('facing', pts, 34, .0265, .0040, .0015, 'CoatTrim', tone=.86, stitch=lambda co, n: lerp(1.0, .72, smooth(.1, .8, math.sin(co.z * 260))))
    for d in (-.0140, .0140):
        chest_strap('facing_edge', [(x + d, z) for x, z in pts], 16, .0036, .0060, .0012, 'CoatDark', tone=.62)

# two charcoal bands crossing on the chest, the one from his right shoulder on top
chest_strap('band', [(.083, 1.426), (.060, 1.3736), (.030, 1.2995), (-.025, 1.210), (-.0600, 1.123), (-.0795, 1.052)], 20, .0520, .0060, .0050, 'CoatDark')
chest_strap('band', [(-.126, 1.438), (-.108, 1.390), (-.0814, 1.3277), (-.0045, 1.222), (.066, 1.134), (.112, 1.052)], 22, .0540, .0070, .0125, 'CoatDark')

# ---------------------------------------------------------------- waist: sash, belt, knot, cords, pouch
SX = ck.K([(.53, .263), (.668, .243), (.78, .216), (.90, .186), (.955, .169), (1.01, .1555), (1.066, .1535)])
SYF = ck.K([(.53, .172), (.617, .168), (.75, .164), (.90, .153), (.955, .147), (1.01, .1405), (1.066, .1380)])
SYB = ck.K([(.53, .212), (.65, .190), (.77, .168), (.86, .152), (.955, .138), (1.01, .1310), (1.066, .1290)])
SP = 2.3


def skirt(deg, z, lift=0.0):
    """The robe's surface from the sash down, at an angle (0 front, 90 his left, 180 back): (point, normal)."""
    a, e = rad(deg), 2 / SP
    sa, ca = math.sin(a), math.cos(a)
    rx, ry = SX(z), SYF(z) if ca > 0 else SYB(z)
    x, y = rx * math.copysign(abs(sa) ** e, sa), -ry * math.copysign(abs(ca) ** e, ca)
    n = V((math.copysign(abs(x / rx) ** (SP - 1), x) / rx, math.copysign(abs(y / ry) ** (SP - 1), y) / ry, 0)).normalized()
    return V((x, y - .006, z)) + n * lift, n


def skirt_x(x, z, lift=0.0):
    """The same, at a given x on the front."""
    return skirt(math.degrees(math.asin(clamp(abs(x) / SX(z), 0, 1) ** (SP / 2))) * math.copysign(1, x), z, lift)


SASH_BIND = chain('hips', 'spine', blend=0.05)
rows = []
for z, lift in ((.950, -.012), (.950, .0055), (.968, .0070), (.984, .0040), (.992, .0062), (1.030, .0065), (1.050, .0085), (1.0640, .0080), (1.0665, -.012)):
    rows.append([skirt(360 * i / 40, z + (.003 * math.sin(rad(360 * i / 40) * 3 + 1) if lift > 0 else 0), lift)[0] for i in range(40)])
P('sash', ck.loft(rows), 'CoatDark', bind=SASH_BIND)

BELT_Z = 1.006


def tooled(co, n):
    """A twisted-rope pattern pressed into the leather."""
    a = math.atan2(co.x, -co.y)
    return lerp(1.0, .66, smooth(.0, .8, math.sin(a * 46 + (co.z - BELT_Z) * 160)))


f = [skirt(360 * i / 84, BELT_Z, .0075) for i in range(84)]
P('belt', ck.tint(ribbon([a for a, _ in f], [b for _, b in f], .0480, .0085, closed=True, under=.008), tooled), 'Leather', bind='hips', tone=.86, sharp=50)
for dz in (-.0205, .0205):
    P('belt_edge', ribbon([a + V((0, 0, dz)) for a, _ in f[::2]], [b for _, b in f[::2]], .0065, .0105, closed=True, under=.004), 'Leather', bind='hips', sharp=50)
f = [skirt_x(x, BELT_Z, .0165) for x in (-.004, .010, .024, .040, .056)]  # the plain tip running through the buckle
P('belt_tip', an.strap([a for a, _ in f], [b for _, b in f], .0400, .0060, under=.008), 'Leather', bind='hips', sharp=50)
q, nn = skirt_x(.0340, BELT_Z, .0205)
P('belt_loop', ck.xform(ck.rbox(V(), (.0150, .0100, .0560), bevel=.0035), framed(q, nn)), 'Leather', bind='hips', tone=.9)
bz, bn = skirt_x(-.0190, BELT_Z, .0180)
BM = framed(bz, bn)
fr = [(-.0310, -.0300), (.0310, -.0300), (.0310, .0300), (-.0310, .0300)]
fp = []
for i, (a, b) in enumerate(fr):  # rounded corners
    c_, d_ = fr[(i + 1) % 4]
    fp += [BM @ V((lerp(a, c_, t), .0050 * (abs(lerp(a, c_, t)) / .031) ** 2, lerp(b, d_, t))) for t in (.05, .14, .5, .86)]
P('buckle', an.strap(fp, [bn] * len(fp), .0135, .0100, closed=True, under=.006), 'Gold', bind='hips', sharp=45)
P('buckle_pin', ck.xform(ck.tube([V((-.0320, -.0100, 0)), V((-.0150, -.0135, 0)), V((.0040, -.0110, 0))], [.0058, .0056, .0040], n=8), BM), 'Gold', bind='hips')


def braid(t, th, x, y):
    k = 1 + .18 * math.cos(3 * th)
    return x * k, y * k


def rope(name, pts, r, n, mat='Rope', bind='hips', turns=8.0, sides=9, group='core', tone=1.0, **kw):
    """A twisted cord: three strands that wind round each other, dark in the furrows."""
    path = an.spline(pts, n)
    bm = ck.tube(path, r, n=sides, twist=turns, fn=braid, **kw)
    P(name, bm, mat, bind=bind, group=group, tone=tone)


KN, KD = skirt_x(.0720, BELT_Z - .003, .0200)
KM = framed(KN, KD)


def kp(*pts):
    return [KM @ V(q) for q in pts]


# the belt's loose end is tied in a fat knot beside the buckle
rope('knot', kp((-.036, .002, .010), (-.014, -.010, .020), (.016, -.016, .010), (.034, -.006, -.014), (.044, .006, -.026)), .0125, 12, 'Leather', turns=5, tone=.95)
rope('knot', kp((.012, .004, .030), (.004, -.012, .026), (-.008, -.022, .004), (-.012, -.016, -.018), (-.010, -.006, -.030)), .0120, 12, 'Leather', turns=5)
rope('knot', kp((-.030, .000, -.012), (-.006, -.010, -.016), (.016, -.012, -.004), (.034, -.006, .016), (.040, .006, .024)), .0110, 12, 'Leather', turns=5, tone=.85)
# its second turn slants down past the scabbard and round to the back, where the sash's own end crosses it
LOW = ck.K([(24, .990), (50, .962), (75, .940), (110, .925), (150, .920), (185, .930), (225, .950), (250, .968)])
f = [skirt(d, LOW(d), .0085) for d in range(26, 158, 6)]
P('belt_low', ck.tint(ribbon([a for a, _ in f], [b for _, b in f], .0300, .0070, under=.006), tooled), 'Leather', bind='hips', tone=.88, sharp=50)
f = [skirt(d, LOW(d) + .004, .0100) for d in range(140, 252, 8)]
P('sash_end', ribbon([a for a, _ in f], [b for _, b in f], .0340, .0060, under=.006), 'CoatDark', bind='hips', sharp=50)


def tassel(top, end, r, mat, bind, group):
    """Loose threads below a bound neck."""
    top, end = V(top), V(end)
    pts = [top.lerp(end, t) for t in (0, .14, .35, .70, 1.0)]
    bm = ck.tube(pts, [r * k for k in (.50, .62, .86, 1.0, .92)], n=14, cap0=None, cap1='round',
                 fn=lambda t, th, x, y: (x * (1 + .20 * t * math.cos(7 * th)), y * .85 * (1 + .20 * t * math.cos(7 * th))))
    ck.tint(bm, lambda co, n: lerp(1.0, .72, smooth(.25, 0, (co - top).length / (end - top).length)))
    P('tassel', bm, mat, bind=bind, group=group)


cb = bd.ribbon_bind(BP, {'f': CHAINS['flap']}, pin_bone='hips', pin_z=(0.92, 0.95), blend=0.07)   # it lies on the front panel
rope('cord', [(.0635, -.164, .992), (.0640, -.176, .940), (.0660, -.184, .880)], .0095, 12, bind=cb, turns=9, group='flap')
for dz in (.002, -.009):
    P('cord_whip', ck.torus(V((.0662, -.1842, .876 + dz)), .0098, .0052, seg=10, rseg=5), 'Gold', bind=cb, group='flap')
tassel((.0664, -.1845, .868), (.0680, -.1895, .796), .0205, 'Rope', cb, 'flap')
cb = chain(*CHAINS['charm'], blend=0.04)
P('charm', ck.tube(an.spline([(.168, -.150, .955), (.170, -.162, .920), (.171, -.166, .866)], 7), .0042, n=6), 'HatCord', bind=cb, group='flap')
P('charm', ck.ellipsoid(V((.171, -.1662, .862)), (.0090, .0085, .0075), u=8, v=6), 'HatCord', bind=cb, group='flap')
tassel((.171, -.1664, .856), (.171, -.1680, .790), .0135, 'HatCord', cb, 'flap')

PQ, pn = skirt(-60, .972, .034)
PM = framed(PQ, pn)
pouch = ck.rbox(V(), (.086, .050, .134), bevel=.015, seg=3)
ck.deform(pouch, lambda p: V((p.x * (1 + 0.7 * -p.z), p.y * (1 + 1.8 * -p.z), p.z)))
P('pouch', ck.xform(pouch, PM), 'Leather', tone=.70, bind='hips')
flap = ck.sheet([[V((-.047 * k + .094 * k * i / 8, y - .004 * (1 - (2 * i / 8 - 1) ** 2), z)) for i in range(9)] for y, z, k in
                 ((.024, .069, 1), (-.012, .074, 1), (-.030, .061, 1), (-.035, .032, 1), (-.036, .008, .98), (-.037, -.010, .86), (-.036, -.021, .62), (-.035, -.026, .26))], thickness=.007)
P('pouch_flap', ck.xform(flap, PM), 'Leather', tone=.82, bind='hips', sharp=60)
P('pouch_stud', ck.xform(ck.ellipsoid(V((0, -.046, -.006)), (.0085, .005, .0085), u=10, v=6), PM), 'Gold', bind='hips')

# ---------------------------------------------------------------- the robe's skirts: a front panel, two short sides, a long back


def pants_bind(co):
    wl = smooth(-.045, .045, co.x)
    out = {}
    for s, ws in (('L', wl), ('R', 1 - wl)):
        if ws > 1e-4:
            for b, w in ck.chain_weights(co, ['hips', 'thigh.' + s, 'shin.' + s], BP, 0.075).items():
                out[b] = out.get(b, 0) + w * ws
    return out


def at(pt, u, t, lift=0.0):
    """A panel's surface at (u, t), lifted off its outside, and the direction it faces."""
    d = .02
    q = pt(u, t)
    n = (pt(u + d, t) - pt(u - d, t)).cross(pt(u, t + d) - pt(u, t - d))
    n = n.normalized() if n.length > 1e-9 else V((0, -1, 0))
    if n.dot(V((q.x, q.y, 0))) < 0:
        n = -n
    return q + n * lift, n


def panel(name, pt, us, ts, bind, group, wide, high, paint=None, sides=(True, True)):
    """A hanging panel of the robe with a pressed border: pt(u, t) is its surface (u across, t down),
    wide and high its size, for measuring the border. sides: which edges carry the border."""
    bm = ck.sheet([[pt(u, t) for u in us] for t in ts], thickness=.007)
    if paint:
        ck.tint(bm, paint)
    ck.tint(bm, lambda co, n: .58 if n.x * co.x / .05 + n.y * co.y / .03 < 0 else 1.0)  # the lining, in shade
    P(name, bm, 'Coat', bind=bind, group=group)

    def path(inset, lift):
        a, b = inset / wide if sides[0] else 0, 1 - (inset / wide if sides[1] else 0)
        c = 1 - inset / high
        down = [(a, lerp(0, c, k / 8)) for k in range(8)]
        hem = [(lerp(a, b, u), c) for u in us]
        up = [(b, lerp(c, 0, k / 8)) for k in range(1, 9)]
        return [at(pt, u, t, lift) for u, t in (down if sides[0] else []) + hem + (up if sides[1] else [])]
    f = path(.0042, .0005)
    P(name + '_rim', ribbon([a for a, _ in f], [b for _, b in f], .0085, .0030, under=.0068), 'CoatTrim', bind=bind, group=group, sharp=60)
    f = path(.0225, .0002)
    P(name + '_line', ribbon([a for a, _ in f], [b for _, b in f], .0034, .0026, under=.004), 'CoatDark', bind=bind, group=group, tone=.62)


def thread(f, width):
    """One flat stroke of thread along [(point, normal)], thinning to its ends."""
    m = len(f) - 1
    rows = []
    for i, (q, n) in enumerate(f):
        across = n.cross(f[min(m, i + 1)][0] - f[max(0, i - 1)][0]).normalized() * width / 2 * (1 - .75 * abs(2 * i / m - 1) ** 3)
        rows.append([q - across, q + across])
    bm = ck.sheet(rows)
    bm.normal_update()
    if sum(fc_.normal.dot(f[min(i, m)][1]) for i, fc_ in enumerate(bm.faces)) < 0:
        ck.bmesh.ops.reverse_faces(bm, faces=bm.faces)
    return bm


def embroider(pt, strokes, bind, group, width=.0036, tone=1.0):
    """Faded thread laid on a panel: strokes are lists of (u, t)."""
    for st in strokes:
        f = [at(pt, q.x, q.y, .0008) for q in an.spline([(u, t, 0) for u, t in st], 2 * len(st) + 1)]
        P('stitching', thread(f, width), 'Stitch', bind=bind, group=group, tone=tone)


for sx in (-1, 1):
    def side_pt(u, t, sx=sx):
        deg = lerp(31, 106, u)
        z = lerp(.957, lerp(.7316, .7660, clamp(u * 1.15)), t)
        k = smooth(0, 1, t)
        return skirt(sx * deg, z, .0010 + .0045 * k * math.sin(deg * .13 + 1.2 * sx) + .005 * k)[0]
    panel('side', side_pt, [i / 10 for i in range(11)], [i / 9 for i in range(10)], pants_bind, 'core', .200, .215, sides=(True, False),
          paint=lambda co, n: lerp(.70, 1.0, smooth(.957, .900, co.z)))

FLAP_BIND = bd.ribbon_bind(BP, {'f': CHAINS['flap']}, pin_bone='hips', pin_z=(0.92, 0.95), blend=0.07)
fc = ck.K([(.55, -.1770), (.617, -.1760), (.70, -.1735), (.79, -.1690), (.87, -.1615), (.957, -.1545)])


def flap_x(u, t):
    return lerp(lerp(-.1100, .1150, u), lerp(-.0965, .1245, u), clamp(t))


def flap_pt(u, t):
    """The front panel: wrapped round the waist at the top, hanging flatter and flatter below. The hem has a tear."""
    hem = .617 + .052 * max(0.0, 1 - abs(u - .612) / .062)
    z = lerp(.957, hem, t)
    x = flap_x(u, t)
    round_ = skirt_x(x, z)[0].y + SYF(z) + .006
    k = smooth(.0, .55, t)
    fold = .0045 * k * math.cos(u * 11 + 1.0) + .0040 * math.sin(PI * clamp(t)) * math.cos((t * 1.5 - abs(u - .45) * 1.9) * 2 * PI)
    return V((x, fc(z) + lerp(1.0, .42, k) * round_ - .0060 - fold, z))


def flap_paint(co, n):
    u = clamp((co.x + .105) / .225)
    t = clamp((.957 - co.z) / .34)
    return ck.burn(lerp(.70, 1.0, smooth(0, .16, t)) * (1 - .16 * (0.5 - 0.5 * math.cos((t * 1.5 - abs(u - .45) * 1.9) * 2 * PI)) * math.sin(PI * t)), 0)


FU = [0, .05, .10, .18, .27, .36, .45, .52, .55, .581, .612, .643, .674, .72, .80, .88, .94, 1]
panel('flap', flap_pt, FU, [i / 14 for i in range(15)], FLAP_BIND, 'flap', .222, .340, paint=flap_paint)
P('flap_band', ck.sheet([[at(flap_pt, u, t, .0022)[0] for u in (.010, .055, .105, .150)] for t in [.935 * i / 12 for i in range(13)]], thickness=.004), 'CoatDark', bind=FLAP_BIND, group='flap', tone=.92)
MU, MT = .30, .80  # a worn roundel by the hem
embroider(flap_pt, [[(MU + .150 * math.sin(a), MT - .098 * math.cos(a)) for a in [rad(d) for d in range(-10, 215, 25)]],
                    [(MU, MT - .10), (MU + .06, MT - .02), (MU, MT + .06)], [(MU, MT - .02), (MU + .14, MT - .055)], [(MU + .06, MT - .02), (MU + .15, MT + .02)],
                    [(MU + .03, MT + .06), (MU + .20, MT + .105), (MU + .30, MT + .085)], [(.70, .87), (.77, .84), (.83, .865)]], FLAP_BIND, 'flap')

COAT_BIND = bd.ribbon_bind(BP, {'l': CHAINS['coat_l'], 'r': CHAINS['coat_r']}, width=0.10, pin_bone='hips', pin_z=(0.90, 0.950))
HANG = .5350


def back_pt(u, t):
    z = lerp(.957, HANG + .042 * max(max(0.0, 1 - abs(u - c) / .034) for c in (.245, .755)), t)
    edge = lerp(90, 114, (.957 - z) / .42)
    deg = lerp(edge, 360 - edge, u)
    k = smooth(.05, 1, t)
    return skirt(deg, z, .0095 + .0075 * k * math.cos(u * 2 * PI * 4.5 + .4) + .004 * k)[0]


def back_paint(co, n):
    k = smooth(.90, .60, co.z)
    a = math.atan2(co.x, co.y)
    return lerp(.72, 1.0, smooth(.957, .885, co.z)) * (1 - .20 * k * (.5 + .5 * math.cos(a * 9 + .6)))


BU = [0, .035, .07, .115, .16, .195, .228, .245, .262, .30, .345, .39, .43, .47, .51, .55, .59, .63, .67, .705, .738, .755, .772, .81, .85, .89, .93, .965, 1]
panel('coat', back_pt, BU, [i / 13 for i in range(14)], COAT_BIND, 'coat', .640, .430, paint=back_paint)
for c, m in ((.16, 1), (.84, -1)):
    embroider(back_pt, [[(c - .06 * m, .90), (c - .01 * m, .84), (c + .02 * m, .75), (c + .00 * m, .68)], [(c + .02 * m, .75), (c + .055 * m, .79), (c + .03 * m, .84)],
                        [(c + .04 * m, .92), (c + .12 * m, .88), (c + .15 * m, .80), (c + .12 * m, .76), (c + .10 * m, .80)], [(c + .17 * m, .91), (c + .23 * m, .87)]], COAT_BIND, 'coat')

# ---------------------------------------------------------------- neck and scarf (team color)
P('neck', ck.tint(ck.tube([V((0, .010, 1.40)), V((0, .008, 1.47)), V((0, .004, 1.54)), V((0, .004, 1.585))], [.060, .054, .052, .054], n=16, cap0=None, cap1=None),
                  lambda co, n: ck.burn(lit(n) * lerp(1, .66, smooth(1.505, 1.545, co.z)), .42)), 'Skin', bind=chain('chest', 'neck', 'head', blend=0.035))

COWL = [  # rx, ry front, ry back, z at the side, the front and the back; from inside the neck, over the rim, down the outside and under
    (.080, .076, .080, 1.468, 1.428, 1.482), (.092, .090, .092, 1.508, 1.466, 1.520), (.103, .101, .104, 1.538, 1.490, 1.546), (.112, .110, .113, 1.546, 1.495, 1.554),
    (.121, .118, .122, 1.536, 1.482, 1.546), (.130, .124, .130, 1.512, 1.452, 1.522), (.144, .128, .138, 1.494, 1.425, 1.497), (.160, .130, .146, 1.476, 1.402, 1.470),
    (.163, .130, .149, 1.462, 1.384, 1.447), (.156, .127, .147, 1.448, 1.370, 1.431), (.142, .116, .134, 1.446, 1.374, 1.430)]
NC, NR = 50, 28
key = [an.spline([(c[k], c[k + 1], c[k + 2]) for c in COWL], 61) for k in (0, 3)]
rows, furrow = [], []
for j in range(NR):
    v0 = j / (NR - 1)
    k = clamp((v0 - .38) / .58)
    out_ = smooth(0, .16, k) * smooth(1.0, .86, k)
    f_ = pleat(3 * k + .30)
    r = []
    for i in range(NC):
        a = 2 * PI * i / NC
        sa, ca = math.sin(a), math.cos(a)
        # rows of the mesh lie along the folds: they sag in front and wind up and down round the neck
        v = v0 + math.sin(PI * k) * (.040 * math.cos(2 * a) + .036 * math.sin(3 * a + .8) + .020 * math.sin(5 * a + 2))
        q0 = clamp(v) * 60
        n0 = min(int(q0), 59)
        (rx, rf, rb), (zs, zf, zb) = (key[m][n0].lerp(key[m][n0 + 1], q0 - n0) for m in (0, 1))
        drape = lerp(1.7, 1.05, smooth(.3, .75, v))  # the cloth hangs to a point in front
        z = lerp(zf, zs, abs(sa) ** drape) if ca > 0 else lerp(zb, zs, abs(sa) ** 2)
        g = .0078 * f_ * out_ * (1 + .45 * math.sin(2 * a + 1))
        q = V((rx * sa * (1 + g / .14), (-rf if ca > 0 else rb) * abs(ca) * (1 + g / .12), z + .3 * g))
        if v0 > .42:  # it lies on the shoulders, never in them; the lip turns under
            loc, nrm = TS.nearest(q)
            up = (q - loc).dot(nrm)
            need = (.012 + .012 * smooth(-.1, .5, ca)) * lerp(1.0, .25, smooth(.93, 1.0, v0))
            if up < need:
                q = q + nrm * (need - up)
        r.append(q)
        furrow.append(lerp(1.0, .46, smooth(.45, -.9, f_) * out_ * (.75 + .35 * math.sin(2 * a + 1))) * lerp(.55, 1.0, smooth(.10, .30, v0)) * lerp(1.0, .72, smooth(.90, 1.0, v0)))
    rows.append(r)
for _ in range(4):
    old = [[q.copy() for q in r] for r in rows]
    for j in range(int(NR * .55), NR):
        w = .5 * smooth(.55, .80, j / (NR - 1))
        for i in range(NC):
            near = [old[j][i - 1], old[j][(i + 1) % NC]] + ([old[j - 1][i], old[j + 1][i]] if j < NR - 1 else [])
            rows[j][i] = old[j][i].lerp(sum(near, V((0, 0, 0))) / len(near), w)
cowl = ck.loft(rows)
it = iter(furrow)
P('cowl', ck.tint(cowl, lambda co, n: next(it, 1.0)), 'Scarf', bind=chain('chest', 'neck', blend=0.05), group='scarf')

SCARF_BIND = bd.ribbon_bind(BP, {'t': CHAINS['scarf']}, pin_bone='chest', pin_z=(1.400, 1.440), blend=0.06)
tc = an.spline([BP[b][0] + V((0, 0, .012 if i == 0 else 0)) for i, b in enumerate(CHAINS['scarf'])] + [BP[CHAINS['scarf'][-1]][1]], 41)


def tail_pt(u, t):
    """The long tail: u 0 (by the spine) .. 1 (his left edge), t down it; the end is torn into two uneven points."""
    end = lerp(1.0, .905, smooth(.52, .60, u)) + .030 * u - .012 * math.cos(u * 9) * (u < .55)
    tt = clamp(t * end) * 40
    i = min(int(tt), 39)
    c = tc[i].lerp(tc[i + 1], tt - i)
    w = lerp(.078, .122, smooth(.1, 1.0, t))
    fold = .0060 * math.sin(u * 8.5 + .8 + 2.2 * t) * smooth(0, .15, t)
    return V((c.x + (u - .5) * w, c.y + fold - .010 * (1 - t) * abs(2 * u - 1) ** 2, c.z))


def tail_paint(co, n):
    t = clamp((1.44 - co.z) / .57)
    k = 1 - .24 * smooth(-.2, -.9, math.sin((co.x - lerp(.066, .069, t)) / lerp(.078, .122, smooth(.1, 1, t)) * 8.5 + .8 + 2.2 * t))
    wear = .22 * smooth(.80, .98, t) * (.5 + .5 * math.sin(co.x * 210 + co.z * 90))
    return k * (1 - wear) * lerp(.62, 1, smooth(0, .07, t))


P('scarf_tail', ck.tint(ck.sheet([[tail_pt(j / 9, i / 24) for j in range(10)] for i in range(25)], thickness=.008), tail_paint), 'Scarf', bind=SCARF_BIND, group='scarf')

# ---------------------------------------------------------------- head
HS = 0.945
HC = V((0, -0.012, 1.658))   # between the eyes
head, _ = an.sculpted_head(HC, HS)


def older(p):
    """The youthful head made a little older: narrower, with a firmer jaw and chin."""
    q = (p - HC) / HS
    w = .915 * lerp(1.0, .975, smooth(-.03, -.09, q.z)) * lerp(1.0, 1.04, smooth(-.116, -.142, q.z))
    return HC + V((q.x * w, q.y - .003 * smooth(-.100, -.135, q.z) * smooth(0, -.05, q.y), q.z + .009 * smooth(-.100, -.148, q.z))) * HS


ck.deform(head, older)
HSURF = an.Surface(head)
SKIN_FACE = an.face_tint(HC, HS, blush=(.98, .82, .76), lips=(.86, .58, .52))


def head_paint(co, n):
    c = SKIN_FACE(co, n)
    q = (co - HC) / HS
    ax_ = abs(q.x)
    hollow = 0.0
    if q.y < -.02:
        hollow = .22 * gauss(ax_ - .074, .020) * gauss(q.z + .070, .030) + .36 * gauss(ax_ - .0165, .0065) * smooth(-.062, -.050, q.z) * smooth(.01, -.02, q.z)
        hollow += .36 * gauss(q.x, .018) * gauss(q.z + .0625, .0050)
    c = [a * b for a, b in zip(c, ck.burn((1 - min(.6, hollow)) * lerp(1, lit(n), .75), .42))]
    az = math.degrees(math.atan2(ax_, -q.y))
    k = max(smooth(.085, .100, q.z), smooth(62, 72, az) * smooth(.00, .03, q.z), smooth(112, 122, az) * smooth(-.105, -.085, q.z))  # hair color where the scalp could show
    return tuple(a * lerp(1.0, b, k) for a, b in zip(c, (.20, .24, .33)))


P('head', ck.tint(head, head_paint), 'Skin', bind='head', group='head', ao=0.5)


def surf_y(x, z):
    loc, _ = HSURF.ray(V((x, HC.y - .4, z)), V((0, 1, 0)))
    return loc.y if loc is not None else HC.y


def refit(bm, fn):
    """Moves features across the face by fn(x, z) -> (x, z), keeping how far they stand off the skin."""
    def f(p):
        x, z = fn(p.x, p.z)
        return V((x, p.y + surf_y(x, z) - surf_y(p.x, p.z), z))
    ck.deform(bm, f)


for i, (bm, m) in enumerate(an.sculpted_face(HC, HSURF, s=HS)):
    sx = -1 if i < 9 else 1
    ex, ez = sx * .0520 * HS, HC.z + .0005
    if i == 18:  # a faint smile, higher on his left
        ck.deform(bm, lambda p: V((p.x * .94, p.y - .0009 - .0010 * abs(p.x / (.0345 * HS)), p.z + .0014 * abs(p.x / (.0345 * HS)) ** 2.2 + .0016 * p.x / (.0345 * HS))))
    elif i % 9 == 7:  # brows: low, level at the nose and rising outward
        def brow(x, z, sx=sx):
            u = (x * sx / HS - .0205) / .0715
            return x * .97, z - (.0150 - .0070 * smooth(0, .75, u)) * HS
        refit(bm, brow)
    elif i % 9 < 7:  # eyes narrower than the sculpt's, the lid resting on the iris
        def lid(u):
            return ez + (lerp(-.0095, .0085, (u + 1) / 2) + .0200 * max(0.0, 1 - u * u) ** .72 * (1 + .10 * u)) * HS * .50 + .0030

        def eye(x, z, i=i % 9, ex=ex, sx=sx):
            if i in (0, 5, 6):
                return ex * .955 + (x - ex) * .88, ez + .0030 + (z - ez) * (.50 if z > ez else .62)
            k = .70
            u = sx * (x - ex) * k / .88 / (.0290 * HS)
            return ex * .955 + (x - ex) * k, min(ez + .0030 + (z - ez) * k - .0010, lid(clamp(u, -.98, .98)) - .0003)
        refit(bm, eye)
    else:
        ck.deform(bm, lambda p: V((p.x * .925, p.y + .002, p.z - .004)))
    P('face', bm, m, bind='head', group='head', ao=0.25)

NOSE = [(-.010, .0040, -.0040), (-.021, .0054, .0006), (-.031, .0080, .0016), (-.041, .0112, .0027), (-.048, .0152, .0042), (-.0535, .0164, .0042), (-.0575, .0138, .0024), (-.0600, .0092, -.0010)]  # height, half width, rise
nz = []
for z, w, rise in NOSE:
    r = []
    for u in (-1, -.80, -.52, -.26, 0, .26, .52, .80, 1):
        q, _ = HSURF.ray(HC + V((u * w, -.3, z)) * HS, V((0, 1, 0)))
        wing = .0022 * gauss(abs(u) - .72, .20) * gauss(z + .052, .006)  # nostrils
        r.append(q + V((0, .0012 if abs(u) == 1 else -rise * (1 - u * u) - wing, 0)))
    nz.append(r)
nose = ck.sheet(nz)
if sum(f.normal.y for f in nose.faces) > 0:
    ck.bmesh.ops.reverse_faces(nose, faces=nose.faces)
P('face', ck.tint(nose, lambda co, n: ck.burn((1 - .45 * smooth(-.053, -.0590, (co.z - HC.z) / HS)) * lerp(1.0, lerp(.80, 1.0, smooth(.85, .35, abs(n.x))), smooth(-.016, -.040, (co.z - HC.z) / HS)), .45)), 'Skin', bind='head', group='head', ao=0.4)

# ---------------------------------------------------------------- hair: a cap combed back to the tie, locks round the face, the ponytail
TIE = V((0, .118, 1.600))
SK = HC + V((0, .006, .008)) * HS
SR = V((.0985, .1075, .143)) * HS


TQ = V((0, 0, 1)).rotation_difference((TIE - SK).normalized())
CU = 48


def strand(un):
    """-1 in the furrow between two strands, 1 on a strand, by the cap's own columns."""
    c = round(math.atan2(un.y, un.x) / (2 * PI) * CU) % CU
    return (-1.0, .75, 1.0)[c % 3] * (1.0 if c % 2 else .7)


def cap_fn(pole, p):
    un = TQ @ pole
    p = V((un.x * SR.x, un.y * SR.y * (1.12 if un.y > 0 else 1), un.z * SR.z))
    az = math.degrees(math.atan2(abs(un.x), -un.y))
    keep = 1 - smooth(66, 54, az) * smooth(.62, .50, un.z)                              # forehead and temples
    keep *= 1 - smooth(.06, -.06, un.z) * smooth(112, 100, az)                          # cheeks and ears
    keep *= 1 - smooth(-.62, -.80, un.z) * smooth(.9, .7, pole.z)                        # under the nape
    gather = 1 + .20 * smooth(.80, 1.0, pole.z) ** 1.3                                   # drawn out to the tie
    return p * lerp(0.82, 1.055 + .016 * strand(pole) * smooth(1.0, .95, abs(pole.z)), keep) * gather


def combed(co, n):
    d = TQ.inverted() @ (co - SK)
    return lerp(.42, 1.0, .5 + .5 * strand(d)) * lerp(.60, 1.0, smooth(.025, .08, (co - TIE).length)) + .16 * gauss(d.normalized().z - .45, .16)


P('hair_cap', ck.tint(ck.ellipsoid(SK, (1, 1, 1), u=CU, v=18, fn=cap_fn), combed), 'Hair', bind='head', group='head')


def cool(bm):
    """leaf() paints warm shadows; black hair wants neutral ones."""
    lay = bm.verts.layers.float_color['tint']
    for v in bm.verts:
        g = v[lay][1]
        v[lay] = (g, g, g ** .94, 1)
    return bm


def on_scalp(az, el, k=1.0):
    a, e = rad(az), rad(el)
    un = V((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    return un, SK + V((un.x * SR.x, un.y * SR.y, un.z * SR.z)) * k


def lock(az, el, tip, width, thick=.022, bulge=.0, lift=(0, 0, 0), flick=.0, sink=.96, name='lock', **kw):
    """A clump from the scalp at (az, el) to a tip given from the eye line's centre, in the sheet's metres."""
    un, root = on_scalp(az, el, sink)
    t = HC + V(tip)
    up = ((root + t) / 2 - SK).normalized()
    P(name, cool(an.leaf(root, t, width, thick, bulge=up * bulge + V(lift), up=up, hook=up * -flick, dark=.62, **kw)), 'Hair', bind='head', group='head', sharp=70, ao=.6)


# the fringe: one long clump falling between the eyes, others swept to the sides
lock(14, 47, (-.0300, -.1330, -.0330), .052, .020, lift=(.012, -.044, .018), belly=.42, segs=9, name='bang')
lock(-6, 48, (-.0720, -.1080, .0140), .046, .018, lift=(-.008, -.036, .020), belly=.40, name='bang')
lock(26, 46, (.0860, -.0960, .0160), .044, .018, lift=(.014, -.034, .018), belly=.40, name='bang')
lock(-22, 44, (-.0930, -.0850, -.0300), .058, .021, lift=(-.020, -.034, .016), belly=.42, segs=8, name='bang')
lock(36, 42, (.0980, -.0790, -.0220), .052, .020, lift=(.020, -.030, .014), belly=.42, segs=8, name='bang')
# the long locks in front of the ears, and the loose points outside them
lock(-52, 32, (-.0810, -.0700, -.1250), .050, .021, lift=(-.022, -.018, -.004), belly=.40, segs=10)
lock(54, 32, (.0820, -.0680, -.1280), .046, .020, lift=(.022, -.018, -.004), belly=.40, segs=10)
lock(-60, 30, (-.1330, -.0360, -.0600), .054, .021, .010, flick=.008, segs=8)
lock(-66, 34, (-.1440, -.0140, -.0060), .050, .020, .010, flick=.010)
lock(62, 30, (.1200, -.0400, -.0640), .046, .019, .008, flick=.006, segs=8)
lock(68, 34, (.1280, -.0140, -.0160), .046, .019, .010, flick=.008)
PONY = CHAINS['pony']
PB = bd.ribbon_bind(BP, {'p': PONY}, blend=0.05)
pc = an.spline([BP[b][0] for b in PONY] + [BP[PONY[-1]][1]], 25)


def pony_bind(co):
    """By distance down the chain, not height: the root rises before it falls."""
    w = ck.chain_weights(co, PONY, BP, 0.05)
    k = smooth(.150, .118, co.y) * smooth(1.52, 1.57, co.z)
    out = {b: v * (1 - k) for b, v in w.items()}
    out['head'] = out.get('head', 0) + k
    return out


PW = ck.K([(0, .021), (.10, .030), (.25, .052), (.42, .062), (.60, .056), (.78, .040), (.92, .020), (1, .005)])
PD = ck.K([(0, .020), (.10, .028), (.25, .042), (.42, .046), (.60, .042), (.78, .030), (.92, .016), (1, .004)])


def strands(t, th, x, y):
    k = 1 + (.10 * math.cos(7 * th + 2.0 * t) + .05 * math.cos(3 * th - 3 * t)) * smooth(0, .15, t)
    return x * k, y * k


pony = ck.tube(pc, [(PD(i / 24), PW(i / 24)) for i in range(25)], n=22, up=V((0, 1, .6)), cap0='round', cap1='point', fn=strands)


def pony_paint(co, n):
    i = min(range(25), key=lambda k: (pc[k] - co).length_squared)
    d = co - pc[i]
    shine = gauss(i / 24 - .34, .10) * smooth(.0, .7, n.y)
    return lerp(.60, .92, smooth(-.3, 1.0, (d.length / max(.004, (PW(i / 24) + PD(i / 24)) / 2) - .92) * 8)) * lerp(.75, 1.0, smooth(0, .15, i / 24)) + .25 * shine


P('ponytail', ck.tint(pony, pony_paint), 'Hair', bind=pony_bind, group='pony')
for i0, tip, w, b, up in ((6, (-.052, .238, 1.236), .046, (-.020, .012, .010), (-.8, 1, 0)), (6, (.060, .236, 1.262), .046, (.022, .012, .010), (.8, 1, 0)),
                          (8, (.012, .286, 1.285), .050, (0, .026, .010), (0, 1, 0)), (9, (-.026, .244, 1.196), .040, (-.014, .004, 0), (-1, .5, 0))):
    P('pony_lock', cool(an.leaf(pc[i0], V(tip), w, .026, bulge=V(b), up=V(up), belly=.45, dark=.62, segs=9)), 'Hair', bind=pony_bind, group='pony', sharp=70, tone=.86)
for k, r in ((-.007, .0250), (.004, .0262), (.014, .0252)):
    P('pony_tie', ck.torus(TIE + V((0, .78, -.62)) * (k + .004), r, .0072, seg=14, rseg=5, axis=V((0, .78, -.62))), 'HatCord', bind='head', group='head')

# ---------------------------------------------------------------- the straw hat: what the game's camera sees most of
HAT_M = Matrix.Translation(V((0, .000, 1.7185))) @ Matrix.Rotation(rad(-3.5), 4, 'X')
HR_, HH = .2850, .1680    # rim radius and height of the cone
rnd = random.Random(4)
STRIPS = 27               # palm-leaf strips, sewn side by side
SEG = STRIPS * 4
strip_tone = [rnd.uniform(.84, 1.0) for _ in range(STRIPS)]
grain = [rnd.uniform(.91, 1.0) for _ in range(SEG)]
jit = [rnd.uniform(-.13, .13) for _ in range(STRIPS)]


def hat_h(r):
    """The cone's height at radius r: straight sides, a touch hollow, a rounded point."""
    k = r / HR_
    return HH * (1 - k) - .0030 * math.sin(PI * k) - .008 * math.exp(-r / .010)


def hat_a(c):
    """Column angles: a narrow seam, then the strip; the strips are not all of one width."""
    return (c // 4 + (0, .10, .5, .90)[c % 4] + (jit[c // 4] if c % 4 < 2 else jit[(c // 4 + 1) % STRIPS] if c % 4 == 3 else 0)) / STRIPS * 2 * PI


def hat_fn(ph, j, x, y, z):
    c = round(ph / (2 * PI) * SEG) % SEG
    r = math.hypot(x, y)
    a = hat_a(c)
    seam = smooth(.02, .06, r) * (.0022 if c % 4 == 0 else -.0006 if c % 4 == 2 else 0)
    return math.sin(a) * r, -math.cos(a) * r, z - seam


HAT_R = [.0, .010, .022, .045, .075, .105, .130, .155, .185, .215, .245, .268, .284]


def straw(co, n):
    a = math.atan2(co.x, -co.y) % (2 * PI)
    r = math.hypot(co.x, co.y)
    c = min(range(SEG), key=lambda i: abs((a - hat_a(i) + PI) % (2 * PI) - PI))
    k = strip_tone[c // 4] * grain[c]
    if c % 4 == 0:
        k *= lerp(1.0, .42, smooth(.015, .06, r))     # the seams between strips
    k *= lerp(.80, 1.0, smooth(HR_, HR_ - .045, r))   # grime toward the rim
    k *= 1 - .22 * gauss(r - .137, .014)              # under the cord
    k *= 1 - .20 * smooth(.62, 1.0, math.sin(c * 2.3) * math.sin(r * 47 + c)) * smooth(.05, .1, r)
    return ck.burn(k, .30)


hat = ck.lathe([(max(r, .0004), hat_h(r)) for r in HAT_R], seg=SEG, fn=hat_fn)
P('hat', ck.xform(ck.tint(hat, straw), HAT_M), 'Straw', bind='head', group='hat', ao=.5)
under = ck.lathe([(r, hat_h(r) - .009) for r in (.060, .120, .180, .235, .283)], seg=54)
P('hat_under', ck.xform(ck.tint(under, lambda co, n: ck.burn(lerp(.52, .84, smooth(.10, .28, math.hypot(co.x, co.y))) * (.72 if round((math.atan2(co.x, -co.y) % (2 * PI)) / (2 * PI) * 54) % 3 == 0 else 1.0), .30)), HAT_M), 'Straw', bind='head', group='hat', ao=False)


def on_hat(deg, r, lift=0.0):
    n = V((math.sin(rad(deg)) * .54, -math.cos(rad(deg)) * .54, .84))
    return V((math.sin(rad(deg)) * r, -math.cos(rad(deg)) * r, hat_h(r))) + n * lift, n


# the rim: a bamboo hoop with its joints, sewn on with a few dark ties
JOINTS = (8, 62, 118, 171, 226, 284, 331)


def hoop(a, b):
    d = min(abs((math.degrees(a) - j + 180) % 360 - 180) for j in JOINTS)
    return 1 + .22 * gauss(d, 2.4) + .05 * math.sin(5 * a)


rim = ck.torus(V((0, 0, hat_h(HR_) + .0005)), HR_ + .0015, .0088, seg=72, rseg=6, fn=hoop)
ck.tint(rim, lambda co, n: ck.burn(lerp(.72, 1.0, smooth(-.6, .5, n.z)) * lerp(.62, 1.0, smooth(2.2, 5.0, min(abs((math.degrees(math.atan2(co.x, -co.y)) - j + 180) % 360 - 180) for j in JOINTS))), .3))
P('hat_rim', ck.xform(rim, HAT_M), 'Straw', bind='head', group='hat', ao=.4)
for d in (22, 95, 146, 203, 257, 309, 350):
    c, n = on_hat(d, HR_ + .0010)
    P('hat_tie', ck.xform(ck.torus(c, .0098, .0022, seg=10, rseg=4, axis=V((math.cos(rad(d)), math.sin(rad(d)), 0))), HAT_M), 'StrawDark', bind='head', group='hat')
for d, dr, dz, w in ((-31, .012, -.018, .007), (33, .008, -.022, .006), (118, .016, -.010, .006), (201, .010, -.020, .007), (262, .014, -.014, .006)):  # loose straws at the brim
    c, n = on_hat(d, HR_ - .004)
    o = V((math.sin(rad(d)), -math.cos(rad(d)), 0))
    P('hat_straw', ck.xform(ck.tube([c, c + o * dr * .6 + V((0, 0, dz * .5)), c + o * dr + V((0, 0, dz))], [(.0016, w * .5), (.0016, w * .5), (.0010, w * .3)], n=5, up=V((0, 0, 1))), HAT_M), 'Straw', bind='head', group='hat', tone=.85)
for d, r0, r1, w in ((-10, .283, .236, .0075), (47, .283, .224, .0060), (96, .283, .240, .0065), (163, .283, .212, .0060), (214, .283, .238, .0070)):  # splits running in from it
    f = [on_hat(d + .9 * k, lerp(r0, r1, k / 3), .0026) for k in range(4)]
    P('hat_split', ck.xform(ribbon([a for a, _ in f], [b for _, b in f], w, .0010, under=.004, taper=lambda t: 1 - .9 * t), HAT_M), 'StrawDark', bind='head', group='hat', tone=.42)
CORD_R = .1330
cord = ck.torus(V((0, 0, hat_h(CORD_R) + .0012)), CORD_R - .0020, .0074, seg=52, rseg=6)
P('hat_cord', ck.xform(ck.tint(cord, lambda co, n: lerp(.70, 1.0, smooth(.0, .5, abs(math.sin(math.atan2(co.x, co.y) * 13 + co.z * 60))))), HAT_M), 'HatCord', bind='head', group='hat')

# ---------------------------------------------------------------- arms: bloused sleeves, bandaged forearms, plated gloves
def sleeve_shell(rings):
    return ck.loft([r[:] for r in rings])


def torso_shell():
    bm = loft_torso()
    ck.deform(bm, torso_shape)
    return bm


RF = ck.K([(1.0, .0530), (1.2, .0540), (1.5, .0500), (1.8, .0420), (2.0, .0390)])   # forearm radii front to back, and across
RL = ck.K([(1.0, .0530), (1.2, .0545), (1.5, .0510), (1.8, .0435), (2.0, .0400)])
for s, sx in (('L', 1), ('R', -1)):
    S_, E_, W_, H_ = (V((J[k][0] * sx, J[k][1], J[k][2])) for k in ('shoulder', 'elbow', 'wrist', 'hand'))
    up_dir, lo_dir = (E_ - S_).normalized(), (W_ - E_).normalized()
    g = 'arm' + s
    SEAM_C, SEAM_N = V((.202 * sx, .002, 1.326)), V((.973 * sx, 0, -.232))   # the plane where the sleeve is set in

    # the sleeve's outline on the sheet: outer and inner edge, half depth, centre y; it ends in a soft roll below the elbow
    SL = [((.200, 1.418), (.150, 1.222), .074, .002), ((.2300, 1.4340), (.1754, 1.2140), .084, .002), ((.2690, 1.3700), (.1850, 1.1850), .086, .003), ((.2950, 1.3050), (.1950, 1.1520), .085, .005),
          ((.3200, 1.2440), (.2050, 1.1200), .084, .008), ((.3540, 1.1990), (.2130, 1.0930), .088, .010), ((.3850, 1.1610), (.2200, 1.0700), .092, .010), ((.3965, 1.1400), (.2255, 1.0520), .094, .009),
          ((.3930, 1.1180), (.2330, 1.0390), .089, .008), ((.3780, 1.1040), (.2480, 1.0370), .074, .007), ((.3600, 1.1080), (.2640, 1.0580), .056, .007)]
    N, C = 27, 26
    oi = an.spline([(o[0], o[1], i[0]) for o, i, _, _ in SL], N)
    zz = an.spline([(i[1], d, y) for _, i, d, y in SL], N)
    CUFF = 6.4 / 10  # where the cuff's seam runs

    def sleeve_pt(t, th, k):
        q0 = clamp(t) * (N - 1)
        n0 = min(int(q0), N - 2)
        a, b = oi[n0].lerp(oi[n0 + 1], q0 - n0), zz[n0].lerp(zz[n0 + 1], q0 - n0)
        o, q = V((a.x * sx, 0, a.y)), V((a.z * sx, 0, b.x))
        return (o + q) / 2 + V((0, b.z, 0)) + ((o - q) / 2 * math.cos(th) + V((0, b.y, 0)) * math.sin(th)) * k

    rings, tone = [], []
    M = 30
    for i in range(M):
        t0 = i / (M - 1)
        ring = []
        for j in range(C):
            th0 = 2 * PI * j / C
            # the mesh runs along the folds: rings along the bunched ones above the cuff, columns along the long ones
            wb = smooth(.24, .40, t0) * smooth(.66, .58, t0)
            t = t0 + wb * (.050 * math.sin(th0 + .7) + .030 * math.sin(2 * th0 + 1))
            th = th0 + .30 * math.sin(t0 * 5 + .5) * smooth(0, .2, t0) * smooth(.7, .5, t0)
            bunch = pleat(t0 * 12.0 + .15) * wb * (.55 + .45 * math.sin(th0 * 1.0 + 2.2))
            long_ = (-1.0, .4, 1.0, .6)[j % 4 if j < 24 else 2] * smooth(.10, .26, t0) * smooth(.50, .36, t0) * (.5 + .5 * math.sin(j * 1.9 + 1))
            roll = math.sin(5 * th0 + 1.2 * math.sin(2 * th0)) * smooth(.66, .74, t0) * smooth(1.0, .9, t0)
            f_ = .50 * long_ + .95 * bunch + .35 * roll
            ring.append(sleeve_pt(t, th, 1 + .045 * f_))
            tone.append((1 - .46 * smooth(.30, -.9, f_)) * (1 - .30 * gauss(t0 - CUFF, .018)) * lerp(1, .45, smooth(.86, .97, t0)))
        rings.append(ring)
    sleeve = ck.loft(rings)
    it = iter(tone)
    SLS = an.Surface(sleeve)
    ck.tint(sleeve, lambda co, n: next(it, 1.0) * lerp(.70, 1.0, smooth(-.75, .1, n.z)))
    arm_chain = {'shoulder.' + s: 0, 'upper_arm.' + s: 1, 'forearm.' + s: 2}

    def sleeve_bind(co, names=list(arm_chain), c=SEAM_C, n=SEAM_N):
        """At its seam the sleeve moves with the robe's body, then it follows the arm."""
        k = smooth(-.004, .085, (co - c).dot(n))
        out = {b: w * k for b, w in ck.chain_weights(co, names, BP, 0.05).items()}
        for b, w in torso_bind(co).items():
            out[b] = out.get(b, 0) + w * (1 - k)
        return out
    P('sleeve', sleeve, 'Coat', bind=sleeve_bind)
    for i, r, tn in ((CUFF * (M - 1), .0032, .62), ):
        i0 = int(i)
        f = [rings[i0][j].lerp(rings[i0 + 1][j], i - i0) for j in range(C)]
        mid = sum(f, V()) / C
        P('sleeve_seam', ribbon(f, [q - mid for q in f], .0052, .0012, closed=True, under=.003), 'CoatDark', bind=sleeve_bind, group=g, tone=tn)
    gp, gn = an.girdle(an.Surface(ck.join(sleeve_shell(rings), torso_shell())), SEAM_C, SEAM_N, 30, lift=.0004, reach=.17)
    k0 = next(k for k in range(30) if gn[k].z < -.80 and gn[k - 1].z >= -.80 or gn[k].z < -.80 and k == 0)   # open under the arm
    k1 = next(k for k in range(30) if gn[(k0 + k) % 30].z >= -.80)
    order = [(k0 + k1 + k) % 30 for k in range(30 - k1)]
    P('sleeve_seam', ribbon([gp[k] for k in order], [gn[k] for k in order], .0050, .0014, under=.004), 'CoatDark', bind=sleeve_bind, group=g, tone=.62)
    # a sprig of worn embroidery above the cuff, front and back
    up_ = (V((oi[13].x * sx, 0, oi[13].y)) - V((oi[13].z * sx, 0, zz[13].x))).normalized()
    ax_ = V((up_.z * sx, 0, -up_.x * sx)).normalized()   # down the arm
    CC = V((.292 * sx, .010, 1.130))
    for sgn in (1, -1):
        def on_sleeve(a, h):
            d = V((0, -sgn, 0)) * math.cos(rad(a)) + up_ * math.sin(rad(a))
            q, _ = SLS.ray(CC - ax_ * h + d * .15, -d, .15)
            return (q if q is not None else SLS.nearest(CC - ax_ * h + d * .09)[0]) + d * .0010, d
        for st in ([(-34, .008), (-22, .013), (-10, .007), (2, .014), (14, .008), (26, .014), (38, .008)], [(-16, .010), (-20, .022)], [(6, .012), (3, .025), (8, .032)], [(20, .011), (26, .024)]):
            P('stitching', thread([on_sleeve(q.x, q.y) for q in an.spline([(a, h, 0) for a, h in st], 2 * len(st) + 1)], .0040), 'Stitch', bind=sleeve_bind, group=g)

    def axis_pt(u, E_=E_, W_=W_):
        return E_.lerp(W_, u - 1)
    under = ck.tube([axis_pt(u) for u in (1.02, 1.2, 1.4, 1.6, 1.8, 2.04)], [(RF(min(u, 2)), RL(min(u, 2))) for u in (1.02, 1.2, 1.4, 1.6, 1.8, 2.04)], n=18, up=V((0, -1, 0)), cap0='flat', cap1=None)
    WS = an.Surface(under)
    wrap_bind = chain('forearm.' + s, 'hand.' + s, blend=0.03)
    P('wrap_under', under, 'Wrap', bind=wrap_bind, group=g, tone=.75)
    for i, lean in enumerate((.10, .20, .26, .22, .28, .22)):
        P('wrap', an.bandage(WS, axis_pt(1.270 + .108 * i), -lo_dir + V((lean * sx, .5 * lean, 0)), .0420, n=16, lift=.0058, reach=.12), 'Wrap', bind=wrap_bind, group=g, sharp=60)
    for u, lean in ((1.42, -.34), ):  # one turn crossing back over the rest
        P('wrap', an.bandage(WS, axis_pt(u), -lo_dir + V((lean * sx, .5 * lean, 0)), .0300, n=16, lift=.0088, reach=.12), 'Wrap', bind=wrap_bind, group=g, sharp=60)
    P('wrap', an.bandage(WS, axis_pt(1.950), -lo_dir, .0290, n=16, lift=.0130, reach=.12), 'Wrap', bind=wrap_bind, group=g, sharp=60)
    for u, lean, w in ((1.835, .10, .0120), (1.880, -.08, .0110), (1.520, .52, .0062)):  # leather thongs over them
        gp, gn = an.girdle(WS, axis_pt(u), -lo_dir + V((lean * sx, .4 * lean, 0)), 18, lift=.0080, reach=.12)
        P('thong', ribbon(gp, gn, w, .0042, closed=True, under=.004), 'DarkLeather', bind=wrap_bind, group=g, sharp=55)

    palm_bind = chain('forearm.' + s, 'hand.' + s, blend=0.025)
    finger_bind = chain('hand.' + s, 'fingers.' + s, 'fingertips.' + s, blend=0.008)

    def thumb_bind(co):
        q = an.hand_matrix(*HAND_AT['L']).inverted() @ co / HAND_S
        k = smooth(-.024, -.050, q.y)
        return {'hand.L': 1 - k, 'thumb.L': k}
    # the glove lists its parts as palm, four fingers (skin, leather), thumb (root, skin, leather), plate and its panel
    for i, (bm, mt) in enumerate(an.glove(*HAND_AT[s][:3], s=HAND_S, pose='relaxed' if s == 'L' else 'hilt', mat='DarkLeather', plate='Leather', palm_in=HAND_AT[s][3])):
        if mt == 'Skin':
            ck.tint(bm, lambda co, n: ck.burn(lerp(lit(n), 1, .3), .42))
        b = palm_bind if i == 0 else 'hand.' + s if s == 'R' or i > 11 else finger_bind if i < 9 else thumb_bind
        P('hand', bm, mt, bind=b, group=g, tone=.72 if i == 12 else .86 if i == 13 else 1.0)

# ---------------------------------------------------------------- the pauldron: three lacquered lames down his left shoulder
PA_, PO_ = V((.530, 0, -.848)), V((.848, 0, .530))   # down the arm, and outward
PC_ = V((.1480, .004, 1.4640))
LAMES = ((.002, .088), (.072, .160), (.147, .232))   # where each starts and ends along PA_
SPAN = 93
STEP = ((-.010, .002), (.016, .008), (.025, .010))   # each lame starts proud of the one above and slants in
PAD_BIND = [('shoulder.L', .45), ('upper_arm.L', .55)]


def lame(k, th, h, lift=0.0):
    a = rad(th)
    step = lerp(*STEP[k], h)
    out = .0985 - step + .0030 * k + lift
    dep = .1060 + .45 * step + .0025 * k + lift
    e = 2 / 2.25
    return PC_ + PA_ * lerp(*LAMES[k], h) + PO_ * (step + math.copysign(abs(math.cos(a)) ** e, math.cos(a)) * out) + V((0, 1, 0)) * math.copysign(abs(math.sin(a)) ** e, a) * dep


def lame_n(k, th):
    return (PO_ * math.cos(rad(th)) + V((0, 1, 0)) * math.sin(rad(th))).normalized()


def stud(r):
    bm = ck.ellipsoid(V(), (r, r, r * .8), u=8, v=6)
    ck.bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -r * .1], context='VERTS')
    return bm


for k in range(3):
    ths = [-SPAN + 2 * SPAN * i / 16 for i in range(17)]
    pl = ck.sheet([[lame(k, th, h) for th in ths] for h in (0, .25, .5, .75, 1)], thickness=.009)
    ck.tint(pl, lambda co, n: lerp(.62, 1.0, smooth(-.35, .75, n.z)) + .22 * gauss(n.dot(V((.35, -.55, .75)).normalized()) - 1, .10))
    P('lame', pl, 'Plate', bind=PAD_BIND, group='armL', sharp=60)
    edge = [(-SPAN, 1.0), (-SPAN, .66), (-SPAN, .33), (-SPAN, .07), (-SPAN + 5, .0)] + [(th, 0) for th in ths[1:-1]] + [(SPAN - 5, .0), (SPAN, .07), (SPAN, .33), (SPAN, .66), (SPAN, 1.0)]
    if k == 2:
        edge[0], edge[-1] = (-SPAN, .93), (SPAN, .93)
        edge += [(SPAN - 5, 1.0)] + [(th, 1.0) for th in reversed(ths[1:-1])] + [(-SPAN + 5, 1.0)]
    P('lame_rim', ribbon([lame(k, th, h, .0035) for th, h in edge], [lame_n(k, th) for th, h in edge], .0185, .0085, closed=k == 2, under=.012), 'Gold', bind=PAD_BIND, group='armL', sharp=50)
    for th, h, r in ((-66, .42, .0092), (-30, .50, .0092), (12, .50, .0092), (48, .48, .0092), (72, .42, .0088), (-58, .80, .0056), (60, .80, .0056)):
        if k < 2 and h > .7:
            h = .66
        P('rivet', ck.xform(stud(r), polar(lame(k, th, h, .004), lame_n(k, th))), 'Rivet', bind=PAD_BIND, group='armL', tone=1.0 if r > .006 else .6)
# the flared gold collar standing along the top
rows = []
for up_, fl in ((-.008, .001), (.004, .001), (.014, -.001), (.022, -.005)):
    rows.append([lame(0, th, 0, .004 + fl) - PA_ * up_ * (.30 + .70 * max(0.0, math.cos(rad(th * .93))) ** .7) for th in [-SPAN + 2 * SPAN * i / 20 for i in range(21)]])
P('collar', ck.sheet(rows, thickness=.0085), 'Gold', bind=PAD_BIND, group='armL', sharp=60)

# ---------------------------------------------------------------- the katana (in the right hand)
TSUBA = GRIP + BAX * 0.078
POMMEL = GRIP - BAX * 0.150
BLADE_L = 0.84
FLATN = BAX.cross(EDGE).normalized()
guard = ck.lathe([(.016, .0045), (.034, .0045), (.0385, .0070), (.0440, .0070), (.0460, .0035), (.0460, -.0035), (.0440, -.0070), (.0385, -.0070), (.034, -.0045), (.016, -.0045)], seg=26)
P('tsuba', ck.xform(guard, polar(TSUBA, BAX)), 'Gold', bind='weapon', group='sword', sharp=45)
P('habaki', ck.tube([TSUBA + BAX * .004, TSUBA + BAX * .034], [(.0185, .0110), (.0175, .0095)], n=10, p=2.8, up=EDGE, cap0='flat', cap1='flat'), 'Gold', bind='weapon', group='sword', sharp=50)
HRX, HRY = .0205, .0160   # the hilt: across the edge, and through the flat
P('hilt', ck.tube([POMMEL, GRIP, TSUBA - BAX * .004], [(HRX - .002, HRY - .002)] * 3, n=12, up=EDGE, cap0='flat', cap1='flat'), 'DarkLeather', bind='weapon', group='sword', tone=.62)
for turn in (1, -1):  # two cords wound against each other leave the diamonds between
    f = []
    for i in range(41):
        t = i / 40
        a = turn * t * 4.5 * 2 * PI
        d = EDGE * math.cos(a) * HRX + FLATN * math.sin(a) * HRY
        f.append((POMMEL.lerp(TSUBA, .02 + .95 * t) + d, (EDGE * math.cos(a) / HRX + FLATN * math.sin(a) / HRY).normalized()))
    P('hilt_wrap', ribbon([a for a, _ in f], [b for _, b in f], .0215, .0026 if turn > 0 else .0040, under=.002), 'Wrap', bind='weapon', group='sword', sharp=60)
P('pommel', ck.tube([POMMEL - BAX * .020, POMMEL - BAX * .010, POMMEL + BAX * .014], [(.0205, .0165), (.0240, .0195), (.0235, .0190)], n=14, p=2.4, up=EDGE, cap0='round', cap1='flat'), 'Gold', bind='weapon', group='sword', sharp=50)
tq = POMMEL - BAX * .012 + EDGE * .022
P('tassel_cord', ck.tube(an.spline([tq - EDGE * .004, tq - BAX * .010 + EDGE * .018, tq - BAX * .014 + EDGE * .040], 5), .0036, n=6), 'HatCord', bind='weapon', group='sword')
P('tassel_cord', ck.ellipsoid(tq - BAX * .014 + EDGE * .042, (.0075, .0075, .0075), u=8, v=6), 'HatCord', bind='weapon', group='sword')
tassel(tq - BAX * .014 + EDGE * .046, tq - BAX * .017 + EDGE * .100, .0115, 'HatCord', 'weapon', 'sword')
# the blade: a ridged wedge curving away from the edge, a bright temper line, an angled point
BACK = -EDGE
rows, n_ = [], 18
for i in range(n_ + 1):
    t = i / n_
    c = TSUBA + BAX * (.030 + BLADE_L * t) + BACK * (.036 * t * t)
    w = .0265 * (1 - .20 * t)
    th = .0062 * (1 - .35 * t)
    tip_ = smooth(.93, 1.0, t)
    lo, hi = lerp(-w, w * .88, tip_ ** 1.4), w
    prof = [(lo, 0), (lerp(lo, hi, .30), th * .70), (lerp(lo, hi, .62), th), (hi * .96, th * .62), (hi, 0), (hi * .96, -th * .62), (lerp(lo, hi, .62), -th), (lerp(lo, hi, .30), -th * .70)]
    rows.append([c + BACK * a + FLATN * b * (1 - .8 * tip_) for a, b in prof])
P('blade', ck.loft(rows, close0=True, close1=True), 'Steel', bind='weapon', group='sword', sharp=20)
edge = [(r[0] * .86 + r[4] * .14) for r in rows[:-1]]
P('edge', ck.tube(edge, lambda t: (.0060 * (1 - .3 * t), .0042 * (1 - .35 * t)), n=6, up=EDGE, cap0='flat', cap1='point'), 'Edge', bind='weapon', group='sword')

# the scabbard at the left hip, mouth forward and up, tip back and down, through the belt
SUP = (V((0, 0, 1)) - SDIR * SDIR.z).normalized()
SSD = SDIR.cross(SUP).normalized()
SHL = .860


def sh_pt(t):
    return MOUTH + SDIR * (SHL * t) + SUP * (.030 * t * t)


def sheath_ring(t0, t1, r, name='sheath_ring', cap=None):
    P(name, ck.tube([sh_pt(t0), sh_pt(lerp(t0, t1, .25)), sh_pt(lerp(t0, t1, .75)), sh_pt(t1)], [(r - .0035, (r - .0035) * .76), (r, r * .76), (r, r * .76), (r - .0035, (r - .0035) * .76)], n=16, p=2.3, up=SUP, cap0='flat', cap1=cap or 'flat'),
      'Gold', bind='sheath', group='sheath', sharp=45)


P('sheath', ck.tube([sh_pt(i / 12) for i in range(13)], lambda t: (.0265 - .0025 * t, .0200 - .0020 * t), n=16, p=2.3, up=SUP, cap0='flat', cap1='round'), 'Sheath', bind='sheath', group='sheath', sharp=60)
sheath_ring(-.008, .034, .0315)
P('sheath_mouth', ck.tube([sh_pt(-.0092), sh_pt(-.0070)], [(.0200, .0120), (.0200, .0120)], n=12, up=SUP, cap0='flat', cap1='flat'), 'Ink', bind='sheath', group='sheath')
for t in (.118, .140, .236, .258):
    sheath_ring(t, t + .019, .0318)
sheath_ring(.900, 1.012, .0290, 'kojiri', 'round')
for sgn in (1, -1):  # the end cap's cut-out
    q = sh_pt(.925) + SSD * sgn * .0220
    P('kojiri_cut', ck.xform(ck.ellipsoid(V(), (.0085, .0150, .0022), u=10, v=6), Matrix.Translation(q) @ Matrix((SUP, SDIR, SSD * sgn)).transposed().to_4x4()), 'Ink', bind='sheath', group='sheath')
out_ = SSD if SSD.x > 0 else -SSD
rope('sageo', [sh_pt(.128) + out_ * .020 + SUP * -.010, sh_pt(.140) + out_ * .030 - V((0, 0, .055)), sh_pt(.185) + out_ * .030 - V((0, 0, .092)), sh_pt(.235) + out_ * .028 - V((0, 0, .058)), sh_pt(.247) + out_ * .020 - SUP * .010],
     .0056, 16, bind='sheath', turns=14, sides=6, group='sheath')
rope('sageo', [sh_pt(.128) + out_ * .022 + SUP * -.012, sh_pt(.135) + out_ * .034 - V((0, 0, .070)), sh_pt(.150) + out_ * .034 - V((0, 0, .130))], .0052, 10, bind='sheath', turns=9, sides=6, group='sheath')

# ---------------------------------------------------------------- legs: baggy trousers bloused over wrapped shins, ankle boots
PF = ck.K([(.392, .066), (.400, .086), (.418, .101), (.455, .104), (.505, .092), (.56, .097), (.68, .106), (.78, .110), (.88, .106), (.96, .094)])
PL = ck.K([(.392, .063), (.400, .080), (.418, .091), (.455, .093), (.505, .080), (.56, .085), (.68, .088), (.78, .088), (.84, .084), (.90, .078), (.96, .070)])
PX_ = ck.K([(.392, .142), (.45, .143), (.52, .134), (.60, .124), (.70, .113), (.80, .104), (.90, .099), (.96, .095)])
PY_ = ck.K([(.392, .006), (.45, .010), (.52, .000), (.60, .000), (.80, .000), (.96, .000)])
HX = ck.K([(.80, .186), (.83, .183), (.86, .177), (.90, .166), (.94, .154), (.985, .140)])
HY = ck.K([(.80, .124), (.83, .125), (.86, .124), (.90, .120), (.94, .115), (.985, .108)])
SF = ck.K([(.12, .045), (.17, .046), (.22, .050), (.27, .056), (.33, .063), (.42, .066)])
FOOT = [  # y, half width, top z: heel to toe
    (0.076, 0.018, 0.058), (0.068, 0.037, 0.088), (0.050, 0.048, 0.114), (0.022, 0.053, 0.136), (-0.012, 0.055, 0.142), (-0.045, 0.057, 0.130),
    (-0.082, 0.063, 0.112), (-0.118, 0.069, 0.101), (-0.152, 0.070, 0.093), (-0.182, 0.063, 0.082), (-0.202, 0.047, 0.066), (-0.213, 0.027, 0.049)]


def hip_pt(k, z):
    """The hips' outline, 36 columns: 0 front, 9 his left, 18 back."""
    a = 2 * PI * k / 36
    sa, ca = math.sin(a), math.cos(a)
    return V((HX(z) * math.copysign(abs(sa) ** .9, sa), .003 - HY(z) * math.copysign(abs(ca) ** .9, ca) + .014 * gauss(z - .858, .055) * max(0.0, -ca) ** .8, z))


def leg_pt(k, z, sx):
    """One trouser leg, 24 columns: 0-18 run round the outside from the front seam to the back one, the
    rest return between the legs. It starts as half of the hips and rounds into a leg."""
    d = lerp(-50, 230, k / 18) if k <= 18 else lerp(230, 310, (k - 18) / 6)
    a = rad(d)
    sa, ca = math.sin(a), math.cos(a)
    f = 1.0 + .030 * math.sin(3 * a + z * 7 + .8) * smooth(.80, .70, z) * smooth(.50, .62, z)       # long folds down the thigh
    ridge = 1 - abs(math.sin(z * 41 + 1.1 * math.sin(a + .7) + .5 * math.sin(2 * a)))               # sharp creases round the knee
    f += .150 * (ridge - .45) * smooth(.64, .56, z) * smooth(.44, .48, z) * (.75 + .25 * abs(ca))
    f += .034 * math.cos(6 * a + 1.5 * math.sin(2 * a)) * smooth(.455, .412, z)                    # gathers at the hem
    leg = V((PX_(z) + PL(z) * sa * f, PY_(z) - PF(z) * ca * f, z + (.012 * math.sin(2 * a + .5) if .398 < z < .56 else 0)))
    if k <= 18:
        h = hip_pt(k, max(z, .80))
    else:
        t = (k - 18) / 6
        h = V((.002, lerp(hip_pt(18, .80).y, hip_pt(0, .80).y, t), 0))
    h.z = z - (.030 * math.sin(PI * (k - 18) / 6) * smooth(.74, .80, z) if k > 18 else 0)
    q = h.lerp(leg, smooth(.81, .69, z))
    return V((q.x * sx, q.y, q.z))


pb_ = ck.bmesh.new()
hz = [.985, .955, .925, .895, .865, .84, .82, .80]
hr = [[pb_.verts.new(hip_pt(k, z)) for k in range(36)] for z in hz]
for r0, r1 in zip(hr, hr[1:]):
    for k in range(36):
        pb_.faces.new((r0[k], r0[(k + 1) % 36], r1[(k + 1) % 36], r1[k]))
crotch = [pb_.verts.new(leg_pt(k, .80, 1)) for k in range(19, 24)]
for v in crotch:
    v.co.x = 0.0
lz = [.785, .765, .74, .71, .68, .65, .625, .60, .58, .56, .543, .526, .510, .494, .478, .464, .450, .436, .424, .413, .405, .398, .393]
for sx in (1, -1):
    prev = [hr[-1][k if sx > 0 else (36 - k) % 36] for k in range(19)] + crotch
    for z in lz:
        cur = [pb_.verts.new(leg_pt(k, z, sx)) for k in range(24)]
        for k in range(24):
            j = (k + 1) % 24
            pb_.faces.new((prev[k], prev[j], cur[j], cur[k]))
        prev = cur
ck.bmesh.ops.recalc_face_normals(pb_, faces=pb_.faces)
ck.edge_tint(pb_, .32, 5.0)


def crease_paint(co, n):
    """Shade in the bunched cloth round the knee, following leg_pt's creases."""
    a = math.atan2((abs(co.x) - PX_(co.z)) / PL(co.z), -(co.y - PY_(co.z)) / PF(co.z))
    ridge = 1 - abs(math.sin(co.z * 41 + 1.1 * math.sin(a + .7) + .5 * math.sin(2 * a)))
    return 1 - .40 * smooth(.45, .05, ridge) * smooth(.64, .56, co.z) * smooth(.41, .45, co.z)


ck.tint(pb_, crease_paint)
ck.tint(pb_, lambda co, n: lerp(.70, 1.0, smooth(-.7, .3, n.z)) * lerp(.78, 1.0, smooth(.02, .07, abs(co.x))) * lerp(1.0, .74, smooth(.60, .78, co.z)))  # in the skirts' shade
P('pants', pb_, 'Pants', bind=pants_bind, group='legs')
for s, sx in (('L', 1), ('R', -1)):
    ax = J['ankle'][0] * sx
    g = 'leg' + s
    fb = bd.foot_bind(BP, s)
    sz = [.43, .36, .30, .24, .19, .15, .11]
    shin = ck.tube([V((lerp(ax, sx * .141, smooth(.12, .42, z)), .006, z)) for z in sz], [(SF(z), SF(z) * .97) for z in sz], n=18, cap0=None, cap1=None)
    SS = an.Surface(shin)
    P('shin', shin, 'Wrap', bind=fb, group=g, tone=.78)
    for i, lean in enumerate((.05, .11, .06, .12, .05, .10)):
        P('shin_wrap', an.bandage(SS, V((sx * .140, .006, .382 - .0320 * i)), V((lean * sx, .4 * lean, 1)), .0440, n=18, lift=.0052, reach=.16), 'Wrap', bind=fb, group=g, sharp=60)
    for z, lean in ((.362, .16), (.332, -.34), (.282, .24), (.254, -.30)):  # leather thongs crossing over the bandage
        gp, gn = an.girdle(SS, V((sx * .140, .006, z)), V((lean * sx, .3 * lean, 1)), 20, lift=.0052, reach=.16)
        P('thong', ribbon(gp, gn, .0170, .0046, closed=True, under=.005), 'DarkLeather', bind=fb, group=g, sharp=55)
    BOT = 0.016
    def section(y, hw, top_):
        out = []
        for i in range(18):
            a = 2 * PI * i / 18
            ca, sa = math.cos(a), math.sin(a)
            e = 2 / (2.4 if sa > 0 else 4.5)   # rounded above, square against the sole
            zc = lerp(BOT, top_, .42)
            out.append(V((ax + hw * math.copysign(abs(ca) ** e, ca), y, zc + (top_ - zc if sa > 0 else zc - BOT) * math.copysign(abs(sa) ** e, sa))))
        return out
    foot = ck.loft([section(*f) for f in FOOT],
                   pole0=V((ax, 0.079, 0.034)), pole1=V((ax, -0.216, 0.030)))

    def last(p, sx=sx):
        return V((p.x + sx * .21 * max(0.0, -p.y - .030), p.y, p.z))
    ck.deform(foot, last)
    FS = an.Surface(foot)
    P('boot', foot, 'Boot', bind=fb, group=g)

    def outline(z, grow):
        ks = an.spline([(hw, y, 0) for y, hw, _ in FOOT], 15)
        lf = [V((ax + q.x + grow, clamp(q.y * 1.02 + (grow if q.y > 0 else -grow) * 0.8, -0.224, 0.084), z)) for q in ks]
        return lf + [V((2 * ax - q.x, q.y, z)) for q in reversed(lf)]
    P('sole', ck.loft([[last(q) for q in outline(*zg)] for zg in ((0.0, 0.000), (0.003, 0.0045), (0.016, 0.0065), (0.020, 0.0040), (0.021, -0.004))], close0=True), 'Sole', bind=fb, group=g, sharp=50)
    # seams: round the toe cap, and down behind the ankle to the heel
    cap_ = [FS.nearest(V((ax + sx * .012 + .074 * math.cos(a), -.112 - .020 * math.sin(a), .052 + .056 * math.sin(a)))) for a in [PI * (-.10 + 1.20 * i / 14) for i in range(15)]]
    P('boot_seam', ck.tube([a + b * .0005 for a, b in cap_], .0028, n=5), 'DarkLeather', bind=fb, group=g, tone=.6)
    for sd in (1, -1):
        hl = [FS.nearest(V((ax + sd * .06, y, z))) for y, z in ((.004, .120), (.018, .090), (.026, .060), (.030, .034))]
        P('boot_seam', ck.tube([a + b * .0005 for a, b in hl], .0024, n=5), 'DarkLeather', bind=fb, group=g, tone=.6)

    # the ankle: a flaring cuff split at the front, held by a strap wound twice
    def flare(ph, j, x, y, z):
        k = smooth(.160, .226, z)
        gap = rad(lerp(-6, -9, k))
        a = gap + (2 * PI - 2 * gap) * ph / (2 * PI) + rad(14 * sx) * k
        r = math.hypot(x, y) * (1 + .022 * math.sin(a * 3 + 1) * k + .13 * (ph / (2 * PI) - .5) * smooth(.12, .16, z))
        return math.sin(a) * r, -math.cos(a) * r, z + .008 * math.cos(a * 2 + .6) * k - .010 * gauss(math.sin((a - rad(14 * sx)) / 2), .12) * k
    cuff = ck.lathe([(.0600, .096), (.0635, .112), (.0620, .132), (.0585, .152), (.0590, .172), (.0640, .196), (.0725, .222)], seg=20, phi0=0.0, phi1=2 * PI - 1e-4, c=V((ax, .004, 0)), fn=flare)
    ck.tint(cuff, lambda co, n: lerp(.80, 1.0, smooth(.165, .20, co.z)))
    ck.solid(cuff, .0065)
    P('boot_cuff', cuff, 'Boot', bind=fb, group=g, sharp=60)
    CS = an.Surface(ck.lathe([(.0645, .09), (.0650, .13), (.0610, .155), (.0615, .19)], seg=20, c=V((ax, .004, 0))))
    for z, lean, w in ((.150, .10, .0230), (.128, -.16, .0230), (.142, -.30, .0170)):
        gp, gn = an.girdle(CS, V((ax, .004, z)), V((lean * sx, .22 * (1 if lean > 0 else -.4), 1)), 20, lift=.0004 if w > .02 else .0034, reach=.12)
        P('boot_strap', ribbon(gp, gn, w, .0065, closed=True, under=.006), 'Boot', bind=fb, group=g, tone=.82 if w > .02 else .95, sharp=60)

body, TRIS, TOP = ck.assemble('ExiledBlade', rig, HEIGHT)

if OPTS['skip_anim']:
    if OPTS['out']:
        ck.export(rig, body, OPTS['out'])
    print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
    raise SystemExit

# ---------------------------------------------------------------- motion
BODY = [('capsule', 'hips', 0.2), ('capsule', 'spine', 0.16), ('capsule', 'chest', 0.16),
        ('capsule', 'thigh.L', 0.125), ('capsule', 'thigh.R', 0.125), ('capsule', 'shin.L', 0.095), ('capsule', 'shin.R', 0.095)]
BACK = [('chest', (0, 0.150, 1.25), (0, 1, 0), 0.0), ('hips', (0, 0.166, 0.9), (0, 1, 0), 0.0), (None, None, None, 0.02)]
SCARF_COLL = BODY + [('sphere', 'head', (0, 0.0, 1.66), 0.14)]
COAT_COLL = [('capsule', c[1], .148) if c[1].startswith('thigh') else c for c in BODY]
FALL_COLL = [('capsule', c[1], .190) if c[1].startswith('thigh') else c for c in BODY]
CHARM_COLL = [('capsule', 'thigh.L', 0.175), ('capsule', 'shin.L', 0.120)]


class Hung(ck.Chain):
    """A chain that never flips up: each point stays below the root by a share of its length."""
    fall = .15

    def collide(self, M, offset, i):
        super().collide(M, offset, i)
        top = self.x[0].z - self.fall * sum(self.lengths[:i])
        if self.x[i].z > top:
            self.x[i].z = top


class Apron(Hung):
    """The front panel: wide cloth hanging over both legs. Seen from the side, it lies on whichever thigh
    is lifted higher, and it slips aside only a little."""
    fall = .22

    def collide(self, M, offset, i):
        super().collide(M, offset, i)
        A = M['hips']
        turn = A.to_quaternion() @ self.rig.restq['hips'].inverted()
        across, ahead = (turn @ V((1, 0, 0))).normalized(), (turn @ V((0, -1, 0))).normalized()
        p = self.x[i] - offset
        if i > 1:  # stiff enough not to fold double at the knee
            d = self.x[i - 1] - self.x[i - 2]
            p = p.lerp(self.x[i - 1] - offset + d.normalized() * self.lengths[i - 1], .30)
        for bone, r in (('thigh.L', .165), ('thigh.R', .165), ('shin.L', .125), ('shin.R', .125)):
            h = M[bone].translation
            t = M[bone] @ V((0, self.rig.bones[bone].length, 0))
            seg = (t - h) - across * (t - h).dot(across)
            d = (p - h) - across * (p - h).dot(across)
            axis = seg.normalized()
            up = ahead - axis * ahead.dot(axis)
            if up.length < .25 or not -.05 < d.dot(axis) < seg.length + .10:
                continue
            up.normalize()
            if d.dot(up) < r:
                p = p + up * (r - d.dot(up))
        off = (p - A.translation).dot(across)
        p = p - across * (off - clamp(off, -.015 * i, .025 * i))
        self.x[i] = p + offset
        top = self.x[0].z - self.fall * sum(self.lengths[:i])
        if self.x[i].z > top:
            self.x[i].z = top


def cloth(drag=0.03, stiff=0.04, damp=0.08, flutter=None, falling=False):
    R = ck.Rig(rig)
    hung = ck.Chain if falling else Hung

    def gust(k):
        return (flutter[0] * k, flutter[1]) if flutter else None
    out = [ck.Chain(R, CHAINS['scarf'], stiff=stiff * 0.8, damp=damp, drag=drag, falloff=0.6, colliders=SCARF_COLL, planes=BACK, flutter=flutter, seed=1.3),
           hung(R, CHAINS['pony'], stiff=stiff * 1.2, damp=damp, drag=drag * 0.7, falloff=0.5, colliders=SCARF_COLL, planes=BACK, flutter=gust(.5), seed=2.2),
           ck.Chain(R, CHAINS['charm'], stiff=stiff, damp=damp * 1.5, drag=drag * 0.5, falloff=0.4, colliders=CHARM_COLL, planes=bd.FLOOR),
           Apron(R, CHAINS['flap'], stiff=stiff * 1.6, damp=damp, drag=drag * 0.6, falloff=0.4,
                 planes=[('hips', (0, -0.152, 0.9), (0, -1, 0), 0.0), (None, None, None, 0.02)], flutter=gust(.3), seed=0.6)]
    for i, s in enumerate(('l', 'r')):
        out.append(hung(R, CHAINS['coat_' + s], stiff=stiff * 1.6, damp=damp, drag=drag * 0.6, falloff=0.4, colliders=FALL_COLL if falling else COAT_COLL, planes=bd.FLOOR, flutter=gust(.3), seed=0.4 + i))
    return out


arm, bend, clav, side = mo.arm, mo.bend, mo.clav, mo.side


def left(k):
    """How far the left hand is closed: 0 as modeled (open and relaxed) .. 1 a fist. The right one holds the hilt."""
    return {'fingers_L': side('L', 0, 56 * k), 'fingertips_L': side('L', 0, 84 * k), 'thumb_L': side('L', 55 * k, 30 * k, -10 * k)}


IDLE = mo.pose(None,
               at_hips=(0.0, 0.012, -0.05), hips=(4, 0, -12), spine=(3, 0, 4), chest=(4, 0, 6), neck=(-2, 0, 0), head=(0, 0, 2),
               shoulder_L=clav('L', 0, 3), shoulder_R=clav('R', -2, 0),
               upper_arm_L=arm('L', 14, -2, 28), forearm_L=bend('L', 62), hand_L=bend('L', -10, 0),
               upper_arm_R=arm('R', 8, 16, 0), forearm_R=bend('R', 22), hand_R=bend('R', -34, 0),
               leg_L=(0.15, -0.075, 0.1, 0, 0, 12), leg_R=(-0.145, 0.085, 0.1, 0, 0, -22))
LAG = {'forearm.L': 0.7, 'forearm.R': 0.7, 'hand.L': 1.2, 'hand.R': 1.2, 'head': 0.8, 'neck': 0.4}
# strikes stay crisp: the blow must be fully extended on its release frame
LAG_HIT = {'forearm.L': 0.25, 'forearm.R': 0.25, 'hand.L': 0.5, 'hand.R': 0.5, 'head': 0.6, 'neck': 0.3}

IDLE_N = 72


def idle_fn(f):
    ph = 2 * PI * f / IDLE_N
    b = math.sin(ph)
    layer = mo.pose(None,
                    at_hips=(0.006 * math.sin(ph + 0.3), 0, 0.004 * math.cos(2 * ph)),
                    hips=(0, 0.8 * math.sin(ph + 0.3), 0), spine=(0.6 * b, 0, 0), chest=(1.3 * b, 0, 0),
                    shoulder_L=clav('L', 1.2 * math.sin(ph - 0.4)), shoulder_R=clav('R', 1.2 * math.sin(ph - 0.4)),
                    upper_arm_R=arm('R', 1.5 * math.sin(ph - 0.7), 1.0 * math.sin(ph - 0.6)),
                    forearm_R=bend('R', 2 * math.sin(ph - 1.0)),
                    hand_R=bend('R', 3 * math.sin(2 * ph - 0.4)),
                    head=(-1.0 * math.sin(ph - 0.9), 0.6 * math.sin(ph), 3 * math.sin(ph + 0.5)))
    return mo.split(mo.add(IDLE, layer))


RUN_N = 20


def run_fn(f):
    f = f + 3
    c = math.cos(2 * PI * f / RUN_N)
    ca = math.cos(2 * PI * (f - 1) / RUN_N)
    sa = math.sin(2 * PI * (f - 1) / RUN_N)
    legs = mo.run_gait(f, RUN_N, RUN_SPEED, stance_x=0.09, contact=-0.24, duty=0.3, kick=0.32, knee_drive=0.18)
    # leaning into the run, the sword trailing low behind in the right hand
    p = mo.pose(None,
                at_hips=(0, -0.035, mo.bob(f, RUN_N, mid=-0.068, amp=0.065, lowest=0.12)),
                hips=(14, -3 * math.cos(2 * PI * (f - 3) / RUN_N), -10 * c), spine=(6, 0, 4 * c), chest=(6, 0, 8 * c),
                neck=(-7, 0, -3 * c), head=(-9, 0, -4 * c),
                shoulder_L=clav('L', 2, -6 * ca), shoulder_R=clav('R', 4, -4),
                upper_arm_L=arm('L', 8 - 46 * ca, 14, 6), forearm_L=bend('L', 80 - 16 * ca), hand_L=bend('L', -4 + 8 * sa),
                upper_arm_R=arm('R', -42 + 6 * ca, 24, -10), forearm_R=bend('R', 18 + 6 * ca), hand_R=bend('R', -10 + 4 * sa),
                weapon=(112, 0, 0))
    p.update(legs)
    return mo.split(p)


# Attack: a horizontal draw-cut from the right, across the front at frame 9, through to the left.
A3 = mo.pose(IDLE, at_hips=(0.01, 0.03, -0.07), hips=(2, 0, -18), spine=(0, 0, -12), chest=(-2, 0, -24), head=(0, 0, 22),
             shoulder_R=clav('R', 6, -10), upper_arm_R=arm('R', 70, 0, -58), forearm_R=bend('R', 22), hand_R=bend('R', 0), weapon=(70, 0, 0),
             upper_arm_L=arm('L', 40, 18, 30), forearm_L=bend('L', 70), hand_L=bend('L', -20),
             leg_L=(0.155, -0.11, 0.1, 0, 0, 14), leg_R=(-0.15, 0.09, 0.1, 0, 0, -22))
A6 = mo.pose(A3, chest=(-3, 0, -30), spine=(0, 0, -14), upper_arm_R=arm('R', 72, 0, -68), forearm_R=bend('R', 26), leg_L=(0.16, -0.16, 0.13, -4, 0, 14))
A9 = mo.pose(IDLE, at_hips=(0, -0.07, -0.085), hips=(8, 0, 6), spine=(4, 0, 4), chest=(8, 0, 8), head=(-4, 0, -10),
             shoulder_R=clav('R', 4, 14), upper_arm_R=arm('R', 74, 0, -6), forearm_R=bend('R', 6), hand_R=bend('R', 0), weapon=(74, 0, 0),
             upper_arm_L=arm('L', -20, 30, 0), forearm_L=bend('L', 50), hand_L=bend('L', 0),
             leg_L=(0.17, -0.24, 0.1, -3, 0, 16), leg_R=(-0.145, 0.12, 0.14, 26, 24, -20))
A11 = mo.pose(A9, chest=(8, 0, 30), spine=(4, 0, 14), upper_arm_R=arm('R', 70, 0, 58), forearm_R=bend('R', 14), weapon=(68, 0, 0))
A15 = mo.pose(A11, at_hips=(0, -0.06, -0.08), chest=(6, 0, 26), upper_arm_R=arm('R', 58, 0, 52), forearm_R=bend('R', 30), weapon=(52, 0, 0))
A19 = mo.pose(IDLE, at_hips=(0, -0.02, -0.06), chest=(4, 0, 8), upper_arm_R=arm('R', 30, 10, 20), forearm_R=bend('R', 30), weapon=(16, 0, 0),
              leg_L=(0.155, -0.13, 0.135, -4, 0, 12))
ATTACK = mo.Timeline([(0, IDLE), (3, A3), (6, A6, 'e'), (9, A9), (11, A11), (15, A15, 'e'), (19, A19), (24, IDLE, 'e')], lag=LAG_HIT)

# Cast: the blade drawn back level at the chest, then a lunging thrust at frame 9.
C4 = mo.pose(IDLE, at_hips=(0.0, 0.05, -0.08), hips=(0, 0, -16), spine=(-2, 0, -10), chest=(-4, 0, -16), head=(2, 0, 16),
             shoulder_R=clav('R', 4, -12), upper_arm_R=arm('R', -26, 24, 30), forearm_R=bend('R', 112), hand_R=bend('R', 0, 10), weapon=(86, 0, 0),
             upper_arm_L=arm('L', 62, 10, 10), forearm_L=bend('L', 20), hand_L=bend('L', -40),
             leg_L=(0.15, -0.08, 0.1, 0, 0, 12), leg_R=(-0.15, 0.1, 0.1, 0, 0, -22))
C7 = mo.pose(C4, at_hips=(0, 0.06, -0.09), chest=(-5, 0, -20), upper_arm_R=arm('R', -32, 26, 30), forearm_R=bend('R', 116), weapon=(84, 0, 0), leg_L=(0.16, -0.14, 0.14, -6, 0, 12))
C9 = mo.pose(IDLE, at_hips=(0, -0.12, -0.11), hips=(10, 0, 4), spine=(6, 0, 2), chest=(10, 0, 5), head=(-6, 0, -4),
             shoulder_R=clav('R', 2, 18), upper_arm_R=arm('R', 88, 6, -14), forearm_R=bend('R', 2), hand_R=bend('R', 0, 0), weapon=(90, 0, 0),
             upper_arm_L=arm('L', -30, 26, 0), forearm_L=bend('L', 40), hand_L=bend('L', 0),
             leg_L=(0.165, -0.33, 0.1, -4, 0, 12), leg_R=(-0.14, 0.2, 0.15, 30, 28, -18))
C11 = mo.pose(C9, upper_arm_R=arm('R', 92, 6, -14), at_hips=(0, -0.13, -0.115), weapon=(92, 0, 0))
C14 = mo.pose(C9, at_hips=(0, -0.1, -0.1), upper_arm_R=arm('R', 78, 10, -8), forearm_R=bend('R', 12), weapon=(70, 0, 0))
C17 = mo.pose(IDLE, at_hips=(0, -0.03, -0.06), upper_arm_R=arm('R', 34, 14, 10), forearm_R=bend('R', 26), weapon=(20, 0, 0), leg_L=(0.155, -0.16, 0.14, -4, 0, 12))
CAST = mo.Timeline([(0, IDLE), (4, C4), (7, C7, 'e'), (9, C9), (11, C11), (14, C14, 'e'), (17, C17), (20, IDLE, 'e')], lag=LAG_HIT)

# Dash: drops into a low, leaning glide with the sword swept back; the last frame is held.
D_LOW = mo.pose(None, at_hips=(0, -0.06, -0.17), hips=(24, 0, -8), spine=(8, 0, 2), chest=(8, 0, 6), neck=(-12, 0, 0), head=(-14, 0, 4),
                shoulder_L=clav('L', 2, 4), shoulder_R=clav('R', 6, -8),
                upper_arm_L=arm('L', 20, 30, 10), forearm_L=bend('L', 50), hand_L=bend('L', -20),
                upper_arm_R=arm('R', -58, 30, -20), forearm_R=bend('R', 14), hand_R=bend('R', 0, 10), weapon=(86, 0, 0),
                leg_L=(0.14, -0.3, 0.1, -4, 0, 12), leg_R=(-0.13, 0.32, 0.17, 34, 30, -16))
DASH = mo.Timeline([(0, IDLE), (4, mo.pose(D_LOW, at_hips=(0, -0.07, -0.19), hips=(27, 0, -10))), (8, D_LOW), (12, mo.pose(D_LOW, upper_arm_R=arm('R', -60, 30, -20), weapon=(84, 0, 0)), 'e')], lag=LAG)

# Ult: hanging in the air by the target. A downward cut from the right shoulder lands at frame 9, a
# backhand at 23, a rising cut at 37; then the blade goes up overhead (51), he drops onto one knee
# (55) and they hit the ground at 60, the sword driven down. The rest is getting up again. The game
# stretches frames 0 to 60 over the time the target is held, and lifts him itself.
AIR_L, AIR_R = (0.17, -0.27, 0.46, 18, 0, 16), (-0.17, 0.3, 0.32, 58, 8, -20)
U0 = mo.pose(None, at_hips=(0, 0.02, 0.0), hips=(-2, 0, -16), spine=(-2, 0, -8), chest=(-6, 0, -16), neck=(0, 0, 4), head=(6, 0, 26),
             shoulder_L=clav('L', 2, 6), shoulder_R=clav('R', 14, -6),
             upper_arm_L=arm('L', 44, 34, 20), forearm_L=bend('L', 50), hand_L=bend('L', -20),
             upper_arm_R=arm('R', 138, 26, -16), forearm_R=bend('R', 46), hand_R=bend('R', 0), weapon=(38, 0, 0),
             leg_L=AIR_L, leg_R=AIR_R)
U5 = mo.pose(U0, chest=(-12, 0, -22), spine=(-6, 0, -10), upper_arm_R=arm('R', 162, 20, -14), forearm_R=bend('R', 58), weapon=(24, 0, 0), at_hips=(0, 0.04, 0.02))
U9 = mo.pose(U0, at_hips=(0, -0.05, -0.02), hips=(14, 0, 4), spine=(8, 0, 6), chest=(14, 0, 10), neck=(-6, 0, -2), head=(-10, 0, -10),
             shoulder_R=clav('R', 4, 14), upper_arm_R=arm('R', 74, 0, 14), forearm_R=bend('R', 4), weapon=(88, 0, 0),
             upper_arm_L=arm('L', -24, 42, 0), forearm_L=bend('L', 34), hand_L=bend('L', 0),
             leg_L=(0.18, -0.24, 0.32, 14, 0, 14), leg_R=(-0.17, 0.36, 0.42, 64, 10, -20))
U12 = mo.pose(U9, chest=(20, 0, 26), spine=(10, 0, 12), hips=(14, 0, 10), head=(-14, 0, -26), upper_arm_R=arm('R', 26, 0, 58), forearm_R=bend('R', 12), weapon=(92, 0, 0))
U15 = mo.pose(U12, chest=(14, 0, 28), upper_arm_R=arm('R', 30, 4, 62), forearm_R=bend('R', 26))
U19 = mo.pose(U0, at_hips=(0, 0.02, 0.0), hips=(4, 0, 18), spine=(2, 0, 14), chest=(2, 0, 28), neck=(0, 0, -8), head=(0, 0, -34),
              shoulder_R=clav('R', 4, 18), upper_arm_R=arm('R', 74, 0, 74), forearm_R=bend('R', 52), weapon=(70, 0, 0),
              upper_arm_L=arm('L', 10, 40, 0), forearm_L=bend('L', 40), hand_L=bend('L', -10), leg_L=(0.17, -0.2, 0.44, 24, 0, 14), leg_R=(-0.17, 0.24, 0.28, 52, 8, -20))
U23 = mo.pose(U19, at_hips=(0, -0.04, 0.0), hips=(8, 0, -4), spine=(4, 0, -4), chest=(6, 0, -8), neck=(-2, 0, 2), head=(-4, 0, 10),
              shoulder_R=clav('R', 6, 4), upper_arm_R=arm('R', 82, 0, -8), forearm_R=bend('R', 4), weapon=(90, 0, 0),
              upper_arm_L=arm('L', 50, 40, 10), forearm_L=bend('L', 30))
U26 = mo.pose(U23, hips=(6, 0, -18), spine=(2, 0, -12), chest=(2, 0, -30), head=(-2, 0, 34), upper_arm_R=arm('R', 80, 0, -72), forearm_R=bend('R', 10), weapon=(92, 0, 0))
U29 = mo.pose(U26, upper_arm_R=arm('R', 50, 14, -60), forearm_R=bend('R', 20))
U33 = mo.pose(U0, at_hips=(0, 0.02, -0.05), hips=(10, 0, -20), spine=(8, 0, -10), chest=(14, 0, -24), neck=(-4, 0, 6), head=(-10, 0, 32),
              shoulder_R=clav('R', 0, -10), upper_arm_R=arm('R', -40, 24, -14), forearm_R=bend('R', 14), weapon=(98, 0, 0),
              upper_arm_L=arm('L', 60, 24, 20), forearm_L=bend('L', 60), hand_L=bend('L', -20),
              leg_L=(0.17, -0.3, 0.52, 14, 0, 14), leg_R=(-0.17, 0.26, 0.42, 58, 8, -20))
U37 = mo.pose(U33, at_hips=(0, -0.04, 0.02), hips=(0, 0, 2), spine=(-2, 0, 2), chest=(-2, 0, 4), neck=(0, 0, 0), head=(0, 0, -4),
              shoulder_R=clav('R', 6, 12), upper_arm_R=arm('R', 92, 0, 6), forearm_R=bend('R', 2), weapon=(88, 0, 0),
              upper_arm_L=arm('L', -10, 40, 0), forearm_L=bend('L', 36), leg_L=(0.17, -0.12, 0.26, 40, 0, 14), leg_R=(-0.17, 0.28, 0.3, 60, 10, -20))
U40 = mo.pose(U37, chest=(-12, 0, 10), spine=(-6, 0, 4), upper_arm_R=arm('R', 158, 8, 14), forearm_R=bend('R', 6), weapon=(76, 0, 0))
U46 = mo.pose(U40, at_hips=(0, 0.04, 0.03), hips=(-8, 0, 0), spine=(-6, 0, 0), chest=(-14, 0, 0), neck=(4, 0, 0), head=(16, 0, 0),
              shoulder_R=clav('R', 16, 0), shoulder_L=clav('L', 14, 2), upper_arm_R=arm('R', 164, 16, 8), forearm_R=bend('R', 22), weapon=(62, 0, 0),
              upper_arm_L=arm('L', 84, 22, 10), forearm_L=bend('L', 24), hand_L=bend('L', -30), leg_L=(0.17, -0.27, 0.5, 20, 0, 14), leg_R=(-0.17, 0.32, 0.44, 62, 10, -20))
U51 = mo.pose(U46, chest=(-18, 0, 0), spine=(-8, 0, 0), forearm_R=bend('R', 34), weapon=(50, 0, 0), leg_L=(0.17, -0.3, 0.6, 16, 0, 14), leg_R=(-0.17, 0.34, 0.54, 64, 10, -20))
KNEEL = dict(leg_L=(0.17, -0.27, 0.1, 0, 0, 16), leg_R=(-0.14, 0.27, 0.17, 44, 40, -14))
U55 = mo.pose(None, at_hips=(0, -0.05, -0.36), hips=(20, 0, 4), spine=(12, 0, 2), chest=(18, 0, 4), neck=(-8, 0, 0), head=(-14, 0, -4),
              shoulder_L=clav('L', 2, 8), shoulder_R=clav('R', 2, 14),
              upper_arm_R=arm('R', 78, 0, 14), forearm_R=bend('R', 8), hand_R=bend('R', 0), weapon=(112, 0, 0),
              upper_arm_L=arm('L', 66, 0, 24), forearm_L=bend('L', 22), hand_L=bend('L', 0), **KNEEL)
U60 = mo.pose(U55, at_hips=(0, -0.07, -0.45), hips=(26, 0, 4), chest=(24, 0, 4), head=(-20, 0, -4), upper_arm_R=arm('R', 70, 0, 14), weapon=(118, 0, 0), upper_arm_L=arm('L', 40, 10, 20), forearm_L=bend('L', 40))
U67 = mo.pose(U60, at_hips=(0, -0.06, -0.41), chest=(20, 0, 4), upper_arm_L=arm('L', 10, 30, 6), forearm_L=bend('L', 40))
U75 = mo.pose(IDLE, at_hips=(0, -0.03, -0.17), hips=(12, 0, -4), spine=(6, 0, 4), chest=(10, 0, 2), upper_arm_R=arm('R', 40, 12, -14), forearm_R=bend('R', 18), weapon=(60, 0, 0),
              leg_L=(0.16, -0.18, 0.12, -2, 0, 14), leg_R=(-0.145, 0.14, 0.13, 18, 16, -20))
ULT = mo.Timeline([(0, U0), (5, U5, 'e'), (9, U9), (12, U12), (15, U15, 'e'), (19, U19, 'e'), (23, U23), (26, U26), (29, U29), (33, U33, 'e'), (37, U37), (40, U40),
                   (46, U46), (51, U51, 'e'), (55, U55), (60, U60, 'e'), (67, U67, 'e'), (75, U75), (84, IDLE, 'e')], lag=LAG_HIT)

# Death: run through, the sword arm drops, the knees fold and he falls forward onto the side.
IDLE_FK = bd.no_legs(IDLE)
D0 = mo.merge(IDLE_FK, bd.legs_fk(-10, 14, -4, 6, 12, -6, 6, 8))
D3 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.05, -0.04), hips=(-8, 0, -10), spine=(-6, 0, 0), chest=(-12, 0, 6), head=(-20, 8, 8),
                      upper_arm_L=arm('L', 30, 40, 0), forearm_L=bend('L', 30), upper_arm_R=arm('R', 20, 40, 0), forearm_R=bend('R', 20)),
              bd.legs_fk(-6, 10, -2, 10, 16, -4, 6, 8))
D8 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.06, -0.14), hips=(-4, 6, -10), chest=(-6, 0, 4), head=(-10, 12, 6),
                      upper_arm_L=arm('L', 10, 25, 0), forearm_L=bend('L', 25), upper_arm_R=arm('R', 5, 25, 0), forearm_R=bend('R', 10), hand_R=bend('R', -50)),
              bd.legs_fk(-26, 42, 10, -16, 38, 8, 6, 8))
D14 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.02, -0.7), hips=(12, 4, -6), spine=(8, 0, 0), chest=(12, 0, 0), neck=(6, 0, 0), head=(18, 8, 0),
                       upper_arm_L=arm('L', 14, 12, 0), forearm_L=bend('L', 20), upper_arm_R=arm('R', 10, 20, 0), forearm_R=bend('R', 10), hand_R=bend('R', -50)),
               bd.legs_fk(-28, 108, 55, -22, 104, 55, 8, 8))
D22 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.2, -0.85), hips=(46, 14, -16), spine=(10, 4, 0), chest=(12, 0, 0), neck=(2, 0, 0), head=(4, 0, 24),
                       sheath=(-36, 0, 0), upper_arm_L=arm('L', 78, 28, 0), forearm_L=bend('L', 24), hand_L=bend('L', -40), upper_arm_R=arm('R', 40, 40, 0), forearm_R=bend('R', 10), hand_R=bend('R', -40), weapon=(60, 0, 0)),
               bd.legs_fk(-6, 82, 50, 2, 78, 50, 8, 8))
LIE = mo.pose(IDLE_FK, at_hips=(0, -0.4, -1.2), hips=(86, 18, -14), sheath=(-78, 0, 0), spine=(2, 4, 0), chest=(-2, 0, 0), neck=(-10, 0, 0), head=(-16, 0, 74),
              shoulder_L=clav('L', 8, 0), upper_arm_L=arm('L', 120, 44, 10), forearm_L=bend('L', 40), hand_L=bend('L', -20),
              upper_arm_R=arm('R', 30, 60, 0), forearm_R=bend('R', 10), hand_R=bend('R', 0), weapon=(90, 0, 0))
D29 = mo.merge(mo.pose(LIE, hips=(90, 18, -14), chest=(-6, 0, 0)), bd.legs_fk(4, 34, 40, -8, 26, 40, 12, 8))
D33 = mo.merge(mo.pose(LIE, at_hips=(0, -0.4, -1.14), hips=(83, 18, -14)), bd.legs_fk(0, 26, 35, -10, 20, 35, 12, 8))
D40 = mo.merge(LIE, bd.legs_fk(2, 22, 35, -10, 16, 35, 12, 8))
DEATH = mo.Timeline([(0, D0), (3, D3), (8, D8), (14, D14), (22, D22), (29, D29), (33, D33), (40, D40, 'e')], lag=LAG)
GROUND = bd.GROUND
FK = ck.Rig(rig)


def laid(p):
    """A falling pose with the sword and the scabbard kept out of the floor: a tip that would sink is tipped
    up just enough to lie on the ground, and the scabbard's mouth is lifted with it."""
    def fk():
        basis = {b: (FK.local_q(b, ck.D(*d.get('rot', (0, 0, 0)))), FK.local_loc(b, d['loc']) if 'loc' in d else V()) for b, d in deltas.items() if b in FK.rest}
        M = FK.fk(basis)
        return M, min(0.0, ck.lowest(FK, M, GROUND))   # bake_clip lifts the body by this much
    deltas, legs = mo.split(p)
    for bone, reach, root_z, tip_z in (('weapon', .935, .0, .056), ('sheath', .885, .040, .030)):
        M, low = fk()
        base = FK.base(bone, M)
        if M[bone].translation.z - low < root_z:
            up = base.to_quaternion().inverted() @ V((0, 0, root_z - M[bone].translation.z + low))
            deltas.setdefault(bone, {})['loc'] = tuple(FK.restq[bone] @ up)
            M, low = fk()
        q = M[bone].to_quaternion()
        d = q @ V((0, 1, 0))
        z = max(-.99, (tip_z - (M[bone].translation.z - low)) / reach)
        if d.z < z:
            flat = V((d.x, d.y, 0)).normalized()
            if bone == 'sheath':  # it slides out from under his leg
                out = M['hips'].to_quaternion() @ FK.restq['hips'].inverted() @ V((1, 0, 0))
                flat = (flat + V((out.x, out.y, 0)) * .55 * smooth(0, .35, z - d.z)).normalized()
            flat = flat * math.sqrt(1 - z * z)
            q = d.rotation_difference(V((flat.x, flat.y, z))) @ q
            # back to (pitch, roll, yaw) in rest axes: D() turns about X, then Y, then Z
            turn = FK.restq[bone] @ (base.to_quaternion().inverted() @ q) @ FK.restq[bone].inverted()
            e = turn.to_euler('XYZ')
            deltas.setdefault(bone, {})['rot'] = tuple(math.degrees(a) for a in e)
    return deltas, legs



ck.bake_clip(rig, 'Idle', IDLE_N, idle_fn, loop=True, chains=cloth())
ck.bake_clip(rig, 'Run', RUN_N, run_fn, loop=True, velocity=(0, -RUN_SPEED, 0), chains=cloth(drag=0.025, stiff=0.01, damp=0.03, flutter=(16.0, RUN_N / 30)))
ck.bake_clip(rig, 'Attack', 24, lambda f: mo.split(ATTACK(f)), chains=cloth())
ck.bake_clip(rig, 'Cast', 20, lambda f: mo.split(CAST(f)), chains=cloth())
ck.bake_clip(rig, 'Dash', 12, lambda f: mo.split(DASH(f)), velocity=(0, -9.0, 0), chains=cloth(drag=0.03, stiff=0.01, damp=0.03, flutter=(16.0, 0.4)))
ck.bake_clip(rig, 'Ult', 84, lambda f: mo.split(ULT(f)), chains=cloth(flutter=(12.0, 0.5)))
ck.bake_clip(rig, 'Death', 40, lambda f: laid(DEATH(f)), chains=cloth(falling=True), ground=GROUND)

if OPTS['out']:
    ck.export(rig, body, OPTS['out'])
if OPTS['blend']:
    ck.save_blend(OPTS['blend'])
print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
