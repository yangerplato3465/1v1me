"""
The Arcane Ascendant: a being of living energy held together by dark stone armor edged in gold. A
crowned helm with burning eyes and a halo adrift behind it, domed pauldrons with a horn on each, a
cuirass split over a glowing core, a skirt of four cloth panels (the team color) round a twisting tail
of energy instead of legs, and two shards circling each forearm.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/ascendant.py -- \
      --out public/models/ascendant.glb --blend art/ascendant.blend

Game spec (src/client/three/gltfChampion.ts): fileHeight 1.96, Attack lands at frame 9, Cast at
frame 8, runSpeed 340, team material 'Sash'.

Positions come from the turnaround sheet (1 px = 2.14 mm at 2576 px wide, ground at y 1026).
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
from mathutils import Matrix, Quaternion

OPTS = ck.cli()
ck.reset()

HEIGHT = 1.96
RUN_SPEED = 340 * HEIGHT / 170

# ---------------------------------------------------------------- palette
ck.material('Stone', '#57535b', rough=0.42, spec=0.65)
ck.material('Horn', '#57535c', rough=0.36, spec=0.7)
ck.material('Shard', '#67627a', rough=0.35, spec=0.7)
ck.material('Gold', '#dba95c', rough=0.36, spec=0.85)
ck.material('Sash', '#4a74c4', rough=0.85)
ck.material('Core', '#e6fcff', rough=0.3, emit=0.55)
ck.material('Outline', '#3fc4ff', rough=0.5, emit=0.9)
ck.MATS['Outline'].use_backface_culling = True   # an inside-out shell: only its far side shows, as a rim of light
# the energy is painted (see glow), so it is not one of champkit's flat glowing materials
for name, base, light, power in (('Energy', '#7fc6ea', '#1478e0', .34), ('Glow', '#a4e2f4', '#22a4f4', .52)):
    ck.material(name, base, rough=0.45, spec=0.4)
    b_ = next(n for n in ck.MATS[name].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b_.inputs['Emission Color'].default_value = (*ck.hexlin(light), 1)
    b_.inputs['Emission Strength'].default_value = power

# ---------------------------------------------------------------- skeleton (no legs: a tail of energy)
J = dict(hips=(0, 0, 0.97), spine=(0, 0, 1.08), chest=(0, 0, 1.23), neck=(0, 0, 1.50), head=(0, -0.004, 1.60), crown=(0, -0.004, 2.0),
         clav=(0.04, 0.02, 1.47), shoulder=(0.235, 0.064, 1.470), elbow=(0.340, 0.084, 1.175), wrist=(0.425, 0.032, 0.955), hand=(0.432, -0.033, 0.750))
BONES = [('root', (0, 0, 0), (0, 0, 0.25), None),
         ('hips', J['hips'], J['spine'], 'root'), ('spine', J['spine'], J['chest'], 'hips'),
         ('chest', J['chest'], J['neck'], 'spine'), ('neck', J['neck'], J['head'], 'chest'), ('head', J['head'], J['crown'], 'neck')]
HAND_S = 1.42
E_, W_, H_ = V(J['elbow']), V(J['wrist']), V(J['hand'])   # the left arm; the right is its mirror image
FORE = (W_ - E_).normalized()
HAND_AT = ('L', W_ + FORE * 0.004, H_ - W_, V((-1, 0.10, 0)))
ORBIT = E_ + FORE * 0.110
SHARDS = [('a', V((0.528, -0.022, 1.100)), (.0300, .0265, .0700), (4, -6)), ('b', V((0.292, 0.200, 1.000)), (.0300, .0265, .0560), (14, 26))]


def hp(x, y, z):
    """A point of the left hand in its own frame (fingers -Z, palm -X, thumb -Y)."""
    return an.hand_point(*HAND_AT, V((x, y, z)) * HAND_S)


def mir(p, sx):
    return (p[0] * sx, p[1], p[2])


for s, sx in (('L', 1), ('R', -1)):
    BONES += [('shoulder.' + s, mir(J['clav'], sx), mir(J['shoulder'], sx), 'chest'),
              ('upper_arm.' + s, mir(J['shoulder'], sx), mir(J['elbow'], sx), 'shoulder.' + s),
              ('pad.' + s, mir(J['shoulder'], sx), mir((.405, .064, 1.375), sx), 'shoulder.' + s),   # the pauldron, up to its outer rim
              ('forearm.' + s, mir(J['elbow'], sx), mir(J['wrist'], sx), 'upper_arm.' + s),
              ('hand.' + s, mir(J['wrist'], sx), mir(J['hand'], sx), 'forearm.' + s),
              ('fingers.' + s, mir(hp(-.001, 0, -.086), sx), mir(hp(-.0155, 0, -.120), sx), 'hand.' + s),
              ('fingertips.' + s, mir(hp(-.0155, 0, -.120), sx), mir(hp(-.050, 0, -.146), sx), 'fingers.' + s),
              ('thumb.' + s, mir(hp(-.009, -.033, -.032), sx), mir(hp(-.030, -.072, -.090), sx), 'hand.' + s),
              ('orbit.' + s, mir(ORBIT, sx), mir(ORBIT + FORE * .1, sx), 'forearm.' + s)]
    for k, c, _, _ in SHARDS:
        BONES.append(('shard_%s.%s' % (k, s), mir(c, sx), mir(c + V((0, 0, .08)), sx), 'orbit.' + s))
HALO = V((0, 0.216, 1.770))
BONES.append(('halo', tuple(HALO), tuple(HALO + V((0, 0, .1))), 'head'))
CHAINS = {}


def add_chain(name, pts, parent):
    names = ['%s.%d' % (name, i) for i in range(len(pts) - 1)]
    for i in range(len(names)):
        BONES.append((names[i], pts[i], pts[i + 1], parent if i == 0 else names[i - 1]))
    CHAINS[name] = names


add_chain('plume', [(0, 0, 0.94), (0, -0.005, 0.76), (0.004, 0, 0.58), (0.010, 0.006, 0.40), (-0.022, 0.004, 0.23), (0, 0.028, 0.03)], 'hips')
add_chain('sash_f', [(0, -0.160, 0.965), (0, -0.166, 0.78), (0, -0.172, 0.59), (0, -0.178, 0.40)], 'hips')
add_chain('sash_b', [(0, 0.146, 0.965), (0, 0.172, 0.78), (0, 0.196, 0.59), (0, 0.220, 0.40)], 'hips')
add_chain('sash_l', [(0.190, 0, 0.965), (0.226, 0.016, 0.79), (0.262, 0.033, 0.61), (0.296, 0.050, 0.43)], 'hips')
add_chain('sash_r', [(-0.190, 0, 0.965), (-0.226, 0.016, 0.79), (-0.262, 0.033, 0.61), (-0.296, 0.050, 0.43)], 'hips')
rig = ck.armature('Ascendant', BONES)
BP = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}
chain = bd.chain
PAINT = {'Gold': (0.55, 2.4, 0.35), 'Stone': (0.50, 3.5, 0.12), 'Shard': (0.3, 2.0, 0.0), 'Horn': (0.40, 2.5, 0.1), 'Sash': (0.35, 4.0, 0.0)}


# ---------------------------------------------------------------- tools
def P(name, bm, mat=None, bind='chest', group='core', tone=1.0, **kw):
    """A part, painted for its material; tone darkens it."""
    if tone != 1.0:
        ck.tint(bm, lambda co, n: tone)
    if mat in PAINT:
        ck.edge_tint(bm, *PAINT[mat])
    if mat == 'Gold':
        ck.tint(bm, lambda co, n: ck.burn(lerp(.60, 1.0, smooth(-.45, .55, n.z)), .3))
    if mat in ('Stone', 'Horn', 'Shard'):  # painted light from above, a brown shade underneath
        ck.tint(bm, lambda co, n: ck.burn(lerp(.62, 1.0, smooth(-.55, .60, n.z + .25 * abs(n.y))) * lerp(.86, 1.12, flow(co, n, 1.6)), .22))
    return ck.part(name, bm, mat, bind=bind, group=group, **kw)


def PP(name, make, mat, bind, group='arm', **kw):
    """A part on both arms: make() builds the left one, the right one is its mirror image. bind(side) -> binding."""
    for s in ('L', 'R'):
        bm = make()
        if s == 'R':
            b2 = ck.mirror_x(bm)
            bm.free()
            bm = b2
        P(name, bm, mat, bind=bind(s), group=group + s, **kw)


DEEP, MID, BRIGHT, WHITE = (.020, .085, .46), (.045, .38, .88), (.20, .86, 1.0), (1.0, 1.0, 1.0)


def energy(k):
    """The energy's color ramp: 0 deep blue, .4 azure, .75 cyan, 1 white-hot."""
    k = clamp(k)
    for (a, ca), (b, cb) in zip(((0, DEEP), (.4, MID), (.75, BRIGHT)), ((.4, MID), (.75, BRIGHT), (1, WHITE))):
        if k <= b:
            t = (k - a) / (b - a)
            return tuple(lerp(x, y, t) for x, y in zip(ca, cb))
    return WHITE


def glow(bm, fn):
    """Paints energy: fn(co, normal) -> heat 0..1. Undoes the top-down gradient of champkit's bake, since light has no shade."""
    def f(co, n):
        g = lerp(.7, 1.0, smooth(0, HEIGHT * .78, co.z)) * (.93 + .07 * max(0.0, n.z))
        return tuple(c / g for c in energy(fn(co, n)))
    return ck.tint(bm, f)


def flow(co, n, scale=1.0):
    """Slow marbling through the energy, 0..1."""
    x, y, z = co * (17 * scale)
    return .5 + .5 * math.sin(x * 1.3 + 1.9 * math.sin(z * .8 + y) + z * .9) * math.cos(y * 1.1 - z * .7 + 1.3 * math.sin(x * .9))


class Skin:
    """A surface fn(a, b) -> point, with a and b close to metres along it. Calling it with a lift moves out
    along the normal; `out` tells which side is outside at (a, b) = at."""

    def __init__(self, fn, at, out):
        self.fn = fn
        self.sign = 1
        if self.normal(*at).dot(V(out)) < 0:
            self.sign = -1

    def normal(self, a, b, h=.0015):
        u, v = self.fn(a + h, b) - self.fn(a - h, b), self.fn(a, b + h) - self.fn(a, b - h)
        return u.cross(v).normalized() * self.sign

    def __call__(self, a, b, lift=0.0):
        return self.fn(a, b) + self.normal(a, b) * lift if lift else self.fn(a, b)


def facing(bm, skin, a, b):
    """Turns an open patch so its faces look away from the body, judged at the skin's point (a, b)."""
    bm.normal_update()
    q, n = skin(a, b), skin.normal(a, b)
    f = min(bm.faces, key=lambda f: (f.calc_center_median() - q).length_squared)
    if f.normal.dot(n) < 0:
        ck.bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    return bm


def patch(skin, cols, lo, hi, rows, lift=0.0, edge=None):
    """A piece of a skin: columns at a in cols, from hi(a) to lo(a). lift: a number or f(a, b). edge: also turn
    the border down to this lift, for a plate with a visible thickness."""
    L = lift if callable(lift) else (lambda a, b: lift)
    A = [(a, None) for a in cols]
    if edge is not None:
        A = [(cols[0], edge)] + A + [(cols[-1], edge)]
    grid = []
    for a, e in A:
        bs = [lerp(hi(a), lo(a), j / rows) for j in range(rows + 1)]
        col = [skin(a, b, L(a, b) if e is None else e) for b in bs]
        if edge is not None:
            col = [skin(a, bs[0], edge)] + col + [skin(a, bs[-1], edge)]
        grid.append(col)
    m = cols[len(cols) // 2]
    return facing(ck.sheet(grid), skin, m, (lo(m) + hi(m)) / 2)


def trim(skin, path, w, h=.009, closed=False, under=.007, step=.024, around=0.0, both=False):
    """Edging on a skin along a line of (a, b) points: `w` wide to the left of travel, with mitred corners and
    a ridge down the middle. closed: the line returns to its start; around: after one turn of this length in a.
    both: a full bead, for an edge that is also seen from inside."""
    n = len(path)
    pts = [V((a, b)) for a, b in path]
    turn = V((around, 0))

    def at(i):
        return pts[i % n] + turn * (i // n)
    inner = []
    for i, p in enumerate(pts):
        d0 = (p - at(i - 1)).normalized() if closed or i else None
        d1 = (at(i + 1) - p).normalized() if closed or i < n - 1 else None
        d0, d1 = d0 or d1, d1 or d0
        n0, n1 = V((-d0.y, d0.x)), V((-d1.y, d1.x))
        inner.append(p + (n0 + n1) * min(w / (1 + n0.dot(n1)), w * 1.6))
    prof = ((0, -under), (.10, h * .66), (.5, h), (.90, h * .66), (1, -under))
    if both:
        prof = ((-.06, -under * .5),) + prof[1:4] + ((1, -under), (.5, -under - h * .45), (-.06, -under * .5))
    rings = []
    for i in range(n if closed else n - 1):
        o, q = at(i + 1), inner[(i + 1) % n] + turn * ((i + 1) // n)
        k = max(1, math.ceil((o - pts[i]).length / step))
        for t in range(k):
            rings.append((pts[i].lerp(o, t / k), inner[i].lerp(q, t / k)))
    if not closed:
        rings.append((pts[-1], inner[-1]))
    grid = [[skin(*(o.lerp(q, u)), z) for u, z in prof] for o, q in rings]
    if closed:
        grid.append(grid[0])
    bm = ck.sheet(grid)
    ck.bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-6)
    if both:
        ck.bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        return bm
    o, q = rings[len(rings) // 2]
    m = o.lerp(q, .5)
    return facing(bm, skin, m.x, m.y)


def scratch(skin, path, w=.0035, lift=.0014):
    """A crease or crack cut in stone: a hair-thin dark line."""
    pts = [V((a, b)) for a, b in path]
    grid = []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        k = w * (1 - .75 * abs(2 * i / (len(pts) - 1) - 1) ** 2)
        grid.append([skin(p.x - d.y * k * u, p.y + d.x * k * u, lift) for u in (-.5, .5)])
    return facing(ck.sheet(grid), skin, pts[len(pts) // 2].x, pts[len(pts) // 2].y)


def framed(q, normal, up=V((0, 0, 1))):
    """Placement for a part built facing -Y (its front) with +Z up: front along `normal` at q."""
    y = -V(normal).normalized()
    z = (V(up) - y * V(up).dot(y)).normalized()
    return Matrix.Translation(V(q)) @ Matrix((y.cross(z), y, z)).transposed().to_4x4()


def polar(q, axis):
    """Turns a part built around +Z onto `axis` at q."""
    return Matrix.Translation(V(q)) @ V((0, 0, 1)).rotation_difference(V(axis).normalized()).to_matrix().to_4x4()


def oval(phi, w, front, back, p=2.3):
    """A closed section, 0 at the front, growing toward his left: (x, y)."""
    e = 2 / p
    sa, ca = math.sin(phi), math.cos(phi)
    return w * math.copysign(abs(sa) ** e, sa), -(front if ca > 0 else back) * math.copysign(abs(ca) ** e, ca)


def setting(rx, rz, depth, seg=20, p=2.0, wide=.30):
    """A gold setting facing -Y with a domed gem in it: (frame, gem)."""
    def r(kx, kz, y):
        return [V((x, y, z)) for x, z in ((q.x, q.y) for q in ck.ring(V((0, 0, 0)), V((1, 0, 0)), V((0, 1, 0)), rx * kx, rz * kz, seg, p=p))]
    k = 1 - wide
    m = (1 + k) / 2
    frame = ck.loft([r(1, 1, .008), r(.98, .98, -depth * .7), r(m, m, -depth), r(k * 1.02, k * 1.02, -depth * .72), r(k * .98, k * .98, -depth * .1)])
    gem = ck.loft([r(k, k, -depth * .25), r(k * .80, k * .80, -depth * .85), r(k * .45, k * .45, -depth * 1.15)], pole1=V((0, -depth * 1.25, 0)))
    for bm in (frame, gem):
        bm.normal_update()
        if sum(f.normal.y * f.calc_area() for f in bm.faces) > 0:
            ck.bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    return frame, gem

# ---------------------------------------------------------------- the cuirass, open down the front over the core
RT = .17   # angles round the torso are written as metres at this radius
BW = ck.K([(.96, .150), (1.02, .155), (1.10, .154), (1.17, .166), (1.22, .180), (1.30, .194), (1.38, .192), (1.42, .186), (1.46, .176), (1.50, .160), (1.53, .146)])
BF = ck.K([(.96, .150), (1.02, .156), (1.10, .156), (1.17, .162), (1.25, .176), (1.32, .174), (1.38, .164), (1.42, .154), (1.46, .140), (1.50, .122), (1.53, .108)])
BB = ck.K([(.96, .128), (1.02, .132), (1.10, .132), (1.17, .142), (1.25, .158), (1.32, .162), (1.38, .156), (1.42, .146), (1.46, .132), (1.50, .116), (1.53, .104)])


def torso_pt(a, z):
    z = clamp(z, .96, 1.53)
    x, y = oval(a / RT, BW(z), BF(z), BB(z))
    return V((x, y, z))


TORSO = Skin(torso_pt, (0, 1.3), (0, -1, 0))
ABS = Skin(lambda a, z: TORSO(a, z, -.013 * smooth(1.08, 1.17, z)), (0, 1.1), (0, -1, 0))   # the waist plates slip under the chest's
torso_bind = bd.torso_bind(BP, shoulder_x=(.12, .20), shoulder_z=(1.36, 1.47), share=.45)


def at_x(x, z):
    """The place round the torso where its front has this x."""
    return RT * math.asin(clamp(abs(x) / BW(z), 0, .999) ** 1.15) * (1 if x >= 0 else -1)


def z_low(a):
    """The chest plate's lower edge."""
    d = math.degrees(abs(a) / RT)
    return 1.250 - .074 * smooth(8, 82, d) + .067 * smooth(112, 180, d)


Z_RING = ck.K([(0, 1.405), (20, 1.430), (45, 1.464), (70, 1.500), (95, 1.521), (125, 1.512), (180, 1.490)])


def z_ring(a):
    """Where the collar's gold ring lies."""
    return Z_RING(math.degrees(abs(a) / RT))


BACK_A = PI * RT


def an_curve(pts, n):
    return [(q.x, q.y) for q in an.spline([V((*p, 0)) for p in pts], n)]


for sx in (1, -1):
    def side_a(u, z, x=.0225, sx=sx):
        return sx * lerp(at_x(x, z), BACK_A, u)

    grid = []
    for i in range(21):
        u = (i / 20) ** 1.15
        am = side_a(u, 1.33)
        col = []
        for j in range(10):
            z = lerp(z_ring(am) + .004, z_low(am), j / 9)
            col.append(TORSO(side_a(u, z), z))
        grid.append(col)
    bm = facing(ck.sheet(grid), TORSO, sx * .15, 1.33)

    def chest_paint(co, n):
        ax_ = abs(co.x)
        k = 1.0
        if co.y < 0:  # the plate breaks under the breast: lit above, shaded below
            brk = 1.338 + .16 * (ax_ - .11) * (ax_ > .11) + .10 * (.11 - ax_) * (ax_ < .11)
            k *= 1 - .48 * smooth(brk + .004, brk - .004, co.z) * smooth(brk - .13, brk - .02, co.z)
            k *= .88 + .30 * gauss(co.z - brk - .014, .016)
        else:
            k *= 1 - .22 * gauss(co.x, .006) + .06 * gauss(ax_ - .012, .006)
        return k * lerp(1, .78, smooth(1.26, 1.17, co.z))
    P('chest_plate', ck.tint(bm, chest_paint), 'Stone', bind=torso_bind, sharp=40)
    cut_ = [(sx * at_x(x, z), z) for x, z in an_curve(((.046, 1.352), (.072, 1.342), (.108, 1.337), (.140, 1.343), (.165, 1.356), (.186, 1.376)), 12)]
    P('breast_cut', scratch(TORSO, cut_, .0052), 'Stone', bind=torso_bind, tone=.30, ao=False)
    P('breast_edge', scratch(TORSO, [(a, z + .0050) for a, z in cut_], .0050, .0012), 'Stone', bind=torso_bind, tone=1.45, ao=False)
    path = [(side_a(0, z), z) for z in (1.404, 1.38, 1.33, 1.29, 1.250)] + [(sx * a, z_low(a)) for a in [lerp(at_x(.044, 1.25), BACK_A, t / 24) for t in range(25)]]
    if sx < 0:
        path.reverse()
    P('chest_trim', trim(TORSO, path, .021, .011, step=.05), 'Gold', bind=torso_bind, sharp=35)

    # the waist plates, their inner edges sweeping out under the breast
    INNER = ck.K([(.97, .016), (1.04, .017), (1.10, .020), (1.15, .024), (1.19, .032), (1.225, .046), (1.26, .062)])
    grid = []
    for i in range(17):
        u = (i / 16) ** 1.1
        col = []
        for j in range(8):
            z = lerp(1.255, .975, j / 7)
            col.append(ABS(sx * lerp(at_x(INNER(z), z), BACK_A, u), z))
        grid.append(col)
    P('waist_plate', ck.tint(facing(ck.sheet(grid), ABS, sx * .15, 1.1), lambda co, n: lerp(.62, .92, smooth(1.22, 1.08, co.z))), 'Stone', bind=torso_bind, sharp=40)
    path = [(sx * at_x(INNER(z), z), z) for z in (1.262, 1.235, 1.21, 1.185, 1.15, 1.10, 1.04, .975)]
    if sx < 0:
        path.reverse()
    P('waist_trim', trim(ABS, path, .017, .009, step=.05), 'Gold', bind=torso_bind, sharp=35)
    for pts in (((.140, 1.205), (.112, 1.180), (.094, 1.150), (.084, 1.110), (.080, 1.060), (.080, 1.030)), ((.148, 1.128), (.130, 1.112), (.120, 1.090), (.116, 1.060), (.116, 1.035))):
        P('crease', scratch(ABS, [(sx * at_x(x, z), z) for x, z in pts], .0065), 'Stone', bind=torso_bind, tone=.34, ao=False)
    for skin, pts in ((TORSO, ((.066, 1.336), (.0615, 1.326), (.064, 1.318), (.061, 1.306))), (TORSO, ((.110, 1.262), (.118, 1.248), (.122, 1.228))),
                      (TORSO, ((.160, 1.300), (.150, 1.290), (.152, 1.279)))):
        P('crack', scratch(skin, [(sx * at_x(x, z), z) for x, z in pts], .0045), 'Stone', bind=torso_bind, tone=.30, ao=False)
    for a0, pts in ((BACK_A - .075, ((0, 1.420), (.016, 1.400), (.020, 1.385), (.034, 1.370))), (BACK_A - .060, ((0, 1.255), (.010, 1.262), (.018, 1.275)))):
        P('crack', scratch(TORSO, [(sx * (a0 + a), z) for a, z in pts], .0045), 'Stone', bind=torso_bind, tone=.30, ao=False)

# the core: light welling up between the plates
HWC = ck.K([(.97, .026), (1.08, .028), (1.15, .034), (1.20, .044), (1.235, .060), (1.262, .042), (1.30, .034), (1.43, .034)])
grid = []
for i in range(27):
    z = lerp(1.408, .985, i / 26)
    grid.append([TORSO(at_x(HWC(z) * u, z), z, lerp(-.004, .013 * smooth(1.405, 1.36, z) * smooth(.99, 1.06, z), 1 - u * u)) for u in (-1, -.66, -.33, 0, .33, .66, 1)])


def core_heat(co, n):
    u = abs(co.x) / HWC(co.z)
    vein = gauss(co.x - .006 * math.sin(co.z * 40), .010)
    top = smooth(1.20, 1.32, co.z)
    return clamp(lerp(.40, lerp(.70, 1.0, top), (1 - u) ** .8) + .22 * vein * (1 - top) * (.6 + .4 * math.sin(co.z * 55)))


P('core', glow(facing(ck.sheet(grid), TORSO, 0, 1.2), core_heat), 'Glow', bind=torso_bind, ao=False)
# the body of energy under the armor: it shows at the neck and in the armpits
body_e = ck.loft([ck.ring(V((0, cy, z)), V((1, 0, 0)), V((0, 1, 0)), rx, ry, 24, p=2.2) for z, rx, ry, cy in
                  ((1.20, .150, .125, .0), (1.32, .168, .135, .0), (1.41, .160, .118, .004), (1.465, .118, .092, .004), (1.50, .080, .074, .002), (1.54, .070, .068, .0), (1.60, .067, .066, .0), (1.66, .064, .064, .0))])
P('energy_body', glow(body_e, lambda co, n: .40 + .20 * flow(co, n) + .28 * smooth(1.62, 1.50, co.z) * smooth(.06, .0, abs(co.x)) * (co.y < 0) - .18 * smooth(1.57, 1.63, co.z)), 'Energy',
  bind=bd.torso_bind(BP, shoulder_x=(.12, .20), shoulder_z=(1.36, 1.47), share=.45, top='neck'), ao=False)

# ---------------------------------------------------------------- the collar: a gold ring on the chest, a stone band rising from it, notched in front
RC = .125
U_Z = ck.K([(0, 1.515), (30, 1.522), (70, 1.556), (110, 1.574), (180, 1.580)])


def collar_pt(a, b):
    """b runs from the ring (0) to the collar's top edge (.1)."""
    phi = a / RC
    lo = torso_pt(phi * RT, z_ring(phi * RT))
    x, y = oval(phi, .114, .108, .092, 2.1)
    hi = V((x, y, U_Z(math.degrees(abs(phi)))))
    t = b / .1
    return lo.lerp(hi, t) + (lo - V((0, 0, lo.z))).normalized() * (-.010 * math.sin(PI * clamp(t)))


COLLAR = Skin(collar_pt, (0, .05), (0, -1, 0))


def notch(a):
    d = math.degrees(abs(a) / RC)
    return (lerp(.050, .1, smooth(9, 17, d)) if d < 17 else .1) - .005   # just inside the trim


neck_bind = chain('chest', 'neck', blend=.04)
cols = [RC * rad(d) for d in (0, 9, 13, 17, 26, 36, 47, 58, 70, 82, 95, 108, 122, 136, 150, 165, 180)]
cols = [-a for a in reversed(cols[1:])] + cols
P('collar', ck.tint(patch(COLLAR, cols, lambda a: 0, notch, 3), lambda co, n: .92 - .20 * gauss(co.x, .004) * (co.y > 0)), 'Stone', bind=neck_bind, sharp=40)
path = [(RC * rad(d), .1) for d in (180, 160, 140, 120, 100, 80, 60, 40, 28, 17)] + [(RC * rad(8.5), .050), (-RC * rad(8.5), .050)]
path += [(-a, .1) for a, b in reversed(path[:10])]
P('collar_trim', trim(COLLAR, path, .015, .010, under=.004, step=.03, both=True), 'Gold', bind=neck_bind, sharp=35)
path = [(RT * rad(d), z_ring(RT * rad(d)) - .011) for d in range(-180, 180, 12)]
P('collar_ring', trim(TORSO, path, .022, .015, closed=True, around=2 * BACK_A, step=.05), 'Gold', bind=torso_bind, sharp=35)
for sx in (1, -1):  # two clasps hold it to the plate
    a = at_x(.047 * sx, 1.43)
    q = TORSO(a, z_ring(a), .010)
    P('clasp', ck.xform(ck.ellipsoid(V(), (.0085, .010, .0165), u=8, v=6), framed(q, TORSO.normal(a, z_ring(a))) @ Matrix.Rotation(rad(-28 * sx), 4, 'Y')), 'Gold', bind=torso_bind)

# ---------------------------------------------------------------- belt and medallion
def belt_pt(a, b):
    phi = a / RT
    x, y = oval(phi, .1705 - .16 * b, .1635 - .07 * b, .1405 - .07 * b, 2.4)
    return V((x, y, 1.020 - .036 * (.5 + .5 * math.cos(phi)) ** 1.2 + b))


BELT = Skin(belt_pt, (0, 0), (0, -1, 0))
hips_bind = chain('hips', 'spine', blend=.03)
round_ = [RT * rad(d) for d in range(-180, 181, 12)]
P('belt', ck.tint(patch(BELT, round_, lambda a: -.036, lambda a: .036, 4, lift=lambda a, b: .004 * (abs(b) < .02)), lambda co, n: .80), 'Stone', bind='hips', sharp=40)
for b in (-.047, .029):
    P('belt_trim', trim(BELT, [(a, b) for a in round_[:-1]], .018, .012, closed=True, around=2 * BACK_A, step=.05, under=.028 if b > 0 else .010), 'Gold', bind='hips', sharp=35)
for a in (.092, -.092, .245, -.245):
    P('belt_stud', ck.xform(ck.ellipsoid(V(), (.0085, .006, .0085), u=10, v=6), framed(BELT(a, 0, .004), BELT.normal(a, 0))), 'Gold', bind='hips')
MEDAL = framed(BELT(0, -.002, .002), V((0, -1, .02)))
fr, gem = setting(.061, .061, .022, seg=28, wide=.33)
P('medallion', ck.xform(fr, MEDAL), 'Gold', bind='hips', sharp=50)
P('medallion_gem', glow(ck.xform(gem, MEDAL), lambda co, n: lerp(1.0, .52, smooth(.010, .042, math.hypot(co.x, co.z - MEDAL.translation.z)))), 'Glow', bind='hips', ao=False)

# ---------------------------------------------------------------- the skirt: four cloth panels under two stone tassets
TOP_Z = .975


def down(z):
    return (TOP_Z - z) / .575


def front_pt(x, z):
    t = down(z)
    return V((x, -(.151 + .027 * t) + .9 * x * x * (1 - .55 * t) + .0055 * math.cos(x * 62 + 1.0) * smooth(0, .5, t), z))


def back_pt(x, z):
    t = down(z)
    return V((x, .134 + .088 * t - 1.0 * x * x * (1 - .45 * t) + .0055 * math.cos(x * 54) * smooth(0, .5, t), z))


SPAN = .17   # half the side panel's width, in its own metres


def side_pt(a, z):
    t = down(z)
    ph = rad(lerp(49, 39, t)) * a / SPAN
    return V((lerp(.176, .306, t) * math.cos(ph) + .004 * math.cos(a * 60) * smooth(.2, .7, t), lerp(-.002, .050, t) + lerp(.132, .180, t) * math.sin(ph), z))


FRONT, BACK, SIDE = Skin(front_pt, (0, .7), (0, -1, 0)), Skin(back_pt, (0, .7), (0, 1, 0)), Skin(side_pt, (0, .7), (1, 0, 0))


def cloth_paint(co, n):
    """Folds falling from the belt, and the shade under it."""
    a = math.atan2(co.x, -co.y)
    k = .72 + .28 * math.cos(co.x * 58 + co.y * 41 + .6 + 2.2 * math.sin(co.z * 3))
    return lerp(.60, .92, k) * lerp(1.0, .62, smooth(.86, .97, co.z)) * lerp(.80, 1.0, smooth(.38, .62, co.z))


def panel(name, skin, half, hem, corners, cols, bind, mirrored=False, w=.021):
    """Cloth with a gold border down both sides and along the hem. half(z): half its width; corners: the hem's (u, z) points."""
    us = sorted(set(cols) | {u for u, _ in corners})
    grid = []
    for u in us:
        zs = [lerp(TOP_Z, hem(u), j / 11) for j in range(12)]
        grid.append([skin(u * half(z), z) for z in zs])
    bm = facing(ck.sheet(grid), skin, 0, .7)
    edge = [(-half(z), z) for z in (TOP_Z, .86, .74, .62, .52)] + [(u * half(z), z) for u, z in corners] + [(half(z), z) for z in (.52, .62, .74, .86, TOP_Z)]
    gold = trim(skin, edge, w, .007, under=.003, step=.06, both=True)
    for nm, b_, m in ((name, ck.tint(bm, cloth_paint), 'Sash'), (name + '_trim', gold, 'Gold')):
        if mirrored:
            c = ck.mirror_x(b_)
            b_.free()
            b_ = c
        P(nm, b_, m, bind=bind, group='sash', **({'sharp': 35} if m == 'Gold' else {}))


def hang(key):
    return bd.ribbon_bind(BP, {'s': CHAINS[key]}, pin_bone='hips', pin_z=(.925, .965), blend=.09)


EVEN = [-1 + i / 5 for i in range(11)]
panel('sash_front', FRONT, lambda z: lerp(.094, .100, down(z)), lambda u: lerp(.477, .390, abs(u)), [(-1, .390), (0, .477), (1, .390)], EVEN, hang('sash_f'))
panel('sash_back', BACK, lambda z: lerp(.112, .140, down(z)), lambda u: lerp(.388, .484, abs(u)), [(-1, .484), (0, .388), (1, .484)], EVEN, hang('sash_b'))
P('sash_emblem', trim(BACK, [(0, .520), (-.043, .438), (0, .409), (.043, .438)], .0135, .007, closed=True, step=.05), 'Gold', bind=hang('sash_b'), group='sash', sharp=35)
for mirrored, key in ((False, 'sash_l'), (True, 'sash_r')):
    panel('sash_side', SIDE, lambda z: SPAN, lambda u: lerp(.386, .488, (u + 1) / 2), [(-1, .386), (1, .488)], EVEN, hang(key), mirrored=mirrored)
T_LOW = lambda a: lerp(.800, .852, abs(a) / SPAN)


def tasset():
    return ck.tint(patch(SIDE, [SPAN * u for u in EVEN], T_LOW, lambda a: TOP_Z + .010, 4, lift=.013), lambda co, n: lerp(.74, 1.0, smooth(.96, .86, co.z)))


for mirrored in (False, True):
    for nm, bm, m in (('tasset', tasset(), 'Stone'), ('tasset_trim', trim(SIDE, [(-SPAN, TOP_Z + .010), (-SPAN, .852), (0, .800), (SPAN, .852), (SPAN, TOP_Z + .010)], .022, .023, under=-.004, step=.05), 'Gold')):
        P(nm, ck.mirror_x(bm) if mirrored else bm, m, bind='hips', group='tasset' + ('R' if mirrored else 'L'), sharp=40)

# ---------------------------------------------------------------- pauldrons: a dome cut by an angular gold rim, a horn on top
PC, PR = V((.235, .064, 1.395)), V((.150, .155, .190))
RIM = [V(p) for p in ((.187, .064, 1.594), (.182, .004, 1.574), (.172, -.056, 1.518), (.160, -.100, 1.425), (.210, -.094, 1.391), (.262, -.084, 1.357), (.320, -.055, 1.364), (.372, .000, 1.376),
                      (.392, .064, 1.382), (.372, .128, 1.376), (.320, .183, 1.364), (.262, .212, 1.357), (.210, .222, 1.391), (.160, .228, 1.425), (.172, .184, 1.518), (.182, .124, 1.574))]
RA = [0.0]
for p, q in zip(RIM, RIM[1:] + RIM[:1]):
    RA.append(RA[-1] + (q - p).length)
POLE = V((.52, 0, .85)).normalized()
RB = .20


def pad_pt(a, b):
    """a runs along the rim, b from the rim (0) up to the crown of the dome (RB)."""
    a %= RA[-1]
    i = max(k for k in range(len(RIM)) if RA[k] <= a)
    p = RIM[i].lerp(RIM[(i + 1) % len(RIM)], (a - RA[i]) / (RA[i + 1] - RA[i]))
    d = V([(p[k] - PC[k]) / PR[k] for k in range(3)])
    r, u = d.length, d.normalized()
    t = b / RB
    ang = u.angle(POLE)
    q = (u * math.sin((1 - t) * ang) + POLE * math.sin(t * ang)) / math.sin(ang)
    k = lerp(r, 1.0, smooth(-.1, .55, t)) if t > 0 else r
    return PC + V([q[j] * PR[j] * k for j in range(3)])


PAD = Skin(pad_pt, (RA[8], .05), (1, 0, 0))
PAD_BIND = lambda s: 'pad.' + s
pad_cols = []
for i in range(len(RIM)):
    pad_cols += [RA[i], (RA[i] + RA[i + 1]) / 2]


def dome():
    rows = [[PAD(a, RB * t) for a in pad_cols] for t in (0, .10, .22, .36, .52, .68, .84)]
    bm = ck.loft(rows, pole1=PC + V([POLE[j] * PR[j] for j in range(3)]))
    return facing(bm, PAD, RA[8], .1)


dm = dome()
DS = an.Surface(dm)
dm.free()


def groove_z(d):
    """Height of the ring cut round the dome, by the angle from the outside."""
    return 1.486 + .040 * smooth(75, 125, abs(d)) - .010 * gauss(abs(d) - 60, 22)


def dome_paint(co, n):
    k = lerp(.66, 1.0, smooth(1.37, 1.47, co.z))
    line = groove_z(math.degrees(math.atan2(co.y - PC.y, abs(co.x) - PC.x)))   # shade under the engraved ring
    return k * (1 - .30 * smooth(line, line - .006, co.z) * smooth(line - .06, line - .008, co.z))


PP('pauldron', lambda: ck.tint(dome(), dome_paint), 'Stone', PAD_BIND, sharp=45)
PP('pauldron_rim', lambda: trim(PAD, [(a, -.006) for a in RA[:-1]], .032, .013, closed=True, around=RA[-1], under=.006, step=.09, both=True), 'Gold', PAD_BIND, sharp=35)


def on_dome(x, z, back=False):
    """The dome's surface seen from the front (or the back) at (x, z): point, normal."""
    q, n = DS.ray(V((x, .7 if back else -.5, z)), V((0, -1 if back else 1, 0)))
    return (q, n) if n.dot(q - PC) > 0 else (q, -n)


for back in (False, True):
    for x, z, r in ((.222, 1.443, .0155), (.308, 1.410, .0115)):
        q, n = on_dome(x, z, back)
        PP('pauldron_stud', lambda q=q, n=n, r=r: ck.xform(ck.ellipsoid(V(), (r, r * .62, r), u=10, v=6), framed(q + n * .001, n)), 'Horn', PAD_BIND)
    q, n = on_dome(.253, 1.528, back)
    PP('pauldron_gem', lambda q=q, n=n: glow(ck.xform(ck.ellipsoid(V(), (.0155, .0085, .0145), u=12, v=8), framed(q, n)), lambda co, nn: .72 + .22 * nn.z), 'Glow', PAD_BIND, ao=False)
    PP('pauldron_socket', lambda q=q, n=n: ck.xform(ck.torus(V(), .0165, .0034, seg=14, rseg=4, axis=V((0, -1, 0))), framed(q + n * .001, n)), 'Horn', PAD_BIND, tone=.45)
groove = []
for d in range(-124, 125, 8):
    o = V((math.cos(rad(d)), math.sin(rad(d)), 0))
    q, n = DS.ray(V((PC.x, PC.y, groove_z(d))) + o * .5, -o)
    if (q - PC).dot(o) > 0:   # the dome is open toward the neck
        groove.append(q + (n if n.dot(o) > 0 else -n) * .0004)
PP('pauldron_groove', lambda: ck.tube(groove, (.0024, .0024), n=4), 'Stone', PAD_BIND, tone=.30, ao=False)
HORN, HDIR = V((.300, .075, 1.557)), V((.335, .045, .94)).normalized()
PP('horn', lambda: ck.tint(ck.tube([HORN + HDIR * .182 * t for t in (0, .06, .22, .45, .70, .90, 1)], [.0385, .0365, .0300, .0215, .0125, .0050, .0012], n=14, cap0='flat', cap1='point'),
                           lambda co, n: lerp(.60, 1.0, smooth(1.55, 1.62, co.z))), 'Horn', PAD_BIND)
PP('horn_foot', lambda: ck.torus(HORN + HDIR * .012, .0395, .0062, seg=18, rseg=5, axis=HDIR), 'Horn', PAD_BIND, tone=.72)

# ---------------------------------------------------------------- arms of energy, a stone band, the bracers
S_ = V(J['shoulder'])
apath = an.spline([V((.115, .030, 1.415)), S_.lerp(E_, .10) - V((.012, 0, 0)), S_.lerp(E_, .34), S_.lerp(E_, .55), S_.lerp(E_, .78), E_, E_.lerp(W_, .45), W_ + FORE * .006], 34)
ARAD = ck.K([(0, .046), (.18, .056), (.36, .056), (.50, .053), (.64, .050), (.72, .048), (.84, .046), (1, .036)])


def arm_heat(co, n):
    q = V((abs(co.x), co.y, co.z))
    s = (q - S_).length
    e = q - (S_.lerp(E_, clamp(s / (E_ - S_).length)) if s < .32 else E_.lerp(W_, clamp((s - .32) / .24)))
    th = math.atan2(e.y, e.x)
    streak = math.cos(2 * th + 1.2 + 2.6 * math.sin(s * 13)) * .5 + .5                    # light sliding over the muscles
    return clamp(.33 + .22 * flow(q, n, 1.2) + .46 * smooth(.70, .98, streak) - .34 * smooth(1.34, 1.42, co.z) + .10 * n.z)


BOUT = (V((1, 0, 0)) - FORE * FORE.x).normalized()   # the bracer's outer side
ARM_BIND = lambda s: chain('shoulder.' + s, 'upper_arm.' + s, 'forearm.' + s, 'hand.' + s, blend=.045)
PP('arm', lambda: glow(ck.tube(apath, lambda t: (ARAD(t), ARAD(t) * lerp(1.18, 1.0, smooth(.62, .95, t))), n=24, up=BOUT, cap0=None, cap1=None), arm_heat), 'Energy', ARM_BIND, ao=False)
UP = (E_ - S_).normalized()
BAND = S_ + UP * .200


def band():
    return ck.tube([BAND + UP * h for h in (-.037, -.034, .034, .037)], [(r, r * 1.18) for r in (.0655, .0700, .0660, .0610)], n=24, up=BOUT, cap0=None, cap1=None)


PP('arm_band', lambda: ck.tint(band(), lambda co, n: .82), 'Stone', lambda s: 'upper_arm.' + s, sharp=40)
for h, r in ((-.036, .0672), (.036, .0625)):
    PP('arm_band_lip', lambda h=h, r=r: ck.tube([BAND + UP * (h + d) for d in (-.0052, -.002, .002, .0052)], [(r + k, r * 1.18 + k) for k in (0, .0050, .0050, 0)], n=24, up=BOUT, cap0=None, cap1=None), 'Horn', lambda s: 'upper_arm.' + s)

BFWD = FORE.cross(BOUT).normalized()
if BFWD.y > 0:
    BFWD = -BFWD
RBR = .07
BRAD = ck.K([(-.02, .096), (.02, .092), (.06, .084), (.12, .069), (.18, .0565), (.24, .0530)])


def bracer_pt(a, s):
    """a runs round the forearm (0 on the outside, + toward the front), s down it from the elbow."""
    th, r = a / RBR, BRAD(clamp(s, -.02, .24))
    return E_ + FORE * s + BOUT * math.cos(th) * r + BFWD * math.sin(th) * r


BRACER = Skin(bracer_pt, (0, .1), BOUT)
S_TOP = ck.K([(0, -.004), (30, .018), (62, .052), (110, .062), (180, .060)])


def s_top(a):
    return S_TOP(math.degrees(abs(a) / RBR))


FORE_BIND = lambda s: 'forearm.' + s
br_deg = (0, 15, 30, 46, 62, 80, 100, 120, 140, 160, 180)
br_cols = [-RBR * rad(d) for d in reversed(br_deg[1:])] + [RBR * rad(d) for d in br_deg]
PP('bracer', lambda: ck.tint(patch(BRACER, br_cols, lambda a: .236, s_top, 6), lambda co, n: lerp(.62, 1.0, smooth(.20, .10, (co - E_).dot(FORE))) if co.x > 0 else 1), 'Stone', FORE_BIND, sharp=45)
PP('bracer_rim', lambda: trim(BRACER, [(a, s_top(a) - .004) for a in br_cols[:-1]], .027, .012, closed=True, around=2 * PI * RBR, under=.006, step=.05, both=True), 'Gold', FORE_BIND, sharp=35)
for sg in (1, -1):
    PP('bracer_edge', lambda sg=sg: trim(BRACER, [(sg * RBR * rad(62) + .0055, .068), (sg * RBR * rad(62) + .0055, .205)], .011, .006, step=.05), 'Gold', FORE_BIND, sharp=35)
PP('bracer_cuff', lambda: trim(BRACER, [(RBR * rad(d), .197) for d in range(-180, 180, 20)], .030, .015, closed=True, around=2 * PI * RBR, under=.004, step=.06), 'Gold', FORE_BIND, sharp=35)


def rune(pts, closed=False, w=.0095):
    """A stroke of light on the bracer's outer face, through (across toward the front, down from the elbow) points."""
    if closed and sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1])) < 0:
        pts = pts[::-1]
    return trim(BRACER, pts, w, .0028, closed=closed, under=.001, step=.05)


# two linked diamonds with a barb on each side
for pts, closed, w in (([(.005, .040), (.027, .070), (-.003, .111), (-.025, .081)], True, .0088), ([(.003, .103), (.024, .129), (-.001, .166), (-.021, .139)], True, .0084),
                       ([(-.052, .058), (-.036, .090), (-.050, .108)], False, .0078), ([(.047, .050), (.039, .082), (.053, .100)], False, .0078)):
    PP('rune', lambda pts=pts, closed=closed, w=w: glow(rune(pts, closed, w), lambda co, n: .84), 'Glow', FORE_BIND, ao=False)

# hands of light, a stone guard over the back of each
FINGERS = lambda s: chain('hand.' + s, 'fingers.' + s, 'fingertips.' + s, blend=.008)
PALM_B = lambda s: chain('forearm.' + s, 'hand.' + s, blend=.02)
HM = an.hand_matrix(*HAND_AT)


def thumb_bind(s):
    sx = 1 if s == 'L' else -1

    def f(co):
        q = HM.inverted() @ V((co.x * sx, co.y, co.z)) / HAND_S
        k = smooth(-.024, -.050, q.y)
        return {'hand.' + s: 1 - k, 'thumb.' + s: k}
    return f


def hand_heat(co, n):
    q = HM.inverted() @ V((abs(co.x), co.y, co.z)) / HAND_S
    joints = max(gauss(q.z + z, .007) for z in (.090, .118, .138))
    k = .40 + .26 * flow(co, n, 2.0) + .22 * smooth(-.120, -.165, q.z) + .16 * joints * smooth(-.078, -.088, q.z)
    return k + .20 * smooth(-.2, .8, (HM.to_3x3().inverted() @ V((n.x * (1 if co.x > 0 else -1), n.y, n.z))).x)   # lighter on the back than in the palm


an.POSES['spirit'] = ((8, 20, 16), (11, 25, 18), (16, 30, 20), (22, 34, 22), (4, 12), 9)
HAND_PARTS = (0, 1, 3, 5, 7, 9, 10)   # an.glove's palm, fingers and thumb, without the leather over them
for i in HAND_PARTS:
    def digit(i=i):
        parts = an.glove(*HAND_AT[:3], s=HAND_S, pose='spirit', palm_in=HAND_AT[3])
        for j, (bm, _) in enumerate(parts):
            if j != i:
                bm.free()
        return glow(parts[i][0], hand_heat)
    PP('hand', digit, 'Energy', PALM_B if i == 0 else FINGERS if i < 9 else thumb_bind, ao=False)


def guard_pt(a, b):
    """The back of the hand: a across it, b down it from the wrist."""
    y, z = a / HAND_S, -b / HAND_S
    w, t = an.palm_radii(z)
    x = t * (1 - min(.95, abs(y) / (w * 1.08)) ** 2.7) ** (1 / 2.7)
    return HM @ (V((x * .6 + t * .4 + .0050, y, z)) * HAND_S)


GUARD = Skin(guard_pt, (0, .03), HM.to_3x3() @ V((1, 0, 0)))
G_HALF = lambda b: lerp(.044, .052, smooth(-.01, .08, b))
HAND_B = lambda s: 'hand.' + s
PP('guard', lambda: ck.tint(patch(GUARD, [-.044 + .011 * i for i in range(9)], lambda a: .080, lambda a: -.026, 5), lambda co, n: .85), 'Stone', HAND_B, sharp=45)
PP('guard_trim', lambda: trim(GUARD, [(.047, -.026), (.048, .030), (.050, .086), (-.050, .086), (-.048, .030), (-.047, -.026)], .015, .0075, under=.007, step=.03), 'Gold', HAND_B, sharp=35)

# two shards of stone rimmed with light circle each forearm, on a wisp
for k, c, (rx, ry, rz), (tx, ty) in SHARDS:
    def shard(grow=0.0, c=c, rx=rx, ry=ry, rz=rz, tx=tx, ty=ty):
        R = [V((rx + grow, 0, 0)), V((0, -ry - grow, 0)), V((-rx - grow, 0, 0)), V((0, ry + grow, 0))]
        bm = ck.loft([R], pole0=V((0, 0, -rz - grow * 2.4)), pole1=V((0, 0, rz + grow * 2.4)))
        ck.bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        ck.xform(bm, Matrix.Translation(c) @ Matrix.Rotation(rad(ty), 4, 'Y') @ Matrix.Rotation(rad(tx), 4, 'X') @ Matrix.Rotation(rad(24), 4, 'Z'))
        return bm

    def shell(shard=shard):
        bm = shard(.0036)
        ck.bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
        return bm
    SB = lambda s, k=k: 'shard_%s.%s' % (k, s)
    PP('shard', shard, 'Shard', SB, group='shard' + k, flat=True, tone=1.0)
    PP('shard_rim', shell, 'Outline', SB, group='rim' + k, ao=False)


def swirl(a0, a1, s0, s1, r, w):
    pts, n = [], 18
    for i in range(n + 1):
        t = i / n
        th = rad(lerp(a0, a1, t))
        s = lerp(s0, s1, t) + .010 * math.sin(th * 2)
        rr = r + .004 * math.sin(th * 3)
        pts.append(E_ + FORE * s + BOUT * math.cos(th) * rr + BFWD * math.sin(th) * rr)
    bm = ck.tube(pts, lambda t: (.0022, w * math.sin(PI * clamp(.04 + .92 * t)) ** .8 + .0006), n=4, up=BOUT, cap0='point', cap1='point')
    return glow(bm, lambda co, n: .78)


for args in ((48, 262, .096, .132, .098, .0062), (-30, -118, .150, .112, .095, .0046)):
    PP('swirl', lambda args=args: swirl(*args), 'Glow', lambda s: 'orbit.' + s, group='swirl', ao=False)

# ---------------------------------------------------------------- the helm
CY = -.024
HW = ck.K([(1.545, .060), (1.57, .073), (1.60, .086), (1.64, .097), (1.68, .102), (1.72, .102), (1.76, .094), (1.79, .075), (1.81, .050), (1.824, .018)])
HF = ck.K([(1.545, .088), (1.57, .095), (1.60, .103), (1.64, .111), (1.68, .117), (1.72, .118), (1.76, .107), (1.79, .083), (1.81, .055), (1.824, .018)])
HB = ck.K([(1.545, .030), (1.57, .045), (1.60, .070), (1.64, .094), (1.68, .109), (1.72, .116), (1.76, .107), (1.79, .083), (1.81, .055), (1.824, .018)])
RH = .105
Z_JAW = ck.K([(0, 1.547), (22, 1.562), (42, 1.578), (70, 1.590), (100, 1.594), (140, 1.618), (180, 1.632)])


def helm_pt(a, z):
    z = clamp(z, 1.545, 1.824)
    x, y = oval(a / RH, HW(z), HF(z), HB(z), 2.15)
    keel = .011 * max(0.0, 1 - abs(x) / .060) * smooth(1.705, 1.655, z) * (y < 0)   # the mask comes to a ridge
    return V((x, y + CY - keel, z))


HELM = Skin(helm_pt, (0, 1.7), (0, -1, 0))


def hx(x, z):
    """The place round the helm where its face has this x."""
    return RH * math.asin(clamp(abs(x) / HW(z), 0, .999) ** (2.15 / 2)) * (1 if x >= 0 else -1)


jaw = lambda a: Z_JAW(math.degrees(abs(a) / RH))
h_cols = [RH * rad(d) for d in range(-180, 181, 10)]
grid = [[HELM(a, lerp(1.822, jaw(a), (j / 15) ** .9)) for j in range(16)] for a in h_cols[:-1]]
bm = ck.loft([[grid[i][j] for i in range(len(grid))] for j in range(16)], pole0=V((0, CY, 1.827)))


def helm_paint(co, n):
    k = 1.0
    if co.y < CY:
        k *= 1 - .72 * smooth(.094, .078, abs(co.x)) * smooth(1.655, 1.668, co.z) * smooth(1.735, 1.712, co.z)   # the pit the eyes burn in
    return k * lerp(.74, 1.0, smooth(1.56, 1.66, co.z))


P('helm', ck.tint(facing(bm, HELM, RH * rad(90), 1.7), helm_paint), 'Stone', bind='head', group='head', sharp=50)


def brow_low(a):
    x = abs(helm_pt(a, 1.70).x)
    return 1.6825 + .037 * smooth(0, .080, x) ** .85


b_cols = [hx(x, 1.71) for x in (-.095, -.078, -.060, -.042, -.024, -.010, 0, .010, .024, .042, .060, .078, .095)]
P('brow', ck.tint(patch(HELM, b_cols, brow_low, lambda a: 1.760, 4, lift=lambda a, z: .0035 + .0105 * smooth(1.752, 1.70, z), edge=-.004), lambda co, n: .95 + .1 * gauss(co.x, .006) + .30 * smooth(brow_low(hx(co.x, 1.71)) + .010, brow_low(hx(co.x, 1.71)) + .001, co.z)), 'Stone', bind='head', group='head', sharp=35)
EYE_LO = ck.K([(0, 1.6685), (.3, 1.6675), (.55, 1.6695), (.8, 1.6810), (1, 1.6995)])
EYE_HI = ck.K([(0, 1.6710), (.22, 1.6885), (.5, 1.6985), (.75, 1.7015), (1, 1.7010)])
FACE_W = ck.K([(1.545, .036), (1.56, .038), (1.60, .046), (1.632, .055), (1.645, .066), (1.664, .078)])
grid = []
for i in range(15):
    u = clamp(-1 + (i - 1) / 6, -1, 1)
    top_, bot = 1.6655 - .003 * (1 - abs(u)), 1.5470 + .021 * abs(u) ** 1.3
    col = []
    for j in range(12):
        z = lerp(top_, bot, clamp((j - 1) / 9))
        col.append(HELM(hx(FACE_W(z) * u * (1.02 if i in (0, 14) else 1), z), z, -.004 if i in (0, 14) or j in (0, 11) else .0085))
    grid.append(col)


def mask_paint(co, n):
    seam = smooth(1.03, .95, abs(co.x) / FACE_W(clamp(co.z, 1.545, 1.664)))   # a dark cut round the plate
    edge = gauss(abs(co.x) / FACE_W(clamp(co.z, 1.545, 1.664)) - .86, .07)
    return lerp(.30, 1, seam) * lerp(.92, 1.15, smooth(1.55, 1.64, co.z)) * (1 + .25 * gauss(co.x, .005) + .30 * edge)


P('mask', ck.tint(facing(ck.sheet(grid), HELM, 0, 1.61), mask_paint), 'Stone', bind='head', group='head', sharp=32)
for sx in (1, -1):
    grid = []
    for i in range(9):
        t = i / 8
        x = lerp(.0175, .0765, t)
        lo, hi = EYE_LO(t), EYE_HI(t)
        grid.append([HELM(hx(sx * x, z), z, .0030 + .0025 * math.sin(PI * j / 4)) for j, z in enumerate(lerp(lo, hi, k / 4) for k in range(5))])
    eye = facing(ck.sheet(grid), HELM, hx(sx * .045, 1.683), 1.683)
    rim = {v.index for v in eye.verts if v.is_boundary} if eye.verts.index_update() is None else set()
    it = iter(range(len(eye.verts)))
    P('eye', glow(eye, lambda co, n: .74 if next(it) in rim else .97), 'Glow', bind='head', group='head', ao=False)
    grid = []
    for i in range(9):   # the white-hot middle
        t = lerp(.13, .84, i / 8)
        x, m = lerp(.0175, .0765, t), (EYE_LO(t) + EYE_HI(t)) / 2
        h = (EYE_HI(t) - EYE_LO(t)) * .31 * math.sin(PI * clamp(i / 8, .04, .96)) ** .5
        grid.append([HELM(hx(sx * x, m + h * k), m + h * k, .0064) for k in (-1, 0, 1)])
    P('eye_core', facing(ck.sheet(grid), HELM, hx(sx * .045, 1.683), 1.683), 'Core', bind='head', group='head', ao=False)
    # light catching the edges of the mask and the brow
    for line, up_ in (([(hx(sx * FACE_W(z) * .955, z), z) for z in (1.660, 1.652, 1.645, 1.638, 1.630, 1.618, 1.605, 1.592, 1.580, 1.572)], .0094),
                      ([(hx(sx * x, 1.71), brow_low(hx(sx * x, 1.71)) + .0030) for x in (.002, .012, .024, .036, .048, .060, .072, .084)], .0142)):
        P('edge', scratch(HELM, line, .0036, up_), 'Stone', bind='head', group='head', tone=1.9, ao=False)

# the circlet and its gem
z_c = lambda a: 1.7405 + .0215 * math.cos(a / RH)
P('circlet', trim(HELM, [(a, z_c(a) - .010) for a in [RH * rad(d) for d in range(-180, 180, 15)]], .021, .013, closed=True, around=2 * PI * RH, under=.004, step=.05), 'Gold', bind='head', group='head', sharp=35)
fr, gem = setting(.032, .056, .017, seg=20, p=1.32, wide=.36)
M_ = framed(HELM(0, 1.763, .009), V((0, -1, .26)))
P('gem_setting', ck.xform(fr, M_), 'Gold', bind='head', group='head', sharp=50)
P('gem', glow(ck.xform(gem, M_), lambda co, n: lerp(1.0, .66, smooth(.004, .022, math.hypot(co.x, .55 * (co.z - 1.764))))), 'Glow', bind='head', group='head', ao=False)

# the crown: five faceted blades swept up and back, tipped with gold
CROWN = [((0, -.090, 1.758), (0, -.040, 1.870), (0, .045, 1.973), (0, .117, 2.054), .041, .0195),
         ((.055, -.068, 1.752), (.073, -.018, 1.846), (.084, .052, 1.930), (.103, .117, 1.996), .039, .0170),
         ((.080, -.020, 1.742), (.114, .028, 1.813), (.135, .074, 1.868), (.164, .133, 1.918), .037, .0150)]
for i, (a, b, c, tip, w0, w1) in enumerate(CROWN):
    for sx in ((1,) if i == 0 else (1, -1)):
        pts = [V(mir(q, sx)) for q in (a, b, c)]
        tip_ = V(mir(tip, sx))
        path = an.spline(pts, 6)
        d = (pts[2] - pts[0]).normalized()
        face_ = (V((pts[0].x * 2.2, pts[0].y - .10, .05)) - d * V((pts[0].x * 2.2, pts[0].y - .10, .05)).dot(d)).normalized()   # the ridge looks outward
        blade = ck.tube(path, lambda t: (lerp(w0, w1, t) * .62, lerp(w0, w1, t)), n=4, up=face_, cap0='flat', cap1='flat')
        P('crown_blade', ck.tint(blade, lambda co, n: lerp(.50, .80, smooth(1.76, 1.90, co.z))), 'Stone', bind='head', group='head', sharp=40)
        g = (tip_ - pts[2]).normalized()
        cone = ck.tube([pts[2] - g * .010, pts[2] + g * .004, pts[2].lerp(tip_, .55), pts[2].lerp(tip_, .94)], [(w1 * .80, w1 * 1.22), (w1 * .80, w1 * 1.18), (w1 * .40, w1 * .56), (w1 * .06, w1 * .08)], n=4, up=face_, cap0='flat', cap1='point')
        P('crown_tip', cone, 'Gold', bind='head', group='head', flat=True)

# the halo, adrift behind the head
TILT = rad(21)
HX, HUP = V((1, 0, 0)), V((0, math.sin(TILT), math.cos(TILT)))
HAX = HX.cross(HUP).normalized()
RHL = .181
ringp = [HALO + (HX * math.sin(2 * PI * i / 40) + HUP * math.cos(2 * PI * i / 40)) * RHL for i in range(40)]
rows = []
for i, q in enumerate(ringp):
    o = (q - HALO).normalized()
    rows.append([q + o * x + HAX * y for x, y in ((.0125, 0), (.0070, .0100), (-.0085, .0095), (-.0115, 0), (-.0085, -.0095), (.0070, -.0100))])
P('halo', ck.loft(rows + [rows[0]]), 'Gold', bind='halo', group='halo', sharp=30)
for d, k in ((0, 1.12), (90, 1.0), (-90, 1.0)):
    o = HX * math.sin(rad(d)) + HUP * math.cos(rad(d))
    q = HALO + o * RHL
    t_ = o.cross(HAX)
    R_ = [q + t_ * .0205 * k, q + HAX * .0165, q - t_ * .0205 * k, q - HAX * .0165]
    P('halo_spike', ck.loft([R_], pole0=q - o * .036, pole1=q + o * .046 * k), 'Gold', bind='halo', group='halo', flat=True)

# ---------------------------------------------------------------- the tail: a twisting rope of energy with strands peeling off it
TC = [(0, 0, .985), (0, .002, .90), (0, .002, .80), (0, .003, .70), (.004, .006, .60), (.018, .012, .50), (.026, .016, .40), (-.004, .026, .30), (-.050, .044, .215), (-.012, .026, .14), (.026, .012, .080), (-.012, .034, .012)]
TR = ck.K([(0, .130), (.09, .160), (.19, .174), (.29, .160), (.40, .134), (.50, .108), (.61, .080), (.71, .060), (.79, .045), (.87, .030), (.94, .017), (1, .002)])
TN, TM = 72, 45
tail = an.spline(TC, TN + 1)
LOBES, TWIST = 3, 2 * PI * 4.0   # three strands wound round each other


def tail_phase(t, th):
    return LOBES * th - TWIST * t ** .9


def flat(t):
    """Under the skirt the tail is wider than deep, so it never pushes through the cloth."""
    return lerp(.62, 1.0, smooth(.32, .58, t))


def tail_shape(t, th, x, y):
    c = math.cos(tail_phase(t, th))
    k = 1 + smooth(.02, .25, t) * (.20 * (1 - 2 * (.5 - .5 * c) ** 1.8) - .06)
    return x * k, y * k * flat(t)


tm = ck.tube(tail, [(TR(i / TN), TR(i / TN)) for i in range(TN + 1)], n=TM, up=V((1, 0, 0)), cap0=None, cap1=None, fn=tail_shape)
heat = []   # by the ring and column each vertex came from: ck.tube lays them out in order
for i in range(TN + 1):
    for j in range(TM):
        t, th = i / TN, 2 * PI * j / TM
        ph = tail_phase(t, th)
        crest = smooth(.45, .95, math.cos(ph - .75)) * (.75 + .25 * math.sin(11 * t + th))
        thread = max(smooth(.70, 1.0, math.cos(k * ph + a + .6 * math.sin(9 * t + a))) * (.5 + .5 * math.sin(m * t + 2 * th + a)) for k, a, m in ((1, 1.6, 7), (2, .4, 11), (3, 2.2, 14)))
        heat.append(clamp(.02 + .28 * (.5 + .5 * math.cos(ph)) + .56 * crest + .52 * thread + .12 * smooth(.6, 1.0, t)))
it = iter(heat)
PLUME = bd.ribbon_bind(BP, {'p': CHAINS['plume']}, pin_bone='hips', pin_z=(.90, .955), blend=.085)
P('tail', glow(tm, lambda co, n: next(it, .7)), 'Energy', bind=PLUME, group='tail', ao=False)


def tail_at(z):
    """The tail's centre, its radius and its depth ratio at a height."""
    i = max(0, min(TN - 1, next((n - 1 for n in range(1, TN + 1) if tail[n].z <= z), TN - 1)))
    u = clamp((tail[i].z - z) / max(1e-6, tail[i].z - tail[i + 1].z))
    return tail[i].lerp(tail[i + 1], u), TR((i + u) / TN), flat((i + u) / TN)


def streamer(way, w, n=26):
    """A flat ribbon of light through (angle from the front toward his left, times the tail's radius, height)."""
    pts, out = [], []
    for q in an.spline([V(k) for k in way], n + 1):
        c, r, f = tail_at(q.z)
        a, r = rad(q.x), max(r, .034) * q.y
        out.append(V((math.sin(a), -math.cos(a), .15)).normalized())
        pts.append(V((c.x + math.sin(a) * r, c.y - math.cos(a) * r * f, q.z)))
    rings, tones = [], []
    for i in range(1, n):
        t = i / n
        tng = (pts[i + 1] - pts[i - 1]).normalized()
        nr = (out[i] - tng * out[i].dot(tng)).normalized()
        sd = nr.cross(tng)
        k = math.sin(PI * t ** .8) ** .8
        rings.append([pts[i] + sd * x * w * k + nr * y * k for x, y in ((-1, 0), (-.45, .0050), (.45, .0050), (1, 0), (0, -.0035))])
        tones += [.88, .66, .66, .94, .55]
    it = iter(tones + [.8, .8])
    P('streamer', glow(ck.loft(rings, pole0=pts[0], pole1=pts[-1]), lambda co, n: next(it, .8)), 'Glow', bind=PLUME, group='tail', ao=False)


for way, w in ((((80, 1.10, .90), (20, 1.12, .80), (-40, 1.12, .70), (-95, 1.12, .60), (-150, 1.10, .51)), .013),               # wound round the tail
               (((-60, 1.10, .88), (-120, 1.12, .78), (-185, 1.12, .67), (-240, 1.12, .56), (-300, 1.10, .46)), .012),
               (((110, 1.10, .62), (50, 1.12, .52), (-15, 1.12, .42), (-80, 1.12, .32), (-140, 1.08, .24)), .012),
               (((30, 1.10, .36), (-35, 1.14, .28), (-110, 1.15, .205), (-190, 1.15, .14), (-270, 1.05, .09)), .010),
               (((-35, 1.00, .665), (-72, 1.18, .605), (-96, 1.34, .530), (-88, 1.32, .455), (-55, 1.02, .395)), .0180),          # peeling away from it
               (((5, 1.00, .415), (-50, 1.12, .372), (-86, 1.60, .338), (-98, 2.20, .292), (-94, 2.75, .235), (-80, 2.70, .190)), .0180),
               (((30, 1.00, .600), (68, 1.16, .530), (92, 1.34, .455), (84, 1.40, .375), (50, 1.05, .305)), .0180),
               (((10, 1.00, .270), (55, 1.35, .222), (84, 1.95, .188), (92, 2.60, .150), (82, 3.00, .110)), .0120),
               (((150, 1.00, .520), (180, 1.20, .445), (205, 1.62, .372), (200, 2.10, .300), (180, 2.30, .240)), .0180),
               (((215, 1.00, .330), (170, 1.30, .270), (140, 1.90, .222), (130, 2.60, .172), (140, 2.90, .130)), .0130)):
    streamer(way, w)
for x, y, z, r in ((.165, -.05, .505, .0075), (-.160, .03, .470, .0060), (.135, .02, .335, .0070), (.095, -.045, .285, .0085), (.080, .03, .175, .0080), (-.095, -.03, .150, .0050), (-.125, .05, .255, .0060)):
    P('spark', glow(ck.loft([[V((x + r * .6 * math.sin(k * PI / 2), y + r * .5 * math.cos(k * PI / 2), z)) for k in range(4)]], pole0=V((x - r * .4, y, z - r * 1.5)), pole1=V((x + r * .5, y, z + r * 1.5))), lambda co, n: .80),
      'Glow', bind=PLUME, group='tail', ao=False, flat=True)

body, TRIS, TOP = ck.assemble('Ascendant', rig, HEIGHT)

if OPTS['skip_anim']:
    if OPTS['out']:
        ck.export(rig, body, OPTS['out'])
    print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
    raise SystemExit

# ---------------------------------------------------------------- motion


class Tail(ck.Chain):
    """The tail stays inside the cloth down to the hem (two slanted planes on the hips) and swings free below it."""
    ROOM = [('hips', (0, -.020, .94), (0, -1, -.15), 0.0), ('hips', (0, -.020, .94), (0, 1, -.08), 0.0)]

    def __init__(self, R, bones, **kw):
        super().__init__(R, bones, planes=bd.FLOOR + self.ROOM, **kw)
        self.free, self.boxed = self.planes[:1], self.planes

    def collide(self, M, offset, i):
        self.planes = self.boxed if i < 4 else self.free
        super().collide(M, offset, i)


class Hung(ck.Chain):
    """A cloth panel that never flips up: each point stays below the belt by a share of its length."""
    fall = .30

    def collide(self, M, offset, i):
        super().collide(M, offset, i)
        top = self.x[0].z - self.fall * sum(self.lengths[:i])
        if self.x[i].z > top:
            self.x[i].z = top


def cloth(drag=0.03, stiff=0.04, damp=0.08, flutter=None, falling=False, trail=1.0):
    R = ck.Rig(rig)
    hung = ck.Chain if falling else Hung
    gust = (flutter[0] * .45, flutter[1]) if flutter else None
    out = [Tail(R, CHAINS['plume'], stiff=stiff * 1.5, damp=damp, drag=drag * trail, falloff=0.6, flutter=flutter, seed=0.7)]
    for i, (ch, at, n) in enumerate((('sash_f', (0, -0.150, 0.9), (0, -1, 0)), ('sash_b', (0, 0.134, 0.975), (0, 1, .12)),
                                     ('sash_l', (0.182, 0, 0.9), (1, 0, 0)), ('sash_r', (-0.182, 0, 0.9), (-1, 0, 0)))):
        out.append(hung(R, CHAINS[ch], stiff=stiff * 1.3, damp=damp, drag=drag * .7, falloff=0.4, planes=[('hips', at, n, 0.0), (None, None, None, 0.05 if falling and i > 1 else 0.02)], flutter=gust, seed=1.5 + i))
    return out


arm, bend, clav, side = mo.arm, mo.bend, mo.clav, mo.side
FK = ck.Rig(rig)


def euler(q):
    """A rotation as (pitch, roll, yaw): ck.D turns about X, then Y, then Z."""
    return tuple(math.degrees(a) for a in q.to_euler('XYZ'))


def fore(s, flex=0.0, turn=0.0, out=0.0):
    """Forearm: turned about its own length first (+ palm down/back), then bent at the elbow."""
    return euler(ck.D(*side(s, -flex, -out, 0)) @ ck.D(*side(s, 0, 0, -turn)))


def fist(s, k):
    """How far a hand is closed: 0 as modeled (open and relaxed), 1 a fist, below 0 spread flat."""
    return {'fingers.' + s: side(s, 0, 56 * k), 'fingertips.' + s: side(s, 0, 84 * k), 'thumb.' + s: side(s, 40 * k, 24 * k, -10 * k)}


def hands(l, r=None):
    return {**fist('L', l), **fist('R', l if r is None else r)}


def orbit(l, r=None, bob=0.0):
    """The shards turned about each forearm by this many degrees, bobbing up and down on it."""
    p = {}
    for s, a, sx in (('L', l, 1), ('R', l if r is None else r, -1)):
        axis = V((FORE.x * sx, FORE.y, FORE.z))
        p['orbit.' + s] = euler(Quaternion(axis, rad(a * sx)))
        for i, (k, _, _, _) in enumerate(SHARDS):
            p['@shard_%s.%s' % (k, s)] = tuple(axis * (.018 * math.sin(bob + 2.4 * i + (0 if s == 'L' else 1.2))))
            p['shard_%s.%s' % (k, s)] = (0, 10 * math.sin(bob + 1.0 + 2.4 * i), 0)
    return p


def rigged(p):
    """Finishes a pose: each pauldron rides along with its arm's swing, by two fifths at first and never past 28 degrees."""
    p = dict(p)
    for s in ('L', 'R'):
        axis, a = ck.D(*p.get('upper_arm.' + s, (0, 0, 0))).to_axis_angle()
        a = math.degrees(a)
        if a > 180:
            axis, a = -axis, 360 - a
        p['pad.' + s] = euler(Quaternion(axis, rad(28 * math.tanh(.40 * a / 28))))
    return mo.split(p)


HOVER = 0.06
IDLE = {**mo.pose(None,
                  at_hips=(0, 0.0, HOVER), hips=(-2, 0, 0), spine=(2, 0, 0), chest=(4, 0, 0), neck=(-2, 0, 0), head=(2, 0, 0),
                  shoulder_L=clav('L', 3, 2), shoulder_R=clav('R', 3, 2),
                  upper_arm_L=arm('L', 4, 11, 4), forearm_L=fore('L', 30, 18), hand_L=bend('L', -8, 6),
                  upper_arm_R=arm('R', 4, 11, 4), forearm_R=fore('R', 30, 18), hand_R=bend('R', -8, 6)), **hands(.10)}
LAG = {'forearm.L': 0.8, 'forearm.R': 0.8, 'hand.L': 1.5, 'hand.R': 1.5, 'head': 1.0, 'neck': 0.5, 'halo': 3.0}
LAG_HIT = {'forearm.L': 0.25, 'forearm.R': 0.25, 'hand.L': 0.5, 'hand.R': 0.5, 'head': 0.6, 'neck': 0.3, 'halo': 2.0}

IDLE_N = 72


def idle_fn(f):
    ph = 2 * PI * f / IDLE_N
    layer = mo.pose(None,
                    at_hips=(0.006 * math.sin(ph), 0.004 * math.cos(ph), 0.03 * math.sin(ph)),
                    hips=(1.0 * math.sin(ph - 0.8), 1.2 * math.sin(ph), 2 * math.sin(ph + 0.4)),
                    chest=(1.6 * math.sin(ph - 1.2), 0, -1.5 * math.sin(ph + 0.4)),
                    shoulder_L=clav('L', 2 * math.sin(ph - 1.3)), shoulder_R=clav('R', 2 * math.sin(ph - 1.3)),
                    upper_arm_L=arm('L', 3 * math.sin(ph - 1.6), 4 * math.sin(ph - 1.5)), upper_arm_R=arm('R', 3 * math.sin(ph - 1.6), 4 * math.sin(ph - 1.5)),
                    forearm_L=bend('L', 5 * math.sin(ph - 2.0)), forearm_R=bend('R', 5 * math.sin(ph - 2.0)),
                    hand_L=bend('L', 8 * math.sin(ph - 2.4), 0, 6 * math.sin(ph)), hand_R=bend('R', 8 * math.sin(ph - 2.4), 0, 6 * math.sin(ph)),
                    head=(-1.5 * math.sin(ph - 1.6), 0, 4 * math.sin(ph + 1.0)),
                    at_halo=(0, 0, 0.012 * math.sin(ph - 1.4)), halo=(3 * math.sin(ph - 1.8), 4 * math.sin(ph - 0.6), 0))
    return rigged({**mo.add(mo.add(IDLE, layer), hands(.10 * math.sin(ph - 2.6), .10 * math.sin(ph - 2.0))), **orbit(360 * f / IDLE_N, bob=2 * ph)})


RUN_N = 20


def run_fn(f):
    ph = 2 * PI * f / RUN_N
    # a gliding lean, arms swept back, the tail and the skirt streaming behind
    p = mo.pose(None,
                at_hips=(0, -0.03, HOVER + 0.015 * math.sin(2 * ph)), hips=(18 + 1.5 * math.sin(2 * ph - 0.5), 1.5 * math.sin(ph), 0),
                spine=(4, 0, 0), chest=(2 + 1.2 * math.sin(2 * ph - 1.0), 0, 0), neck=(-8, 0, 0), head=(-10, 0, 0),
                shoulder_L=clav('L', 5, -6), shoulder_R=clav('R', 5, -6),
                upper_arm_L=arm('L', -34 + 3 * math.sin(2 * ph - 1.2), 24, -6), forearm_L=fore('L', 22 + 4 * math.sin(2 * ph - 1.6), 10), hand_L=bend('L', -26, 8),
                upper_arm_R=arm('R', -34 + 3 * math.sin(2 * ph - 1.2), 24, -6), forearm_R=fore('R', 22 + 4 * math.sin(2 * ph - 1.6), 10), hand_R=bend('R', -26, 8),
                at_halo=(0, 0.035, -0.01 + 0.006 * math.sin(2 * ph - 1.4)), halo=(-8 + 2 * math.sin(2 * ph - 1.8), 2 * math.sin(ph), 0))
    return rigged({**p, **hands(.05 + .05 * math.sin(2 * ph)), **orbit(-20 + 12 * math.sin(ph), 20 - 12 * math.sin(ph), bob=2 * ph)})


def spun(tl, l, r):
    """A clip whose shards whip round each forearm by l / r whole turns."""
    return lambda f: rigged({**tl(f), **orbit(360 * l * smooth(1, 21, f), 360 * r * smooth(1, 21, f), bob=2 * PI * f / 24)})


# Attack: a bolt thrown from the open right palm, leaving at frame 9.
A4 = {**mo.pose(IDLE, at_hips=(0, 0.03, HOVER + 0.02), hips=(-4, 0, -14), spine=(-2, 0, -8), chest=(-4, 0, -14), head=(2, 0, 16),
                shoulder_R=clav('R', 6, -10), upper_arm_R=arm('R', -24, 40, -20), forearm_R=fore('R', 92, 30), hand_R=bend('R', 0, 24),
                upper_arm_L=arm('L', 40, 20, 14), forearm_L=fore('L', 44, 40), hand_L=bend('L', 0, 24), halo=(6, 0, 0)), **hands(-.05, .55)}
A6 = {**mo.pose(A4, chest=(-5, 0, -18), upper_arm_R=arm('R', -28, 44, -22), forearm_R=fore('R', 98, 30)), **hands(-.05, .70)}
A9 = {**mo.pose(IDLE, at_hips=(0, -0.05, HOVER - 0.01), hips=(8, 0, 12), spine=(4, 0, 6), chest=(8, 0, 12), head=(-4, 0, -14),
                shoulder_R=clav('R', 4, 12), upper_arm_R=arm('R', 84, 4, -4), forearm_R=fore('R', 6, 82), hand_R=bend('R', 0, 62),
                upper_arm_L=arm('L', -20, 28, 0), forearm_L=fore('L', 40, 10), hand_L=bend('L', -20), halo=(-8, 0, 0)), **hands(.35, -.22)}
A11 = mo.pose(A9, upper_arm_R=arm('R', 91, 4, -4), hand_R=bend('R', 0, 70), chest=(8, 0, 15))
A15 = {**mo.pose(A9, at_hips=(0, -0.04, HOVER), chest=(6, 0, 8), upper_arm_R=arm('R', 68, 8, 0), forearm_R=fore('R', 18, 60), hand_R=bend('R', 0, 40), halo=(0, 0, 0)), **hands(.25, 0)}
ATTACK = mo.Timeline([(0, IDLE), (4, A4), (6, A6, 'e'), (9, A9), (11, A11), (15, A15, 'e'), (24, IDLE, 'e')], lag=LAG_HIT)

# Cast: both arms rise to gather the power, then drive it forward at frame 8.
C4 = {**mo.pose(IDLE, at_hips=(0, 0.04, HOVER + 0.07), hips=(-6, 0, 0), spine=(-4, 0, 0), chest=(-8, 0, 0), neck=(-4, 0, 0), head=(-8, 0, 0),
                shoulder_L=clav('L', 10, 4), shoulder_R=clav('R', 10, 4),
                upper_arm_L=arm('L', 34, 116, 0), forearm_L=fore('L', 26, -30, 30), hand_L=bend('L', 6, 14),
                upper_arm_R=arm('R', 34, 116, 0), forearm_R=fore('R', 26, -30, 30), hand_R=bend('R', 6, 14), at_halo=(0, 0, 0.05), halo=(8, 0, 0)), **hands(.45)}
C6 = {**mo.pose(C4, at_hips=(0, 0.05, HOVER + 0.09), chest=(-10, 0, 0), upper_arm_L=arm('L', 36, 124, 0), upper_arm_R=arm('R', 36, 124, 0)), **hands(.62)}
C8 = {**mo.pose(IDLE, at_hips=(0, -0.07, HOVER - 0.01), hips=(10, 0, 0), spine=(6, 0, 0), chest=(10, 0, 0), head=(-8, 0, 0),
                shoulder_L=clav('L', 5, 12), shoulder_R=clav('R', 5, 12),
                upper_arm_L=arm('L', 82, 2, -8), forearm_L=fore('L', 6, 82), hand_L=bend('L', 0, 62),
                upper_arm_R=arm('R', 82, 2, -8), forearm_R=fore('R', 6, 82), hand_R=bend('R', 0, 62), at_halo=(0, -0.02, 0), halo=(-10, 0, 0)), **hands(-.22)}
C10 = mo.pose(C8, upper_arm_L=arm('L', 90, 2, -8), upper_arm_R=arm('R', 90, 2, -8), hand_L=bend('L', 0, 70), hand_R=bend('R', 0, 70), at_hips=(0, -0.08, HOVER - 0.015))
C13 = {**mo.pose(C8, at_hips=(0, -0.06, HOVER), upper_arm_L=arm('L', 68, 8, -4), forearm_L=fore('L', 16, 60), upper_arm_R=arm('R', 68, 8, -4), forearm_R=fore('R', 16, 60),
                 hand_L=bend('L', 0, 40), hand_R=bend('R', 0, 40), at_halo=(0, 0, 0), halo=(0, 0, 0)), **hands(0)}
CAST = mo.Timeline([(0, IDLE), (4, C4), (6, C6, 'e'), (8, C8), (10, C10), (13, C13, 'e'), (20, IDLE, 'e')], lag=LAG_HIT)

# Death: the light gutters, the body sags and falls forward; the shards and the halo drop where they hung.
D4 = {**mo.pose(IDLE, at_hips=(0, 0.05, HOVER + 0.03), hips=(-10, 0, 0), chest=(-16, 0, 6), head=(-24, 8, 6),
                upper_arm_L=arm('L', 30, 44, 0), forearm_L=bend('L', 20), upper_arm_R=arm('R', 30, 44, 0), forearm_R=bend('R', 24)), **hands(-.15)}
D12 = {**mo.pose(IDLE, at_hips=(0, 0.02, -0.35), hips=(14, 4, 0), spine=(8, 0, 0), chest=(18, 0, 0), neck=(10, 0, 0), head=(20, 6, 0),
                 upper_arm_L=arm('L', 8, 8, 0), forearm_L=bend('L', 10), upper_arm_R=arm('R', 8, 8, 0), forearm_R=bend('R', 12)), **hands(.2)}
D22 = {**mo.pose(D12, at_hips=(0, -0.15, -0.75), hips=(52, 6, -4), chest=(12, 0, 0), head=(4, 0, 20),
                 upper_arm_L=arm('L', 44, 70, 0), forearm_L=fore('L', 14, -30, 14), hand_L=bend('L', 10), upper_arm_R=arm('R', 30, 28, 0), forearm_R=fore('R', 12, 30)), **hands(-.05)}
LIE = {**mo.pose(D12, at_hips=(0, -0.35, -1.2), hips=(86, 8, -6), spine=(2, 0, 0), chest=(-2, 0, 0), neck=(-10, 0, 0), head=(-20, 0, 62),
                 upper_arm_L=arm('L', 12, 122, 0), forearm_L=fore('L', 6, -70, 34), hand_L=bend('L', -4, 4), upper_arm_R=arm('R', 12, 30, 0), forearm_R=fore('R', 4, 60, 0), hand_R=bend('R', -2)), **hands(.12, .25)}
D29 = mo.pose(LIE, hips=(90, 8, -6))
D33 = mo.pose(LIE, at_hips=(0, -0.35, -1.14), hips=(84, 8, -6))
DEATH_TL = mo.Timeline([(0, IDLE), (4, D4), (12, D12), (22, D22), (29, D29), (33, D33), (40, LIE, 'e')], lag=LAG)
GROUND = [('hips', 0.3, 0.185), ('chest', 0.5, 0.18), ('chest', 1.0, 0.13), ('head', 0.45, 0.13), ('hand.L', 0.9, 0.04), ('hand.R', 0.9, 0.04),
          ('forearm.L', .1, 0.085), ('forearm.R', .1, 0.085), ('forearm.L', .9, 0.07), ('forearm.R', .9, 0.07), ('pad.L', 1.0, 0.0), ('pad.R', 1.0, 0.0)]
DROP = {'shard_a.L': (.10, -.06, .030, (84, 0, 20)), 'shard_b.L': (.05, .10, .030, (80, 0, -50)), 'shard_a.R': (-.10, -.02, .030, (86, 0, -35)), 'shard_b.R': (-.06, .08, .030, (82, 0, 65)), 'halo': (.46, .02, .020, (111, 0, 24))}


def solve(deltas):
    """The posed skeleton, and how far bake_clip will lift it out of the floor."""
    basis = {b: (FK.local_q(b, ck.D(*d.get('rot', (0, 0, 0)))), FK.local_loc(b, d['loc']) if 'loc' in d else V()) for b, d in deltas.items() if b in FK.rest}
    q, l = basis.get('head', (Quaternion(), V()))
    basis['head'] = (q @ FK.local_q('head', ck.D(pitch=-9.0)), l)   # bake_clip's head_tilt
    M = FK.fk(basis)
    return M, max(0.0, -ck.lowest(FK, M, GROUND))


def place(deltas, bone, q, turn):
    """Puts a bone at q with its rest shape turned by `turn`, both in the world, whatever its parent does."""
    M, up = solve(deltas)
    base = FK.base(bone, M)
    b = base.to_quaternion().inverted()
    deltas[bone] = {'loc': tuple(FK.restq[bone] @ (b @ (q - V((0, 0, up)) - base.translation))),
                    'rot': euler(FK.restq[bone] @ (b @ turn @ FK.restq[bone]) @ FK.restq[bone].inverted())}


HUNG = {}   # where each shard was, and how it was turned, when the light went out
for b_ in DROP:
    M_ = solve(rigged({**DEATH_TL(8 if b_ == 'halo' else 5), **orbit(25)})[0])[0]
    HUNG[b_] = (M_[b_].translation.copy(), M_[b_].to_quaternion() @ FK.restq[b_].inverted())


def death_fn(f):
    deltas, legs = rigged({**DEATH_TL(f), **orbit(25 * smooth(0, 5, f))})
    for i, (b, (dx, dy, z, rot)) in enumerate(DROP.items()):
        t0 = 8 if b == 'halo' else 5 + i * 1.1
        if f > 5 and (b != 'halo' or f > 8):
            q, turn = HUNG[b]
            t = max(0.0, f - t0) / 30
            hit = math.sqrt(2 * (q.z - z) / 9.8)
            k = clamp(t / hit)
            y = q.z - (q.z - z) * k * k
            if t > hit:   # one small bounce
                u = clamp((t - hit) / .22)
                y += .05 * 4 * u * (1 - u)
            place(deltas, b, V((q.x + dx * smooth(0, 1.5, t / hit), q.y + dy * smooth(0, 1.5, t / hit), y)), turn.slerp(ck.D(*rot), smooth(0, 1.15, t / hit)))
    return deltas, legs


ck.bake_clip(rig, 'Idle', IDLE_N, idle_fn, loop=True, chains=cloth())
ck.bake_clip(rig, 'Run', RUN_N, run_fn, loop=True, velocity=(0, -RUN_SPEED, 0), chains=cloth(drag=0.03, stiff=0.012, damp=0.03, flutter=(12.0, RUN_N / 30), trail=1.7))
ck.bake_clip(rig, 'Attack', 24, spun(ATTACK, 0, 1), chains=cloth())
ck.bake_clip(rig, 'Cast', 20, spun(CAST, 1, 1), chains=cloth())
ck.bake_clip(rig, 'Death', 40, death_fn, chains=cloth(stiff=0.014, falling=True), ground=GROUND)

if OPTS['out']:
    ck.export(rig, body, OPTS['out'])
if OPTS['blend']:
    ck.save_blend(OPTS['blend'])
print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
