"""
The Wayfinder: a young rune-explorer with a glowing gauntlet on the left arm, spiky blond hair,
a teal tunic with gold trim, one leather pauldron and a team-colored cape.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/wayfinder.py -- \
      --out public/models/wayfinder.glb --blend art/wayfinder.blend

Contract: docs/characters/wayfinder-contract.md. Game spec (src/client/three/gltfChampion.ts):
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
ck.material('Tunic', '#2a7a73', rough=0.8)
ck.material('TunicDark', '#1c4f4b', rough=0.85)
ck.material('Cream', '#eadcbc', rough=0.85)
ck.material('Pants', '#4d4b68', rough=0.85)
ck.material('Leather', '#80502e', rough=0.6, spec=0.45)
ck.material('DarkLeather', '#4e3122', rough=0.6, spec=0.45)
ck.material('Gold', '#e0b24a', rough=0.35, spec=0.7)
ck.material('Rune', '#33dcff', emit=0.85)
ck.material('Skin', '#efbf99', rough=0.6)
ck.material('Hair', '#f6c855', rough=0.5, spec=0.5)
ck.material('Brow', '#c48c30')
ck.material('EyeWhite', '#f4efe6', rough=0.3)
ck.material('Eye', '#3f8ad6', rough=0.25)
ck.material('Mouth', '#8f4a40')
ck.material('Sole', '#2b2019', rough=0.9)
ck.material('Cape', '#b53b30', rough=0.85)

# ---------------------------------------------------------------- skeleton
J = dict(hips=(0, 0, 0.92), spine=(0, 0, 1.04), chest=(0, 0, 1.18), neck=(0, 0, 1.43),
         head=(0, -0.004, 1.52), crown=(0, -0.004, 1.92),
         clav=(0.035, -0.012, 1.405), shoulder=(0.21, 0.0, 1.405), elbow=(0.295, 0.012, 1.13),
         wrist=(0.355, -0.03, 0.895), hand=(0.38, -0.05, 0.735),
         hip=(0.095, 0, 0.92), knee=(0.1, -0.012, 0.52), ankle=(0.1, 0.0, 0.1),
         ball=(0.1, -0.13, 0.03), toe=(0.1, -0.205, 0.03))
BONES = ck.humanoid(J)
CAPE = {}
for s, x in (('l', 0.095), ('r', -0.095)):
    pts = [(x, 0.125, 1.41), (x * 1.12, 0.168, 1.16), (x * 1.25, 0.205, 0.9), (x * 1.35, 0.235, 0.64)]
    names = ['cape_%s.%d' % (s, i) for i in range(3)]
    for i in range(3):
        BONES.append((names[i], pts[i], pts[i + 1], 'chest' if i == 0 else names[i - 1]))
    CAPE[s] = names
rig = ck.armature('Wayfinder', BONES)
BP = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}


def P(name, bm, mat=None, bind='chest', group='core', **kw):
    return ck.part(name, bm, mat, bind=bind, group=group, **kw)


def chain(*bones, blend=0.05):
    return {'chain': list(bones), 'blend': blend}


# ---------------------------------------------------------------- torso and tunic
TORSO = [  # z, half width, half depth, centre y
    (0.88, 0.148, 0.108, 0.0), (0.95, 0.153, 0.108, 0.0), (1.02, 0.147, 0.103, 0.0),
    (1.10, 0.155, 0.107, -0.004), (1.18, 0.171, 0.115, -0.008), (1.26, 0.185, 0.121, -0.01),
    (1.33, 0.2, 0.122, -0.008), (1.38, 0.196, 0.113, -0.004), (1.415, 0.17, 0.099, 0.0),
    (1.445, 0.115, 0.08, 0.004), (1.468, 0.07, 0.062, 0.006)]


def torso_shape(p):
    x, y, z = p
    if y < 0:
        y -= 0.014 * gauss(z - 1.27, 0.07) * gauss(abs(x) - 0.085, 0.075)
    else:
        y += 0.009 * gauss(z - 1.3, 0.08) * gauss(abs(x) - 0.09, 0.06)
    return V((x, y, z))


torso = ck.loft([ck.ring(V((0, cy, z)), V((1, 0, 0)), V((0, 1, 0)), rx, ry, 30, p=2.3) for z, rx, ry, cy in TORSO],
                pole0=V((0, 0, 0.875)), pole1=V((0, 0.006, 1.472)))
ck.deform(torso, torso_shape)
TS = an.Surface(torso)


def torso_bind(co):
    w = ck.chain_weights(co, ['hips', 'spine', 'chest', 'neck'], BP, 0.06)
    for s, sx in (('L', 1), ('R', -1)):
        k = 0.65 * smooth(0.11, 0.18, co.x * sx) * smooth(1.30, 1.39, co.z)
        if k > 0:
            w = {b: v * (1 - k) for b, v in w.items()}
            w['shoulder.' + s] = w.get('shoulder.' + s, 0) + k
    return w


P('torso', torso, 'Tunic', bind=torso_bind)

# skirt: flares from the waist, then front and back panels split at the sides for the legs
squash = lambda j, n: lerp(0.72, 0.84, j / max(1, n - 1))
prof = [(0.15, 1.02), (0.153, 0.96), (0.162, 0.9), (0.17, 0.86)]
skirt = ck.lathe(prof, seg=36, fn=lambda ph, j, x, y, z: (x, y * squash(j, len(prof)), z))
P('skirt', skirt, 'Tunic', bind=chain('hips', 'spine', blend=0.05))

panel_prof = [(0.168, 0.885), (0.178, 0.83), (0.19, 0.77), (0.2, 0.715), (0.204, 0.70)]


def panel_fn(ph, j, x, y, z):
    k = j / (len(panel_prof) - 1)
    wob = 1 + 0.03 * k * math.sin(ph * 7)
    return (x * wob, y * lerp(0.75, 0.86, k) * wob, z + 0.012 * k * math.cos(ph * 2))


for nm, a, b, share in (('front', -64, 64, 0.6), ('back', 116, 244, 0.4)):
    pan = ck.lathe(panel_prof, seg=22, phi0=rad(a), phi1=rad(b), fn=panel_fn)
    ck.solid(pan, 0.011)

    def pbind(co, share=share):
        k = share * smooth(0.9, 0.72, co.z)
        wl = smooth(-0.06, 0.06, co.x)
        return {'hips': 1 - k, 'thigh.L': k * wl, 'thigh.R': k * (1 - wl)}

    P('panel_' + nm, pan, 'Tunic', bind=pbind)
    # gold hem trim along the panel's bottom edge
    hem = []
    for i in range(15):
        ph = rad(a + (b - a) * i / 14)
        r, z = panel_prof[-1]
        x, y, zz = panel_fn(ph, len(panel_prof) - 1, math.sin(ph) * r, -math.cos(ph) * r, z)
        hem.append(V((x * 1.03, y * 1.03, zz + 0.004)))
    P('hem_' + nm, ck.tube(hem, (0.009, 0.007), n=6, up=V((0, 0, 1))), 'Gold', bind=pbind)

# belt with buckle and a pouch on the right hip
bp_, bn_ = an.superellipse_path(0.995, 0.158, 0.113, n=36, p=2.4)
P('belt', an.band(bp_, bn_, 0.05, 0.014), 'Leather', bind='hips')
P('buckle', ck.rbox(V((0, -0.131, 0.995)), (0.066, 0.016, 0.056), bevel=0.006), 'Gold', bind='hips', sharp=40)
P('buckle_in', ck.rbox(V((0, -0.138, 0.995)), (0.036, 0.008, 0.028), bevel=0.003), 'DarkLeather', bind='hips')
P('pouch', ck.rbox(V((-0.19, -0.035, 0.952)), (0.05, 0.08, 0.088), bevel=0.018, seg=3), 'Leather', bind='hips')
P('pouch_flap', ck.rbox(V((-0.198, -0.035, 0.988)), (0.04, 0.086, 0.03), bevel=0.01), 'DarkLeather', bind='hips')
P('pouch_stud', ck.ellipsoid(V((-0.219, -0.035, 0.978)), (0.006, 0.011, 0.011), u=10, v=6), 'Gold', bind='hips')

# cream undershirt: a V at the neck with gold piping, and the collar
vrows = []
for i in range(6):
    t = i / 5
    w = 0.058 * (1 - t) + 0.004
    z = lerp(1.452, 1.335, t)
    row = []
    for j in range(7):
        x = lerp(-w, w, j / 6)
        loc, nrm = TS.front(x, z)
        row.append(loc + nrm * 0.0025)
    vrows.append(row)
P('vneck', ck.sheet(vrows, thickness=0.004), 'Cream', bind='chest')
for sx in (-1, 1):
    pts = []
    for i in range(7):
        t = i / 6
        w = 0.058 * (1 - t) + 0.004
        loc, nrm = TS.front(sx * w, lerp(1.452, 1.335, t))
        pts.append(loc + nrm * 0.005)
    P('vtrim', ck.tube(pts, 0.0065, n=6), 'Gold', bind='chest')
P('collar', ck.torus(V((0, 0.0, 1.455)), 0.066, 0.015, seg=18, rseg=6, axis=V((0, -0.22, 1))), 'Cream', bind=chain('chest', 'neck', blend=0.03))

# cross strap from the right shoulder to the left hip, with the rune amulet
spts, snrm = [], []
A_, B_ = V((-0.15, -0.005, 1.418)), V((0.148, -0.05, 0.99))
for i in range(16):
    t = i / 15
    q = A_.lerp(B_, t)
    loc, nrm = TS.front(q.x, q.z)
    spts.append(loc + nrm * 0.004)
    snrm.append(nrm)
P('strap', an.band(spts, snrm, 0.042, 0.009, closed=False), 'Leather', bind=torso_bind)
for t in (0.12, 0.58, 0.8):
    k = int(t * 15)
    P('strap_stud', ck.ellipsoid(spts[k] + snrm[k] * 0.009, (0.007, 0.007, 0.007), u=8, v=6), 'Gold', bind=torso_bind)
am, an_n = spts[4] + snrm[4] * 0.012, snrm[4]
P('amulet_ring', ck.torus(am, 0.03, 0.0075, seg=16, rseg=5, axis=an_n), 'Gold', bind='chest')
P('amulet_back', ck.xform(ck.ellipsoid(V(), (0.027, 0.027, 0.006), u=16, v=6), Matrix.Translation(am - an_n * 0.003) @ V((0, 0, 1)).rotation_difference(an_n).to_matrix().to_4x4()), 'DarkLeather', bind='chest')
P('amulet_gem', ck.xform(ck.ellipsoid(V(), (0.017, 0.017, 0.012), u=14, v=8), Matrix.Translation(am + an_n * 0.004) @ V((0, 0, 1)).rotation_difference(an_n).to_matrix().to_4x4()), 'Rune', bind='chest')

# pelvis under the skirt
P('pelvis', ck.ellipsoid(V((0, 0.0, 0.89)), (0.148, 0.106, 0.1), u=16, v=8), 'Pants', bind='hips')

# ---------------------------------------------------------------- neck and head
P('neck', ck.tube([V((0, 0.008, 1.40)), V((0, 0.006, 1.49)), V((0, 0.0, 1.58))], [0.064, 0.058, 0.054], n=16, cap0=None, cap1=None),
  'Skin', bind=chain('chest', 'neck', 'head', blend=0.035), group='core')

HS = 1.2
HC = V((0, -0.01, 1.655))
head, HSURF = an.head(HC, s=HS, jaw=0.9, chin=1.0, wide=1.05, u=28, v=18)
P('head', head, 'Skin', bind='head', group='head')
for bm, m in an.face(HC, HSURF, s=HS, eye_gap=0.046, eye_z=0.006, eye_size=1.14, brow_tilt=11, brow_z=0.047, nose=0.5, smirk=0.7):
    P('face', bm, m, bind='head', group='head')

# hair: a cap that hides the scalp, then flat clumps swept up and back, bangs over the brow
RX, RY, RZ = 0.098 * HS * 1.05, 0.108 * HS, 0.128 * HS
CAPC = HC + V((0, 0.012, 0.016))


def cap_fn(un, p):
    keep = 1.0
    keep *= 1 - smooth(-0.15, -0.4, un.y) * smooth(0.6, 0.35, un.z)      # face
    keep *= 1 - smooth(0.25, -0.05, un.z) * smooth(0.3, 0.05, un.y)       # cheeks and ears
    keep *= 1 - smooth(-0.35, -0.6, un.z)                                 # under the nape
    return p * lerp(0.8, 1.0, keep)


P('hair_cap', ck.ellipsoid(CAPC, (RX * 1.07, RY * 1.08, RZ * 1.04), u=24, v=14, fn=cap_fn), 'Hair', bind='head', group='head')


def scalp(az, el):
    a, e = rad(az), rad(el)
    un = V((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    root = CAPC + V((un.x * RX, un.y * RY, un.z * RZ)) * 0.9
    return un, root


SPIKES = [  # azimuth from the front toward the left, elevation, length, width, flow (added to the scalp normal)
    # crest: three tall clumps swept up and back
    (0, 74, 0.15, 0.064, (0, 0.75, 0.55)), (34, 64, 0.14, 0.06, (0.05, 0.8, 0.45)), (-34, 64, 0.14, 0.06, (-0.05, 0.8, 0.45)),
    # crown and back, lying closer to the head
    (70, 52, 0.13, 0.062, (0.1, 0.85, 0.2)), (-70, 52, 0.13, 0.062, (-0.1, 0.85, 0.2)), (120, 50, 0.13, 0.062, (0, 0.8, 0.15)),
    (-120, 50, 0.13, 0.062, (0, 0.8, 0.15)), (165, 46, 0.13, 0.064, (0, 0.6, 0.1)), (-165, 46, 0.13, 0.064, (0, 0.6, 0.1)),
    (100, 22, 0.11, 0.058, (0.1, 0.8, -0.25)), (-100, 22, 0.11, 0.058, (-0.1, 0.8, -0.25)), (145, 16, 0.12, 0.06, (0, 0.6, -0.35)),
    (-145, 16, 0.12, 0.06, (0, 0.6, -0.35)), (180, 8, 0.12, 0.062, (0, 0.5, -0.5)), (160, -14, 0.09, 0.052, (0, 0.35, -0.7)),
    (-160, -14, 0.09, 0.052, (0, 0.35, -0.7)), (180, -20, 0.08, 0.05, (0, 0.3, -0.8)),
]
for az, el, L, w, flow in SPIKES:
    un, root = scalp(az, el)
    d = un * 0.7 + V(flow)
    P('hair', an.spike(root, d, L, width=w, thick=0.024, bend=V((0, 0.03, -0.03)), up=un, n=6, segs=4), 'Hair', bind='head', group='head')
BANGS = [  # a quiff swept up from the brow, side bangs, and locks in front of the ears
    (-10, 50, (-0.25, -0.55, 0.7), 0.13, 0.064), (22, 52, (0.3, -0.45, 0.75), 0.12, 0.06),
    (4, 40, (-0.15, -0.85, -0.05), 0.09, 0.052), (-36, 36, (-0.65, -0.6, -0.1), 0.09, 0.05),
    (44, 34, (0.65, -0.6, -0.15), 0.09, 0.05), (-78, 8, (-0.2, -0.2, -1.0), 0.07, 0.036), (78, 8, (0.2, -0.2, -1.0), 0.07, 0.036),
]
for az, el, d, L, w in BANGS:
    un, root = scalp(az, el)
    P('bang', an.spike(root, V(d), L, width=w, thick=0.02, bend=V((0, 0, -0.02)), up=un, n=6, segs=4), 'Hair', bind='head', group='head')

# ---------------------------------------------------------------- arms
for s, sx in (('L', 1), ('R', -1)):
    def m(p):
        return V((p[0] * sx, p[1], p[2]))
    S_, E_, W_, H_ = m(J['shoulder']), m(J['elbow']), m(J['wrist']), m(J['hand'])
    up_dir = (E_ - S_).normalized()
    lo_dir = (W_ - E_).normalized()
    g = 'arm' + s
    sleeve = ck.tube([S_ + V((-0.015 * sx, 0, 0.045)), S_ + V((0.008 * sx, 0, -0.005)), S_.lerp(E_, 0.55), E_ + up_dir * 0.03],
                     [(0.064, 0.06), (0.074, 0.07), (0.064, 0.06), (0.062, 0.058)], n=16, cap0='round', cap1=None)
    P('sleeve', sleeve, 'Tunic', bind=chain('shoulder.' + s, 'upper_arm.' + s, 'forearm.' + s, blend=0.045), group=g)
    P('cuff', ck.torus(E_ + up_dir * 0.03, 0.06, 0.011, seg=14, rseg=5, axis=up_dir), 'Gold', bind=chain('upper_arm.' + s, 'forearm.' + s, blend=0.03), group=g)
    if s == 'R':
        P('shoulder_cap', ck.ellipsoid(S_ + V((0.004 * sx, 0, 0.01)), (0.072, 0.07, 0.064), u=16, v=10), 'Tunic',
          bind=[('shoulder.R', 0.6), ('upper_arm.R', 0.4)], group=g)
        P('forearm', ck.tube([E_ - lo_dir * 0.02, E_.lerp(W_, 0.35), W_], [0.046, 0.045, 0.035], n=14, cap0=None, cap1=None), 'Skin',
          bind=chain('upper_arm.R', 'forearm.R', 'hand.R', blend=0.03), group=g)
        P('bracer', ck.tube([E_.lerp(W_, 0.3), E_.lerp(W_, 0.66), W_ + lo_dir * 0.012], [(0.051, 0.05), (0.05, 0.049), (0.046, 0.044)], n=14, cap0='flat', cap1='flat'),
          'Leather', bind='forearm.R', group=g, sharp=60)
        for t in (0.4, 0.78):
            P('bracer_strap', ck.torus(E_.lerp(W_, t), 0.052, 0.006, seg=12, rseg=4, axis=lo_dir), 'DarkLeather', bind='forearm.R', group=g)
        for bm, mt in an.hand('R', W_ + lo_dir * 0.006, H_ - W_, s=1.22, pose='relaxed', palm_mat='Leather', finger_mat='Skin', palm_in=V((1, 0, 0))):
            P('hand', bm, mt, bind='hand.R', group=g)
    else:
        # the rune gauntlet: a leather sleeve under three overlapping gold lames that grow toward a
        # flared wrist cuff, an elbow cop, and glowing rune channels set into each lame
        out = (V((1, 0, 0)) - lo_dir * lo_dir.x).normalized()
        side_ = lo_dir.cross(out).normalized()
        L_ = (W_ - E_).length
        P('gauntlet', ck.tube([E_ + lo_dir * 0.0, E_.lerp(W_, 0.5), W_ + lo_dir * 0.02], [(0.052, 0.05), (0.058, 0.055), (0.062, 0.058)], n=16, cap0=None, cap1=None),
          'DarkLeather', bind='forearm.L', group=g)
        for i, (u0, u1, r0, r1) in enumerate(((0.1, 0.38, 0.06, 0.066), (0.34, 0.66, 0.066, 0.073), (0.62, 0.96, 0.073, 0.084))):
            prof = [(r0 - 0.004, 0.0), (r0, 0.006), (r1, (u1 - u0) * L_ - 0.008), (r1 - 0.003, (u1 - u0) * L_)]
            lame = ck.lathe(prof, seg=16, fn=lambda ph, j, x, y, z: (x, y * 0.94, z))
            ck.solid(lame, 0.008)
            q = V((0, 0, 1)).rotation_difference(lo_dir)
            # the lathe's front (phi 0, -Y) is turned to face outward
            tw = (q @ V((0, -1, 0))).rotation_difference(out)
            M = Matrix.Translation(E_ + (W_ - E_) * u0) @ (tw @ q).to_matrix().to_4x4()
            P('gauntlet_lame', ck.xform(lame, M), 'Gold', bind='forearm.L', group=g, sharp=45)
            ch = [E_ + (W_ - E_) * lerp(u0 + 0.05, u1 - 0.04, k / 4) + out * (lerp(r0, r1, lerp(0.15, 0.85, k / 4)) + 0.007) for k in range(5)]
            P('rune_line', ck.tube(ch, (0.006, 0.004), n=6, up=side_), 'Rune', bind='forearm.L', group=g)
        P('elbow_cop', ck.xform(ck.ellipsoid(V(), (0.05, 0.05, 0.026), u=16, v=8), Matrix.Translation(E_ + out * 0.03 + V((0, 0.03, 0.01))) @ V((0, 0, 1)).rotation_difference((out + V((0, 0.8, 0.1))).normalized()).to_matrix().to_4x4()),
          'Gold', bind=[('upper_arm.L', 0.5), ('forearm.L', 0.5)], group=g)
        hd = (H_ - W_).normalized()
        gem = W_ + hd * 0.045 + out * 0.04
        P('hand_gem', ck.xform(ck.ellipsoid(V(), (0.024, 0.024, 0.013), u=16, v=8), Matrix.Translation(gem) @ V((0, 0, 1)).rotation_difference(out).to_matrix().to_4x4()), 'Rune', bind='hand.L', group=g)
        P('hand_bezel', ck.torus(gem - out * 0.003, 0.026, 0.0065, seg=18, rseg=6, axis=out), 'Gold', bind='hand.L', group=g)
        for bm, mt in an.hand('L', W_ + lo_dir * 0.01, H_ - W_, s=1.3, pose='relaxed', palm_mat='DarkLeather', finger_mat='DarkLeather', knuckle='Gold', palm_in=V((-1, 0, 0))):
            P('hand', bm, mt, bind='hand.L', group=g)
        # the pauldron: a leather dome tipped out over the shoulder, a lame below, gold rim and rivets
        tilt = Matrix.Translation(V((0.222, 0.0, 1.43))) @ Matrix.Rotation(rad(28), 4, 'Y')
        dome = ck.lathe([(0.001, 0.078), (0.05, 0.073), (0.09, 0.052), (0.118, 0.018), (0.13, -0.022), (0.133, -0.036)], seg=30,
                        fn=lambda ph, j, x, y, z: (x, y * 0.93, z))
        ck.solid(dome, 0.014)
        P('pauldron', ck.xform(dome, tilt), 'Leather', bind=[('shoulder.L', 0.55), ('upper_arm.L', 0.45)], group=g, sharp=60)
        lame = ck.lathe([(0.122, -0.02), (0.14, -0.05), (0.145, -0.078)], seg=24, phi0=rad(-40), phi1=rad(220),
                        fn=lambda ph, j, x, y, z: (x, y * 0.93, z))
        ck.solid(lame, 0.012)
        P('pauldron_lame', ck.xform(lame, tilt @ Matrix.Translation(V((0, 0, -0.012)))), 'DarkLeather', bind=[('shoulder.L', 0.4), ('upper_arm.L', 0.6)], group=g, sharp=60)
        rim = ck.torus(V((0, 0, -0.036)), 0.133, 0.0085, seg=30, rseg=6, fn=None)
        ck.deform(rim, lambda p: V((p.x, p.y * 0.93, p.z)))
        P('pauldron_rim', ck.xform(rim, tilt), 'Gold', bind=[('shoulder.L', 0.55), ('upper_arm.L', 0.45)], group=g)
        for k in range(7):
            ph = rad(-30 + 40 * k)
            loc = V((math.sin(ph) * 0.112, -math.cos(ph) * 0.112 * 0.93, 0.03))
            P('rivet', ck.xform(ck.ellipsoid(loc, (0.009, 0.009, 0.009), u=6, v=4), tilt), 'Gold', bind=[('shoulder.L', 0.55), ('upper_arm.L', 0.45)], group=g)
        P('pauldron_boss', ck.xform(ck.ellipsoid(V((0, 0, 0.088)), (0.034, 0.032, 0.013), u=16, v=8), tilt), 'Gold', bind=[('shoulder.L', 0.55), ('upper_arm.L', 0.45)], group=g)
        P('pauldron_gem', ck.xform(ck.ellipsoid(V((0, 0, 0.097)), (0.016, 0.015, 0.009), u=12, v=6), tilt), 'Rune', bind=[('shoulder.L', 0.55), ('upper_arm.L', 0.45)], group=g)

# ---------------------------------------------------------------- legs
for s, sx in (('L', 1), ('R', -1)):
    def m(p):
        return V((p[0] * sx, p[1], p[2]))
    H_, K_, A_ = m(J['hip']), m(J['knee']), m(J['ankle'])
    g = 'leg' + s
    pants = ck.tube([H_ + V((0, 0, 0.045)), H_, H_.lerp(K_, 0.5), K_, K_.lerp(A_, 0.45), V((A_.x, A_.y - 0.004, 0.31))],
                    [0.085, 0.09, 0.083, 0.065, 0.062, 0.056], n=18, cap0='round', cap1=None)
    P('pants', pants, 'Pants', bind=chain('hips', 'thigh.' + s, 'shin.' + s, blend=0.075), group=g)
    def foot_bind(co, s=s):
        A = BP['foot.' + s][0]
        Bl = BP['toe.' + s][0]
        up = smooth(A.z + 0.02, A.z + 0.09, co.z)
        toe = smooth(Bl.y + 0.025, Bl.y - 0.02, co.y) * (1 - up)
        return {'shin.' + s: up, 'foot.' + s: (1 - up) * (1 - toe), 'toe.' + s: toe}

    for bm, mt in an.boot(s, A_, top=0.36, s=1.08, toe_len=0.19, mat='Leather', sole='Sole', cuff=True, cuff_mat='DarkLeather', strap_mat='DarkLeather'):
        P('boot', bm, mt, bind=foot_bind, group=g)
    P('boot_buckle', ck.rbox(V((sx * 0.163, -0.022, 0.125)), (0.012, 0.03, 0.026), bevel=0.004), 'Gold', bind=foot_bind, group=g, sharp=40)

# ---------------------------------------------------------------- cape (team color)
NR, NC = 12, 15
rows = []
for i in range(NR):
    t = i / (NR - 1)
    row = []
    for j in range(NC):
        u = j / (NC - 1) * 2 - 1
        w = lerp(0.165, 0.27, t ** 0.9)
        x = u * w
        z = lerp(1.425, 0.6 + 0.1 * abs(u) ** 1.6, t)
        y = lerp(0.118, 0.25, t ** 1.1) - lerp(2.0, 0.9, t) * x * x
        y += 0.024 * t ** 1.3 * math.sin(u * PI * 2.5 + 0.4)
        row.append(V((x, y, z)))
    rows.append(row)


def cape_bind(co):
    wl = smooth(-0.11, 0.11, co.x)
    out = {}
    for s, ws in (('l', wl), ('r', 1 - wl)):
        if ws < 1e-4:
            continue
        for b, w in ck.chain_weights(co, CAPE[s], BP, 0.09).items():
            out[b] = out.get(b, 0) + w * ws
    pin = smooth(1.37, 1.42, co.z)
    out = {b: w * (1 - pin) for b, w in out.items()}
    out['chest'] = out.get('chest', 0) + pin
    return out


P('cape', ck.sheet(rows, thickness=0.011), 'Cape', bind=cape_bind, group='cape')
P('cape_hem', ck.tube([r + V((0, 0.002, 0.004)) for r in rows[-1]], (0.008, 0.007), n=6, up=V((0, 0, 1))), 'Gold', bind=cape_bind, group='cape')
P('cape_roll', ck.tube([rows[0][j] + V((0, 0.006, 0.004)) for j in range(NC)], 0.014, n=8), 'DarkLeather', bind='chest', group='cape')

body, TRIS, TOP = ck.assemble('Wayfinder', rig, HEIGHT)

if OPTS['skip_anim']:
    if OPTS['out']:
        ck.export(rig, body, OPTS['out'])
    print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
    raise SystemExit

# ---------------------------------------------------------------- motion
CAPSULES = [('capsule', 'hips', 0.2), ('capsule', 'spine', 0.15), ('capsule', 'chest', 0.15),
            ('capsule', 'thigh.L', 0.1), ('capsule', 'thigh.R', 0.1), ('capsule', 'shin.L', 0.075), ('capsule', 'shin.R', 0.075)]
PLANES = [('chest', (0, 0.105, 1.3), (0, 1, 0), 0.0), ('hips', (0, 0.16, 0.9), (0, 1, 0), 0.0), (None, None, None, 0.02)]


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
