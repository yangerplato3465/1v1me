"""
The Arcane Ascendant: a floating mage of living energy bound in carved stone plates, a glowing
core in the chest gap, a crowned mask with burning eyes and a halo, a team-colored sash over a
plume of energy instead of legs, and three stone shards in orbit.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/ascendant.py -- \
      --out public/models/ascendant.glb --blend art/ascendant.blend

Game spec (src/client/three/gltfChampion.ts): fileHeight 1.96, Attack lands at frame 9, Cast at
frame 8, runSpeed 340, team material 'Sash'.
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
ck.material('Stone', '#6a6d82', rough=0.7)
ck.material('StoneLight', '#9a9db2', rough=0.65)
ck.material('Gold', '#e8c46e', rough=0.35, spec=0.7)
ck.material('Energy', '#1e9cff', rough=0.4, emit=0.55)
ck.material('EnergyDeep', '#1c55d0', rough=0.4, emit=0.5)
ck.material('Core', '#a6ecff', rough=0.2, emit=1.3)
ck.material('Sash', '#7b9eed', rough=0.85)

# ---------------------------------------------------------------- skeleton (no legs: a plume)
J = dict(hips=(0, 0, 0.95), spine=(0, 0, 1.08), chest=(0, 0, 1.25), neck=(0, 0, 1.53), head=(0, -0.004, 1.6), crown=(0, -0.004, 2.0),
         clav=(0.04, -0.01, 1.48), shoulder=(0.25, 0.0, 1.47), elbow=(0.335, 0.02, 1.2), wrist=(0.39, -0.02, 0.97), hand=(0.415, -0.045, 0.8))
BONES = [('root', (0, 0, 0), (0, 0, 0.25), None),
         ('hips', J['hips'], J['spine'], 'root'), ('spine', J['spine'], J['chest'], 'hips'),
         ('chest', J['chest'], J['neck'], 'spine'), ('neck', J['neck'], J['head'], 'chest'), ('head', J['head'], J['crown'], 'neck')]
for s, sx in (('L', 1), ('R', -1)):
    def m(p):
        return (p[0] * sx, p[1], p[2])
    BONES += [('shoulder.' + s, m(J['clav']), m(J['shoulder']), 'chest'),
              ('upper_arm.' + s, m(J['shoulder']), m(J['elbow']), 'shoulder.' + s),
              ('forearm.' + s, m(J['elbow']), m(J['wrist']), 'upper_arm.' + s),
              ('hand.' + s, m(J['wrist']), m(J['hand']), 'forearm.' + s)]
CHAINS = {}


def add_chain(name, pts, parent):
    names = ['%s.%d' % (name, i) for i in range(len(pts) - 1)]
    for i in range(len(names)):
        BONES.append((names[i], pts[i], pts[i + 1], parent if i == 0 else names[i - 1]))
    CHAINS[name] = names


add_chain('plume', [(0, 0, 0.93), (0, 0.02, 0.72), (0, 0.05, 0.52), (0, 0.08, 0.35), (0, 0.11, 0.2)], 'hips')
add_chain('sash_f', [(0, -0.135, 0.97), (0, -0.16, 0.8), (0, -0.175, 0.63), (0, -0.18, 0.46)], 'hips')
add_chain('sash_b', [(0, 0.135, 0.97), (0, 0.16, 0.8), (0, 0.175, 0.63), (0, 0.18, 0.46)], 'hips')
BONES.append(('orbit', (0, 0, 1.12), (0, 0, 1.32), 'hips'))
SHARDS = [(0, 0.44, 1.1, 1.0), (120, 0.47, 1.28, 0.8), (240, 0.43, 1.02, 0.9)]  # angle, radius, height, size
for i, (a, r, z, k) in enumerate(SHARDS):
    c = (math.sin(rad(a)) * r, -math.cos(rad(a)) * r, z)
    BONES.append(('shard.%d' % i, c, (c[0], c[1], c[2] + 0.1), 'orbit'))
rig = ck.armature('Ascendant', BONES)
BP = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}
chain = bd.chain


def P(name, bm, mat=None, bind='chest', group='core', **kw):
    return ck.part(name, bm, mat, bind=bind, group=group, **kw)


# ---------------------------------------------------------------- body of energy under stone plates
energy = ck.loft([ck.ring(V((0, 0, z)), V((1, 0, 0)), V((0, 1, 0)), rx, ry, 24, p=2.2) for z, rx, ry in
                  ((0.9, 0.12, 0.09), (1.0, 0.13, 0.095), (1.15, 0.15, 0.1), (1.3, 0.17, 0.106), (1.42, 0.17, 0.1), (1.5, 0.12, 0.08), (1.56, 0.06, 0.05))],
                 pole0=V((0, 0, 0.88)), pole1=V((0, 0, 1.57)))
P('energy_body', energy, 'Energy', bind=bd.torso_bind(BP, shoulder_x=(0.12, 0.19), shoulder_z=(1.38, 1.47)))
plate_prof = [(0.15, 1.0), (0.16, 1.08), (0.185, 1.2), (0.205, 1.31), (0.215, 1.4), (0.2, 1.47), (0.16, 1.52)]


def prof_r(z):
    for (r0, z0), (r1, z1) in zip(plate_prof, plate_prof[1:]):
        if z0 <= z <= z1:
            return lerp(r0, r1, (z - z0) / (z1 - z0))
    return plate_prof[-1][0]


def plate_fn(ph, j, x, y, z):
    return (x, y * 0.66, z + 0.012 * math.cos(ph * 2))


tb = bd.torso_bind(BP, shoulder_x=(0.12, 0.19), shoulder_z=(1.38, 1.47))
for a, b in ((9, 171), (-171, -9)):
    pl = ck.lathe(plate_prof, seg=14, phi0=rad(a), phi1=rad(b), fn=plate_fn)
    ck.solid(pl, 0.022)
    P('cuirass', pl, 'Stone', bind=tb, sharp=38)
    for ph in (a, b):
        edge = []
        for r, z in plate_prof:
            x, y, zz = plate_fn(rad(ph), 0, math.sin(rad(ph)) * (r + 0.012), -math.cos(rad(ph)) * (r + 0.012), z)
            edge.append(V((x, y, zz)))
        P('cuirass_trim', ck.tube(edge, 0.009, n=6), 'Gold', bind=tb)
    # a lighter carved plate over each pectoral, with a gold inlay curving under it
    sgn = 1 if a > 0 else -1
    pec = ck.lathe([(prof_r(z) + 0.016, z) for z in (1.3, 1.34, 1.38, 1.42, 1.455)], seg=8, phi0=rad(sgn * 14), phi1=rad(sgn * 70), fn=plate_fn)
    ck.solid(pec, 0.03)
    P('cuirass_pec', pec, 'StoneLight', bind=tb, sharp=38)
    inlay = []
    for k in range(9):
        ph = rad(sgn * lerp(14, 110, k / 8))
        z = 1.27 - 0.05 * math.sin(k / 8 * PI)
        r = prof_r(z) + 0.014
        x, y, zz = plate_fn(ph, 0, math.sin(ph) * r, -math.cos(ph) * r, z)
        inlay.append(V((x, y, zz)))
    P('cuirass_inlay', ck.tube(inlay, 0.006, n=5), 'Gold', bind=tb)
# the core: a diamond of light in the chest gap, in a gold cage
P('core', ck.ellipsoid(V((0, -0.118, 1.3)), (0.045, 0.03, 0.075), u=4, v=4), 'Core', bind='chest', flat=True)
for z in (1.235, 1.365):
    P('core_cage', ck.torus(V((0, -0.115, z)), 0.03, 0.007, seg=12, rseg=5, axis=V((0, -0.3, 1))), 'Gold', bind='chest')
# collar
P('collar', ck.lathe([(0.1, 1.48), (0.13, 1.52), (0.12, 1.57), (0.085, 1.6)], seg=20, fn=lambda ph, j, x, y, z: (x, y * 0.85, z)), 'Stone',
  bind=chain('chest', 'neck', blend=0.03), sharp=40)
P('collar_trim', ck.torus(V((0, 0, 1.52)), 0.13, 0.009, seg=20, rseg=5, fn=None), 'Gold', bind='chest')

# pauldrons: tipped stone domes with a gold rim and a rising blade
for s, sx in (('L', 1), ('R', -1)):
    tilt = Matrix.Translation(V((sx * 0.25, 0.0, 1.49))) @ Matrix.Rotation(rad(32 * sx), 4, 'Y')
    sp = [('shoulder.' + s, 0.55), ('upper_arm.' + s, 0.45)]
    dome = ck.lathe([(0.001, 0.085), (0.06, 0.078), (0.1, 0.055), (0.13, 0.015), (0.14, -0.03), (0.135, -0.05)], seg=22,
                    fn=lambda ph, j, x, y, z: (x, y * 0.9, z))
    ck.solid(dome, 0.02)
    P('pauldron', ck.xform(dome, tilt), 'Stone', bind=sp, group='arm' + s, sharp=40)
    rim = ck.torus(V((0, 0, -0.05)), 0.135, 0.011, seg=24, rseg=5)
    ck.deform(rim, lambda p: V((p.x, p.y * 0.9, p.z)))
    P('pauldron_rim', ck.xform(rim, tilt), 'Gold', bind=sp, group='arm' + s)
    P('pauldron_band', ck.xform(ck.torus(V((0, 0, 0.045)), 0.098, 0.008, seg=20, rseg=5), tilt), 'StoneLight', bind=sp, group='arm' + s)
    blade = ck.tube([V((0, 0.01, 0.06)), V((0, 0.03, 0.15)), V((0, 0.07, 0.25))], [(0.03, 0.012), (0.024, 0.01), (0.004, 0.003)], n=6, p=1.5,
                    up=V((1, 0, 0)), cap0='flat', cap1='point')
    P('pauldron_blade', ck.xform(blade, tilt), 'Stone', bind=sp, group='arm' + s, sharp=30)
    P('pauldron_tip', ck.xform(ck.tube([V((0, 0.055, 0.215)), V((0, 0.072, 0.255))], [(0.008, 0.005), (0.002, 0.002)], n=6, cap1='point'), tilt), 'Gold', bind=sp, group='arm' + s)
    P('pauldron_gem', ck.xform(ck.ellipsoid(V((0, -0.06, 0.06)), (0.022, 0.012, 0.022), u=8, v=6), tilt), 'Core', bind=sp, group='arm' + s)

# ---------------------------------------------------------------- arms of energy in stone bracers
for s, sx in (('L', 1), ('R', -1)):
    def m(p):
        return V((p[0] * sx, p[1], p[2]))
    S_, E_, W_, H_ = m(J['shoulder']), m(J['elbow']), m(J['wrist']), m(J['hand'])
    up_dir = (E_ - S_).normalized()
    lo_dir = (W_ - E_).normalized()
    g = 'arm' + s
    P('arm_energy', ck.tube([S_ + V((0, 0, 0.02)), S_.lerp(E_, 0.5), E_, E_.lerp(W_, 0.5), W_], [0.05, 0.046, 0.044, 0.042, 0.036], n=12, cap0='round', cap1=None),
      'Energy', bind=chain('shoulder.' + s, 'upper_arm.' + s, 'forearm.' + s, 'hand.' + s, blend=0.04), group=g)
    P('arm_band', ck.tube([S_.lerp(E_, 0.45), S_.lerp(E_, 0.75)], [(0.062, 0.06), (0.058, 0.056)], n=12, p=2.4, cap0='flat', cap1='flat'), 'Stone',
      bind='upper_arm.' + s, group=g, sharp=40)
    P('bracer', ck.tube([E_.lerp(W_, 0.18), E_.lerp(W_, 0.6), W_ + lo_dir * 0.02], [(0.06, 0.056), (0.064, 0.06), (0.072, 0.066)], n=12, p=2.6, cap0='flat', cap1='flat'),
      'Stone', bind='forearm.' + s, group=g, sharp=40)
    for t in (0.2, 1.0):
        P('bracer_trim', ck.torus(E_.lerp(W_, t) + lo_dir * (0.02 if t == 1.0 else 0.0), 0.066 if t == 1.0 else 0.058, 0.007, seg=14, rseg=4, axis=lo_dir), 'Gold', bind='forearm.' + s, group=g)
    out = (V((sx, 0, 0)) - lo_dir * lo_dir.x * sx).normalized()
    P('bracer_rune', ck.tube([E_.lerp(W_, 0.3) + out * 0.064, E_.lerp(W_, 0.55) + out * 0.068 + lo_dir.cross(out) * 0.012, E_.lerp(W_, 0.85) + out * 0.072],
                             (0.006, 0.004), n=5, up=lo_dir.cross(out)), 'Core', bind='forearm.' + s, group=g)
    for bm, mt in an.hand(s, W_ + lo_dir * 0.01, H_ - W_, s=1.3, pose='claw', palm_mat='Energy', finger_mat='Energy', knuckle='Stone', palm_in=V((-sx, 0, 0))):
        P('hand', bm, mt, bind='hand.' + s, group=g)

# ---------------------------------------------------------------- the crowned mask
HC = V((0, -0.01, 1.7))
helm = ck.ellipsoid(HC, (0.105, 0.12, 0.14), u=24, v=16,
                    fn=lambda un, p: V((p.x * (1 - 0.18 * smooth(0.1, -0.9, un.z)), p.y * (1 - 0.08 * smooth(0.0, -0.9, un.y)) - 0.012 * smooth(-0.3, -0.9, un.z) * smooth(0, -0.6, un.y), p.z)))
P('helm', helm, 'Stone', bind='head', group='head')
HS = an.Surface(ck.ellipsoid(HC, (0.105, 0.12, 0.14), u=24, v=16))
# a lighter mask plate over the face with a carved brow, and two burning eye slits
mask_rows = []
for i in range(7):
    z = lerp(0.07, -0.11, i / 6)
    row = []
    for j in range(7):
        x = lerp(-0.075, 0.075, j / 6) * (1 - 0.35 * (i / 6) ** 1.5)
        loc, nrm = HS.ray(V((HC.x + x, HC.y - 0.4, HC.z + z)), V((0, 1, 0)))
        row.append(loc + nrm * 0.006)
    mask_rows.append(row)
P('mask', ck.sheet(mask_rows, thickness=0.012), 'StoneLight', bind='head', group='head', sharp=45)
for sx in (-1, 1):
    pts = [HS.ray(V((HC.x + sx * x, HC.y - 0.4, HC.z + z)), V((0, 1, 0)))[0] + V((0, -0.014, 0)) for x, z in ((0.018, 0.0), (0.04, 0.008), (0.06, 0.02))]
    P('eye', ck.tube(pts, (0.009, 0.006), n=6, up=V((0, -1, 0)), cap0='round', cap1='point'), 'Core', bind='head', group='head')
    brow = [HS.ray(V((HC.x + sx * x, HC.y - 0.4, HC.z + z)), V((0, 1, 0)))[0] + V((0, -0.02, 0)) for x, z in ((0.01, 0.022), (0.04, 0.036), (0.07, 0.05))]
    P('brow', ck.tube(brow, (0.009, 0.008), n=5, up=V((0, -1, 0))), 'Stone', bind='head', group='head')
# the crown: a gold circlet with five stone blades fanned up and back, gold-tipped
P('circlet', ck.torus(HC + V((0, 0.0, 0.07)), 0.112, 0.011, seg=24, rseg=5, axis=V((0, 0.25, 1))), 'Gold', bind='head', group='head')
for k, (az, L) in enumerate(((0, 0.26), (-38, 0.2), (38, 0.2), (-72, 0.15), (72, 0.15))):
    a = rad(az)
    root = HC + V((math.sin(a) * 0.095, -math.cos(a) * 0.06 + 0.02, 0.1))
    d = V((math.sin(a) * 0.55, 0.45, 1.0)).normalized()
    side_ = V((math.cos(a), math.sin(a), 0))
    pts = [root + d * L * t + V((0, 0.04, 0)) * t * t for t in (0, 0.35, 0.7, 1.0)]
    P('crown_blade', ck.tube(pts, lambda t: (0.03 * (1 - t) + 0.004, 0.009 * (1 - 0.5 * t)), n=6, p=1.4, up=side_, cap0='flat', cap1='point'), 'Stone',
      bind='head', group='head', sharp=30)
    P('crown_tip', ck.tube([pts[2] + (pts[3] - pts[2]) * 0.4, pts[3] + d * 0.012], lambda t: (0.012 * (1 - t) + 0.002, 0.005), n=6, up=side_, cap1='point'), 'Gold', bind='head', group='head')
P('crown_gem', ck.ellipsoid(HC + V((0, -0.11, 0.075)), (0.016, 0.01, 0.02), u=8, v=6), 'Core', bind='head', group='head')
# a halo of gold hanging behind the head
P('halo', ck.torus(HC + V((0, 0.16, 0.08)), 0.17, 0.011, seg=32, rseg=5, axis=V((0, 1, -0.35))), 'Gold', bind='head', group='halo')
for k in range(8):
    a = 2 * PI * k / 8
    q = Quaternion(V((0, 1, -0.35)).normalized(), a)
    P('halo_spark', ck.ellipsoid(HC + V((0, 0.16, 0.08)) + q @ V((0.17, 0, 0)).cross(V((0, 1, -0.35)).normalized()).normalized() * 0.17, (0.012, 0.012, 0.012), u=6, v=4),
      'Core', bind='head', group='halo')

# ---------------------------------------------------------------- waist, sash and plume
bp_, bn_ = an.superellipse_path(0.98, 0.15, 0.11, n=28, p=2.6)
P('belt', an.band(bp_, bn_, 0.07, 0.02), 'Stone', bind='hips', sharp=40)
bp2, bn2 = an.superellipse_path(1.012, 0.152, 0.112, n=28, p=2.6)
P('belt_trim', an.band(bp2, bn2, 0.012, 0.024), 'Gold', bind='hips')
P('medallion', ck.xform(ck.ellipsoid(V(), (0.04, 0.04, 0.012), u=16, v=6), Matrix.Translation(V((0, -0.134, 0.98))) @ Matrix.Rotation(rad(90), 4, 'X')), 'Gold', bind='hips')
P('medallion_gem', ck.ellipsoid(V((0, -0.147, 0.98)), (0.018, 0.01, 0.018), u=8, v=6), 'Core', bind='hips')
for sx in (-1, 1):
    tasset = ck.lathe([(0.16, 0.97), (0.175, 0.9), (0.185, 0.84)], seg=6, phi0=rad(sx * 62), phi1=rad(sx * 118), fn=lambda ph, j, x, y, z: (x, y * 0.7, z))
    ck.solid(tasset, 0.018)
    P('tasset', tasset, 'Stone', bind='hips', sharp=40)
for nm, ch, yflip in (('front', 'sash_f', -1), ('back', 'sash_b', 1)):
    names = CHAINS[ch]
    cp = [BP[b][0] for b in names] + [BP[names[-1]][1]]
    rows = []
    for i in range(10):
        t = i / 9
        seg = min(int(t * 3), 2)
        c = cp[seg].lerp(cp[seg + 1], t * 3 - seg)
        w = lerp(0.085, 0.11, t)
        rows.append([c + V((lerp(-w, w, k / 5), 0.008 * math.sin(k * 1.9 + 1) * t * yflip, 0)) for k in range(6)])
    # a pointed hem
    rows[-1] = [p + V((0, 0, 0.05 * (1 - abs(k / 5 * 2 - 1)) - 0.03)) for k, p in enumerate(rows[-1])]
    sb = bd.ribbon_bind(BP, {nm: names}, pin_bone='hips', pin_z=(0.93, 0.97), blend=0.07)
    P('sash', ck.sheet(rows, thickness=0.01), 'Sash', bind=sb, group='sash')
    P('sash_hem', ck.tube([p + V((0, 0.006 * yflip, 0.004)) for p in rows[-1]], 0.008, n=5), 'Gold', bind=sb, group='sash')
    P('sash_emblem', ck.tube([rows[4][2] + V((0, 0.008 * yflip, 0.02)), rows[5][3] + V((0, 0.008 * yflip, -0.02))], 0.012, n=5), 'Gold', bind=sb, group='sash')

# the plume: a twisting cone of energy along its chain, with deeper ribbons spiraling around it
pnames = CHAINS['plume']
cp = [BP[b][0] for b in pnames] + [BP[pnames[-1]][1]]
path = []
for i in range(len(cp) - 1):
    for k in range(3):
        path.append(cp[i].lerp(cp[i + 1], k / 3))
path.append(cp[-1])
plume_bind = bd.ribbon_bind(BP, {'p': pnames}, pin_bone='hips', pin_z=(0.9, 0.95), blend=0.08)
P('plume', ck.tube(path, lambda t: 0.125 * (1 - t) ** 0.9 + 0.01, n=16, cap0='round', cap1='point',
                   fn=lambda t, th, x, y: (x * (1 + 0.12 * math.sin(th * 3 + t * 9)), y * (1 + 0.12 * math.sin(th * 3 + t * 9)))), 'Energy', bind=plume_bind, group='plume')
for k in range(3):
    pts = []
    for i, p in enumerate(path):
        t = i / (len(path) - 1)
        a = 2 * PI * k / 3 + t * 5.5
        r = (0.125 * (1 - t) ** 0.9 + 0.01) * 1.05
        pts.append(p + V((math.cos(a) * r, math.sin(a) * r, 0)))
    P('plume_ribbon', ck.tube(pts, lambda t: (0.022 * (1 - t) + 0.003, 0.008), n=5, cap1='point'), 'EnergyDeep', bind=plume_bind, group='plume')

# ---------------------------------------------------------------- orbiting shards
for i, (a, r, z, k) in enumerate(SHARDS):
    c = V((math.sin(rad(a)) * r, -math.cos(rad(a)) * r, z))
    sh = ck.ellipsoid(c, (0.08 * k, 0.065 * k, 0.17 * k), u=5, v=4, fn=lambda un, p: p * (1 + 0.15 * math.sin(un.x * 7 + un.z * 5)))
    ck.rotate(sh, V((0, 1, 0)), rad(20 + 25 * i), c)
    P('shard', sh, 'Stone', bind='shard.%d' % i, group='shard%d' % i, flat=True)
    P('shard_vein', ck.torus(c, 0.07 * k, 0.009, seg=10, rseg=4, axis=V((0.4, 0.2, 1))), 'Energy', bind='shard.%d' % i, group='shard%d' % i)

body, TRIS, TOP = ck.assemble('Ascendant', rig, HEIGHT)

if OPTS['skip_anim']:
    if OPTS['out']:
        ck.export(rig, body, OPTS['out'])
    print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
    raise SystemExit

# ---------------------------------------------------------------- motion
COLL = [('capsule', 'hips', 0.17), ('capsule', 'spine', 0.15), ('capsule', 'chest', 0.15)]


def cloth(drag=0.03, stiff=0.04, damp=0.08, flutter=None):
    R = ck.Rig(rig)
    out = [ck.Chain(R, CHAINS['plume'], stiff=stiff * 1.5, damp=damp, drag=drag, falloff=0.6, colliders=(), planes=bd.FLOOR, flutter=flutter, seed=0.7)]
    for i, (ch, plane) in enumerate((('sash_f', ('hips', (0, -0.15, 0.9), (0, -1, 0), 0.0)), ('sash_b', ('hips', (0, 0.15, 0.9), (0, 1, 0), 0.0)))):
        out.append(ck.Chain(R, CHAINS[ch], stiff=stiff, damp=damp, drag=drag, falloff=0.5, colliders=COLL, planes=[plane, (None, None, None, 0.02)],
                            flutter=flutter, seed=1.5 + i))
    return out


arm, bend, clav, side = mo.arm, mo.bend, mo.clav, mo.side
HOVER = 0.06
IDLE = mo.pose(None,
               at_hips=(0, 0.0, HOVER), hips=(-2, 0, 0), spine=(2, 0, 0), chest=(4, 0, 0), neck=(-2, 0, 0), head=(2, 0, 0),
               shoulder_L=clav('L', 4, 2), shoulder_R=clav('R', 4, 2),
               upper_arm_L=arm('L', 14, 22, 10), forearm_L=bend('L', 40), hand_L=bend('L', -20, 10),
               upper_arm_R=arm('R', 14, 22, 10), forearm_R=bend('R', 40), hand_R=bend('R', -20, 10))
LAG = {'forearm.L': 0.8, 'forearm.R': 0.8, 'hand.L': 1.5, 'hand.R': 1.5, 'head': 1.0, 'neck': 0.5}
LAG_HIT = {'forearm.L': 0.25, 'forearm.R': 0.25, 'hand.L': 0.5, 'hand.R': 0.5, 'head': 0.6, 'neck': 0.3}


def shards(f, period, spin=360.0, bob=0.025):
    """The orbit turns `spin` degrees a loop; each shard bobs and tumbles on its own phase."""
    p = {'orbit': (0, 0, spin * f / period)}
    for i in range(len(SHARDS)):
        ph = 2 * PI * f / period + i * 2.1
        p['@shard.%d' % i] = (0, 0, bob * math.sin(ph))
        p['shard.%d' % i] = (12 * math.sin(ph + 0.5), 0, 360 * f / period * (1 if i % 2 else -1))
    return p


IDLE_N = 72


def idle_fn(f):
    ph = 2 * PI * f / IDLE_N
    b = math.sin(ph)
    layer = mo.pose(None,
                    at_hips=(0.006 * math.sin(ph), 0.004 * math.cos(ph), 0.03 * math.sin(2 * ph)),
                    hips=(1.0 * math.sin(2 * ph - 0.8), 1.2 * math.sin(ph), 2 * math.sin(ph + 0.4)),
                    chest=(1.6 * math.sin(2 * ph - 1.2), 0, -1.5 * math.sin(ph + 0.4)),
                    shoulder_L=clav('L', 2 * math.sin(2 * ph - 1.3)), shoulder_R=clav('R', 2 * math.sin(2 * ph - 1.3)),
                    upper_arm_L=arm('L', 3 * math.sin(2 * ph - 1.6), 4 * math.sin(2 * ph - 1.5)), upper_arm_R=arm('R', 3 * math.sin(2 * ph - 1.6), 4 * math.sin(2 * ph - 1.5)),
                    forearm_L=bend('L', 5 * math.sin(2 * ph - 2.0)), forearm_R=bend('R', 5 * math.sin(2 * ph - 2.0)),
                    hand_L=bend('L', 8 * math.sin(2 * ph - 2.4), 0, 6 * math.sin(ph)), hand_R=bend('R', 8 * math.sin(2 * ph - 2.4), 0, 6 * math.sin(ph)),
                    head=(-1.5 * math.sin(2 * ph - 1.6), 0, 4 * math.sin(ph + 1.0)))
    p = mo.add(IDLE, layer)
    p.update(shards(f, IDLE_N))
    return mo.split(p)


RUN_N = 20


def run_fn(f):
    ph = 2 * PI * f / RUN_N
    # a gliding lean, arms swept back, the plume and sash streaming behind
    p = mo.pose(None,
                at_hips=(0, -0.03, HOVER + 0.015 * math.sin(2 * ph)), hips=(18 + 1.5 * math.sin(2 * ph - 0.5), 1.5 * math.sin(ph), 0),
                spine=(4, 0, 0), chest=(2 + 1.2 * math.sin(2 * ph - 1.0), 0, 0), neck=(-8, 0, 0), head=(-12, 0, 0),
                shoulder_L=clav('L', 6, -6), shoulder_R=clav('R', 6, -6),
                upper_arm_L=arm('L', -32 + 3 * math.sin(2 * ph - 1.2), 34, -6), forearm_L=bend('L', 24 + 4 * math.sin(2 * ph - 1.6)), hand_L=bend('L', -30, 10),
                upper_arm_R=arm('R', -32 + 3 * math.sin(2 * ph - 1.2), 34, -6), forearm_R=bend('R', 24 + 4 * math.sin(2 * ph - 1.6)), hand_R=bend('R', -30, 10))
    p.update(shards(f, RUN_N, spin=0.0, bob=0.02))
    # the shards trail in a loose wedge while gliding
    for i in range(len(SHARDS)):
        p['@shard.%d' % i] = (0, 0.12 + 0.03 * i, 0.02 * math.sin(2 * ph + i * 2.1))
    return mo.split(p)


def with_shards(tl, n):
    def f(fr):
        p = tl(fr)
        p.update(shards(fr, 72))
        return mo.split(p)
    return f


# Attack: a bolt flung from the right hand, leaving at frame 9.
A4 = mo.pose(IDLE, at_hips=(0, 0.03, HOVER + 0.02), hips=(-4, 0, -14), spine=(-2, 0, -8), chest=(-4, 0, -14), head=(2, 0, 16),
             shoulder_R=clav('R', 8, -10), upper_arm_R=arm('R', -26, 44, -24), forearm_R=bend('R', 96), hand_R=bend('R', -50),
             upper_arm_L=arm('L', 40, 26, 20), forearm_L=bend('L', 50), hand_L=bend('L', -30))
A6 = mo.pose(A4, chest=(-5, 0, -18), upper_arm_R=arm('R', -30, 48, -26), forearm_R=bend('R', 102))
A9 = mo.pose(IDLE, at_hips=(0, -0.05, HOVER - 0.01), hips=(8, 0, 12), spine=(4, 0, 6), chest=(8, 0, 12), head=(-4, 0, -14),
             shoulder_R=clav('R', 4, 12), upper_arm_R=arm('R', 86, 8, -6), forearm_R=bend('R', 4), hand_R=bend('R', -72),
             upper_arm_L=arm('L', -20, 34, 0), forearm_L=bend('L', 40), hand_L=bend('L', -20))
A11 = mo.pose(A9, upper_arm_R=arm('R', 94, 8, -6), hand_R=bend('R', -80), chest=(8, 0, 15))
A15 = mo.pose(A9, at_hips=(0, -0.04, HOVER), chest=(6, 0, 8), upper_arm_R=arm('R', 70, 12, 0), forearm_R=bend('R', 18), hand_R=bend('R', -50))
ATTACK = mo.Timeline([(0, IDLE), (4, A4), (6, A6, 'e'), (9, A9), (11, A11), (15, A15, 'e'), (24, IDLE, 'e')], lag=LAG_HIT)

# Cast: both arms rise to gather the power overhead, then drive it forward at frame 8.
C4 = mo.pose(IDLE, at_hips=(0, 0.04, HOVER + 0.07), hips=(-6, 0, 0), spine=(-4, 0, 0), chest=(-8, 0, 0), neck=(-4, 0, 0), head=(-10, 0, 0),
             shoulder_L=clav('L', 12, 4), shoulder_R=clav('R', 12, 4),
             upper_arm_L=arm('L', 150, 26, 0), forearm_L=bend('L', 34), hand_L=bend('L', -20),
             upper_arm_R=arm('R', 150, 26, 0), forearm_R=bend('R', 34), hand_R=bend('R', -20))
C6 = mo.pose(C4, at_hips=(0, 0.05, HOVER + 0.09), chest=(-10, 0, 0), upper_arm_L=arm('L', 156, 24, 0), upper_arm_R=arm('R', 156, 24, 0))
C8 = mo.pose(IDLE, at_hips=(0, -0.07, HOVER - 0.01), hips=(10, 0, 0), spine=(6, 0, 0), chest=(10, 0, 0), head=(-8, 0, 0),
             shoulder_L=clav('L', 6, 12), shoulder_R=clav('R', 6, 12),
             upper_arm_L=arm('L', 84, 10, -12), forearm_L=bend('L', 4), hand_L=bend('L', -76),
             upper_arm_R=arm('R', 84, 10, -12), forearm_R=bend('R', 4), hand_R=bend('R', -76))
C10 = mo.pose(C8, upper_arm_L=arm('L', 92, 10, -12), upper_arm_R=arm('R', 92, 10, -12), at_hips=(0, -0.08, HOVER - 0.015))
C13 = mo.pose(C8, at_hips=(0, -0.06, HOVER), upper_arm_L=arm('L', 72, 14, -6), forearm_L=bend('L', 14), upper_arm_R=arm('R', 72, 14, -6), forearm_R=bend('R', 14))
CAST = mo.Timeline([(0, IDLE), (4, C4), (6, C6, 'e'), (8, C8), (10, C10), (13, C13, 'e'), (20, IDLE, 'e')], lag=LAG_HIT)

# Death: the light gutters, the body sags, falls forward to the ground; the shards drop.
D4 = mo.pose(IDLE, at_hips=(0, 0.05, HOVER + 0.03), hips=(-10, 0, 0), chest=(-16, 0, 6), head=(-24, 8, 6),
             upper_arm_L=arm('L', 30, 50, 0), forearm_L=bend('L', 20), upper_arm_R=arm('R', 30, 50, 0), forearm_R=bend('R', 24))
D12 = mo.pose(IDLE, at_hips=(0, 0.02, -0.35), hips=(14, 4, 0), spine=(8, 0, 0), chest=(18, 0, 0), neck=(10, 0, 0), head=(20, 6, 0),
              upper_arm_L=arm('L', 8, 14, 0), forearm_L=bend('L', 10), upper_arm_R=arm('R', 8, 14, 0), forearm_R=bend('R', 12))
D22 = mo.pose(D12, at_hips=(0, -0.15, -0.75), hips=(52, 6, -4), chest=(12, 0, 0), head=(4, 0, 20),
              upper_arm_L=arm('L', 70, 30, 0), forearm_L=bend('L', 20), upper_arm_R=arm('R', 66, 30, 0), forearm_R=bend('R', 20))
LIE = mo.pose(D12, at_hips=(0, -0.35, -1.2), hips=(86, 8, -6), spine=(2, 0, 0), chest=(-2, 0, 0), neck=(-10, 0, 0), head=(-20, 0, 70),
              upper_arm_L=arm('L', 110, 50, 0), forearm_L=bend('L', 30), upper_arm_R=arm('R', 20, 40, 0), forearm_R=bend('R', 16))
D29 = mo.pose(LIE, hips=(90, 8, -6))
D33 = mo.pose(LIE, at_hips=(0, -0.35, -1.14), hips=(84, 8, -6))
DEATH_TL = mo.Timeline([(0, IDLE), (4, D4), (12, D12), (22, D22), (29, D29), (33, D33), (40, LIE, 'e')], lag=LAG)


def death_fn(f):
    p = DEATH_TL(f)
    p.update(shards(min(f, 10), 72, bob=0.0))
    # the shards tumble down to the floor beside the body
    k = smooth(4, 24, f)
    for i, (a, r, z, sz) in enumerate(SHARDS):
        p['@shard.%d' % i] = (0, 0, -(z - 0.06) * k + 0.04 * math.sin(PI * smooth(24, 32, f)) * (1 - smooth(32, 40, f)))
        p['shard.%d' % i] = (70 * k * (1 if i % 2 else -1), 40 * k, 0)
    return mo.split(p)


GROUND = [('hips', 0.3, 0.13), ('chest', 0.5, 0.15), ('chest', 1.0, 0.1), ('head', 0.45, 0.13), ('hand.L', 0.9, 0.03), ('hand.R', 0.9, 0.03),
          ('forearm.L', 0, 0.06), ('forearm.R', 0, 0.06), ('head', 0.9, 0.03)]

ck.bake_clip(rig, 'Idle', IDLE_N, idle_fn, loop=True, chains=cloth())
ck.bake_clip(rig, 'Run', RUN_N, run_fn, loop=True, velocity=(0, -RUN_SPEED, 0), chains=cloth(drag=0.03, stiff=0.012, damp=0.03, flutter=(12.0, RUN_N / 30)))
ck.bake_clip(rig, 'Attack', 24, with_shards(ATTACK, 24), chains=cloth())
ck.bake_clip(rig, 'Cast', 20, with_shards(CAST, 20), chains=cloth())
ck.bake_clip(rig, 'Death', 40, death_fn, chains=cloth(), ground=GROUND)

if OPTS['out']:
    ck.export(rig, body, OPTS['out'])
if OPTS['blend']:
    ck.save_blend(OPTS['blend'])
print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
