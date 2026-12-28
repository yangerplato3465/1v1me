"""
The Exiled Blade: a wandering swordsman under a wide straw hat, in a blue-grey cross-collared
coat with split tails, a team-colored scarf trailing two long tails, a dark ponytail, one
lacquered shoulder plate, and a katana with its sheath at the left hip.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/exiledblade.py -- \
      --out public/models/exiledblade.glb --blend art/exiledblade.blend

Game spec (src/client/three/gltfChampion.ts): fileHeight 1.85, Attack lands at frame 9, Cast at
frame 9, runSpeed 345, team material 'Scarf'. Dash holds its last frame while dashing.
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

HEIGHT = 1.85
RUN_SPEED = 345 * HEIGHT / 170

# ---------------------------------------------------------------- palette (brightest up top)
ck.material('Straw', '#ecd9a2', rough=0.85)
ck.material('HatCord', '#b4283a', rough=0.7)
ck.material('Coat', '#536a86', rough=0.8)
ck.material('CoatDark', '#323d4d', rough=0.75)
ck.material('Plate', '#46526a', rough=0.35, spec=0.7)
ck.material('Scarf', '#b22a3c', rough=0.85)
ck.material('Skin', '#e8c3a0', rough=0.6)
ck.material('Hair', '#2c2a33', rough=0.45, spec=0.55)
ck.material('Brow', '#26242b')
ck.material('EyeWhite', '#efe9e0', rough=0.3)
ck.material('Eye', '#7a5330', rough=0.25)
ck.material('Mouth', '#8a4f45')
ck.material('Scar', '#c99a82')
ck.material('Steel', '#dfe6ee', rough=0.25, spec=0.9)
ck.material('Edge', '#c8f1ff', rough=0.15, spec=1.0, emit=0.35)
ck.material('Sheath', '#2a2530', rough=0.35, spec=0.7)
ck.material('Gold', '#d6aa50', rough=0.35, spec=0.7)
ck.material('Leather', '#5f432f', rough=0.6, spec=0.45)
ck.material('Wrap', '#cfc4a8', rough=0.85)
ck.material('Pants', '#3c3f4a', rough=0.85)
ck.material('ShinWrap', '#77705f', rough=0.85)
ck.material('Boot', '#3a2e28', rough=0.7)
ck.material('Sole', '#221a16', rough=0.9)

# ---------------------------------------------------------------- skeleton
J = dict(hips=(0, 0, 0.92), spine=(0, 0, 1.04), chest=(0, 0, 1.18), neck=(0, 0, 1.43),
         head=(0, -0.004, 1.52), crown=(0, -0.004, 1.92),
         clav=(0.035, -0.012, 1.405), shoulder=(0.205, 0.0, 1.405), elbow=(0.29, 0.012, 1.13),
         wrist=(0.35, -0.03, 0.895), hand=(0.375, -0.05, 0.735),
         hip=(0.095, 0, 0.92), knee=(0.1, -0.012, 0.52), ankle=(0.1, 0.0, 0.1),
         ball=(0.1, -0.13, 0.03), toe=(0.1, -0.205, 0.03))
BONES = ck.humanoid(J)

# the katana's grip in the right hand: the handle runs across the palm, the edge faces down
WR, HR = V((-J['wrist'][0], J['wrist'][1], J['wrist'][2])), V((-J['hand'][0], J['hand'][1], J['hand'][2]))
HAND_DIR = (HR - WR).normalized()
GRIP = WR + HAND_DIR * 0.088 + V((0.033, 0, 0))
BAX = HAND_DIR.cross(V((1, 0, 0))).normalized()
if BAX.y > 0:
    BAX = -BAX
EDGE = (HAND_DIR - BAX * HAND_DIR.dot(BAX)).normalized()
BONES.append(('weapon', tuple(GRIP), tuple(GRIP + BAX * 0.25), 'hand.R'))
# the sheath hangs from the sash on its own bone, so a fall can lay it flat
MOUTH = V((0.16, -0.12, 1.0))
SDIR = V((0.1, 0.9, -0.42)).normalized()
BONES.append(('sheath', tuple(MOUTH), tuple(MOUTH + SDIR * 0.3), 'hips'))

CHAINS = {}


def add_chain(name, pts, parent):
    names = ['%s.%d' % (name, i) for i in range(len(pts) - 1)]
    for i in range(len(names)):
        BONES.append((names[i], pts[i], pts[i + 1], parent if i == 0 else names[i - 1]))
    CHAINS[name] = names


for s, sx in (('l', 1), ('r', -1)):
    add_chain('scarf_' + s, [(sx * 0.04, 0.088, 1.45), (sx * 0.055, 0.14, 1.27), (sx * 0.07, 0.18, 1.08), (sx * 0.08, 0.205, 0.88)], 'chest')
    add_chain('coat_' + s, [(sx * 0.085, 0.14, 0.93), (sx * 0.097, 0.17, 0.73), (sx * 0.105, 0.19, 0.52)], 'hips')
add_chain('pony', [(0, 0.125, 1.725), (0, 0.17, 1.6), (0, 0.2, 1.47), (0, 0.215, 1.34)], 'head')
rig = ck.armature('ExiledBlade', BONES)
BP = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}
chain = bd.chain


def P(name, bm, mat=None, bind='chest', group='core', **kw):
    return ck.part(name, bm, mat, bind=bind, group=group, **kw)


# ---------------------------------------------------------------- torso: the cross-collared coat
TORSO = [  # z, half width, half depth, centre y
    (0.88, 0.145, 0.106, 0.0), (0.95, 0.148, 0.106, 0.0), (1.02, 0.14, 0.1, 0.0),
    (1.10, 0.15, 0.105, -0.004), (1.18, 0.168, 0.114, -0.008), (1.26, 0.185, 0.12, -0.01),
    (1.33, 0.198, 0.121, -0.008), (1.38, 0.194, 0.112, -0.004), (1.415, 0.168, 0.098, 0.0),
    (1.445, 0.115, 0.08, 0.004), (1.468, 0.07, 0.062, 0.006)]


def torso_shape(p):
    x, y, z = p
    if y < 0:
        y -= 0.012 * gauss(z - 1.27, 0.07) * gauss(abs(x) - 0.085, 0.075)
    else:
        y += 0.009 * gauss(z - 1.3, 0.08) * gauss(abs(x) - 0.09, 0.06)
    return V((x, y, z))


torso = ck.loft([ck.ring(V((0, cy, z)), V((1, 0, 0)), V((0, 1, 0)), rx, ry, 30, p=2.3) for z, rx, ry, cy in TORSO],
                pole0=V((0, 0, 0.875)), pole1=V((0, 0.006, 1.472)))
ck.deform(torso, torso_shape)
TS = an.Surface(torso)
torso_bind = bd.torso_bind(BP)
P('torso', torso, 'Coat', bind=torso_bind)

# the inner layer showing in the V, then the two collar bands crossing left over right
vrows = []
for i in range(6):
    t = i / 5
    w = 0.07 * (1 - t) + 0.004
    z = lerp(1.455, 1.2, t)
    row = []
    for j in range(7):
        loc, nrm = TS.front(lerp(-w, w, j / 6) + 0.03 * t, z)
        row.append(loc + nrm * 0.002)
    vrows.append(row)
P('inner', ck.sheet(vrows, thickness=0.004), 'CoatDark', bind='chest')
for a_, b_, lift in (((0.062, 1.458), (-0.05, 1.12), 0.004), ((-0.064, 1.458), (0.11, 1.02), 0.009)):
    pts, nrm = [], []
    for i in range(14):
        t = i / 13
        x = lerp(a_[0], b_[0], t)
        z = lerp(a_[1], b_[1], t)
        loc, n = TS.front(x, z)
        pts.append(loc + n * lift)
        nrm.append(n)
    P('collar', an.band(pts, nrm, 0.05, 0.01, closed=False), 'CoatDark', bind=torso_bind)
# around the back of the neck the collar becomes a standing band
P('collar_back', ck.torus(V((0, 0.012, 1.452)), 0.072, 0.016, seg=18, rseg=6, axis=V((0, -0.25, 1))), 'CoatDark', bind=chain('chest', 'neck', blend=0.03))

# obi sash with a leather belt over it, a gold knot in front
bp_, bn_ = an.superellipse_path(1.0, 0.15, 0.108, n=32, p=2.4)
P('sash', an.band(bp_, bn_, 0.095, 0.012), 'CoatDark', bind='hips')
bp2, bn2 = an.superellipse_path(0.99, 0.153, 0.111, n=32, p=2.4)
P('belt', an.band(bp2, bn2, 0.03, 0.012), 'Leather', bind='hips')
P('knot', ck.ellipsoid(V((0.02, -0.128, 0.99)), (0.03, 0.016, 0.026), u=12, v=8), 'Gold', bind='hips')
P('knot_tail', ck.tube([V((0.03, -0.13, 0.985)), V((0.05, -0.135, 0.94)), V((0.055, -0.13, 0.89))], (0.012, 0.007), n=6, up=V((0, -1, 0))), 'CoatDark', bind='hips')

# coat tails: front panels open in the middle (following the thighs), back panels split at the
# back seam and swinging on their own chains
tail_prof_f = [(0.158, 0.95), (0.168, 0.86), (0.18, 0.76), (0.19, 0.66), (0.193, 0.62)]
tail_prof_b = [(0.158, 0.95), (0.17, 0.84), (0.185, 0.72), (0.196, 0.6), (0.2, 0.52)]


def tail_fn(prof):
    def f(ph, j, x, y, z):
        k = j / (len(prof) - 1)
        wob = 1 + 0.025 * k * math.sin(ph * 6)
        return (x * wob, y * lerp(0.74, 0.86, k) * wob, z)
    return f


for nm, a, b, prof, bind in (
        ('front_l', 8, 72, tail_prof_f, bd.panel_bind(0.6, 0.92, 0.68)),
        ('front_r', -72, -8, tail_prof_f, bd.panel_bind(0.6, 0.92, 0.68)),
        ('back_l', 104, 177, tail_prof_b, bd.ribbon_bind(BP, {'l': CHAINS['coat_l']}, pin_bone='hips', pin_z=(0.88, 0.94))),
        ('back_r', 183, 256, tail_prof_b, bd.ribbon_bind(BP, {'r': CHAINS['coat_r']}, pin_bone='hips', pin_z=(0.88, 0.94)))):
    pan = ck.lathe(prof, seg=14, phi0=rad(a), phi1=rad(b), fn=tail_fn(prof))
    ck.solid(pan, 0.01)
    g = 'core' if nm.startswith('front') else 'coat'
    P('coat_tail', pan, 'Coat', bind=bind, group=g)
    hem = []
    for i in range(11):
        ph = rad(a + (b - a) * i / 10)
        r, z = prof[-1]
        x, y, zz = tail_fn(prof)(ph, len(prof) - 1, math.sin(ph) * r, -math.cos(ph) * r, z)
        hem.append(V((x * 1.03, y * 1.03, zz + 0.006)))
    P('coat_hem', ck.tube(hem, (0.011, 0.007), n=6, up=V((0, 0, 1))), 'CoatDark', bind=bind, group=g)

P('pelvis', ck.ellipsoid(V((0, 0.0, 0.89)), (0.145, 0.104, 0.1), u=16, v=8), 'Pants', bind='hips')

# ---------------------------------------------------------------- neck, head, hat
P('neck', ck.tube([V((0, 0.008, 1.40)), V((0, 0.006, 1.49)), V((0, 0.0, 1.58))], [0.062, 0.056, 0.052], n=14, cap0=None, cap1=None),
  'Skin', bind=chain('chest', 'neck', 'head', blend=0.035))
HS = 1.16
HC = V((0, -0.01, 1.655))
head, HSURF = an.head(HC, s=HS, jaw=1.1, chin=1.1, wide=1.0, u=28, v=18)
P('head', head, 'Skin', bind='head', group='head')
for bm, m in an.face(HC, HSURF, s=HS, eye_gap=0.045, eye_z=0.004, eye_size=0.98, brow_tilt=17, brow_z=0.043, nose=0.65, smirk=0.0):
    P('face', bm, m, bind='head', group='head')
# a thin scar across the bridge of the nose
sc = [an.on_face(HSURF, HC, x * HS, z * HS, back=0.0015)[0] for x, z in ((-0.03, 0.006), (-0.005, -0.004), (0.022, -0.016))]
P('scar', ck.tube(sc, (0.0025, 0.0018), n=5, up=V((0, -1, 0))), 'Scar', bind='head', group='head')

RX, RY, RZ = 0.098 * HS, 0.108 * HS, 0.128 * HS
CAPC = HC + V((0, 0.012, 0.012))


def cap_fn(un, p):
    keep = 1.0
    keep *= 1 - smooth(-0.15, -0.4, un.y) * smooth(0.6, 0.35, un.z)
    keep *= 1 - smooth(0.2, -0.1, un.z) * smooth(0.25, 0.0, un.y)
    keep *= 1 - smooth(-0.4, -0.65, un.z)
    return p * lerp(0.8, 1.0, keep)


P('hair_cap', ck.ellipsoid(CAPC, (RX * 1.06, RY * 1.07, RZ * 1.04), u=22, v=14, fn=cap_fn), 'Hair', bind='head', group='head')


def scalp(az, el, k=0.9):
    a, e = rad(az), rad(el)
    un = V((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    return un, CAPC + V((un.x * RX, un.y * RY, un.z * RZ)) * k


# long locks framing the face, swept-back clumps toward the tie, loose strands at the nape
LOCKS = [(-30, 42, (-0.45, -0.5, -0.8), 0.16, 0.05), (32, 40, (0.45, -0.5, -0.8), 0.15, 0.048),
         (-62, 20, (-0.3, -0.25, -1.0), 0.17, 0.045), (64, 20, (0.3, -0.25, -1.0), 0.16, 0.045),
         (8, 46, (0.2, -0.75, -0.5), 0.1, 0.045)]
for az, el, d, L, w in LOCKS:
    un, root = scalp(az, el)
    P('lock', an.spike(root, V(d), L, width=w, thick=0.018, bend=V((0, -0.01, -0.03)), up=un, n=6, segs=5), 'Hair', bind='head', group='head')
for az, el in ((60, 55), (-60, 55), (110, 35), (-110, 35), (150, 40), (-150, 40), (180, 55), (0, 70), (30, 66), (-30, 66)):
    un, root = scalp(az, el, 0.85)
    tie = V((0, 0.12, 1.725))
    d = (tie - root).normalized() + un * 0.35
    P('sweep', an.spike(root, d, min(0.16, (tie - root).length * 0.95), width=0.06, thick=0.022, up=un, n=6, segs=4), 'Hair', bind='head', group='head')

# the ponytail: tapered along its spring chain, tied with a red cord
pp = [BP[b][0] for b in CHAINS['pony']] + [BP[CHAINS['pony'][-1]][1]]
pts = []
for i in range(len(pp) - 1):
    for k in range(3):
        pts.append(pp[i].lerp(pp[i + 1], k / 3))
pts.append(pp[-1] + (pp[-1] - pp[-2]).normalized() * 0.06)
pony_bind = bd.ribbon_bind(BP, {'p': CHAINS['pony']}, pin_bone='head', pin_z=(1.69, 1.73), blend=0.07)
P('ponytail', ck.tube(pts, lambda t: (0.03 * (1 - t) ** 0.6 + 0.004, 0.036 * (1 - t) ** 0.6 + 0.004), n=8, cap0='round', cap1='point', twist=0.8),
  'Hair', bind=pony_bind, group='pony')
for k, (az, d) in enumerate(((20, (0.25, 0.3, -1)), (-20, (-0.25, 0.3, -1)))):
    P('pony_strand', an.spike(pp[1] + V((0.01 * (1 - 2 * k), 0, 0)), V(d), 0.3, width=0.024, thick=0.012, bend=V((0, 0.06, 0)), up=V((0, 1, 0)), n=6, segs=5),
      'Hair', bind=pony_bind, group='pony')
P('pony_tie', ck.torus(pp[0] + V((0, 0.012, -0.03)), 0.028, 0.009, seg=12, rseg=5, axis=(pp[1] - pp[0]).normalized()), 'HatCord', bind='head', group='head')

# the straw hat: a wide shallow cone with woven ridges, a cord band and chin cords
HAT_Y = HC.z + 0.088


def hat_fn(ph, j, x, y, z):
    r = math.hypot(x, y)
    return (x, y, z + 0.0035 * math.sin(r * 140) - 0.012 * smooth(0.2, 0.31, r))


hat = ck.lathe([(0.002, 0.185), (0.03, 0.172), (0.07, 0.14), (0.11, 0.104), (0.15, 0.072), (0.19, 0.045), (0.23, 0.024), (0.27, 0.008), (0.305, -0.004)],
               seg=36, fn=hat_fn)
ck.solid(hat, 0.012)
HAT_M = Matrix.Translation(V((0, -0.012, HAT_Y))) @ Matrix.Rotation(rad(7), 4, 'X') @ Matrix.Rotation(rad(-3), 4, 'Y')
P('hat', ck.xform(hat, HAT_M), 'Straw', bind='head', group='hat')
P('hat_rim', ck.xform(ck.torus(V((0, 0, -0.011)), 0.306, 0.0075, seg=36, rseg=5), HAT_M), 'Straw', bind='head', group='hat')
P('hat_band', ck.xform(ck.torus(V((0, 0, 0.098)), 0.112, 0.01, seg=24, rseg=5), HAT_M), 'HatCord', bind='head', group='hat')
for sx in (-1, 1):
    a = HAT_M @ V((sx * 0.1, 0.0, 0.0))
    b = HC + V((sx * 0.055, -0.04, -0.1))
    c = HC + V((0, -0.055, -0.145))
    P('chin_cord', ck.tube([a, a.lerp(b, 0.5) + V((sx * 0.01, 0, 0)), b, c], 0.0045, n=5), 'HatCord', bind='head', group='head')

# ---------------------------------------------------------------- scarf (team color)
SCARF_BIND = bd.ribbon_bind(BP, {'l': CHAINS['scarf_l'], 'r': CHAINS['scarf_r']}, width=0.04, pin_bone='chest', pin_z=(1.42, 1.455))
P('scarf_roll', ck.torus(V((0, 0.006, 1.468)), 0.074, 0.034, seg=22, rseg=8, axis=V((0, -0.22, 1)),
                         fn=lambda a, b: 1 + 0.12 * math.sin(3 * a) + 0.07 * math.sin(5 * a + 1)), 'Scarf', bind=chain('chest', 'neck', blend=0.03), group='scarf')
P('scarf_roll2', ck.torus(V((0.004, 0.0, 1.505)), 0.064, 0.026, seg=20, rseg=7, axis=V((0.05, -0.15, 1)),
                          fn=lambda a, b: 1 + 0.1 * math.sin(4 * a + 0.5)), 'Scarf', bind=chain('neck', 'head', blend=0.03), group='scarf')
for s in ('l', 'r'):
    names = CHAINS['scarf_' + s]
    cp = [BP[b][0] for b in names] + [BP[names[-1]][1]]
    rows = []
    for i in range(13):
        t = i / 12
        seg = min(int(t * 3), 2)
        u = t * 3 - seg
        c = cp[seg].lerp(cp[seg + 1], u)
        across = V((1, 0, 0))
        tw = rad(25 * t) * (1 if s == 'l' else -1)
        across = V((math.cos(tw), 0, math.sin(tw) * 0.3)).normalized()
        w = 0.046 * (1 - 0.25 * t)
        rows.append([c + across * lerp(-w, w, k / 3) + V((0, 0.012 * math.sin(k * 2.1 + t * 5), 0)) for k in range(4)])
    P('scarf_tail', ck.sheet(rows, thickness=0.012), 'Scarf', bind=SCARF_BIND, group='scarf')

# ---------------------------------------------------------------- arms
for s, sx in (('L', 1), ('R', -1)):
    def m(p):
        return V((p[0] * sx, p[1], p[2]))
    S_, E_, W_, H_ = m(J['shoulder']), m(J['elbow']), m(J['wrist']), m(J['hand'])
    up_dir = (E_ - S_).normalized()
    lo_dir = (W_ - E_).normalized()
    g = 'arm' + s
    sleeve = ck.tube([S_ + V((-0.012 * sx, 0, 0.045)), S_ + V((0.008 * sx, 0, -0.005)), S_.lerp(E_, 0.6), E_ + up_dir * 0.02, E_ + up_dir * 0.075],
                     [(0.064, 0.06), (0.076, 0.072), (0.08, 0.074), (0.088, 0.08), (0.094, 0.086)], n=16, cap0='round', cap1=None)
    P('sleeve', sleeve, 'Coat', bind=chain('shoulder.' + s, 'upper_arm.' + s, 'forearm.' + s, blend=0.05), group=g)
    P('sleeve_hem', ck.torus(E_ + up_dir * 0.072, 0.09, 0.009, seg=16, rseg=5, axis=up_dir), 'CoatDark', bind=chain('upper_arm.' + s, 'forearm.' + s, blend=0.04), group=g)
    P('forearm', ck.tube([E_ - lo_dir * 0.03, E_.lerp(W_, 0.4), W_ + lo_dir * 0.01], [0.048, 0.046, 0.038], n=12, cap0=None, cap1='flat'), 'Wrap',
      bind=chain('upper_arm.' + s, 'forearm.' + s, 'hand.' + s, blend=0.03), group=g)
    for k in range(4):
        t = 0.2 + 0.22 * k
        P('wrap_line', ck.torus(E_.lerp(W_, t), lerp(0.048, 0.041, t), 0.004, seg=12, rseg=4,
                                axis=(lo_dir + V((0, 0.3 * (1 if k % 2 else -1), 0))).normalized()), 'ShinWrap', bind='forearm.' + s, group=g)
    if s == 'R':
        P('shoulder_cap', ck.ellipsoid(S_ + V((0.004 * sx, 0, 0.01)), (0.07, 0.068, 0.062), u=14, v=10), 'Coat',
          bind=[('shoulder.R', 0.6), ('upper_arm.R', 0.4)], group=g)
        for bm, mt in an.hand('R', W_ + lo_dir * 0.006, H_ - W_, s=1.22, pose='grip', palm_mat='Leather', finger_mat='Skin', palm_in=V((1, 0, 0))):
            P('hand', bm, mt, bind='hand.R', group=g)
    else:
        for bm, mt in an.hand('L', W_ + lo_dir * 0.006, H_ - W_, s=1.22, pose='grip', palm_mat='Leather', finger_mat='Skin', palm_in=V((-1, 0, 0))):
            P('hand', bm, mt, bind='hand.L', group=g)
        # the lacquered shoulder plate: two curved lames over the upper arm, gold-rimmed, laced red
        out = (V((1, 0, 0)) - up_dir * up_dir.x).normalized()
        side_ = up_dir.cross(out).normalized()
        sp = [('shoulder.L', 0.4), ('upper_arm.L', 0.6)]
        for k, (u0, u1, r) in enumerate(((-0.28, 0.16, 0.1), (0.08, 0.42, 0.112))):
            rows = []
            for i in range(6):
                u = lerp(u0, u1, i / 5)
                c = S_ + (E_ - S_) * u + V((0, 0, 0.02)) + out * (0.03 * (i / 5) + 0.012 * k)
                rr = r + 0.02 * (i / 5)
                rows.append([c + (out * math.cos(rad(th)) + side_ * math.sin(rad(th))) * rr for th in [lerp(-58, 58, j / 8) for j in range(9)]])
            P('sode', ck.sheet(rows, thickness=0.014), 'Plate', bind=sp, group=g, sharp=50)
            rim = [rows[-1][j] + up_dir * 0.004 for j in range(9)]
            P('sode_rim', ck.tube(rim, 0.0075, n=5), 'Gold', bind=sp, group=g)
            for j in (2, 4, 6):
                P('sode_lace', ck.ellipsoid(rows[2][j] + (rows[2][j] - (S_ + (E_ - S_) * lerp(u0, u1, 0.4))).normalized() * 0.01, (0.008, 0.008, 0.008), u=6, v=4),
                  'HatCord', bind=sp, group=g)

# ---------------------------------------------------------------- the katana (in the right hand)
TSUBA = GRIP + BAX * 0.062
POMMEL = GRIP - BAX * 0.16
BLADE_L = 0.92
P('tsuba', ck.xform(ck.ellipsoid(V(), (0.046, 0.04, 0.007), u=16, v=6), Matrix.Translation(TSUBA) @ V((0, 0, 1)).rotation_difference(BAX).to_matrix().to_4x4()),
  'Gold', bind='weapon', group='sword', sharp=50)
P('habaki', ck.tube([TSUBA + BAX * 0.004, TSUBA + BAX * 0.03], [(0.013, 0.02), (0.011, 0.018)], n=8, up=EDGE, cap0='flat', cap1='flat'), 'Gold', bind='weapon', group='sword')
P('grip', ck.tube([POMMEL, GRIP, TSUBA - BAX * 0.004], [(0.016, 0.019), (0.017, 0.02), (0.016, 0.019)], n=10, up=EDGE, cap0='flat', cap1='flat'), 'Wrap', bind='weapon', group='sword')
for k in range(7):
    t = (k + 0.5) / 7
    P('grip_wrap', ck.torus(POMMEL.lerp(TSUBA, t), 0.019, 0.0045, seg=10, rseg=4, axis=(BAX + EDGE * (0.35 if k % 2 else -0.35)).normalized()),
      'Leather', bind='weapon', group='sword')
P('pommel', ck.tube([POMMEL - BAX * 0.012, POMMEL + BAX * 0.004], [(0.018, 0.021), (0.018, 0.021)], n=10, up=EDGE, cap0='round', cap1='flat'), 'Gold', bind='weapon', group='sword')
P('tassel', ck.tube([POMMEL - BAX * 0.014, POMMEL - BAX * 0.03 + EDGE * 0.03, POMMEL - BAX * 0.035 + EDGE * 0.09], [0.006, 0.006, 0.011], n=5, cap1='point'),
  'HatCord', bind='weapon', group='sword')
# blade: a slim wedge curving away from the edge, a bright edge strip, an angled point
BACK = -EDGE
spine = []
for i in range(16):
    t = i / 15
    spine.append(TSUBA + BAX * (0.03 + BLADE_L * t) + BACK * (0.03 * t * t))
w0 = 0.025
P('blade', ck.tube(spine, lambda t: (w0 * (1 - 0.25 * t) if t < 0.93 else w0 * 0.75 * (1 - (t - 0.93) / 0.07 * 0.85), 0.0065 * (1 - 0.4 * t)),
                   n=8, p=1.6, up=EDGE, cap0='flat', cap1='point'), 'Steel', bind='weapon', group='sword', sharp=35)
edge = [p + EDGE * (w0 * (1 - 0.25 * (i / 15)) * 0.86) for i, p in enumerate(spine[:-1])]
P('edge', ck.tube(edge, (0.0034, 0.0036), n=5, up=EDGE, cap0='flat', cap1='point'), 'Edge', bind='weapon', group='sword')

# the sheath at the left hip, mouth forward and up, tip back and down, through the sash
SUP = (V((0, 0, 1)) - SDIR * SDIR.z).normalized()
sh = [MOUTH + SDIR * (0.98 * i / 14) + SUP * (0.03 * (i / 14) ** 2) for i in range(15)]
P('sheath', ck.tube(sh, (0.026, 0.017), n=10, up=SUP, cap0='flat', cap1='round'), 'Sheath', bind='sheath', group='sheath', sharp=60)
for t, r in ((0.0, 0.03), (0.22, 0.029)):
    P('sheath_ring', ck.tube([sh[0].lerp(sh[-1], t) - SDIR * 0.012, sh[0].lerp(sh[-1], t) + SDIR * 0.02], [(r, r * 0.7), (r, r * 0.7)], n=10, up=SUP, cap0='flat', cap1='flat'),
      'Gold', bind='sheath', group='sheath')
P('kojiri', ck.tube([sh[-2], sh[-1] + SDIR * 0.03], [(0.027, 0.019), (0.022, 0.016)], n=10, up=SUP, cap0='flat', cap1='round'), 'Gold', bind='sheath', group='sheath')
P('sageo', ck.tube([sh[3] + SUP * 0.02, sh[3] + SUP * 0.05 + V((-0.03, 0, 0)), V((0.12, -0.08, 0.965)), V((0.06, -0.12, 0.95))], 0.0055, n=5), 'HatCord', bind='sheath', group='sheath')

# ---------------------------------------------------------------- legs: wide trousers, shin wraps, low boots
for s, sx in (('L', 1), ('R', -1)):
    def m(p):
        return V((p[0] * sx, p[1], p[2]))
    H_, K_, A_ = m(J['hip']), m(J['knee']), m(J['ankle'])
    g = 'leg' + s
    pants = ck.tube([H_ + V((0, 0, 0.045)), H_, H_.lerp(K_, 0.5), K_, V((A_.x, A_.y - 0.006, 0.42))],
                    [0.088, 0.095, 0.098, 0.088, 0.072], n=18, cap0='round', cap1=None)
    P('pants', pants, 'Pants', bind=chain('hips', 'thigh.' + s, 'shin.' + s, blend=0.075), group=g)
    P('shin_wrap', ck.tube([V((A_.x, A_.y - 0.006, 0.45)), V((A_.x, A_.y - 0.004, 0.32)), V((A_.x, A_.y, 0.18))], [0.066, 0.06, 0.052], n=14, cap0='flat', cap1=None),
      'ShinWrap', bind='shin.' + s, group=g)
    for k in range(5):
        z = 0.43 - 0.055 * k
        P('shin_line', ck.torus(V((A_.x, A_.y - 0.005, z)), lerp(0.067, 0.054, k / 4), 0.004, seg=12, rseg=4,
                                axis=V((0.25 * (1 if k % 2 else -1), 0, 1)).normalized()), 'Wrap', bind='shin.' + s, group=g)
    fb = bd.foot_bind(BP, s)
    for bm, mt in an.boot(s, A_, top=0.21, s=1.04, toe_len=0.19, mat='Boot', sole='Sole', cuff=None, strap_mat='Leather'):
        P('boot', bm, mt, bind=fb, group=g)

body, TRIS, TOP = ck.assemble('ExiledBlade', rig, HEIGHT)

if OPTS['skip_anim']:
    if OPTS['out']:
        ck.export(rig, body, OPTS['out'])
    print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
    raise SystemExit

# ---------------------------------------------------------------- motion
SCARF_COLL = bd.CAPSULES + [('sphere', 'head', (0, 0.0, 1.66), 0.14)]


def cloth(drag=0.03, stiff=0.04, damp=0.08, flutter=None):
    R = ck.Rig(rig)
    out = []
    for i, s in enumerate(('l', 'r')):
        out.append(ck.Chain(R, CHAINS['scarf_' + s], stiff=stiff * 0.8, damp=damp, drag=drag, falloff=0.6, colliders=SCARF_COLL,
                            planes=bd.BACK_PLANES, flutter=flutter, seed=1.3 + 2.1 * i))
        out.append(ck.Chain(R, CHAINS['coat_' + s], stiff=stiff * 1.6, damp=damp, drag=drag * 0.6, falloff=0.4, colliders=bd.CAPSULES,
                            planes=bd.FLOOR, flutter=(flutter[0] * 0.3, flutter[1]) if flutter else None, seed=0.4 + i))
    out.append(ck.Chain(R, CHAINS['pony'], stiff=stiff * 1.2, damp=damp, drag=drag * 0.7, falloff=0.5, colliders=SCARF_COLL,
                        planes=bd.BACK_PLANES, flutter=(flutter[0] * 0.5, flutter[1]) if flutter else None, seed=2.2))
    return out


arm, bend, clav, side = mo.arm, mo.bend, mo.clav, mo.side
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

ck.bake_clip(rig, 'Idle', IDLE_N, idle_fn, loop=True, chains=cloth())
ck.bake_clip(rig, 'Run', RUN_N, run_fn, loop=True, velocity=(0, -RUN_SPEED, 0), chains=cloth(drag=0.025, stiff=0.01, damp=0.03, flutter=(16.0, RUN_N / 30)))
ck.bake_clip(rig, 'Attack', 24, lambda f: mo.split(ATTACK(f)), chains=cloth())
ck.bake_clip(rig, 'Cast', 20, lambda f: mo.split(CAST(f)), chains=cloth())
ck.bake_clip(rig, 'Dash', 12, lambda f: mo.split(DASH(f)), velocity=(0, -9.0, 0), chains=cloth(drag=0.03, stiff=0.01, damp=0.03, flutter=(16.0, 0.4)))
ck.bake_clip(rig, 'Death', 40, lambda f: mo.split(DEATH(f)), chains=cloth(), ground=GROUND)

if OPTS['out']:
    ck.export(rig, body, OPTS['out'])
if OPTS['blend']:
    ck.save_blend(OPTS['blend'])
print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
