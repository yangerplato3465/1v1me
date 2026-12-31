"""
The Ember Warden: a hooded wanderer who carries a burning brazier on a staff. A pointed hood over a
black face with seven glowing eyes, a dusty scarf, a wrapped blue-violet robe with a trimmed split skirt,
a layered bronze-edged pauldron on his left and a small leather one on his right, bandaged forearms,
rope belts with bronze rings, and a long torn cape (team color). Modeled from a turnaround sheet.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/emberwarden.py -- \\
      --out public/models/emberwarden.glb --blend art/emberwarden.blend

Contract, from the sheet (metres; 1 px = 2.86 mm):
  hood top 1.90, eyes 1.73, hood opening 1.63-1.83 and .16 wide, shoulders 1.45, rope belt 1.11, skirt hem
  .57, tabard tip .50, boot cuffs .33-.43, cape hem .40; half widths: hood .15, pauldrons .39, waist .20,
  skirt .32, cape .43. Staff 1.96 to its crown, upright in his LEFT hand, cage .14 in radius.
  The bedroll shows only in the sheet's side and top views, so it is left out.
  Rigid: pauldrons, staff, eyes. Bends: robe, trousers, skirt (with the thighs). Swings: cape, tabard, rope
  ends, the ring on the staff. The flame always points up.

Game spec (src/client/three/gltfChampion.ts): fileHeight 1.9, Attack (the brazier brought down) lands at
frame 9, Cast (the staff slammed on the ground) at frame 8, runSpeed 350, team material 'Cape'. Guard loops
while he dodges, Spin is the whirl that ends it, Dash holds its last frame through the leap.
"""
import os
import sys
import math

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import champkit as ck
import anatomy as an
import motion as mo
import body as bd
from champkit import V, rad, smooth, lerp, clamp, gauss, PI
from mathutils import Matrix, Quaternion, noise

OPTS = ck.cli()
ck.reset()

HEIGHT = 1.9
RUN_SPEED = 350 * HEIGHT / 170

# ---------------------------------------------------------------- palette
ck.material('Robe', '#7c88e2', rough=0.85)
ck.material('Hood', '#8c98f0', rough=0.85)
ck.material('Mauve', '#b070bc', rough=0.85)
ck.material('Cowl', '#c48c9c', rough=0.88)
ck.material('Cape', '#6d5a94', rough=0.88)
ck.material('Shirt', '#aaa49a', rough=0.9)
ck.material('Trousers', '#6a6878', rough=0.9)
ck.material('Plum', '#9a6c8c', rough=0.5, spec=0.6)
ck.material('Bronze', '#e6ae5e', rough=0.38, spec=0.9)
ck.material('Leather', '#a4704c', rough=0.72)
ck.material('Boot', '#8e6248', rough=0.75)
ck.material('Sole', '#4d3628', rough=0.9)
ck.material('Wrap', '#cdb283', rough=0.9)
ck.material('Rope', '#c79a5b', rough=0.85)
ck.material('Skin', '#a496d2', rough=0.6)
ck.material('Iron', '#9aa0a8', rough=0.4, spec=0.8)
ck.material('Void', '#0b0910', rough=0.9)
ck.material('Eye', '#ffb20a', rough=0.3, emit=1.0)
ck.material('Flame', '#ff5c0c', rough=0.6, emit=1.15)
ck.material('FlameCore', '#ffb030', rough=0.6, emit=1.25)

# ---------------------------------------------------------------- skeleton
J = dict(hips=(0, 0, 0.92), spine=(0, 0, 1.04), chest=(0, 0, 1.18), neck=(0, 0, 1.46),
         head=(0, -0.004, 1.56), crown=(0, -0.004, 1.90),
         clav=(0.04, -0.008, 1.425), shoulder=(0.232, 0.006, 1.418), elbow=(0.330, 0.018, 1.165),
         wrist=(0.412, -0.028, 0.945), hand=(0.442, -0.052, 0.80),
         hip=(0.105, 0, 0.92), knee=(0.142, -0.012, 0.52), ankle=(0.166, 0.0, 0.1),
         ball=(0.172, -0.13, 0.03), toe=(0.176, -0.205, 0.03))
BONES = ck.humanoid(J)
CHAINS = {}


def add_chain(name, pts, parent):
    names = ['%s.%d' % (name, i) for i in range(len(pts) - 1)]
    for i in range(len(names)):
        BONES.append((names[i], pts[i], pts[i + 1], parent if i == 0 else names[i - 1]))
    CHAINS[name] = names


HAND_S = 1.42
an.POSES['hilt'] = ((50, 76, 58), (52, 78, 58), (54, 80, 58), (57, 80, 58), (26, 40), 0)
HAND_AT = {}
for s, sx in (('L', 1), ('R', -1)):
    e_, w_, h_ = (V((J[k][0] * sx, J[k][1], J[k][2])) for k in ('elbow', 'wrist', 'hand'))
    HAND_AT[s] = (s, w_ + (w_ - e_).normalized() * 0.004, h_ - w_, V((-sx, 0.0 if s == 'L' else 0.12, 0)))
HDIR = HAND_AT['L'][2].normalized()
GRIP = an.hand_point(*HAND_AT['L'], V((-.0300, 0, -.0835)) * HAND_S)
WUP = V((0, -1, 0))
WUP = (WUP - HDIR * WUP.dot(HDIR)).normalized()
WX_ = V((1, 0, 0))
WX_ = (WX_ - WUP * WX_.dot(WUP)).normalized()
WM = Matrix.Translation(GRIP) @ Matrix((WX_, WUP.cross(WX_).normalized(), WUP)).transposed().to_4x4()  # local: z up the staff
BONES.append(('weapon', tuple(GRIP), tuple(GRIP + WUP * 0.25), 'hand.L'))
NECK, CAGE = .275, .44   # along the staff from the grip: its neck, the floor of the cage
DROP = .025              # how much longer it is below the grip than drawn, so its foot meets the ground
add_chain('flame', [tuple(WM @ V((0, 0, z))) for z in (CAGE + .02, CAGE + .20, CAGE + .40, CAGE + .56)], 'weapon')
cq = WM @ V((.040, 0, NECK + .05))
add_chain('ring', [tuple(cq), tuple(cq + HDIR * .10), tuple(cq + HDIR * .20)], 'weapon')

for s, sx in (('l', 1), ('r', -1)):
    add_chain('cape_' + s, [(sx * .150, .138, 1.445), (sx * .175, .190, 1.24), (sx * .200, .222, 1.02), (sx * .225, .246, .80), (sx * .250, .272, .58), (sx * .265, .290, .40)], 'chest')
add_chain('flap', [(0, -.190, 1.02), (0, -.222, .86), (0, -.240, .69), (0, -.246, .50)], 'hips')
add_chain('cord_r', [(-.105, -.206, 1.09), (-.118, -.240, .97), (-.124, -.272, .84)], 'hips')
add_chain('cord_l', [(.118, -.204, 1.09), (.126, -.236, .99), (.130, -.264, .885)], 'hips')

rig = ck.armature('EmberWarden', BONES)
BP = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}
chain = bd.chain

# painted wear per material: how much darker flats and creases are than ridges, how sharply, how warm
PAINT = {'Bronze': (0.46, 2.0, 0.35), 'Leather': (0.48, 2.6, 0.25), 'Boot': (0.45, 3.0, 0.2), 'Sole': (0.4, 2.0, 0.2), 'Rope': (0.5, 2.0, 0.3), 'Robe': (0.42, 5.0, 0.0),
         'Hood': (0.40, 4.0, 0.0), 'Mauve': (0.40, 4.0, 0.0), 'Cowl': (0.42, 4.0, 0.0), 'Cape': (0.45, 5.0, 0.0), 'Trousers': (0.5, 5.0, 0.0), 'Wrap': (0.34, 3.0, 0.25),
         'Plum': (0.42, 2.4, 0.0), 'Iron': (0.45, 2.0, 0.0), 'Shirt': (0.3, 3.0, 0.1), 'Skin': (0.25, 3.0, 0.0)}


def P(name, bm, mat=None, bind='chest', group='core', tone=1.0, wear=1.0, **kw):
    """A part, painted for its material; tone darkens it, wear scales the painted edges."""
    if tone != 1.0:
        ck.tint(bm, lambda co, n: tone)
    if mat in PAINT:
        a, g, w = PAINT[mat]
        ck.edge_tint(bm, a * wear, g, w)
    return ck.part(name, bm, mat, bind=bind, group=group, **kw)


def frame(o, n, up):
    """Local axes on a surface: x across, y up, z out along n."""
    n = V(n).normalized()
    u = (V(up) - n * V(up).dot(n)).normalized()
    return Matrix.Translation(V(o)) @ Matrix((u.cross(n).normalized(), u, n)).transposed().to_4x4()


def braid(t, th, x, y):
    k = 1 + .20 * math.cos(3 * th)
    return x * k, y * k


def rope(name, pts, r, n, bind, group='core', turns=8.0, **kw):
    P(name, ck.tube(an.spline([V(p) for p in pts], n), r, n=8, twist=turns, fn=braid, **kw), 'Rope', bind=bind, group=group)


def ring(name, q, R, r, axis, bind, group, mat='Bronze'):
    P(name, ck.torus(V(q), R, r, seg=18, rseg=6, axis=V(axis)), mat, bind=bind, group=group)


# ---------------------------------------------------------------- the robe's upper half
TORSO = [(0.98, .186, .150), (1.05, .188, .150), (1.12, .184, .145), (1.20, .190, .146), (1.28, .206, .150), (1.35, .222, .142), (1.41, .230, .122), (1.45, .208, .102), (1.49, .135, .092), (1.52, .085, .082)]
TORSO = [tuple(q) for q in an.spline(TORSO, 28)]


def gathers(a, z):
    return (math.sin(a * 6 + .6 + (z - 1.0) * 10) + .8 * math.sin(a * 4 - 1.1 - (z - 1.0) * 18)) / 1.8


def torso_shape(p):
    a = math.atan2(p.x, -p.y)
    g = 1 + .045 * smooth(1.34, 1.18, p.z) * gathers(a, p.z)
    return V((p.x * g, p.y * g, p.z))


torso = ck.loft([ck.ring(V((0, -.002, z)), V((1, 0, 0)), V((0, 1, 0)), rx, ry, 40, p=2.3 + .7 * smooth(1.28, 1.38, z) * smooth(1.48, 1.44, z)) for z, rx, ry in TORSO], pole0=V((0, 0, .975)), pole1=V((0, 0, 1.525)))
ck.deform(torso, torso_shape)
TS = an.Surface(torso)
TB = bd.torso_bind(BP, shoulder_x=(.13, .21), shoulder_z=(1.32, 1.41))
P('torso', ck.tint(torso, lambda co, n: 1 - .40 * smooth(1.32, 1.18, co.z) * (.5 - .5 * gathers(math.atan2(co.x, -co.y), co.z)) - .30 * smooth(.16, .21, abs(co.x)) * gauss(co.z - 1.26, .06)), 'Robe', bind=TB)


def chest_pt(x, z, lift):
    a, n = TS.front(x, z)
    return a + n * lift, n


def chest_strap(name, pts, n, width, thick, lift, mat, tone=1.0, under=.010):
    f = [chest_pt(q.x, q.y, lift) for q in an.spline([(x, z, 0) for x, z in pts], n)]
    P(name, an.strap([a for a, _ in f], [b for _, b in f], width, thick, under=under), mat, bind=TB, tone=tone, sharp=55)
    return f


rows = []
for i in range(9):
    z = lerp(1.455, 1.185, i / 8)
    w = lerp(.082, .020, i / 8)
    rows.append([chest_pt(w * (j / 4 - 1), z, .004)[0] for j in range(9)])
P('shirt', ck.sheet(rows, thickness=.004), 'Shirt', bind=TB)
for x0, x1 in ((-.088, .030), (.088, -.036)):
    chest_strap('shirt_line', [(x0 * .62, 1.452), (lerp(x0, x1, .5) * .7, 1.33), (x1 * .7, 1.19)], 9, .020, .003, .004, 'Shirt', tone=.72, under=.004)
chest_strap('lapel', [(-.108, 1.462), (-.092, 1.38), (-.055, 1.285), (.012, 1.180)], 14, .046, .006, .006, 'Mauve')
chest_strap('lapel', [(.108, 1.462), (.094, 1.38), (.058, 1.285), (-.012, 1.180)], 14, .046, .007, .011, 'Mauve')
# the diagonal strap over his left shoulder, and the two short ones that carry the cape
f = chest_strap('strap', [(.150, 1.455), (.100, 1.395), (.030, 1.325), (-.060, 1.250), (-.150, 1.185)], 18, .044, .008, .019, 'Leather', under=.016)
o, nn = f[8]
P('strap_buckle', ck.xform(ck.torus(V(), .030, .0065, seg=4, rseg=6, axis=V((0, 0, 1))), frame(o + nn * .010, nn, V((.72, 0, .69)))), 'Bronze', bind='chest', sharp=40)
for sx in (-1, 1):
    f = chest_strap('strap', [(sx * .150, 1.452), (sx * .140, 1.40), (sx * .126, 1.335)], 8, .034, .008, .020 if sx < 0 else .030, 'Leather', under=.022)
    for i in (3, 7):
        o, nn = f[i]
        P('strap_buckle', ck.xform(ck.torus(V(), .0255, .0062, seg=4, rseg=6, axis=V((0, 0, 1))), frame(o + nn * .008, nn, V((sx * .5, 0, .5)))), 'Bronze', bind='chest', sharp=40)

# ---------------------------------------------------------------- waist: corset, rope belt, rings, pouches
SX = ck.K([(.56, .330), (.70, .304), (.85, .266), (.98, .222), (1.06, .202), (1.14, .197), (1.24, .204)])
SY = ck.K([(.56, .256), (.70, .238), (.85, .208), (.98, .180), (1.06, .164), (1.14, .157), (1.24, .160)])


def waist(deg, z, lift=0.0):
    a, e = rad(deg), 2 / 2.3
    sa, ca = math.sin(a), math.cos(a)
    x, y = SX(z) * math.copysign(abs(sa) ** e, sa), -SY(z) * math.copysign(abs(ca) ** e, ca)
    n = V((x / SX(z) ** 2, y / SY(z) ** 2, 0)).normalized()
    return V((x, y, z)) + n * lift, n


WB = chain('hips', 'spine', blend=.05)


def wrapdeg(i, n):
    d = 360 * i / n
    return d - 360 if d > 180 else d


def band(name, low, top, lift, mat, k=5, n=56, bulge=.004, tone=1.0):
    rows = [[waist(wrapdeg(i, n), low(abs(wrapdeg(i, n))), -.012)[0] for i in range(n)]]
    for j in range(k + 1):
        rows.append([waist(wrapdeg(i, n), lerp(low(abs(wrapdeg(i, n))), top(abs(wrapdeg(i, n))), j / k), lift + bulge * math.sin(PI * j / k))[0] for i in range(n)])
    rows.append([waist(wrapdeg(i, n), top(abs(wrapdeg(i, n))), -.012)[0] for i in range(n)])
    P(name, ck.loft(rows), mat, bind=WB, tone=tone, sharp=50)


band('sash', lambda d: 1.15, lambda d: 1.222, .006, 'Mauve', k=4, tone=.85)
CTOP, CLOW = (lambda d: 1.158 + .036 * gauss(d, 22)), (lambda d: 1.022 - .058 * gauss(d, 26))
band('corset', CLOW, CTOP, .014, 'Leather', k=5)
for fn, w in ((CTOP, .012), (CLOW, .012)):
    f = [waist(wrapdeg(i, 56), fn(abs(wrapdeg(i, 56))), .015) for i in range(56)]
    P('corset_edge', an.strap([a for a, _ in f], [b for _, b in f], w, .007, closed=True, under=.006), 'Leather', bind=WB, tone=.72, sharp=50)
for sx in (-1, 1):  # chevrons worked into the front
    f = [waist(sx * d, z, .018) for d, z in ((0, 1.180), (12, 1.160), (24, 1.140), (36, 1.136))]
    P('corset_line', an.strap([a for a, _ in f], [b for _, b in f], .010, .005, under=.006), 'Leather', bind=WB, tone=.7, sharp=50)
for z, ph in ((1.128, 0), (1.098, 2)):
    pts = [waist(360 * i / 40, z + .004 * math.sin(rad(360 * i / 40) * 2 + ph), .026)[0] for i in range(41)]
    P('rope_belt', ck.tube(pts, .0155, n=8, twist=26, fn=braid), 'Rope', bind=WB)
KQ, KN_ = waist(-32, 1.110, .040)
KM = frame(KQ, KN_, V((0, 0, 1)))
for pts in (((-.034, .016, 0), (-.012, .024, .020), (.018, .010, .024), (.030, -.016, .006), (.012, -.034, -.004)), ((-.030, -.018, 0), (-.004, -.004, .026), (.014, .026, .016), (.032, .022, -.004)), ((-.012, .034, .0), (-.018, .004, .026), (-.006, -.026, .018), (.004, -.040, -.004))):
    rope('knot', [KM @ V(p) for p in pts], .0145, 10, WB, turns=5)
for nm, x0, RR in (('cord_r', -.105, .040), ('cord_l', .118, .036)):
    cb = chain(*CHAINS[nm], blend=.04)
    a, b, c = BP[CHAINS[nm][0]][0], BP[CHAINS[nm][1]][0], BP[CHAINS[nm][1]][1]
    rope('cord', [a + V((0, .004, .006)), a.lerp(b, .5) + V((0, -.004, 0)), b, b.lerp(c, .72)], .0120, 12, cb, group='flap', turns=9)
    P('cord_whip', ck.torus(b.lerp(c, .70), .0125, .0060, seg=10, rseg=5), 'Rope', bind=cb, group='flap')
    ring('cord_ring', c + V((0, -.004, -.012)), RR, .0098, (0.25 * (1 if x0 > 0 else -1), -1, 0), cb, 'flap')
for sx in (-1, 1):
    q, nn = waist(sx * 62, 1.000, .040)
    M = frame(q, nn, V((0, 0, 1)))
    pouch = ck.rbox(V(), (.092, .118, .056), bevel=.014, seg=2)
    ck.deform(pouch, lambda p: V((p.x * (1 - .7 * p.y), p.y, p.z * (1 - 1.8 * p.y))))
    P('pouch', ck.xform(pouch, M), 'Leather', tone=.78, bind='hips')
    flap = ck.sheet([[V((-.050 * k + .100 * k * i / 8, y, z + .004 * (1 - (2 * i / 8 - 1) ** 2))) for i in range(9)] for y, z, k in ((.060, -.022, 1), (.066, .010, 1), (.054, .030, 1), (.026, .036, 1), (.004, .037, .96), (-.012, .037, .70), (-.020, .036, .30))], thickness=-.007)
    P('pouch_flap', ck.xform(flap, M), 'Leather', bind='hips', sharp=60)
    P('stud', ck.xform(ck.ellipsoid(V((0, -.004, .044)), (.010, .010, .006), u=9, v=5), M), 'Bronze', bind='hips')
    P('pouch_loop', ck.xform(ck.rbox(V((0, .076, -.006)), (.030, .060, .012), bevel=.003), M), 'Leather', tone=.7, bind='hips')

# ---------------------------------------------------------------- the skirt, split in front, and the tabard


def skirt_bind(co):
    k = .66 * smooth(1.0, .70, co.z)
    wl = smooth(-.08, .08, co.x)
    return {'hips': 1 - k, 'thigh.L': k * wl, 'thigh.R': k * (1 - wl)}


def skirt_pt(u, t, up=0.0):
    """u 0..1 from the front edge on his left round the back to the one on his right; t 0 waist .. 1 hem."""
    open_ = lerp(6, 19, t)
    deg = lerp(open_, 360 - open_, u)
    back = .5 - .5 * math.cos(rad(deg))
    z = lerp(1.045, .572 + .020 * back - .016 * gauss(u, .03) - .016 * gauss(1 - u, .03), t)
    f = .010 * math.sin(rad(deg) * 9 + 1.5 * t) * smooth(.15, .9, t) * smooth(0, .06, u) * smooth(1, .94, u)
    return waist(deg, z, .006 + f + up)


NU, NT = 72, 12
rows = [[skirt_pt(i / NU, j / NT)[0] for i in range(NU + 1)] for j in range(NT + 1)]
P('skirt', ck.tint(ck.sheet(rows, thickness=-.008), lambda co, n: 1 - .25 * smooth(.95, 1.03, co.z) + (.10 * noise.noise(co * 14) if co.z < .9 else 0)), 'Robe', wear=.35, bind=skirt_bind, group='skirt', sharp=60)
edge = [skirt_pt(0, j / 10, .003) for j in range(2, 10)] + [skirt_pt(i / 60, .982, .003) for i in range(61)] + [skirt_pt(1, j / 10, .003) for j in range(9, 1, -1)]
P('skirt_trim', an.strap([a for a, _ in edge], [b for _, b in edge], .036, .007, under=.010), 'Bronze', bind=skirt_bind, group='skirt', sharp=50, wear=1.2)
for a, b in ((.030, .085), (.970, .915)):  # corner ornaments
    f = [skirt_pt(u, t, .005) for u, t in ((a, .70), (lerp(a, b, .35), .80), (lerp(a, b, .45), .87), (b, .93))]
    P('corner', an.strap([p for p, _ in f], [n for _, n in f], .017, .005, under=.006, taper=lambda t: lerp(.35, 1, math.sin(PI * t))), 'Bronze', bind=skirt_bind, group='skirt', sharp=50)

FLAP_BIND = bd.ribbon_bind(BP, {'f': CHAINS['flap']}, pin_bone='hips', pin_z=(.98, 1.01), blend=.06)
fc = an.spline([BP[b][0] for b in CHAINS['flap']] + [BP[CHAINS['flap'][-1]][1]], 21)
HEMV = (.16, .02, .10, -.02, .05, -.04, .02, -.03, .08, .0, .14)
rows = []
for i in range(17):
    t = i / 16
    r = []
    for j in range(11):
        u = 2 * j / 10 - 1
        tt = clamp(t * (1 - .14 * abs(u)) - (HEMV[j] * .45 if i == 16 else 0)) * 20
        k = min(int(tt), 19)
        c = fc[k].lerp(fc[k + 1], tt - k)
        r.append(V((u * lerp(.080, .098, smooth(0, .5, t)), c.y - .009 * math.cos(u * 8) * smooth(0, .4, t) + .018 * u * u + .006, c.z)))
    rows.append(r)
P('flap', ck.sheet(rows, thickness=.007), 'Mauve', bind=FLAP_BIND, group='flap', sharp=60, tone=.92)

# ---------------------------------------------------------------- arms: full sleeves, bandaged forearms, hands
SF_ = ck.K([(-.1, .080), (.1, .094), (.35, .092), (.6, .086), (.85, .092), (1.0, .096), (1.10, .090), (1.17, .066), (1.20, .054)])
FR = ck.K([(1.0, .060), (1.2, .060), (1.5, .054), (1.8, .043), (2.0, .040)])
for s, sx in (('L', 1), ('R', -1)):
    S_, E_, W_, H_ = (V((J[k][0] * sx, J[k][1], J[k][2])) for k in ('shoulder', 'elbow', 'wrist', 'hand'))
    lo_ = (W_ - E_).normalized()
    g = 'arm' + s

    def axis(u, S_=S_, E_=E_, W_=W_):
        return S_.lerp(E_, u) if u < 1 else E_.lerp(W_, u - 1)

    def fold(u, a):
        return math.sin(u * 17 + 1.6 * math.sin(a + .4) + .6 * math.sin(2 * a)) * smooth(.25, .5, u)
    us = [-.10 + 1.30 * i / 26 for i in range(27)]
    sleeve = ck.tube([axis(u) for u in us], [(SF_(u), SF_(u) * .95) for u in us], n=22, up=V((0, -1, 0)),
                     fn=lambda t, th, x, y: (x * (1 + .055 * fold(-.10 + 1.30 * t, th)), y * (1 + .055 * fold(-.10 + 1.30 * t, th))))
    P('sleeve', sleeve, 'Robe', bind=chain('shoulder.' + s, 'upper_arm.' + s, 'forearm.' + s, blend=.06), group=g)
    us = [1.0 + i / 9 for i in range(10)]
    fore = ck.tube([axis(u) for u in us], [(FR(u), FR(u)) for u in us], n=18, up=V((0, -1, 0)), cap0=None, cap1=None)
    FS = an.Surface(fore)
    fb = chain('forearm.' + s, 'hand.' + s, blend=.03)
    P('wrap_under', fore, 'Wrap', bind=fb, group=g, tone=.72)
    for i, lean in enumerate((.05, .16, .10, .20, .08, .18, .12)):
        P('wrap', an.bandage(FS, axis(1.20 + .118 * i), -lo_ + V((lean * sx, .5 * lean, 0)), .042, n=16, lift=.0070, reach=.14), 'Wrap', bind=fb, group=g, sharp=60)
    for u, lean in ((1.42, -.34), (1.72, -.30)):
        P('wrap', an.bandage(FS, axis(u), -lo_ + V((lean * sx, .4 * lean, 0)), .026, n=16, lift=.0105, reach=.14), 'Wrap', bind=fb, group=g, sharp=60)
    if s == 'L':  # the bronze-edged guard
        outn = (V((1, .05, 0)) - lo_ * V((1, .05, 0)).dot(lo_)).normalized()
        sd = lo_.cross(outn).normalized()
        rows = []
        for u, half, lift in ((1.10, 48, .034), (1.18, 66, .026), (1.38, 70, .020), (1.60, 62, .020), (1.72, 46, .026)):
            rows.append([axis(u) + (outn * math.cos(a) + sd * math.sin(a)) * (FR(u) + lift) for a in (rad(lerp(-half, half, k / 8)) for k in range(9))])
        P('guard', ck.sheet(rows, thickness=.010), 'Plum', bind='forearm.L', group=g, sharp=45)
        loop = [r[0] for r in rows] + rows[-1][1:-1] + [r[-1] for r in reversed(rows)] + list(reversed(rows[0][1:-1]))
        P('guard_rim', ck.tube(loop + loop[:1], .0080, n=6), 'Bronze', bind='forearm.L', group=g)
        for r, k in ((1, 2), (1, 6), (3, 2), (3, 6)):
            P('rivet', ck.ellipsoid(rows[r][k] + outn * .004, (.007, .007, .007), u=6, v=4), 'Bronze', bind='forearm.L', group=g)
    for bm, mt in an.glove(s, HAND_AT[s][1], HAND_AT[s][2], s=HAND_S, pose='hilt' if s == 'L' else 'relaxed', mat='Wrap', palm_in=HAND_AT[s][3], wraps=True, studs=None):
        P('hand', bm, mt, bind=chain('forearm.' + s, 'hand.' + s, blend=.02), group=g)

# ---------------------------------------------------------------- pauldrons
for s, sx in (('L', 1), ('R', -1)):
    S_ = V((J['shoulder'][0] * sx, J['shoulder'][1], J['shoulder'][2]))
    main, trim, big = ('Plum', 'Bronze', 1.10) if s == 'L' else ('Leather', 'Leather', 1.0)
    PB = [('shoulder.' + s, .72), ('upper_arm.' + s, .28)]
    PB2 = [('shoulder.' + s, .35), ('upper_arm.' + s, .65)]

    def dome(az, el, R, drop=0.0):
        ca = math.cos(rad(az))
        d = V((sx * math.cos(rad(el)) * ca, -math.sin(rad(az)), math.sin(rad(el)) * ca))
        return S_ + V((-.016 * sx, 0, .004 - drop)) + V((d.x * R[0], d.y * R[1], d.z * R[2])) * big

    def lame(name, el0, el1, R, drop, bind, half=62, flare=.014, tone=1.0):
        rows = []
        for j in range(7):
            t = j / 6
            f = 1 + flare * 6 * (1 - t) ** 3
            rows.append([dome(lerp(-half, half, k / 14) * lerp(1.0, .86, t), lerp(el0, el1, t), (R[0] * f, R[1] * f, R[2] * f), drop) for k in range(15)])
        P(name, ck.sheet(rows, thickness=.012 * sx), main, bind=bind, group='pad' + s, sharp=45, tone=tone)
        loop = rows[0] + [r[-1] for r in rows[1:-1]] + list(reversed(rows[-1])) + [r[0] for r in reversed(rows[1:-1])]
        P(name + '_rim', ck.tube(an.spline(loop, 44, closed=True) + [loop[0]], .0098 if s == 'L' else .0065, n=6), trim, bind=bind, group='pad' + s, tone=1.0 if s == 'L' else .7)
        return rows
    if s == 'L':
        lame('pad3', -44, -4, (.116, .122, .118), .040, PB2, half=54, flare=.026)
    lame('pad2', -26, 18, (.128, .132, .126), .022, PB2, half=58, flare=.022)
    lame('pad1', 4, 100 if s == 'L' else 84, (.140, .146, .142), .000, PB)
    for az, el in ((-46, 16), (-16, 14), (16, 14), (46, 16)):
        o = dome(az, el, (.146, .152, .148))
        P('rivet', ck.ellipsoid(o, (.010, .010, .010), u=6, v=4), 'Bronze' if s == 'L' else 'Iron', bind=PB, group='pad' + s)
    if s == 'L':
        # the broad collar plate that stands beside his neck, and the rope thrown over it all
        rows = []
        for j in range(5):
            t = j / 4
            rows.append([dome(lerp(-72, 72, k / 10), lerp(66, 104, t), (.150 + .040 * t, .152 + .020 * t, .150 + .058 * t * (1 - .4 * abs(k / 5 - 1) ** 2))) for k in range(11)])
        P('collar', ck.sheet(rows, thickness=.012), 'Plum', bind=PB, group='padL', sharp=45, tone=.9)
        loop = rows[0] + [r[-1] for r in rows[1:-1]] + list(reversed(rows[-1])) + [r[0] for r in reversed(rows[1:-1])]
        P('collar_rim', ck.tube(an.spline(loop, 44, closed=True) + [loop[0]], .0110, n=6), 'Bronze', bind=PB, group='padL')
        for el, off in ((46, .0), (56, .0)):
            rope('pad_rope', [dome(az, el + 6 * math.sin(rad(az * 2)), (.156, .162, .158)) for az in range(-66, 67, 12)], .0125, 22, PB, group='padL', turns=12)
        o = dome(-58, 70, (.170, .168, .172))
        d = (o - S_).normalized()
        P('pad_buckle', ck.xform(ck.rbox(V((0, 0, 0)), (.052, .052, .014), bevel=.004), frame(o, d, V((0, .3, 1)))), 'Bronze', bind=PB, group='padL', sharp=40)
        P('pad_buckle', ck.torus(o + d * .009, .013, .005, seg=12, rseg=5, axis=d), 'Bronze', bind=PB, group='padL')

# ---------------------------------------------------------------- the scarf, wound in heavy folds, its edge torn
SNU, SNT = 64, 18


def jag(i, seed):
    return .5 + .5 * math.sin(i * 2.4 + seed) * math.cos(i * 1.31 + 2.1 * seed)


def scarf_pt(i, j):
    a, t = 2 * PI * i / SNU, j / SNT
    sa, ca = math.sin(a), math.cos(a)
    front, rt = smooth(.2, 1.0, ca), smooth(0, 1, -sa)
    ztop = 1.635 + .030 * smooth(0, -1, ca) - .030 * front
    zlow = 1.448 - .075 * front ** 2 - .085 * smooth(.2, 1, -ca) - .012 * rt
    if j == SNT:
        zlow -= .040 * jag(i, 1.0) * (.5 + .5 * rt + .5 * smooth(0, 1, -ca))
    rx = lerp(lerp(.108, .165, smooth(0, .40, t)), .262 + .052 * rt, smooth(.30, 1.0, t) ** 1.2)
    ry = lerp(lerp(.120, .160, smooth(0, .40, t)), .188, smooth(.30, 1.0, t))
    ph = t * 3.6 + .55 * math.sin(a * 1 + .5) + .22 * math.sin(a * 3 + 1)
    f = .017 * (1 - 1.9 * (1 - abs(math.sin(PI * ph))) ** 1.7) * smooth(0, .12, t) * smooth(1.04, .80, t)
    z = lerp(ztop, zlow, t ** 1.15)
    return V(((rx + f) * sa, -(ry + f) * ca + .004, z))


scarf = ck.loft([[scarf_pt(i, j) for i in range(SNU)] for j in range(SNT + 1)])
ck.solid(scarf, .009)
SCB = bd.torso_bind(BP, shoulder_x=(.14, .26), shoulder_z=(1.40, 1.47), share=.55, top='neck')
P('scarf', ck.tint(scarf, lambda co, n: lerp(.70, 1.0, smooth(-.7, .3, n.z)) * lerp(.72, 1.0, smooth(1.66, 1.57, co.z))), 'Cowl', bind=SCB, group='scarf')

# ---------------------------------------------------------------- the head: black face, seven eyes, half mask, pointed hood
HB = 'head'
FC = V((0, .000, 1.722))
FR_ = V((.098, .112, .135))
P('face', ck.ellipsoid(FC, tuple(FR_), u=28, v=18), 'Void', bind=HB, group='head', ao=False)
EC = 1.738
for x, z in ((0, 0), (0, .047), (0, -.047), (.042, .0235), (-.042, .0235), (.042, -.0235), (-.042, -.0235)):
    zz = EC + z - FC.z
    y = -FR_.y * math.sqrt(max(0, 1 - (x / FR_.x) ** 2 - (zz / FR_.z) ** 2))
    n_ = V((x / FR_.x ** 2, y / FR_.y ** 2, zz / FR_.z ** 2)).normalized()
    P('eye', ck.xform(ck.ellipsoid(V(), (.0140, .0140, .0075), u=12, v=7), frame(FC + V((x, y, zz)), n_, V((0, 0, 1)))), 'Eye', bind=HB, group='head', ao=False)
rows = []
for j in range(6):  # the mask over his mouth, folded to a crease in the middle
    t = j / 5
    r = []
    for k in range(13):
        u = 2 * k / 12 - 1
        a = u * rad(78)
        z = lerp(1.678 + .018 * abs(u) ** 1.3, 1.575, t)
        rr = lerp(.112, .104, t) + .010 * gauss(u, .16) + .004 * math.sin(t * 9 + abs(u) * 5)
        r.append(V((math.sin(a) * rr * .96, -math.cos(a) * rr * 1.08, z)))
    rows.append(r)
P('mask', ck.sheet(rows, thickness=.006), 'Hood', bind=HB, group='head', tone=.72)

HZT = ck.K([(0, 1.852), (.2, 1.886), (.45, 1.904), (.7, 1.876), (.88, 1.824), (1, 1.765)])
HYT = ck.K([(0, -.158), (.2, -.105), (.45, -.010), (.7, .085), (.88, .142), (1, .166)])
HYB = ck.K([(0, -.128), (.2, -.090), (.45, -.010), (.7, .060), (.88, .080), (1, .098)])
HW = ck.K([(0, .104), (.2, .138), (.45, .155), (.7, .136), (.88, .080), (1, .002)])


def hood_pt(v, s, lift=0.0):
    """v 0 (rim) .. 1 (back), s -1 (his right jaw) over the crown to 1."""
    a = abs(s)
    zt, w = HZT(v) + lift, HW(v) + lift
    zc, zb = 1.735, 1.572 - .012 * v
    if a < .6:
        ph = a / .6
        x, z = w * math.sin(ph * PI / 2), zc + (zt - zc) * (1 - ph ** 1.5)
    else:
        k = (a - .6) / .4
        x, z = w * lerp(1, .96, k ** 1.3), lerp(zc, zb, k)
    y = lerp(HYT(v), HYB(v), clamp((zt - z) / (zt - zb)))
    y += -.016 * gauss(z - 1.76, .07) * (1 - v) ** 3            # the opening bows forward
    f = .0055 * math.sin(v * 15 + a * 5) * smooth(.1, .3, v) * smooth(.98, .8, v) * smooth(.15, .5, a)
    q = V((math.copysign(x + f, s), y, z))
    k = gauss(v - .84, .10) * gauss(a, .20)                     # the point that droops behind
    return q + V((0, .046 * k, .018 * k))


hood = ck.sheet([[hood_pt(v, -1 + 2 * i / 40) for i in range(41)] for v in (0, .05, .12, .2, .28, .36, .45, .54, .62, .70, .77, .84, .90, .95, 1.0)], thickness=-.010)
P('hood', ck.tint(hood, lambda co, n: lerp(.72, 1.0, smooth(-.5, .4, n.z)) * (1 - .22 * gauss(co.x, .006) * smooth(1.8, 1.84, co.z))), 'Hood', wear=.4, bind=HB, group='head')
seam = [(hood_pt(1.0, -a) + hood_pt(1.0, a)) / 2 + V((0, .001, 0)) for a in (0, .15, .3, .45, .6, .75, .9, 1.0)]
P('hood_seam', ck.tube(seam, (.0085, .0050), n=6), 'Hood', bind=HB, group='head', tone=.85)
rim = [hood_pt(0, -1 + 2 * i / 36, .002) for i in range(37)]
P('hood_rim', ck.tube(rim, (.0135, .0100), n=8), 'Leather', bind=HB, group='head')
P('hood_rim', ck.tube([hood_pt(.055, -1 + 2 * i / 36, .004) for i in range(37)], .0048, n=5), 'Bronze', bind=HB, group='head')

# ---------------------------------------------------------------- legs: baggy trousers, cuffed boots bound with bandage
FOOT = [(0.082, 0.022, 0.060), (0.072, 0.043, 0.092), (0.052, 0.057, 0.120), (0.022, 0.062, 0.142), (-0.012, 0.063, 0.146), (-0.045, 0.066, 0.130),
        (-0.085, 0.072, 0.110), (-0.125, 0.078, 0.100), (-0.162, 0.078, 0.092), (-0.194, 0.070, 0.080), (-0.216, 0.052, 0.064), (-0.228, 0.030, 0.048)]
rows = [ck.ring(V((0, 0, z)), V((1, 0, 0)), V((0, -1, 0)), rx, ry, 28, 2.3) for z, rx, ry in ((1.02, .172, .142), (.94, .188, .152), (.88, .186, .150), (.82, .160, .128), (.79, .110, .090))]
P('seat', ck.loft(rows, pole1=V((0, 0, .775))), 'Trousers', bind='hips')
for s, sx in (('L', 1), ('R', -1)):
    H_, K_, A_ = (V((J[k][0] * sx, J[k][1], J[k][2])) for k in ('hip', 'knee', 'ankle'))
    g = 'leg' + s
    end = K_.lerp(A_, .27)
    TR_ = ck.K([(0, .112), (.3, .120), (.55, .112), (.72, .116), (.86, .124), (.94, .110), (1, .070)])
    P('trouser', ck.tube(an.spline([H_ + V((0, 0, .01)), H_.lerp(K_, .33), H_.lerp(K_, .66), K_, end], 22), lambda t: (TR_(t), TR_(t) * .95), n=20, up=V((0, -1, 0)),
                         fn=lambda t, th, x, y: tuple(c * (1 + .03 * math.sin(3 * th + t * 8) + .06 * math.sin(t * 34 + 1.4 * math.sin(th + .6)) * smooth(.45, .65, t)) for c in (x, y))),
      'Trousers', bind=chain('hips', 'thigh.' + s, 'shin.' + s, blend=.07), group=g)
    fb = bd.foot_bind(BP, s)
    ax = A_.x

    def cx(z):
        return lerp(ax, K_.x, clamp((z - .1) / .42))
    SR = ck.K([(.10, .062), (.16, .062), (.22, .067), (.30, .075), (.40, .080)])
    shin = ck.tube([V((cx(z), .004, z)) for z in (.40, .34, .28, .22, .16, .10)], [SR(z) for z in (.40, .34, .28, .22, .16, .10)], n=18, up=V((0, -1, 0)), cap0=None, cap1=None)
    SS = an.Surface(shin)
    P('shin', shin, 'Boot', bind=fb, group=g, tone=.8)
    for z, lean in ((.335, .20), (.300, -.24), (.262, .20), (.226, -.24), (.188, .16)):
        P('shin_wrap', an.bandage(SS, V((cx(z), .004, z)), V((lean * sx, .3 * lean, 1)), .034, n=18, lift=.0070, reach=.16), 'Wrap', bind=fb, group=g, sharp=60)

    def notch(ph, j, x, y, z, cxx=0):
        a = ph
        k = smooth(.42, .33, z)
        v = gauss(math.sin(a / 2), .11)
        r = math.hypot(x, y) * (1 + .03 * math.sin(a * 5 + 1) * k)
        return math.sin(a) * r, -math.cos(a) * r, z + .055 * v * k + .010 * math.sin(a * 3 + sx) * k
    cuff = ck.lathe([(.086, .425), (.097, .420), (.101, .395), (.106, .365), (.112, .330)], seg=26, c=V((cx(.38), .004, 0)), fn=notch)
    ck.solid(cuff, .010)
    P('cuff', cuff, 'Boot', bind='shin.' + s, group=g, sharp=60)
    BOT = .018
    foot = ck.loft([ck.ring(V((ax, y, (top_ + BOT) / 2)), V((1, 0, 0)), V((0, 0, 1)), hw, (top_ - BOT) / 2, 18, p=2.5) for y, hw, top_ in FOOT], pole0=V((ax, .086, .036)), pole1=V((ax, -.231, .030)))
    FS = an.Surface(foot)  # before P, which uses the mesh up
    P('boot', foot, 'Boot', bind=fb, group=g)

    def outline(z, grow):
        ks = an.spline([(hw, y, 0) for y, hw, _ in FOOT], 14)
        lf = [V((ax + q.x + grow, clamp(q.y * 1.02 + (grow if q.y > 0 else -grow) * .8, -.238, .090), z)) for q in ks]
        return lf + [V((2 * ax - q.x, q.y, z)) for q in reversed(lf)]
    P('sole', ck.loft([outline(0.0, 0.0), outline(.004, .005), outline(.020, .007), outline(.024, .003), outline(.025, -.004)], close0=True), 'Sole', bind=fb, group=g, sharp=50)
    for y, lean in ((-.055, .1), (-.092, -.1)):
        f = [FS.nearest(V((ax + .080 * math.cos(a), y + lean * .080 * math.cos(a), .045 + .090 * math.sin(a)))) for a in [PI * (-.04 + 1.08 * i / 12) for i in range(13)]]
        P('foot_wrap', an.strap([p + n * .001 for p, n in f], [n for _, n in f], .026, .006, under=.006), 'Wrap', bind='foot.' + s, group=g, sharp=60)
    P('ankle_strap', ck.torus(V((ax, .004, .148)), .064, .010, seg=18, rseg=6), 'Leather', bind=fb, group=g)

# ---------------------------------------------------------------- the cape: long, torn and holed, a rope swagged across it
NC, NR = 36, 30


def cape_len(u):
    """How far down each column reaches: rags of uneven length, longest at the corners."""
    i = (u + 1) * 9
    a, b = int(i), i - int(i)
    tab = (1.0, .93, .97, .84, .92, .80, .90, .86, .95, .88, .97, .86, .93, .82, .90, .84, .96, .92, 1.0, 1.0)
    return lerp(tab[a], tab[min(19, a + 1)], b)


def cape_pt(u, t):
    t = t * lerp(1, cape_len(u), smooth(.55, 1.0, t))
    z = lerp(1.462 - .012 * abs(u), .395, t)
    w = lerp(.205, .425, t ** .85)
    c = ck.K([(0, .132), (.18, .186), (.4, .226), (.7, .262), (1, .300)])(t)
    y = c - lerp(.050, .135, smooth(.05, .5, t)) * abs(u) ** 2.2
    f = .015 * math.sin(u * 13 + .8) * smooth(.12, .5, t) + .010 * math.sin(u * 22 - 1) * smooth(.4, 1, t)
    return V((u * w, y + f, z))


crow = [[cape_pt(2 * j / NC - 1, i / NR) for j in range(NC + 1)] for i in range(NR + 1)]
cb_ = ck.bmesh.new()
vs = [[cb_.verts.new(p) for p in r] for r in crow]
HOLES = ((-.62, .84, .085, .055), (.58, .72, .050, .045), (.80, .87, .055, .050), (.10, .80, .045, .035))
for i in range(NR):
    for j in range(NC):
        u, t = 2 * (j + .5) / NC - 1, (i + .5) / NR
        if any(((u - a) / c) ** 2 + ((t - b) / d) ** 2 < 1 for a, b, c, d in HOLES):
            continue
        cb_.faces.new((vs[i][j], vs[i][j + 1], vs[i + 1][j + 1], vs[i + 1][j]))
for v in [v for v in cb_.verts if not v.link_faces]:
    cb_.verts.remove(v)
ck.bmesh.ops.recalc_face_normals(cb_, faces=cb_.faces)
ck.solid(cb_, .007)
CB = bd.ribbon_bind(BP, {'l': CHAINS['cape_l'], 'r': CHAINS['cape_r']}, width=.20, pin_bone='chest', pin_z=(1.36, 1.44), blend=.08)
P('cape', ck.tint(cb_, lambda co, n: lerp(1.0, .70, smooth(.95, .45, co.z)) * lerp(.80, 1.0, smooth(1.45, 1.30, co.z)) * (1 + .12 * noise.noise(co * 9))), 'Cape', bind=CB, group='cape')
CPS = an.Surface(ck.sheet(crow, thickness=.012))


def on_cape(x, z, lift):
    loc, nn = CPS.ray(V((x, .8, z)), V((0, -1, 0)), 1.0)
    return loc + V((0, lift, 0))


for dz in (0, -.034):
    pts = [on_cape(x, z + dz * math.sin(PI * i / 6), .012 + .006 * (dz != 0)) for i, (x, z) in enumerate(((.165, 1.440), (.135, 1.370), (.080, 1.300), (.005, 1.272), (-.065, 1.290), (-.118, 1.350), (-.150, 1.435)))]
    rope('swag', pts, .0125, 26, CB, group='cape', turns=16)
for x, zt, zb, kind in ((.128, 1.36, 1.135, 'ring'), (-.120, 1.35, 1.150, 'tassel')):
    pts = [on_cape(x + .004 * i, lerp(zt, zb, i / 3), .016) for i in range(4)]
    rope('swag_end', pts, .0115, 14, CB, group='cape', turns=9)
    e = pts[-1]
    if kind == 'ring':
        ring('swag_ring', e + V((0, .006, -.030)), .034, .0085, (0, 1, 0), CB, 'cape', 'Iron')
    else:
        P('tassel', ck.tube([e + V((0, .004, .006)), e + V((0, .006, -.020)), e + V((0, .006, -.060))], [.010, .019, .023], n=12, cap1='round', fn=lambda t, th, x, y: (x * (1 + .2 * t * math.cos(6 * th)), y * (1 + .2 * t * math.cos(6 * th)))), 'Rope', bind=CB, group='cape')

# ---------------------------------------------------------------- the staff and its brazier


def W(name, bm, mat, bind='weapon', group='staff', **kw):
    P(name, ck.xform(bm, WM), mat, bind=bind, group=group, **kw)


def zt(zs, rs, n=16, **kw):
    return ck.tube([V((0, 0, z)) for z in zs], list(rs), n=n, up=V((1, 0, 0)), **kw)


W('shaft', zt([-1.00 - DROP + (1.26 + DROP) * i / 14 for i in range(15)], [.0215 + .0015 * math.sin(i * 2.1) for i in range(15)], n=12), 'Leather', tone=.8)
for z0, z1, step in ((-.115, .115, .030), (-.46, -.20, .032)):   # bound where he holds it, and lower down
    n_ = int((z1 - z0) / step)
    for i in range(n_ + 1):
        a = .35 * (-1) ** i * (z0 < -.2)
        W('grip', ck.torus(V((0, 0, z0 + step * i)), .0215, .0085, seg=14, rseg=5, axis=V((a * .3, .12, 1))), 'Wrap', tone=.92)
W('foot', ck.lathe([(.024, -1.050 - DROP), (.034, -1.040 - DROP), (.036, -1.000 - DROP), (.030, -0.985 - DROP), (.030, -0.955 - DROP), (.034, -0.945 - DROP), (.030, -0.930 - DROP), (.022, -0.925 - DROP)], seg=16), 'Bronze', sharp=45)
W('foot_ring', ck.torus(V((0, 0, -1.082 - DROP)), .032, .0085, seg=18, rseg=6, axis=V((1, .3, 0))), 'Iron')
W('neck', ck.lathe([(.024, CAGE - 0.210), (.036, CAGE - 0.204), (.036, CAGE - 0.178), (.029, CAGE - 0.170), (.031, CAGE - 0.128), (.043, CAGE - 0.120), (.045, CAGE - 0.098), (.036, CAGE - 0.088), (.040, CAGE - 0.060), (.074, CAGE - 0.022), (.098, CAGE + 0.000), (.104, CAGE + 0.012), (.102, CAGE + 0.028), (.088, CAGE + 0.030)], seg=22), 'Bronze', sharp=45)
W('bowl', ck.lathe([(.088, CAGE + 0.028), (.060, CAGE + 0.018), (.010, CAGE + 0.012)], seg=22), 'Bronze', tone=.4)


def cage_r(z):
    return lerp(.100, .143, smooth(CAGE, CAGE + .25, z))


for z, r in ((CAGE + .085, .0085), (CAGE + .160, .0085)):
    W('hoop', ck.lathe([(cage_r(z) + .010, z - .010), (cage_r(z) + .013, z), (cage_r(z) + .010, z + .010), (cage_r(z) - .003, z + .010), (cage_r(z) - .003, z - .010), (cage_r(z) + .010, z - .010)], seg=26), 'Bronze', sharp=45)
zc = CAGE + .245
W('crown', ck.lathe([(.139, zc - .016), (.156, zc - .014), (.160, zc), (.156, zc + .016), (.139, zc + .018), (.139, zc - .016)], seg=30), 'Bronze', sharp=45)
for k in range(8):
    a = 2 * PI * k / 8 + PI / 8
    d = V((math.cos(a), math.sin(a), 0))
    W('bar', ck.tube([d * (cage_r(z) + .002) + V((0, 0, z)) for z in (CAGE + .02, CAGE + .09, CAGE + .16, CAGE + .24)], (.0125, .0070), n=6, up=d.cross(V((0, 0, 1)))), 'Bronze', sharp=40)
    W('rivet', ck.ellipsoid(d * .163 + V((0, 0, zc + .001)), (.010, .010, .010), u=6, v=4), 'Bronze')
for k in range(6):
    a = 2 * PI * k / 6
    d = V((math.cos(a), math.sin(a), 0))
    W('spike', ck.tube([d * .150 + V((0, 0, zc)), d * .172 + V((0, 0, zc + .030)), d * .186 + V((0, 0, zc + .066)), d * .180 + V((0, 0, zc + .100))], [(.017, .009), (.016, .009), (.011, .007), .001], n=7, up=d.cross(V((0, 0, 1))), cap1='point'), 'Bronze', sharp=35)
rb = chain(*CHAINS['ring'], blend=.03)
a, b, c = BP['ring.0'][0], BP['ring.1'][0], BP['ring.1'][1]
rope('ring_rope', [a - (b - a) * .25, a, b, b.lerp(c, .55)], .0095, 10, rb, group='ring', turns=7)
ring('ring_iron', c, .036, .0085, WUP, rb, 'ring', 'Iron')

# the fire: tongues that wind up out of the cage round a brighter heart
FBIND = chain(*CHAINS['flame'], blend=.07)


def tongue(a, r0, z0, l, w, mat, lean=.03, tw=0.0):
    pts, rs = [], []
    for i in range(9):
        t = i / 8
        r = r0 * (1 - .75 * t) + lean * math.sin(t * PI * 1.6 + a * 2)
        b = a + tw * t
        pts.append(V((math.cos(b) * r, math.sin(b) * r, z0 + l * t)))
        rs.append(w * (math.sin(PI * min(1, t * .82 + .20)) ** .9 * (1 - t) ** .25 + .002))
    P('flame', ck.xform(ck.tube(pts, rs, n=8, up=V((1, 0, 0)), cap0='round', cap1='point'), WM), mat, bind=FBIND, group='fire', ao=False)


tongue(0, 0, CAGE + .02, .50, .070, 'FlameCore')
for k in range(6):
    a = 2 * PI * k / 6 + .3
    tongue(a, .080, CAGE + .02, (.40, .48, .36, .52, .42, .46)[k], (.044, .038, .046, .040, .042, .038)[k], 'Flame', tw=(.9, -.7, .8, -.9, .7, -.8)[k])
for k in range(3):
    tongue(2 * PI * k / 3 + 1, .045, CAGE + .03, (.34, .40, .30)[k], .034, 'FlameCore', tw=1.0)

body, TRIS, TOP = ck.assemble('EmberWarden', rig, HEIGHT)

if OPTS['skip_anim']:
    if OPTS['out']:
        ck.export(rig, body, OPTS['out'])
    print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
    raise SystemExit

# ---------------------------------------------------------------- motion
BODY = [('capsule', 'hips', 0.23), ('capsule', 'spine', 0.19), ('capsule', 'chest', 0.17), ('capsule', 'thigh.L', 0.17), ('capsule', 'thigh.R', 0.17), ('capsule', 'shin.L', 0.13), ('capsule', 'shin.R', 0.13)]
BACK = [('chest', (0, .150, 1.3), (0, 1, 0), 0.0), ('hips', (0, .215, .95), (0, 1, 0), 0.0), (None, None, None, .02)]
CORD = [('capsule', 'thigh.L', .155), ('capsule', 'thigh.R', .155), ('capsule', 'shin.L', .12), ('capsule', 'shin.R', .12)]


class Flame(ck.Chain):
    """Fire: it stands straight up in the world whatever the staff does, and bends away from its travel."""

    def goal(self, M):
        head = M[self.anchor] @ V(self.local[0])
        out, z = [head], 0.0
        for i, l in enumerate(self.lengths):
            z += l
            w = .055 * (i + 1) / len(self.lengths)
            out.append(head + V((w * math.sin(2 * PI * self.t * 2.5 + i * 1.3), w * math.cos(2 * PI * self.t * 1.25 + i), z)))
        return out


class Apron(ck.Chain):
    """The tabard lies on whichever thigh is lifted higher and slips aside only a little."""

    def collide(self, M, offset, i):
        super().collide(M, offset, i)
        A = M['hips']
        turn = A.to_quaternion() @ self.rig.restq['hips'].inverted()
        across, ahead = (turn @ V((1, 0, 0))).normalized(), (turn @ V((0, -1, 0))).normalized()
        p = self.x[i] - offset
        if i > 1:
            d = self.x[i - 1] - self.x[i - 2]
            p = p.lerp(self.x[i - 1] - offset + d.normalized() * self.lengths[i - 1], .30)
        for bone, r in (('thigh.L', .165), ('thigh.R', .165), ('shin.L', .13), ('shin.R', .13)):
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
        p = p - across * (off - clamp(off, -.02 * i, .02 * i))
        self.x[i] = p + offset
        top = self.x[0].z - .22 * sum(self.lengths[:i])
        if self.x[i].z > top:
            self.x[i].z = top


def cloth(drag=0.03, stiff=0.035, damp=0.08, flutter=None, falling=False):
    R = ck.Rig(rig)

    def gust(k):
        return (flutter[0] * k, flutter[1]) if flutter else None
    out = [ck.Chain(R, CHAINS['cape_' + s], stiff=stiff, damp=damp, drag=drag, falloff=.6, colliders=BODY, planes=BACK, flutter=flutter, seed=.7 * i) for i, s in enumerate(('l', 'r'))]
    front = [('hips', (0, -.200, .9), (0, -1, 0), 0.0), (None, None, None, .02)]
    out.append((ck.Chain if falling else Apron)(R, CHAINS['flap'], stiff=stiff * 1.6, damp=damp, drag=drag * .6, falloff=.4, planes=front, flutter=gust(.3), seed=.6))
    for i, s in enumerate(('l', 'r')):
        out.append(ck.Chain(R, CHAINS['cord_' + s], stiff=stiff * .8, damp=damp * 1.4, drag=drag * .5, falloff=.4, colliders=CORD, planes=[('hips', (0, -.255, .84), (0, -.96, .28), 0.0), (None, None, None, .02)]))
    out.append(ck.Chain(R, CHAINS['ring'], stiff=.002, damp=.03, drag=.02, falloff=.4, planes=bd.FLOOR))
    out.append(Flame(R, CHAINS['flame'], stiff=.22, damp=.0, gravity=0.0, drag=.10, falloff=.55))
    return out


arm, bend, clav, side = mo.arm, mo.bend, mo.clav, mo.side


def L(x, y, lift=0.0, pitch=0, toe=0, yaw=0):
    return (x, y, .1 + lift, pitch, toe, yaw)


# He stands easy, the staff planted beside his left foot like a walking stick.
IDLE = mo.pose(None,
               at_hips=(0.0, 0.0, -0.03), hips=(2, 0, 6), spine=(2, 0, -2), chest=(3, 0, -4), neck=(2, 0, 0), head=(2, 0, -2),
               shoulder_L=clav('L', 0, 2), shoulder_R=clav('R', -2, 2),
               upper_arm_L=arm('L', 14, 14, -6), forearm_L=bend('L', 68), hand_L=bend('L', 0, 0), weapon=(-4, 0, 12),
               upper_arm_R=arm('R', 4, 10, 10), forearm_R=bend('R', 24), hand_R=bend('R', 6, 0),
               leg_L=L(.185, .05, 0, 0, 0, 14), leg_R=L(-.185, -.05, 0, 0, 0, -12))
LAG = {'forearm.L': 0.7, 'forearm.R': 0.7, 'hand.L': 1.2, 'hand.R': 1.2, 'head': 0.8, 'neck': 0.4}
LAG_HIT = {'forearm.L': 0.25, 'forearm.R': 0.25, 'hand.L': 0.5, 'hand.R': 0.5, 'head': 0.6, 'neck': 0.3}

IDLE_N = 72


def idle_fn(f):
    ph = 2 * PI * f / IDLE_N
    b = math.sin(ph)
    layer = mo.pose(None,
                    at_hips=(0.006 * math.sin(ph + 0.3), 0, 0.004 * math.cos(ph)), hips=(0, 0.6 * math.sin(ph + 0.3), 0), spine=(0.5 * b, 0, 0), chest=(1.4 * b, 0, 0),
                    shoulder_R=clav('R', 1.6 * math.sin(ph - 0.4)), upper_arm_R=arm('R', 2 * math.sin(ph - 0.7), 1.2 * math.sin(ph - 0.6)), forearm_R=bend('R', 3 * math.sin(ph - 1.0)),
                    upper_arm_L=arm('L', -1.2 * b), forearm_L=bend('L', .4 * b),
                    head=(-1.0 * math.sin(ph - 0.9), 0.8 * math.sin(ph), 5 * math.sin(ph + 0.5)))
    return mo.split(mo.add(IDLE, layer))


RUN_N = 20


def run_fn(f):
    f = f + 3
    c = math.cos(2 * PI * f / RUN_N)
    ca = math.cos(2 * PI * (f - 1) / RUN_N)
    sa = math.sin(2 * PI * (f - 1) / RUN_N)
    legs = mo.run_gait(f, RUN_N, RUN_SPEED, stance_x=0.11, contact=-0.25, duty=0.32, kick=0.32, knee_drive=0.18)
    # the staff carried low at his side, the fire ahead of him
    p = mo.pose(None,
                at_hips=(0, -0.035, mo.bob(f, RUN_N, mid=-0.068, amp=0.065, lowest=0.12)),
                hips=(13, -3 * math.cos(2 * PI * (f - 3) / RUN_N), -9 * c), spine=(6, 0, 4 * c), chest=(6, 0, 8 * c), neck=(-7, 0, -3 * c), head=(-7, 0, -4 * c),
                shoulder_R=clav('R', 2, 6 * ca), shoulder_L=clav('L', 4, -4 * ca),
                upper_arm_R=arm('R', 6 + 46 * ca, 14, 6), forearm_R=bend('R', 78 + 16 * ca), hand_R=bend('R', -4 - 8 * sa),
                upper_arm_L=arm('L', -14 - 14 * ca, 22, 0), forearm_L=bend('L', 36 - 6 * ca), hand_L=bend('L', 2 + 3 * sa), weapon=(-22, 0, 6))
    p.update(legs)
    return mo.split(p)


# Attack: the brazier swung up behind his shoulder and brought down ahead of him, landing on frame 9.
A3 = mo.pose(IDLE, at_hips=(0.0, 0.04, -0.05), hips=(-2, 0, 16), spine=(-3, 0, 8), chest=(-6, 0, 18), neck=(0, 0, -6), head=(2, 0, -20),
             shoulder_L=clav('L', 14, -8), upper_arm_L=arm('L', 118, 24, 0), forearm_L=bend('L', 56), hand_L=bend('L', 0), weapon=(10, 0, 0),
             upper_arm_R=arm('R', 44, 14, 24), forearm_R=bend('R', 62), leg_R=L(-.18, -.11, .02, -4, 0, -12), leg_L=L(.18, .10, 0, 0, 0, 18))
A6 = mo.pose(A3, chest=(-9, 0, 24), upper_arm_L=arm('L', 134, 24, 0), forearm_L=bend('L', 64), weapon=(12, 0, 0), leg_R=L(-.18, -.17, .05, -8, 0, -12))
A9 = mo.pose(IDLE, at_hips=(0, -0.10, -0.10), hips=(12, 0, -3), spine=(8, 0, -2), chest=(12, 0, -5), neck=(-6, 0, 2), head=(-6, 0, 6),
             shoulder_L=clav('L', 2, 16), upper_arm_L=arm('L', 78, 4, 4), forearm_L=bend('L', 10), hand_L=bend('L', 0), weapon=(68, 0, 0),
             upper_arm_R=arm('R', -26, 32, 0), forearm_R=bend('R', 46), leg_R=L(-.18, -.27, 0, 0, 0, -12), leg_L=L(.17, .15, .03, 24, 22, 18))
A11 = mo.pose(A9, at_hips=(0, -0.11, -0.12), chest=(17, 0, -14), upper_arm_L=arm('L', 54, 0, 12), forearm_L=bend('L', 12), weapon=(66, 0, 0))
A15 = mo.pose(A11, at_hips=(0, -0.09, -0.10), chest=(13, 0, -12), upper_arm_L=arm('L', 44, 4, 12), forearm_L=bend('L', 24), weapon=(46, 0, 0))
A19 = mo.pose(IDLE, at_hips=(0, -0.04, -0.05), chest=(6, 0, -8), upper_arm_L=arm('L', 26, 12, 4), forearm_L=bend('L', 52), weapon=(8, 0, 6), leg_R=L(-.185, -.12, .04, -4, 0, -12))
ATTACK = mo.Timeline([(0, IDLE), (3, A3), (6, A6, 'e'), (9, A9), (11, A11), (15, A15, 'e'), (19, A19), (24, IDLE, 'e')], lag=LAG_HIT)

# Cast: the staff heaved up and driven into the ground, landing on frame 8; the fire answers.
C4 = mo.pose(IDLE, at_hips=(0, 0.02, 0.0), hips=(-4, 0, 6), spine=(-5, 0, 0), chest=(-8, 0, 4), neck=(-2, 0, 0), head=(-4, 0, -6),
             shoulder_L=clav('L', 16, 4), upper_arm_L=arm('L', 96, 14, -4), forearm_L=bend('L', 44), weapon=(56, 0, 8),
             upper_arm_R=arm('R', 60, 16, 20), forearm_R=bend('R', 70), hand_R=bend('R', -20), leg_R=L(-.19, -.10, .06, -8, 0, -12))
C8 = mo.pose(IDLE, at_hips=(0, -0.03, -0.17), hips=(10, 0, 4), spine=(8, 0, 0), chest=(10, 0, -2), neck=(-6, 0, 0), head=(-12, 0, 0),
             shoulder_L=clav('L', -2, 8), upper_arm_L=arm('L', 40, 18, -6), forearm_L=bend('L', 66), weapon=(-10, 0, 14),
             upper_arm_R=arm('R', -14, 62, 0), forearm_R=bend('R', 36), hand_R=bend('R', -20), leg_L=L(.22, .06, 0, 0, 0, 18), leg_R=L(-.22, -.16, 0, 0, 0, -14))
CAST = mo.Timeline([(0, IDLE), (4, C4, 'e'), (8, C8), (11, mo.pose(C8, at_hips=(0, -0.03, -0.18), chest=(12, 0, -2))), (15, C8, 'e'), (22, IDLE, 'e')], lag=LAG_HIT)

# Dash: a crouch, then the leap: knees tucked, the brazier high behind him. The game holds the last frame.
D3 = mo.pose(IDLE, at_hips=(0, -0.02, -0.20), hips=(26, 0, 4), chest=(12, 0, 0), head=(-14, 0, 0), upper_arm_L=arm('L', -20, 24, 0), forearm_L=bend('L', 40), weapon=(-20, 0, 0),
             upper_arm_R=arm('R', -36, 28, 0), forearm_R=bend('R', 60), leg_L=L(.17, .10, .03, 18, 18, 16), leg_R=L(-.17, -.12, 0, 0, 0, -12))
D8 = mo.pose(None, at_hips=(0, -0.05, 0.08), hips=(12, 0, 10), spine=(0, 0, 4), chest=(-6, 0, 12), neck=(-2, 0, -4), head=(-4, 0, -14),
             shoulder_L=clav('L', 14, -6), upper_arm_L=arm('L', 142, 20, 0), forearm_L=bend('L', 50), hand_L=bend('L', 0), weapon=(6, 0, 0),
             upper_arm_R=arm('R', 66, 18, 10), forearm_R=bend('R', 30), hand_R=bend('R', -10),
             leg_L=(.14, .30, .48, 58, 26, 8), leg_R=(-.13, -.24, .60, 4, 0, -8))
DASH = mo.Timeline([(0, IDLE), (3, D3), (8, D8), (12, mo.pose(D8, chest=(-10, 0, 14), upper_arm_L=arm('L', 150, 20, 0)), 'e')], lag=LAG)

# Guard: he turns the staff in a wheel before him, faster than a blade can find a way through. Loops.
GUARD_N = 12
G = mo.pose(None, at_hips=(0, 0.02, -0.10), hips=(3, 0, 14), spine=(2, 0, 2), chest=(2, 0, -2), neck=(0, 0, -4), head=(0, 0, -10),
            shoulder_L=clav('L', 2, 12), upper_arm_L=arm('L', 58, 0, 14), forearm_L=bend('L', 38), hand_L=bend('L', 0),
            upper_arm_R=arm('R', 36, 30, 20), forearm_R=bend('R', 84), hand_R=bend('R', -14),
            leg_L=L(.20, .13, 0, 0, 0, 24), leg_R=L(-.20, -.14, 0, 0, 0, -8))


def guard_fn(f):
    ph = 2 * PI * f / GUARD_N
    p = mo.add(G, mo.pose(None, at_hips=(.006 * math.sin(ph), 0, .006 * math.cos(ph)), chest=(0, 0, 3 * math.sin(ph)), upper_arm_L=arm('L', 5 * math.sin(ph), 4 * math.cos(ph)), forearm_L=bend('L', 5 * math.cos(ph))))
    p['weapon'] = (0, 0, -360 * f / GUARD_N)
    return mo.split(p)


# Spin: the wheel opens into one whirl with the fire at arm's length; it strikes as it starts.
S_OUT = mo.pose(IDLE, at_hips=(0, 0, -0.13), hips=(9, 0, 0), spine=(4, 0, -6), chest=(6, 0, -12), neck=(-4, 0, 0), head=(-6, 0, -16),
                shoulder_L=clav('L', 6, 4), upper_arm_L=arm('L', 22, 70, 0), forearm_L=bend('L', 10), hand_L=bend('L', 0), weapon=(56, 0, 0),
                upper_arm_R=arm('R', 6, 56, 0), forearm_R=bend('R', 40), hand_R=bend('R', -10), leg_L=L(.24, .05, 0, 0, 0, 14), leg_R=L(-.24, -.05, 0, 0, 0, -14))
SPIN_POSE = mo.Timeline([(0, mo.pose(IDLE, weapon=(20, 0, 0))), (3, S_OUT), (11, S_OUT), (15, mo.pose(S_OUT, chest=(6, 0, -24), upper_arm_L=arm('L', 20, 48, 10))), (22, IDLE, 'e')], lag=LAG_HIT)
SPIN_N = 22


def spin_fn(f):
    p = dict(SPIN_POSE(f))
    a = -360 * (1 - (1 - clamp(f / 15)) ** 1.7)
    q = Quaternion((0, 0, 1), rad(a))
    h = p['hips']
    p['hips'] = (h[0], h[1], h[2] + a)
    p['@hips'] = tuple(q @ V(p['@hips']))
    step = smooth(0, 3, f) * smooth(15, 12, f)
    for s in ('leg.L', 'leg.R'):
        x, y, z, pi_, toe, yaw = p[s]
        o = q @ V((x, y, 0))
        p[s] = (o.x, o.y, z + .05 * step * (.5 + .5 * math.sin(rad(a * 2) + (0 if s == 'leg.L' else PI))), pi_, toe, yaw + a)
    deltas, legs = mo.split(p)
    for lg in legs.values():
        lg['pole'] = q @ V((0, -1, 0))
    return deltas, legs


# Death: rocked back, down on his knees, forward onto his face; the staff topples beside him.
IDLE_FK = bd.no_legs(IDLE)
D_ = [(0, mo.merge(IDLE_FK, bd.legs_fk(-4, 8, -4, 2, 8, -4, 6, 6))),
      (3, mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.05, -0.03), hips=(-8, 0, 8), spine=(-6, 0, 0), chest=(-12, 0, -6), head=(-20, -8, -8), upper_arm_R=arm('R', 30, 40, 0), forearm_R=bend('R', 30), upper_arm_L=arm('L', 26, 34, 0), forearm_L=bend('L', 50)),
                   bd.legs_fk(-6, 10, -2, 10, 16, -4, 6, 8))),
      (9, mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.06, -0.14), hips=(-2, -6, 8), chest=(-4, 0, -4), head=(-8, -12, -6), upper_arm_R=arm('R', 10, 25, 0), forearm_R=bend('R', 25), upper_arm_L=arm('L', 10, 30, 0), forearm_L=bend('L', 40)),
                   bd.legs_fk(-26, 42, 10, -16, 38, 8, 6, 8))),
      (15, mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.02, -0.62), hips=(12, -4, 6), spine=(8, 0, 0), chest=(12, 0, 0), neck=(6, 0, 0), head=(16, -8, 0), upper_arm_R=arm('R', 14, 12, 0), forearm_R=bend('R', 20), upper_arm_L=arm('L', 10, 24, 0), forearm_L=bend('L', 14)),
                    bd.legs_fk(-28, 108, 55, -22, 104, 55, 8, 8))),
      (23, mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.2, -0.75), hips=(46, -12, 14), spine=(10, -4, 0), chest=(12, 0, 0), neck=(2, 0, 0), head=(4, 0, -20), upper_arm_R=arm('R', 78, 28, 0), forearm_R=bend('R', 24), hand_R=bend('R', -40), upper_arm_L=arm('L', 44, 40, 0), forearm_L=bend('L', 12)),
                    bd.legs_fk(-6, 82, 50, 2, 78, 50, 8, 8)))]
LIE = mo.pose(IDLE_FK, at_hips=(0, -0.4, -0.95), hips=(86, -14, 12), spine=(2, -4, 0), chest=(-2, 0, 0), neck=(-8, 0, 0), head=(-12, 0, -58),
              shoulder_R=clav('R', 8, 0), upper_arm_R=arm('R', 120, 44, 10), forearm_R=bend('R', 40), hand_R=bend('R', -20), upper_arm_L=arm('L', 36, 60, 0), forearm_L=bend('L', 12))
D_ += [(30, mo.merge(mo.pose(LIE, hips=(90, -14, 12), chest=(-6, 0, 0)), bd.legs_fk(2, 24, 40, -8, 20, 40, 12, 10))),
       (34, mo.merge(mo.pose(LIE, at_hips=(0, -0.4, -0.9), hips=(84, -14, 12)), bd.legs_fk(-2, 16, 38, -10, 14, 38, 12, 10))),
       (40, mo.merge(LIE, bd.legs_fk(-2, 14, 38, -10, 12, 38, 12, 10)), 'e')]
DEATH = mo.Timeline(D_, lag=LAG)
FK = ck.Rig(rig)


def dropped(f):
    """The fall, with the staff slipping from his hand until it lies beside him."""
    deltas, legs = mo.split(DEATH(f))
    k = smooth(9, 25, f)
    if k > 0:
        basis = {b: (FK.local_q(b, ck.D(*d.get('rot', (0, 0, 0)))), FK.local_loc(b, d['loc']) if 'loc' in d else V()) for b, d in deltas.items() if b in FK.rest}
        M = FK.fk(basis)
        low = min(0.0, ck.lowest(FK, M, bd.GROUND))
        base = FK.base('weapon', M)
        here, q0 = M['weapon'].translation.copy(), M['weapon'].to_quaternion()
        lie = Quaternion((0, 0, 1), rad(-16)) @ Quaternion((1, 0, 0), rad(5)) @ FK.restq['weapon']   # it rests on its cage, foot down
        pos = here.lerp(V((.62, lerp(here.y, -.40, .8), .10 + low)), k * k)
        pos.z = max(pos.z, low + .10 + 1.0 * (1 - k))
        turn = FK.restq['weapon'] @ (base.to_quaternion().inverted() @ q0.slerp(lie, k)) @ FK.restq['weapon'].inverted()
        deltas.setdefault('weapon', {})['rot'] = tuple(math.degrees(a) for a in turn.to_euler('XYZ'))
        deltas['weapon']['loc'] = tuple(FK.restq['weapon'] @ (base.to_quaternion().inverted() @ (pos - here)))
    return deltas, legs


GUST = dict(drag=.025, stiff=.01, damp=.03)
ck.bake_clip(rig, 'Idle', IDLE_N, idle_fn, loop=True, chains=cloth(flutter=(1.6, IDLE_N / 30)))
ck.bake_clip(rig, 'Run', RUN_N, run_fn, loop=True, velocity=(0, -RUN_SPEED, 0), chains=cloth(flutter=(14.0, RUN_N / 30), **GUST))
ck.bake_clip(rig, 'Attack', 24, lambda f: mo.split(ATTACK(f)), chains=cloth())
ck.bake_clip(rig, 'Cast', 22, lambda f: mo.split(CAST(f)), chains=cloth())
ck.bake_clip(rig, 'Dash', 12, lambda f: mo.split(DASH(f)), velocity=(0, -8.0, 0), chains=cloth(flutter=(12.0, .4), **GUST))
ck.bake_clip(rig, 'Guard', GUARD_N, guard_fn, loop=True, chains=cloth(flutter=(9.0, GUARD_N / 30), drag=.03, stiff=.02, damp=.05))
ck.bake_clip(rig, 'Spin', SPIN_N, spin_fn, chains=cloth(drag=.03, stiff=.012, damp=.04))
ck.bake_clip(rig, 'Death', 40, dropped, chains=cloth(falling=True), ground=bd.GROUND)

if OPTS['out']:
    ck.export(rig, body, OPTS['out'])
if OPTS['blend']:
    ck.save_blend(OPTS['blend'])
print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
