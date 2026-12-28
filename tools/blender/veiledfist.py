"""
The Veiled Fist: a bare-chested monk with a sculpted torso, a team-colored blindfold whose two
tails stream behind, a topknot in a gold ring, prayer beads, wrapped fists with ember-hot
knuckles, a dark sash with a front flap, loose trousers gathered into shin wraps, wrapped feet.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/veiledfist.py -- \
      --out public/models/veiledfist.glb --blend art/veiledfist.blend

Game spec (src/client/three/gltfChampion.ts): fileHeight 1.94, Attack (a straight punch) lands
at frame 9, Cast (a kick) at frame 9, runSpeed 345, team material 'Band'. Dash holds its last
frame through the leaps.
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

HEIGHT = 1.94
RUN_SPEED = 345 * HEIGHT / 170

# ---------------------------------------------------------------- palette
ck.material('Skin', '#c99c7c', rough=0.55)
ck.material('MonkHair', '#3a3431', rough=0.45, spec=0.55)
ck.material('Band', '#d8453f', rough=0.8)
ck.material('Brow', '#2e2826')
ck.material('Mouth', '#8a5145')
ck.material('Bead', '#9e6147', rough=0.35, spec=0.6)
ck.material('MonkGold', '#e6c26c', rough=0.35, spec=0.7)
ck.material('MonkWrap', '#ede6d6', rough=0.85)
ck.material('WrapLine', '#b9ae98', rough=0.85)
ck.material('Ember', '#ffa95a', rough=0.4, emit=0.9)
ck.material('MonkSash', '#3e3743', rough=0.8)
ck.material('MonkPants', '#656a7a', rough=0.85)
ck.material('Sole', '#8f8573', rough=0.9)

# ---------------------------------------------------------------- skeleton: Exiled Blade's, broader in the shoulders
J = dict(hips=(0, 0, 0.92), spine=(0, 0, 1.04), chest=(0, 0, 1.18), neck=(0, 0, 1.43),
         head=(0, -0.004, 1.52), crown=(0, -0.004, 1.92),
         clav=(0.035, -0.012, 1.405), shoulder=(0.215, 0.0, 1.4), elbow=(0.305, 0.012, 1.128),
         wrist=(0.365, -0.03, 0.895), hand=(0.39, -0.05, 0.735),
         hip=(0.095, 0, 0.92), knee=(0.1, -0.012, 0.52), ankle=(0.1, 0.0, 0.1),
         ball=(0.1, -0.13, 0.03), toe=(0.1, -0.205, 0.03))
BONES = ck.humanoid(J)
CHAINS = {}


def add_chain(name, pts, parent):
    names = ['%s.%d' % (name, i) for i in range(len(pts) - 1)]
    for i in range(len(names)):
        BONES.append((names[i], pts[i], pts[i + 1], parent if i == 0 else names[i - 1]))
    CHAINS[name] = names


HS = 1.16
HC = V((0, -0.01, 1.655))
BAND_Z = HC.z + 0.006
for s, sx in (('l', 1), ('r', -1)):
    add_chain('band_' + s, [(sx * 0.02, 0.135, BAND_Z + 0.01), (sx * 0.04, 0.18, BAND_Z - 0.1), (sx * 0.055, 0.21, BAND_Z - 0.22),
                            (sx * 0.065, 0.23, BAND_Z - 0.34)], 'head')
add_chain('flap', [(0, -0.13, 0.94), (0, -0.155, 0.78), (0, -0.165, 0.62)], 'hips')
rig = ck.armature('VeiledFist', BONES)
BP = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}
chain = bd.chain


def P(name, bm, mat=None, bind='chest', group='core', **kw):
    return ck.part(name, bm, mat, bind=bind, group=group, **kw)


# ---------------------------------------------------------------- the bare torso, carved
TORSO = [  # z, half width, half depth, centre y
    (0.88, 0.142, 0.104, 0.0), (0.95, 0.144, 0.102, 0.0), (1.02, 0.138, 0.096, 0.0),
    (1.10, 0.152, 0.1, -0.004), (1.18, 0.178, 0.11, -0.008), (1.26, 0.2, 0.12, -0.012),
    (1.33, 0.21, 0.122, -0.01), (1.38, 0.204, 0.112, -0.005), (1.415, 0.178, 0.1, 0.0),
    (1.445, 0.13, 0.084, 0.004), (1.468, 0.074, 0.064, 0.006)]


def resample(rows, k=3):
    """Catmull-Rom through the rows, k pieces between each pair, for smooth muscle detail."""
    out = []
    n = len(rows)
    for i in range(n - 1):
        p0, p1, p2, p3 = rows[max(i - 1, 0)], rows[i], rows[i + 1], rows[min(i + 2, n - 1)]
        for j in range(k):
            t = j / k
            out.append(tuple(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3)
                             for a, b, c, d in zip(p0, p1, p2, p3)))
    out.append(rows[-1])
    return out


def torso_shape(p):
    x, y, z = p
    ax = abs(x)
    front = smooth(0.0, -0.035, y)
    back = smooth(0.0, 0.035, y)
    pec = 0.021 * gauss(ax - 0.088, 0.055) * smooth(1.215, 1.285, z) * (1 - smooth(1.33, 1.43, z))
    sternum = 0.008 * gauss(x, 0.013) * smooth(1.17, 1.24, z) * (1 - smooth(1.37, 1.43, z))
    abdo = sum(0.0065 * gauss(z - zc, 0.022) * gauss(ax - 0.037, 0.022) for zc in (1.165, 1.1, 1.035))
    alba = 0.0045 * gauss(x, 0.009) * smooth(0.97, 1.0, z) * (1 - smooth(1.17, 1.22, z))
    obl = 0.006 * gauss(ax - 0.118, 0.03) * gauss(z - 1.02, 0.06)
    serr = sum(0.003 * gauss(z - zc, 0.014) * gauss(ax - 0.16, 0.02) for zc in (1.16, 1.2, 1.24))
    lat = 0.013 * gauss(ax - 0.125, 0.05) * gauss(z - 1.24, 0.08)
    scap = 0.009 * gauss(ax - 0.085, 0.04) * gauss(z - 1.34, 0.05)
    groove = 0.007 * gauss(x, 0.014) * smooth(1.0, 1.1, z) * (1 - smooth(1.38, 1.44, z))
    y -= front * (pec + abdo + obl + serr - sternum - alba)
    y += back * (lat + scap - groove)
    return V((x, y, z))


rows = resample(TORSO, 3)
torso = ck.loft([ck.ring(V((0, cy, z)), V((1, 0, 0)), V((0, 1, 0)), rx, ry, 44, p=2.25) for z, rx, ry, cy in rows],
                pole0=V((0, 0, 0.875)), pole1=V((0, 0.006, 1.472)))
ck.deform(torso, torso_shape)
TS = an.Surface(torso)
torso_bind = bd.torso_bind(BP)
P('torso', torso, 'Skin', bind=torso_bind)
# the trapezius: a ridge of muscle from the neck down to each shoulder
for sx in (-1, 1):
    P('trap', ck.tube([V((sx * 0.04, 0.03, 1.47)), V((sx * 0.1, 0.035, 1.44)), V((sx * 0.165, 0.02, 1.415))], [(0.034, 0.03), (0.03, 0.03), (0.018, 0.02)],
                      n=10, cap0='round', cap1='round'), 'Skin', bind=torso_bind)
P('neck', ck.tube([V((0, 0.006, 1.40)), V((0, 0.006, 1.49)), V((0, 0.0, 1.58))], [0.07, 0.064, 0.056], n=16, cap0=None, cap1=None),
  'Skin', bind=chain('chest', 'neck', 'head', blend=0.035))

# prayer beads: a loop round the neck, hanging low on the chest, with a gold bead and a tassel
beads = []
NB = 44
for i in range(NB):
    a = 2 * PI * i / NB
    drop = 0.17 * (0.5 + 0.5 * math.cos(a)) ** 2
    p = V((math.sin(a) * 0.105, -math.cos(a) * 0.09 + 0.01, 1.462 - drop))
    loc = TS.nearest(p)[0]
    nrm = (loc - V((0, 0, loc.z))).normalized()
    beads.append(loc + nrm * 0.011 + V((0, 0, 0.003)))
for i, b in enumerate(beads):
    if i == 0:
        continue
    P('bead', ck.ellipsoid(b, (0.012, 0.012, 0.012), u=8, v=6), 'Bead', bind='chest', group='core')
P('bead_big', ck.ellipsoid(beads[0] + V((0, -0.004, -0.004)), (0.022, 0.02, 0.022), u=12, v=8), 'MonkGold', bind='chest')
P('bead_tassel', ck.tube([beads[0] + V((0, -0.01, -0.02)), beads[0] + V((0, -0.016, -0.05)), beads[0] + V((0, -0.018, -0.085))], [0.008, 0.01, 0.014], n=6, cap1='point'),
  'Band', bind='chest')

# ---------------------------------------------------------------- head: strong jaw, blindfold, topknot
head, HSURF = an.head(HC, s=HS, jaw=1.22, chin=1.12, wide=1.04, u=28, v=18)
P('head', head, 'Skin', bind='head', group='head')
for bm, m in an.face(HC, HSURF, s=HS, eye_gap=0.045, eye_z=0.004, eye_size=0.95, brow_tilt=-6, brow_z=0.046, nose=0.7, smirk=0.0):
    if m in ('EyeWhite', 'Eye', 'Brow'):
        continue  # the blindfold covers the eyes; bare brows above it read as closed eyes
    P('face', bm, m, bind='head', group='head')

# blindfold: measured round the head at eye level, kept convex over the sockets and nose bridge
NBAND = 40
radii, dirs = [], []
for i in range(NBAND):
    a = 2 * PI * i / NBAND
    d = V((math.sin(a), -math.cos(a), 0))
    z = BAND_Z + 0.012 * (0.5 - 0.5 * math.cos(a))
    best = 0
    for dz in (-0.022, 0.0, 0.022):
        hit = HSURF.ray(V((HC.x, HC.y, z + dz)) + d * 0.4, -d)
        if hit[0] is not None:
            best = max(best, (hit[0] - V((HC.x, HC.y, z + dz))).length)
    radii.append(best)
    dirs.append((d, z))
radii = [max(radii[(i + k) % NBAND] for k in (-2, -1, 0, 1, 2)) for i in range(NBAND)]
bpath = [V((HC.x, HC.y, z)) + d * (r + 0.012) for (d, z), r in zip(dirs, radii)]
bnrm = [d for d, z in dirs]
P('blindfold', an.band(bpath, bnrm, 0.05, 0.012), 'Band', bind='head', group='head')
KNOT = V((0, 0.13, BAND_Z + 0.012))
P('band_knot', ck.ellipsoid(KNOT, (0.03, 0.022, 0.026), u=12, v=8), 'Band', bind='head', group='head')
for sx in (-1, 1):
    P('band_loop', ck.torus(KNOT + V((sx * 0.032, 0.008, 0.008)), 0.022, 0.008, seg=12, rseg=5, axis=V((0, 1, 0.2))), 'Band', bind='head', group='head')
BAND_BIND = bd.ribbon_bind(BP, {'l': CHAINS['band_l'], 'r': CHAINS['band_r']}, width=0.02, pin_bone='head', pin_z=(BAND_Z - 0.01, BAND_Z + 0.01), blend=0.06)
for s in ('l', 'r'):
    names = CHAINS['band_' + s]
    cp = [BP[b][0] for b in names] + [BP[names[-1]][1]]
    rows_ = []
    for i in range(13):
        t = i / 12
        seg = min(int(t * 3), 2)
        c = cp[seg].lerp(cp[seg + 1], t * 3 - seg)
        tw = rad(30 * t) * (1 if s == 'l' else -1)
        across = V((math.cos(tw), 0, math.sin(tw) * 0.3)).normalized()
        w = 0.024 * (1 - 0.2 * t)
        rows_.append([c + across * lerp(-w, w, k / 3) + V((0, 0.006 * math.sin(k * 2.1 + t * 6), 0)) for k in range(4)])
    # a forked, notched end
    rows_[-1] = [p + V((0, 0, 0.025 * (1 - abs(k / 3 * 2 - 1)))) for k, p in enumerate(rows_[-1])]
    P('band_tail', ck.sheet(rows_, thickness=0.009), 'Band', bind=BAND_BIND, group='band')

# close-cropped hair above the band, and the topknot
RX, RY, RZ = 0.098 * HS, 0.108 * HS, 0.128 * HS
CAPC = HC + V((0, 0.012, 0.012))


def cap_fn(un, p):
    keep = 1.0
    keep *= 1 - smooth(-0.1, -0.35, un.y) * smooth(0.62, 0.4, un.z)          # forehead
    keep *= 1 - smooth(0.28, 0.12, un.z)                                       # above the band all round
    return p * lerp(0.86, 1.0, keep)


P('hair_cap', ck.ellipsoid(CAPC, (RX * 1.045, RY * 1.05, RZ * 1.03), u=22, v=14, fn=cap_fn), 'MonkHair', bind='head', group='head')
BUN = CAPC + V((0, 0.04, RZ * 0.98))
P('bun', ck.ellipsoid(BUN, (0.044, 0.042, 0.048), u=14, v=10, fn=lambda un, p: p + V((0, 0, 0.004 * math.sin(un.x * 9 + un.y * 7)))), 'MonkHair', bind='head', group='head')
P('bun_ring', ck.torus(BUN + V((0, 0.0, -0.022)), 0.038, 0.01, seg=16, rseg=5, axis=V((0, 0.2, 1))), 'MonkGold', bind='head', group='head')
P('bun_tuft', an.spike(BUN + V((0, 0.005, 0.03)), V((0, 0.45, 1)), 0.1, width=0.04, thick=0.018, bend=V((0, 0.03, -0.01)), up=V((0, -1, 0.3)), n=6, segs=5),
  'MonkHair', bind='head', group='head')
for k, az in enumerate((-40, 40, 180)):
    a = rad(az)
    root = CAPC + V((math.sin(a) * RX * 0.8, -math.cos(a) * RY * 0.8, RZ * 0.55))
    d = (BUN - root).normalized()
    P('hair_sweep', an.spike(root, d, (BUN - root).length * 0.9, width=0.05, thick=0.014, up=(root - CAPC).normalized(), n=6, segs=4), 'MonkHair', bind='head', group='head')

# ---------------------------------------------------------------- arms: deltoids, biceps, wrapped forearms and fists
for s, sx in (('L', 1), ('R', -1)):
    def m(p):
        return V((p[0] * sx, p[1], p[2]))
    S_, E_, W_, H_ = m(J['shoulder']), m(J['elbow']), m(J['wrist']), m(J['hand'])
    up_dir = (E_ - S_).normalized()
    lo_dir = (W_ - E_).normalized()
    g = 'arm' + s
    fwd = V((0, -1, 0))

    def bicep(t, th, x, y, up=up_dir):
        # a bulge on the front of the upper arm, a lighter one behind for the triceps
        k = 1 + 0.12 * gauss(t - 0.45, 0.18) * max(0.0, -math.sin(th)) + 0.07 * gauss(t - 0.35, 0.2) * max(0.0, math.sin(th))
        return (x * k, y * k)
    P('upper_arm', ck.tube([S_ + V((-0.01 * sx, 0, 0.02)), S_.lerp(E_, 0.3), S_.lerp(E_, 0.62), E_, E_ + lo_dir * 0.03],
                           [0.066, 0.064, 0.058, 0.046, 0.046], n=16, up=fwd, cap0='round', cap1=None, fn=bicep),
      'Skin', bind=chain('shoulder.' + s, 'upper_arm.' + s, 'forearm.' + s, blend=0.045), group=g)
    P('deltoid', ck.ellipsoid(S_ + V((0.012 * sx, 0.0, 0.0)) + up_dir * 0.035, (0.074, 0.078, 0.072), u=16, v=12,
                              fn=lambda un, p: p + up_dir * 0.025 * max(0.0, un.dot(up_dir))),
      'Skin', bind=[('shoulder.' + s, 0.4), ('upper_arm.' + s, 0.6)], group=g)
    P('arm_cuff', ck.torus(S_.lerp(E_, 0.78), 0.052, 0.009, seg=16, rseg=5, axis=up_dir), 'MonkGold', bind='upper_arm.' + s, group=g)
    P('forearm', ck.tube([E_ - lo_dir * 0.02, E_.lerp(W_, 0.3), E_.lerp(W_, 0.7), W_ + lo_dir * 0.01], [0.05, 0.05, 0.042, 0.036], n=14, cap0=None, cap1='flat'),
      'Skin', bind=chain('upper_arm.' + s, 'forearm.' + s, 'hand.' + s, blend=0.03), group=g)
    P('forearm_wrap', ck.tube([E_.lerp(W_, 0.42), E_.lerp(W_, 0.75), W_ + lo_dir * 0.02], [0.05, 0.045, 0.041], n=14, cap0='flat', cap1='flat'),
      'MonkWrap', bind=chain('forearm.' + s, 'hand.' + s, blend=0.03), group=g)
    for k in range(5):
        t = 0.46 + 0.12 * k
        P('wrap_line', ck.torus(E_.lerp(W_, t), lerp(0.05, 0.043, (t - 0.42) / 0.6), 0.0038, seg=12, rseg=4,
                                axis=(lo_dir + V((0, 0.32 * (1 if k % 2 else -1), 0))).normalized()), 'WrapLine', bind='forearm.' + s, group=g)
    palm_in = V((1, 0, 0)) if s == 'R' else V((-1, 0, 0))
    for bm, mt in an.hand(s, W_ + lo_dir * 0.006, H_ - W_, s=1.3, pose='fist', palm_mat='MonkWrap', finger_mat='MonkWrap', studs='Ember', palm_in=palm_in):
        P('hand', bm, mt, bind='hand.' + s, group=g)
    if s == 'L':
        # a second string of beads round the left wrist
        n_ = 12
        ax = lo_dir
        u_ = ax.cross(V((0, 0, 1))).normalized()
        v_ = ax.cross(u_).normalized()
        c = E_.lerp(W_, 0.36)
        for i in range(n_):
            a = 2 * PI * i / n_
            P('wrist_bead', ck.ellipsoid(c + (u_ * math.cos(a) + v_ * math.sin(a)) * 0.056, (0.011, 0.011, 0.011), u=6, v=4), 'Bead', bind='forearm.L', group=g)

# ---------------------------------------------------------------- waist: sash, knot, front flap
bp_, bn_ = an.superellipse_path(0.985, 0.152, 0.11, n=32, p=2.4)
P('sash', an.band(bp_, bn_, 0.095, 0.014), 'MonkSash', bind='hips')
for zz in (0.94, 1.03):
    bpx, bnx = an.superellipse_path(zz, 0.158, 0.116, n=32, p=2.4)
    P('sash_trim', an.band(bpx, bnx, 0.01, 0.012), 'MonkGold', bind='hips')
P('sash_knot', ck.ellipsoid(V((0.0, -0.128, 0.985)), (0.035, 0.018, 0.03), u=12, v=8), 'MonkSash', bind='hips')
P('sash_disc', ck.xform(ck.ellipsoid(V(), (0.026, 0.026, 0.008), u=14, v=6), Matrix.Translation(V((0, -0.147, 0.985))) @ Matrix.Rotation(rad(90), 4, 'X')),
  'MonkGold', bind='hips')
names = CHAINS['flap']
cp = [BP[b][0] for b in names] + [BP[names[-1]][1]]
rows_ = []
for i in range(9):
    t = i / 8
    seg = min(int(t * 2), 1)
    c = cp[seg].lerp(cp[seg + 1], t * 2 - seg)
    w = lerp(0.07, 0.085, t)
    rows_.append([c + V((lerp(-w, w, k / 4), 0.006 * math.sin(k * 1.7) * t, 0)) for k in range(5)])
rows_[-1] = [p + V((0, 0, 0.03 * (1 - abs(k / 4 * 2 - 1)) - 0.02)) for k, p in enumerate(rows_[-1])]
FLAP_BIND = bd.ribbon_bind(BP, {'f': names}, pin_bone='hips', pin_z=(0.92, 0.95), blend=0.07)
P('flap', ck.sheet(rows_, thickness=0.01), 'MonkSash', bind=FLAP_BIND, group='flap')
P('flap_hem', ck.tube([p + V((0, -0.007, 0.004)) for p in rows_[-1]], 0.0075, n=5), 'MonkGold', bind=FLAP_BIND, group='flap')

# ---------------------------------------------------------------- legs: loose trousers, shin wraps, wrapped feet
P('pelvis', ck.ellipsoid(V((0, 0.0, 0.89)), (0.15, 0.108, 0.1), u=16, v=8), 'MonkPants', bind='hips')
for s, sx in (('L', 1), ('R', -1)):
    def m(p):
        return V((p[0] * sx, p[1], p[2]))
    H_, K_, A_ = m(J['hip']), m(J['knee']), m(J['ankle'])
    g = 'leg' + s

    def folds(t, th, x, y):
        k = 1 + 0.035 * math.sin(th * 5 + t * 7) * smooth(0.1, 0.5, t)
        return (x * k, y * k)
    pants = ck.tube([H_ + V((0, 0, 0.045)), H_, H_.lerp(K_, 0.5), K_, V((A_.x, A_.y - 0.008, 0.4)), V((A_.x, A_.y - 0.006, 0.33))],
                    [0.092, 0.1, 0.108, 0.104, 0.09, 0.07], n=18, cap0='round', cap1=None, fn=folds)
    P('pants', pants, 'MonkPants', bind=chain('hips', 'thigh.' + s, 'shin.' + s, blend=0.075), group=g)
    P('shin_wrap', ck.tube([V((A_.x, A_.y - 0.006, 0.38)), V((A_.x, A_.y - 0.004, 0.27)), V((A_.x, A_.y, 0.16))], [0.07, 0.058, 0.05], n=14, cap0='flat', cap1=None),
      'MonkWrap', bind='shin.' + s, group=g)
    for k in range(4):
        z = 0.355 - 0.055 * k
        P('shin_line', ck.torus(V((A_.x, A_.y - 0.005, z)), lerp(0.068, 0.054, k / 3), 0.0038, seg=12, rseg=4,
                                axis=V((0.28 * (1 if k % 2 else -1), 0, 1)).normalized()), 'WrapLine', bind='shin.' + s, group=g)
    fb = bd.foot_bind(BP, s)
    for bm, mt in an.boot(s, A_, top=0.18, s=1.02, toe_len=0.18, mat='MonkWrap', sole='Sole', cuff=None, strap_mat='WrapLine'):
        P('foot', bm, mt, bind=fb, group=g)

body, TRIS, TOP = ck.assemble('VeiledFist', rig, HEIGHT)

if OPTS['skip_anim']:
    if OPTS['out']:
        ck.export(rig, body, OPTS['out'])
    print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
    raise SystemExit

# ---------------------------------------------------------------- motion
BAND_COLL = bd.CAPSULES + [('sphere', 'head', (0, 0.0, 1.66), 0.135)]


def cloth(drag=0.03, stiff=0.04, damp=0.08, flutter=None):
    R = ck.Rig(rig)
    out = []
    for i, s in enumerate(('l', 'r')):
        out.append(ck.Chain(R, CHAINS['band_' + s], stiff=stiff * 0.7, damp=damp, drag=drag, falloff=0.6, colliders=BAND_COLL,
                            planes=bd.BACK_PLANES, flutter=flutter, seed=1.1 + 1.9 * i))
    out.append(ck.Chain(R, CHAINS['flap'], stiff=stiff * 1.6, damp=damp, drag=drag * 0.6, falloff=0.4, colliders=bd.CAPSULES,
                        planes=[('hips', (0, -0.15, 0.9), (0, -1, 0), 0.0), (None, None, None, 0.02)],
                        flutter=(flutter[0] * 0.3, flutter[1]) if flutter else None, seed=0.6))
    return out


arm, bend, clav, side = mo.arm, mo.bend, mo.clav, mo.side
# a ready stance: left foot forward, weight low, left fist up in guard, right fist chambered at the ribs
IDLE = mo.pose(None,
               at_hips=(0.0, 0.01, -0.075), hips=(4, 0, -16), spine=(3, 0, 4), chest=(4, 0, 6), neck=(-2, 0, 2), head=(0, 0, 6),
               shoulder_L=clav('L', 2, 6), shoulder_R=clav('R', 0, -2),
               upper_arm_L=arm('L', 46, 10, 22), forearm_L=bend('L', 96), hand_L=bend('L', -6, 0),
               upper_arm_R=arm('R', 14, 14, 16), forearm_R=bend('R', 118), hand_R=bend('R', -10, 0),
               leg_L=(0.17, -0.1, 0.1, 0, 0, 14), leg_R=(-0.16, 0.1, 0.1, 0, 0, -30))
LAG = {'forearm.L': 0.7, 'forearm.R': 0.7, 'hand.L': 1.2, 'hand.R': 1.2, 'head': 0.8, 'neck': 0.4}
LAG_HIT = {'forearm.L': 0.25, 'forearm.R': 0.25, 'hand.L': 0.5, 'hand.R': 0.5, 'head': 0.6, 'neck': 0.3}

IDLE_N = 72


def idle_fn(f):
    ph = 2 * PI * f / IDLE_N
    b = math.sin(ph)
    # breathing plus a light, springy bounce on the balls of the feet
    bounce = 0.008 * math.sin(2 * ph)
    layer = mo.pose(None,
                    at_hips=(0.004 * math.sin(ph + 0.3), 0, bounce),
                    hips=(0, 0.8 * math.sin(ph + 0.3), 1.5 * math.sin(ph)), spine=(0.6 * b, 0, 0), chest=(1.5 * b, 0, -1.0 * math.sin(ph)),
                    shoulder_L=clav('L', 1.5 * math.sin(ph - 0.4)), shoulder_R=clav('R', 1.5 * math.sin(ph - 0.4)),
                    upper_arm_L=arm('L', 2 * math.sin(2 * ph - 0.7), 1.0 * math.sin(ph - 0.6)), upper_arm_R=arm('R', 1.5 * math.sin(2 * ph - 0.9)),
                    forearm_L=bend('L', 3 * math.sin(2 * ph - 1.0)), forearm_R=bend('R', 2 * math.sin(2 * ph - 1.2)),
                    head=(-1.0 * math.sin(ph - 0.9), 0.6 * math.sin(ph), 4 * math.sin(ph + 0.5)))
    return mo.split(mo.add(IDLE, layer))


RUN_N = 20


def run_fn(f):
    f = f + 3
    c = math.cos(2 * PI * f / RUN_N)
    ca = math.cos(2 * PI * (f - 1) / RUN_N)
    sa = math.sin(2 * PI * (f - 1) / RUN_N)
    legs = mo.run_gait(f, RUN_N, RUN_SPEED, stance_x=0.09, contact=-0.26, duty=0.3, kick=0.34, knee_drive=0.2)
    p = mo.pose(None,
                at_hips=(0, -0.04, mo.bob(f, RUN_N, mid=-0.07, amp=0.07, lowest=0.12)),
                hips=(16, -3 * math.cos(2 * PI * (f - 3) / RUN_N), -10 * c), spine=(6, 0, 4 * c), chest=(6, 0, 9 * c),
                neck=(-8, 0, -3 * c), head=(-10, 0, -4 * c),
                shoulder_L=clav('L', 2, -6 * ca), shoulder_R=clav('R', 2, 6 * ca),
                upper_arm_L=arm('L', 10 - 50 * ca, 12, 8), forearm_L=bend('L', 86 - 18 * ca), hand_L=bend('L', -4 + 6 * sa),
                upper_arm_R=arm('R', 10 + 50 * ca, 12, 8), forearm_R=bend('R', 86 + 18 * ca), hand_R=bend('R', -4 - 6 * sa))
    p.update(legs)
    return mo.split(p)


# Attack: a straight right, the shoulder driving through, landing on frame 9.
A3 = mo.pose(IDLE, at_hips=(0.01, 0.03, -0.09), hips=(2, 0, -24), spine=(0, 0, -10), chest=(-2, 0, -16), head=(0, 0, 26),
             shoulder_R=clav('R', 2, -12), upper_arm_R=arm('R', -24, 18, 10), forearm_R=bend('R', 124), hand_R=bend('R', -6),
             upper_arm_L=arm('L', 60, 12, 20), forearm_L=bend('L', 70),
             leg_L=(0.17, -0.12, 0.1, 0, 0, 14), leg_R=(-0.16, 0.11, 0.1, 0, 0, -30))
A6 = mo.pose(A3, chest=(-3, 0, -20), upper_arm_R=arm('R', -28, 20, 10), leg_L=(0.17, -0.18, 0.14, -6, 0, 14))
A9 = mo.pose(IDLE, at_hips=(0, -0.08, -0.1), hips=(10, 0, 8), spine=(4, 0, 6), chest=(8, 0, 12), head=(-4, 0, -14),
             shoulder_R=clav('R', 4, 18), upper_arm_R=arm('R', 88, 4, 0), forearm_R=bend('R', 3), hand_R=bend('R', 0),
             upper_arm_L=arm('L', 10, 14, 30), forearm_L=bend('L', 122),
             leg_L=(0.17, -0.27, 0.1, -3, 0, 16), leg_R=(-0.15, 0.13, 0.14, 26, 24, -24))
A11 = mo.pose(A9, chest=(8, 0, 16), upper_arm_R=arm('R', 90, 4, 0), at_hips=(0, -0.09, -0.1))
A15 = mo.pose(A9, at_hips=(0, -0.06, -0.09), chest=(6, 0, 8), upper_arm_R=arm('R', 60, 10, 8), forearm_R=bend('R', 60))
ATTACK = mo.Timeline([(0, IDLE), (3, A3), (6, A6, 'e'), (9, A9), (11, A11), (15, A15, 'e'), (24, IDLE, 'e')], lag=LAG_HIT)

# Cast: a front kick off the right leg: chamber the knee, snap out at frame 9, hold, recoil.
C4 = mo.pose(IDLE, at_hips=(0.03, 0.02, -0.06), hips=(-6, -6, -8), spine=(-2, 0, 0), chest=(0, 0, 4), head=(6, 0, -2),
             upper_arm_L=arm('L', 54, 16, 24), forearm_L=bend('L', 96), upper_arm_R=arm('R', -10, 30, 0), forearm_R=bend('R', 90),
             leg_L=(0.1, 0.0, 0.1, 0, 0, 24), leg_R=(-0.09, -0.24, 0.52, -10, 0, -4))
C6 = mo.pose(C4, at_hips=(0.03, 0.03, -0.05), hips=(-10, -6, -6), leg_R=(-0.08, -0.3, 0.66, -14, 0, -2))
C9 = mo.pose(IDLE, at_hips=(0.03, 0.06, -0.05), hips=(-22, -6, -4), spine=(4, 0, 0), chest=(10, 0, 4), neck=(4, 0, 0), head=(8, 0, -4),
             shoulder_L=clav('L', 4, 6), shoulder_R=clav('R', 4, -4),
             upper_arm_L=arm('L', 50, 20, 26), forearm_L=bend('L', 104), upper_arm_R=arm('R', -30, 44, 0), forearm_R=bend('R', 60),
             leg_L=(0.1, 0.02, 0.1, 0, 0, 26), leg_R=(-0.07, -0.68, 0.86, 18, -18, 0))
C11 = mo.pose(C9, leg_R=(-0.07, -0.7, 0.88, 20, -20, 0))
C14 = mo.pose(C6, leg_R=(-0.08, -0.3, 0.6, -10, 0, -2))
C17 = mo.pose(IDLE, at_hips=(0.0, 0.0, -0.08), leg_R=(-0.15, 0.04, 0.12, 6, 0, -24))
CAST = mo.Timeline([(0, IDLE), (4, C4), (6, C6, 'e'), (9, C9), (11, C11), (14, C14, 'e'), (17, C17), (20, IDLE, 'e')], lag=LAG_HIT)

# Dash: a crouch and a flying leap, knee up and fist forward; the game holds the last frame.
D_CROUCH = mo.pose(IDLE, at_hips=(0, -0.02, -0.2), hips=(28, 0, -6), chest=(10, 0, 4), head=(-14, 0, 0),
                   upper_arm_L=arm('L', -30, 30, 0), forearm_L=bend('L', 60), upper_arm_R=arm('R', -36, 30, 0), forearm_R=bend('R', 70),
                   leg_L=(0.15, -0.14, 0.1, 0, 0, 12), leg_R=(-0.14, 0.16, 0.14, 24, 20, -20))
D_FLY = mo.pose(None, at_hips=(0, -0.05, 0.1), hips=(22, 0, 0), spine=(4, 0, 0), chest=(4, 0, -6), neck=(-10, 0, 0), head=(-14, 0, 4),
                shoulder_L=clav('L', 4, -8), shoulder_R=clav('R', 4, 14),
                upper_arm_L=arm('L', -44, 30, 0), forearm_L=bend('L', 50), hand_L=bend('L', 0),
                upper_arm_R=arm('R', 78, 8, 6), forearm_R=bend('R', 14), hand_R=bend('R', 0),
                leg_L=(0.12, 0.36, 0.42, 56, 30, 4), leg_R=(-0.1, -0.3, 0.62, -6, 0, -6))
DASH = mo.Timeline([(0, IDLE), (4, D_CROUCH), (8, D_FLY), (12, mo.pose(D_FLY, at_hips=(0, -0.05, 0.12), upper_arm_R=arm('R', 82, 8, 6)), 'e')], lag=LAG)

# Death: rocked back, buckles to the knees, falls forward on its face.
IDLE_FK = bd.no_legs(IDLE)
D0 = mo.merge(IDLE_FK, bd.legs_fk(-10, 14, -4, 6, 12, -6, 6, 8))
D3 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.05, -0.04), hips=(-8, 0, -10), spine=(-6, 0, 0), chest=(-12, 0, 6), head=(-20, 8, 8),
                      upper_arm_L=arm('L', 30, 40, 0), forearm_L=bend('L', 30), upper_arm_R=arm('R', 20, 40, 0), forearm_R=bend('R', 20)),
              bd.legs_fk(-6, 10, -2, 10, 16, -4, 6, 8))
D8 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.06, -0.14), hips=(-4, 6, -10), chest=(-6, 0, 4), head=(-10, 12, 6),
                      upper_arm_L=arm('L', 10, 25, 0), forearm_L=bend('L', 25), upper_arm_R=arm('R', 5, 25, 0), forearm_R=bend('R', 10)),
              bd.legs_fk(-26, 42, 10, -16, 38, 8, 6, 8))
D14 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.02, -0.7), hips=(12, 4, -6), spine=(8, 0, 0), chest=(12, 0, 0), neck=(6, 0, 0), head=(18, 8, 0),
                       upper_arm_L=arm('L', 14, 12, 0), forearm_L=bend('L', 20), upper_arm_R=arm('R', 10, 20, 0), forearm_R=bend('R', 10)),
               bd.legs_fk(-28, 108, 55, -22, 104, 55, 8, 8))
D22 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.2, -0.85), hips=(46, 14, -16), spine=(10, 4, 0), chest=(12, 0, 0), neck=(2, 0, 0), head=(4, 0, 24),
                       upper_arm_L=arm('L', 78, 28, 0), forearm_L=bend('L', 24), upper_arm_R=arm('R', 70, 30, 0), forearm_R=bend('R', 24)),
               bd.legs_fk(-6, 82, 50, 2, 78, 50, 8, 8))
LIE = mo.pose(IDLE_FK, at_hips=(0, -0.4, -1.2), hips=(86, 18, -14), spine=(2, 4, 0), chest=(-2, 0, 0), neck=(-10, 0, 0), head=(-16, 0, 74),
              shoulder_L=clav('L', 8, 0), upper_arm_L=arm('L', 120, 44, 10), forearm_L=bend('L', 40), hand_L=bend('L', -20),
              upper_arm_R=arm('R', 40, 50, 0), forearm_R=bend('R', 30), hand_R=bend('R', 0))
D29 = mo.merge(mo.pose(LIE, hips=(90, 18, -14), chest=(-6, 0, 0)), bd.legs_fk(4, 34, 40, -8, 26, 40, 12, 8))
D33 = mo.merge(mo.pose(LIE, at_hips=(0, -0.4, -1.14), hips=(83, 18, -14)), bd.legs_fk(0, 26, 35, -10, 20, 35, 12, 8))
D40 = mo.merge(LIE, bd.legs_fk(2, 22, 35, -10, 16, 35, 12, 8))
DEATH = mo.Timeline([(0, D0), (3, D3), (8, D8), (14, D14), (22, D22), (29, D29), (33, D33), (40, D40, 'e')], lag=LAG)

ck.bake_clip(rig, 'Idle', IDLE_N, idle_fn, loop=True, chains=cloth())
ck.bake_clip(rig, 'Run', RUN_N, run_fn, loop=True, velocity=(0, -RUN_SPEED, 0), chains=cloth(drag=0.025, stiff=0.01, damp=0.03, flutter=(16.0, RUN_N / 30)))
ck.bake_clip(rig, 'Attack', 24, lambda f: mo.split(ATTACK(f)), chains=cloth())
ck.bake_clip(rig, 'Cast', 20, lambda f: mo.split(CAST(f)), chains=cloth())
ck.bake_clip(rig, 'Dash', 12, lambda f: mo.split(DASH(f)), velocity=(0, -9.0, 0), chains=cloth(drag=0.03, stiff=0.01, damp=0.03, flutter=(16.0, 0.4)))
ck.bake_clip(rig, 'Death', 40, lambda f: mo.split(DEATH(f)), chains=cloth(), ground=bd.GROUND)

if OPTS['out']:
    ck.export(rig, body, OPTS['out'])
if OPTS['blend']:
    ck.save_blend(OPTS['blend'])
print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
