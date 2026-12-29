"""
The Veiled Fist: a blind monk, bare-chested and carved with muscle, in a team-colored blindfold whose
two long tails stream behind. Shaved sides with slicked-back hair tied up in a topknot, a string of big
wooden prayer beads, gold armbands, bandaged forearms with studded knuckle bars, a wide sash
with gold piping, rope and medallion, dark baggy trousers gathered into wrapped shins, and soft boots.
Modeled from a turnaround sheet.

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
import bpy
from mathutils import Matrix, Quaternion
from mathutils.kdtree import KDTree

OPTS = ck.cli()
ck.reset()

HEIGHT = 1.94
RUN_SPEED = 345 * HEIGHT / 170

# ---------------------------------------------------------------- palette
ck.material('Skin', '#f4b586', rough=0.55)
ck.material('Scar', '#c67f62', rough=0.6)
ck.material('MonkHair', '#3d3533', rough=0.45, spec=0.5)
ck.material('Band', '#d8453f', rough=0.75)
ck.material('Mouth', '#7d4238')
ck.material('Bead', '#a8702f', rough=0.3, spec=0.7)
ck.material('MonkGold', '#dca544', rough=0.32, spec=0.9)
ck.material('MonkWrap', '#eadcbd', rough=0.88)
ck.material('Boot', '#e2d5b8', rough=0.8)
ck.material('Cord', '#a5743f', rough=0.8)
ck.material('MonkSash', '#735248', rough=0.8)
ck.material('MonkPants', '#58585a', rough=0.88)
ck.material('Sole', '#a5845a', rough=0.9)

# skin holds a little light of its own, so the body still reads when the sun is behind him
_skin = next(n for n in ck.MATS['Skin'].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
_skin.inputs['Emission Color'].default_value = _skin.inputs['Base Color'].default_value
_skin.inputs['Emission Strength'].default_value = 0.08

# ---------------------------------------------------------------- skeleton: Exiled Blade's, broader in the shoulders
J = dict(hips=(0, 0, 0.92), spine=(0, 0, 1.04), chest=(0, 0, 1.18), neck=(0, 0, 1.43),
         head=(0, -0.004, 1.52), crown=(0, -0.004, 1.92),
         clav=(0.035, -0.012, 1.405), shoulder=(0.214, 0.004, 1.394), elbow=(0.308, 0.014, 1.130),
         wrist=(0.388, -0.028, 0.900), hand=(0.418, -0.05, 0.745),
         hip=(0.1, 0, 0.92), knee=(0.124, -0.012, 0.52), ankle=(0.135, 0.0, 0.1),
         ball=(0.135, -0.13, 0.03), toe=(0.135, -0.205, 0.03))
BONES = ck.humanoid(J)
CHAINS = {}


def add_chain(name, pts, parent):
    names = ['%s.%d' % (name, i) for i in range(len(pts) - 1)]
    for i in range(len(names)):
        BONES.append((names[i], pts[i], pts[i + 1], parent if i == 0 else names[i - 1]))
    CHAINS[name] = names


# fingers: one bone across the knuckles, one from the middle joints on, and the thumb, so the open hands
# of the sheet can close into fists
HAND_S = 1.42
for s, sx in (('L', 1), ('R', -1)):
    w_, h_ = (V((J[k][0] * sx, J[k][1], J[k][2])) for k in ('wrist', 'hand'))
    HAND_AT = (s, w_ + (w_ - V((J['elbow'][0] * sx, *J['elbow'][1:]))).normalized() * 0.004, h_ - w_, V((-sx, 0.10, 0)))

    def hp(x, y, z, at=HAND_AT):
        return an.hand_point(*at, V((x, y, z)) * HAND_S)
    BONES += [('fingers.' + s, hp(-.001, 0, -.086), hp(-.0155, 0, -.120), 'hand.' + s), ('fingertips.' + s, hp(-.0155, 0, -.120), hp(-.050, 0, -.146), 'fingers.' + s),
              ('thumb.' + s, hp(-.009, -.033, -.032), hp(-.030, -.072, -.090), 'hand.' + s)]

HS = 0.96
HC = V((0, -0.012, 1.663))   # between the eyes
BAND_Z = HC.z + 0.001
for s, sx in (('l', 1), ('r', -1)):
    add_chain('band_' + s, [(sx * 0.016, 0.122, BAND_Z + 0.008), (sx * 0.042, 0.168, BAND_Z - 0.124), (sx * 0.062, 0.196, BAND_Z - 0.262),
                            (sx * 0.076, 0.220, BAND_Z - (0.414 if s == 'l' else 0.452))], 'head')
for s, sx in (('l', 1), ('r', -1)):
    add_chain('cord_' + s, [(sx * 0.078, -0.150, 0.974), (sx * 0.094, -0.162, 0.880), (sx * 0.106, -0.163, 0.774)], 'hips')
add_chain('flap', [(0, -0.140, 0.94), (0, -0.155, 0.78), (0, -0.162, 0.626)], 'hips')
rig = ck.armature('VeiledFist', BONES)
BP = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}
chain = bd.chain

# painted wear per material: how much darker flats and creases are than ridges, how sharply, how warm
PAINT = {'MonkGold': (0.62, 2.0, 0.35), 'Bead': (0.40, 1.2, 0.3), 'MonkWrap': (0.32, 3.0, 0.25), 'Boot': (0.34, 4.0, 0.25), 'Cord': (0.4, 2.5, 0.2),
         'MonkSash': (0.45, 4.0, 0.12), 'MonkPants': (0.55, 5.5, 0.0), 'Band': (0.45, 4.0, 0.0), 'Sole': (0.4, 2.0, 0.2)}


def lit(n):
    """Painted light on bare skin: sides and undersides fall into warm shade, so the muscles read
    under flat light too."""
    return lerp(.52, 1.0, smooth(-.50, .62, .62 * n.z + .56 * abs(n.y)))


def soften(bm, move=0.35):
    """One pass of averaging over neighbors, position and paint, so carved lines don't stair-step."""
    lay = bm.verts.layers.float_color['tint']
    new = {v: sum((V(e.other_vert(v)[lay]) for e in v.link_edges), V((0, 0, 0, 0))) / len(v.link_edges) for v in bm.verts}
    pos = {v: sum((e.other_vert(v).co for e in v.link_edges), V()) / len(v.link_edges) for v in bm.verts}
    for v in bm.verts:
        v[lay] = V(v[lay]).lerp(new[v], .5)
        if not v.is_boundary:
            v.co = v.co.lerp(pos[v], move)


def P(name, bm, mat=None, bind='chest', group='core', tone=1.0, **kw):
    """A part, painted for its material; tone darkens it."""
    if tone != 1.0:
        ck.tint(bm, lambda co, n: tone)
    if mat in PAINT:
        ck.edge_tint(bm, *PAINT[mat])
    return ck.part(name, bm, mat, bind=bind, group=group, **kw)


def polar(q, axis):
    """Turns a part built around +Z onto `axis` at q."""
    return Matrix.Translation(V(q)) @ V((0, 0, 1)).rotation_difference(V(axis).normalized()).to_matrix().to_4x4()


# ---------------------------------------------------------------- the bare torso and neck, one carved surface
TW = ck.K([(0.97, .150), (1.03, .147), (1.09, .146), (1.14, .149), (1.19, .163), (1.242, .183), (1.29, .194), (1.34, .199), (1.385, .202), (1.412, .200),
           (1.432, .182), (1.450, .150), (1.470, .114), (1.490, .088), (1.507, .077), (1.525, .0690), (1.56, .0640), (1.61, .060)])
TD = ck.K([(0.97, .108), (1.03, .106), (1.09, .106), (1.14, .109), (1.19, .116), (1.242, .124), (1.29, .128), (1.34, .126), (1.385, .115), (1.42, .101),
           (1.45, .087), (1.475, .076), (1.50, .068), (1.525, .064), (1.56, .060), (1.61, .058)])
TY = ck.K([(0.97, -.006), (1.09, -.010), (1.19, -.010), (1.29, -.003), (1.36, .006), (1.42, .016), (1.475, .020), (1.525, .010), (1.56, .004), (1.61, .000)])

# muscle lines as (|x|, height) paths: depth, softness and how dark they are painted
CUTS_F = [
    ([(.004, 1.278), (.020, 1.258), (.050, 1.247), (.090, 1.245), (.127, 1.254), (.158, 1.276), (.182, 1.306)], .0070, .0110, .58),  # under the pecs
    ([(0, 1.262), (0, 1.395)], .0055, .0095, .34), ([(0, 1.05), (0, 1.25)], .0045, .0085, .40),                                       # breastbone, midline
    ([(.006, 1.202), (.030, 1.213), (.060, 1.212), (.082, 1.198)], .0035, .0095, .36),
    ([(0, 1.122), (.022, 1.129), (.055, 1.131), (.084, 1.143)], .0045, .0095, .44),
    ([(.012, 1.056), (.050, 1.063), (.078, 1.080)], .0035, .0095, .32),
    ([(.080, 1.212), (.094, 1.170), (.087, 1.120), (.079, 1.070), (.060, 1.020)], .0045, .0120, .42),                                # outer edge of the abs
    ([(.170, 1.240), (.140, 1.216), (.114, 1.207)], .0035, .0090, .34), ([(.164, 1.212), (.136, 1.188), (.112, 1.180)], .0035, .0090, .34),
    ([(.156, 1.184), (.132, 1.162), (.110, 1.152)], .0035, .0090, .30),                                                              # serratus
    ([(.132, 1.110), (.108, 1.064), (.085, 1.020)], .0030, .0110, .30),
    ([(.014, 1.402), (.050, 1.411), (.090, 1.421), (.150, 1.432)], .0035, .0100, .32),                                                # under the collarbones
    ([(.010, 1.414), (.030, 1.460), (.050, 1.505), (.060, 1.550)], .0035, .0095, .34), ([(0, 1.402), (0, 1.420)], .0060, .0120, .42)]
CUTS_B = [
    ([(0, 1.03), (0, 1.41)], .0080, .0120, .46),                                                                                   # spine
    ([(.045, 1.405), (.060, 1.360), (.082, 1.315), (.120, 1.285), (.168, 1.292)], .0070, .0130, .56),                                 # shoulder blades
    ([(.030, 1.075), (.055, 1.150), (.085, 1.220), (.110, 1.280)], .0055, .0130, .46),
    ([(.008, 1.245), (.030, 1.300), (.052, 1.350), (.100, 1.402), (.150, 1.430)], .0040, .0120, .38)]


def path_dist(px, pz, path):
    best = 9.0
    for (ax, az), (bx, bz) in zip(path, path[1:]):
        dx, dz = bx - ax, bz - az
        t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))
        best = min(best, math.hypot(px - ax - dx * t, pz - az - dz * t))
    return best


def muscle(x, z, front):
    """(outward offset, paint) of the carving at a point of the front (1) or back (0)."""
    ax, off, dark = abs(x), 0.0, 1.0
    for path, depth, soft, paint in (CUTS_F if front else CUTS_B):
        g = gauss(path_dist(ax, z, path), soft)
        off -= depth * g
        dark *= 1 - min(.72, 1.35 * paint) * g
    if front:
        off += .020 * gauss(ax - .088, .072) * smooth(1.238, 1.272, z) * (1 - smooth(1.30, 1.41, z))
        off += sum(a * gauss(ax - .043, .031) * gauss(z - zc, .027) for a, zc in ((.0080, 1.170), (.0075, 1.096), (.0040, 1.230)))
        off += .005 * gauss(ax - .122, .030) * gauss(z - 1.09, .05)
        off += .0055 * gauss(path_dist(ax, z, [(.016, 1.413), (.05, 1.422), (.09, 1.432), (.15, 1.444)]), .009)
        n = math.exp(-(x / .007) ** 2 - ((z - 1.078) / .008) ** 2)
        off, dark = off - .006 * n, dark * (1 - .5 * n)
    else:
        off += .013 * gauss(ax - .125, .05) * gauss(z - 1.24, .08) + .012 * gauss(ax - .100, .045) * gauss(z - 1.35, .045)
        off += .007 * gauss(ax - .032, .018) * smooth(1.03, 1.1, z) * (1 - smooth(1.25, 1.35, z)) + .006 * gauss(ax - .040, .03) * gauss(z - 1.41, .05)
    return off, dark


tz = [0.97, 1.01, 1.035] + [1.05 + 0.0104 * i for i in range(39)] + [1.458, 1.471, 1.486, 1.502, 1.520, 1.540, 1.565, 1.61]
NT = 68
rows = []
for z in tz:
    r = []
    e = 2 / lerp(2.35, 2.0, smooth(1.40, 1.50, z))
    for i in range(NT):
        u = 2 * PI * i / NT
        a = u - 0.40 * math.sin(u) + 0.06 * math.sin(2 * u)  # columns crowd toward the front
        sa, ca = math.sin(a), math.cos(a)
        r.append(V((TW(z) * math.copysign(abs(sa) ** e, sa), TY(z) - TD(z) * math.copysign(abs(ca) ** e, ca), z)))
    rows.append(r)
torso = ck.loft(rows, pole0=V((0, 0, 0.965)), pole1=V((0, 0, 1.612)))


def faces(y, z):
    """How far a point belongs to the front and to the back carving: neither on the flanks."""
    d = TY(z) - y
    return smooth(.004, .060, d), smooth(.004, .060, -d)


def carve(p):
    f, b = faces(p.y, p.z)
    d = V((p.x / TW(p.z) ** 2, (p.y - TY(p.z)) / TD(p.z) ** 2, 0)).normalized()
    return p + d * (f * muscle(p.x, p.z, 1)[0] + b * muscle(p.x, p.z, 0)[0])


ck.deform(torso, carve)


def torso_paint(co, n):
    f, b = faces(co.y, co.z)
    k = lit(n) * lerp(1.0, muscle(co.x, co.z, 1)[1], f) * lerp(1.0, muscle(co.x, co.z, 0)[1], b)
    k *= lerp(0.82, 1.0, smooth(1.02, 1.30, co.z))  # the belly sits in the chest's shade
    c = ck.burn(k, 0.42)
    shade = .9 * smooth(1.425, 1.500, co.z - 0.25 * co.y) * smooth(.06, -.02, co.y)  # under the chin
    return tuple(a * lerp(1.0, b, shade) for a, b in zip(c, (.52, .33, .26)))


ck.tint(torso, torso_paint)
soften(torso)


def torso_bind(co):
    w = ck.chain_weights(co, ['hips', 'spine', 'chest', 'neck', 'head'], BP, 0.05)
    for s, sx in (('L', 1), ('R', -1)):
        k = 0.65 * smooth(0.10, 0.18, co.x * sx) * smooth(1.29, 1.38, co.z)
        if k > 0:
            w = {b: v * (1 - k) for b, v in w.items()}
            w['shoulder.' + s] = w.get('shoulder.' + s, 0) + k
    return w


# ---------------------------------------------------------------- the arms, welded onto the torso
RF = ck.K([(-.05, .058), (.05, .068), (.20, .075), (.35, .070), (.50, .059), (.70, .058), (.88, .050), (1.0, .046), (1.15, .052), (1.35, .055), (1.60, .046), (1.85, .035), (2.0, .032)])
RL = ck.K([(-.05, .046), (.05, .055), (.20, .061), (.35, .058), (.50, .050), (.70, .050), (.88, .045), (1.0, .045), (1.12, .054), (1.30, .060), (1.55, .051), (1.85, .037), (2.0, .034)])


class Arm:
    """One arm's axis (0 shoulder, 1 elbow, 2 wrist), its muscles and its bare upper surface."""

    def __init__(self, s, sx):
        self.sx = sx
        self.S, self.E, self.W, self.H = (V((J[k][0] * sx, J[k][1], J[k][2])) for k in ('shoulder', 'elbow', 'wrist', 'hand'))
        self.up, self.lo = (self.E - self.S).normalized(), (self.W - self.E).normalized()
        us = [.125] + [.165 + 1.095 * i / 19 for i in range(20)]
        self.bm = ck.tube([self.axis(u) for u in us], [(RF(u), RL(u)) for u in us], n=22, up=V((0, -1, 0)), cap0='round', cap1='flat')
        ck.deform(self.bm, lambda p: (lambda r: p + r[2] * r[0])(self.flesh(p)))
        ck.tint(self.bm, lambda co, n: ck.burn(self.flesh(co)[1] * lit(n), .42))
        soften(self.bm)

    def axis(self, u):
        return self.S.lerp(self.E, u) if u < 1 else self.E.lerp(self.W, u - 1)

    def limb(self, p):
        """(position along the limb, direction off its axis) of a point."""
        a = clamp((p - self.S).dot(self.up) / (self.E - self.S).length, -.2, 1)
        b = clamp((p - self.E).dot(self.lo) / (self.W - self.E).length, 0, 1.1)
        u = a if a < 1 and b <= 0 else 1 + b
        d = p - self.axis(u)
        t = self.up if u < 1 else self.lo
        return u, (d - t * d.dot(t)).normalized()

    def flesh(self, p):
        """(outward offset, paint, direction) of the arm's muscles."""
        u, d = self.limb(p)
        f, o = -d.y, d.x * self.sx
        off = .016 * gauss(u - .70, .15) * max(0.0, f) ** 1.4 + .015 * gauss(u - .55, .19) * max(0.0, -f) ** 1.4 + .008 * gauss(u - .16, .16) * max(0.0, o)
        cuts = ((gauss(u - (.44 + .16 * o), .055) * smooth(-.7, .0, o), .0075, .50),                       # the deltoid's edge
                (gauss(o - .1, .20) * smooth(.30, .12, u) * smooth(-.02, .06, u) * abs(f), .0030, .26),    # its front and rear heads
                (gauss(f - .02, .22) * smooth(.46, .58, u) * smooth(1.0, .84, u), .0065, .46),             # biceps from triceps
                (gauss(u - 1.0, .060) * smooth(.2, .8, f), .0030, .38),
                (gauss(f - .30, .18) * smooth(1.02, 1.12, u) * smooth(.0, .5, o), .0030, .28))
        k = 1.0
        for c, depth, paint in cuts:
            off -= depth * c
            k *= 1 - 1.25 * paint * c
        return off, k, d


def kd_of(pts):
    kd = KDTree(len(pts))
    for i, q in enumerate(pts):
        kd.insert(q, i)
    kd.balance()
    return kd


def weld(body, limbs, reach=0.060, rounds=16):
    """The limbs joined to the body as one skin. Around the seam it is relaxed until it flows from one
    into the other. Returns the mesh and how much each vertex belongs to a limb."""
    src = []  # the boolean drops the limbs' paint, so it is looked up again: (position, limb share, paint)
    for k, b in [(0.0, body)] + [(1.0, b) for b in limbs]:
        t = b.verts.layers.float_color['tint']
        src += [(v.co.copy(), k, V(v[t])) for v in b.verts]
    skd = kd_of([c for c, _, _ in src])

    def obj(name, bm):
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        return o

    base = obj('weld', body)
    others = [obj('weld_limb', b) for b in limbs]
    for o in others:
        md = base.modifiers.new('weld', 'BOOLEAN')
        md.operation, md.solver, md.object = 'UNION', 'EXACT', o
    me = bpy.data.meshes.new_from_object(base.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bm = ck.bmesh.new()
    bm.from_mesh(me)
    for o in [base] + others:
        bpy.data.objects.remove(o)
    lay, tl = bm.verts.layers.float.new('limb'), bm.verts.layers.float_color['tint']
    seam = []
    for v in bm.verts:
        _, k, d = skd.find(v.co)
        v[lay], v[tl] = src[k][1], src[k][2]
        if d > 1e-5:
            seam.append(v.co.copy())
    kd = kd_of(seam)
    near = [v for v in bm.verts if kd.find(v.co)[2] < .010]
    ck.bmesh.ops.remove_doubles(bm, verts=near, dist=.0065)
    pull = {v: smooth(reach, reach * .25, kd.find(v.co)[2]) for v in bm.verts}
    pull = {v: k for v, k in pull.items() if k > 0}
    for i in range(rounds):
        new = {}
        for v in pull:
            nb = [e.other_vert(v) for e in v.link_edges]
            new[v] = (sum((o.co for o in nb), V()) / len(nb), sum(o[lay] for o in nb) / len(nb), sum((V(o[tl]) for o in nb), V((0, 0, 0, 0))) / len(nb))
        for v, (co, k, c) in new.items():
            v.co = v.co.lerp(co, .55 * pull[v])
            v[lay] = lerp(v[lay], k, .8 * pull[v])
            v[tl] = V(v[tl]).lerp(c, .35 * pull[v] if i < 4 else 0)
    ck.bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    ck.bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm, [(v.co.copy(), v[lay]) for v in bm.verts]


ARMS = {s: Arm(s, sx) for s, sx in (('L', 1), ('R', -1))}
skin, SHARE = weld(torso, [a.bm for a in ARMS.values()])
SHARE_KD = kd_of([c for c, _ in SHARE])
TS = an.Surface(skin)


def skin_bind(co):
    """The torso's weights running into the arm's across the welded seam."""
    k = SHARE[SHARE_KD.find(co)[1]][1]
    s = 'L' if co.x > 0 else 'R'
    out = {}
    for w, share in ((torso_bind(co), 1 - k), (ck.chain_weights(co, ['shoulder.' + s, 'upper_arm.' + s, 'forearm.' + s], BP, 0.045), k)):
        for b, v in w.items():
            if v * share > 1e-4:
                out[b] = out.get(b, 0) + v * share
    return out


P('skin', skin, 'Skin', bind=skin_bind, ao=0.8)


def on_skin(name, surf, pts, width, mat, bind, group='core', n=7, lift=0.0004):
    """A thin mark lying on the skin, tapered at both ends."""
    q = [surf.front(x, z) for x, z in [lerp2(pts, i / (n - 1)) for i in range(n)]]
    P(name, an.strap([a + b * lift for a, b in q], [b for _, b in q], width, 0.0011, under=0.002, taper=lambda t: max(.12, math.sin(PI * t) ** .6)), mat, bind=bind, group=group, ao=False)


def lerp2(pts, t):
    (a, b), (c, d) = pts
    return lerp(a, c, t), lerp(b, d, t)


for pts in (((.137, 1.342), (.070, 1.274)), ((.058, 1.240), (.004, 1.181)), ((-.122, 1.365), (-.170, 1.336))):
    on_skin('scar', TS, pts, 0.0048, 'Scar', torso_bind)
for sx in (-1, 1):
    q, nn = TS.front(sx * .128, 1.277)
    P('nipple', ck.xform(ck.ellipsoid(V(), (.0100, .0092, .0030), u=12, v=6), polar(q, nn)), 'Scar', bind=torso_bind, ao=False)

# prayer beads: big and wooden, lying on the shoulders and low on the chest
half = [(0, -.150, 1.347), (.051, -.145, 1.361), (.091, -.125, 1.387), (.113, -.090, 1.422), (.125, -.045, 1.460), (.1256, .005, 1.487), (.110, .062, 1.502), (.066, .108, 1.503), (0, .130, 1.500)]
loop = an.spline([V(p) for p in half] + [V((-x, y, z)) for x, y, z in reversed(half[1:-1])], 240, closed=True)
cum = [0.0]
for i in range(240):
    cum.append(cum[-1] + (loop[(i + 1) % 240] - loop[i]).length)
NB, BR = 19, 0.0250
for k in range(NB):
    want = cum[-1] * k / NB
    i = next(j for j in range(240) if cum[j + 1] >= want)
    q = loop[i].lerp(loop[(i + 1) % 240], (want - cum[i]) / (cum[i + 1] - cum[i]))
    loc, nn = TS.nearest(q)
    if (q - loc).dot(nn) < BR * 0.86:
        q = loc + nn * BR * 0.86
    w = torso_bind(loc)
    P('bead', ck.ellipsoid(q, (BR, BR, BR), u=10, v=7), 'Bead', bind=[(b, v) for b, v in w.items() if v > 0.01])

# ---------------------------------------------------------------- head: strong jaw, blindfold, shaved sides, topknot
head, _ = an.sculpted_head(HC, HS)


def man(p):
    """The youthful head made older: narrower skull, square jaw and chin, flatter cheeks."""
    q = (p - HC) / HS
    w = 0.92 * lerp(1.0, .95, smooth(-.02, -.09, q.z)) * lerp(1.0, 1.24, smooth(-.116, -.142, q.z))
    y = q.y - (.006 * smooth(-.100, -.135, q.z) + .007 * gauss(q.x, .011) * gauss(q.z + .040, .022)) * smooth(0, -.05, q.y)
    return HC + V((q.x * w, y, q.z)) * HS


ck.deform(head, man)
HSURF = an.Surface(head)
SKIN_FACE = an.face_tint(HC, HS, blush=(.97, .82, .76), lips=(.74, .47, .42))


def head_paint(co, n):
    c = SKIN_FACE(co, n)
    q = (co - HC) / HS
    front = q.y < -.02
    ax_ = abs(q.x)
    hollow = 0.0
    if front:  # painted planes: cheek hollows, the nose's sides and base, the folds beside the mouth
        hollow = .42 * gauss(ax_ - .074, .020) * gauss(q.z + .070, .030) + .46 * gauss(ax_ - .0170, .0070) * smooth(-.062, -.050, q.z) * smooth(.01, -.02, q.z)
        hollow += .40 * gauss(q.x, .018) * gauss(q.z + .0625, .0050) + .20 * gauss(ax_ - lerp(.030, .042, smooth(-.06, -.09, q.z)), .0065) * gauss(q.z + .075, .016)
    # stubble: the shaved sides above the ears and down the back of the head
    stub = smooth(-.050, -.036, q.y) * smooth(lerp(.012, -.082, smooth(.02, .05, q.y)), lerp(.022, -.066, smooth(.02, .05, q.y)), q.z)
    c = [a * b for a, b in zip(c, ck.burn((1 - min(.6, hollow)) * lit(n), .42))]
    lips = smooth(.036, .024, ax_) * gauss(q.z + .0855, .0105 - .10 * ax_ ** 1.4) if front else 0.0
    c = [a * lerp(1.0, b, .85 * lips) for a, b in zip(c, (.70, .42, .36))]
    return tuple(a * lerp(1.0, b, stub) for a, b in zip(c, (.36, .46, .60)))


P('head', ck.tint(head, head_paint), 'Skin', bind='head', group='head', ao=0.8)
for bm, m in an.sculpted_face(HC, HSURF, s=HS):
    if m in ('EyeWhite', 'Eye', 'Ink', 'Brow'):
        bm.free()  # under the blindfold
        continue
    if m == 'Skin':  # ears sit closer on the narrower skull
        ck.deform(bm, lambda p: V((p.x * 0.935, p.y + .002, p.z - .010)))
    if m == 'Mouth':  # a set mouth, its corners turned down
        ck.deform(bm, lambda p: p - V((0, .0004, .0075 * HS * (abs(p.x) / (.0345 * HS)) ** 2.2)))
    P('face', bm, m, bind='head', group='head')

NOSE = [(-.018, .0070, .0000), (-.030, .0085, .0012), (-.041, .0110, .0032), (-.048, .0142, .0050), (-.0535, .0152, .0048), (-.0575, .0128, .0026), (-.0600, .0085, -.0010)]  # height, half width, rise
nz = []
for z, w, rise in NOSE:
    r = []
    for u in (-1, -.80, -.52, -.26, 0, .26, .52, .80, 1):
        face, _ = HSURF.ray(HC + V((u * w, -.3, z)) * HS, V((0, 1, 0)))
        wing = .0024 * gauss(abs(u) - .72, .20) * gauss(z + .052, .006)  # nostrils
        r.append(face + V((0, .0012 if abs(u) == 1 else -rise * (1 - u * u) - wing, 0)))
    nz.append(r)


def nose_paint(co, n):
    q = (co - HC) / HS
    return ck.burn((1 - .50 * smooth(-.053, -.0590, q.z)) * lerp(.74, 1.0, smooth(.85, .35, abs(n.x))), .45)


nose = ck.sheet(nz)
if sum(f.normal.y for f in nose.faces) > 0:
    ck.bmesh.ops.reverse_faces(nose, faces=nose.faces)
P('face', ck.tint(nose, nose_paint), 'Skin', bind='head', group='head', ao=0.5)

# blindfold: a wide cloth pulled tight, creased across the eyes, its lower edge riding over the nose
NBAND = 48
hull = []
for i in range(NBAND):
    a = 2 * PI * i / NBAND
    d = V((math.sin(a), -math.cos(a), 0))
    best = 0
    for dz in (-0.030, -0.015, 0.0, 0.015, 0.030):
        o = V((HC.x, HC.y, BAND_Z + dz))
        hit = HSURF.ray(o + d * 0.4, -d)[0]
        if hit is not None:
            best = max(best, (hit - o).length)
    hull.append(best)
hull = [max(hull[(i + k) % NBAND] for k in (-1, 0, 1)) for i in range(NBAND)]
hull = [sum(hull[(i + k) % NBAND] for k in (-1, 0, 1)) / 3 for i in range(NBAND)]
rows = []
for v, lift in ((-1, -.004), (-1, .0040), (-.72, .0085), (-.40, .0065), (-.10, .0088), (.22, .0066), (.55, .0088), (.84, .0078), (1, .0036), (1, -.004)):
    r = []
    for i in range(NBAND):
        a = 2 * PI * i / NBAND
        d = V((math.sin(a), -math.cos(a), 0))
        back = 0.5 - 0.5 * math.cos(a)
        h = lerp(.0335, .0270, back)
        z = BAND_Z + .008 * back + v * h + (.0075 * gauss(math.sin(a), .20) * smooth(.3, 1, -v) if math.cos(a) > 0 else 0)
        crease = .0032 * math.sin(v * 5.5 + 2.4 * math.sin(a * 2 + .6)) if lift > .004 else 0.0
        r.append(V((HC.x, HC.y, z)) + d * (hull[i] + lift + crease + .0022 * back))
    rows.append(r)
P('blindfold', ck.loft(rows), 'Band', bind='head', group='head')
KNOT = V((0, HC.y + hull[NBAND // 2] + 0.014, BAND_Z + 0.008))
P('band_knot', ck.ellipsoid(KNOT, (0.0265, 0.0190, 0.0300), u=14, v=10, fn=lambda un, p: p * (1 + .10 * math.sin(un.x * 7 + un.z * 4))), 'Band', bind='head', group='head')
BAND_BIND = bd.ribbon_bind(BP, {'l': CHAINS['band_l'], 'r': CHAINS['band_r']}, width=0.014, pin_bone='head', pin_z=(BAND_Z - 0.02, BAND_Z + 0.0), blend=0.10)
for s, sg in (('l', 1), ('r', -1)):
    names = CHAINS['band_' + s]
    cp = an.spline([BP[b][0] for b in names] + [BP[names[-1]][1]], 15)
    rows_ = []
    for i, c in enumerate(cp):
        t = i / 14
        tw = rad(26 * math.sin(t * 2.6)) * sg
        across = V((math.cos(tw), math.sin(tw) * 0.6, 0)).normalized()
        w = lerp(0.011, 0.0310, smooth(0.0, 0.7, t))
        rows_.append([c + across * lerp(-w, w, k / 4) + V((0, (0.0045 * math.cos(k * PI) + 0.004 * math.sin(k * 1.4 + t * 7)) * smooth(0, .25, t), 0)) for k in range(5)])
    rows_[-1] = [p + V((0, 0, -sg * 0.024 * (k / 2 - 1))) for k, p in enumerate(rows_[-1])]  # cut on the slant
    P('band_tail', ck.sheet(rows_, thickness=0.0075), 'Band', bind=BAND_BIND, group='band')

# hair: combed back from a widow's peak in heavy strands to a gold tie, the rest shaved
HAIRC = V((0, 0.004, 1.700))


def skull(d, lift):
    loc, _ = HSURF.ray(HAIRC + d * 0.4, -d)
    return loc + d * lift


TIED = V((0, 0.080, 0.098)).normalized()
NH = 56
srow = [(0, -.004), (0.0, .0030), (.05, .0070), (.17, .0110), (.36, .0135), (.58, .0135), (.80, .0120), (1, .0105)]
hrows, hshade = [], {}
for s_, lift in srow:
    r = []
    for i in range(NH):
        a = 2 * PI * i / NH
        d = V((math.sin(a), -math.cos(a), 0))
        aa = abs(math.degrees(math.atan2(math.sin(a), math.cos(a))))
        zl = 1.748 - .019 * gauss(aa, 12) + .010 * gauss(aa - 34, 13) - .016 * smooth(60, 110, aa) - .006 * smooth(110, 180, aa) + (.0040 if i % 4 == 2 else -.0014) * smooth(75, 55, aa)
        p0, _ = HSURF.ray(V((0, HAIRC.y, zl)) + d * 0.4, -d)
        dd = ((p0 - HAIRC).normalized() * (1 - s_) + TIED * s_).normalized()
        strand = (1.0, .45, -1.0, .45)[i % 4]
        r.append(skull(dd, lift + (.0026 * strand * smooth(0, .1, s_) if lift > 0 else 0)))
    hrows.append(r)
cap = ck.loft(hrows)
lay = cap.verts.layers.float_color.new('tint')
cap.verts.ensure_lookup_table()
for j, (s_, _) in enumerate(srow):
    for i in range(NH):
        k = (1.0, .66, .20, .66)[i % 4] * lerp(1.0, .60, smooth(.55, 1.0, s_)) * lerp(.62, 1.0, smooth(0, .2, s_))
        cap.verts[j * NH + i][lay] = (k, k, k, 1)
P('hair_cap', cap, 'MonkHair', bind='head', group='head')
TIE = skull(TIED, 0.013)
TAIL = V((0, 0.93, 0.42)).normalized()
P('hair_root', ck.ellipsoid(TIE + TAIL * 0.004, (0.027, 0.026, 0.025), u=12, v=8), 'MonkHair', bind='head', group='head', tone=0.6)
for k in (0.006, 0.017):
    P('hair_tie', ck.torus(TIE + TAIL * k, 0.0245, 0.0066, seg=16, rseg=6, axis=TAIL), 'MonkGold', bind='head', group='head')
ROOT = TIE + TAIL * 0.014
for tip, w, up, bul in (((.010, .140, 1.884), .052, (0, -.6, 1), (0, -.010, .012)), ((0, .222, 1.842), .056, (0, 0, 1), (0, .0, .026)),
                        ((-.054, .160, 1.858), .044, (-.5, -.2, 1), (-.012, 0, .010)), ((.056, .158, 1.858), .044, (.5, -.2, 1), (.012, 0, .010)),
                        ((-.060, .170, 1.812), .046, (-1, .2, .4), (-.014, .006, 0)), ((.062, .172, 1.814), .046, (1, .2, .4), (.014, .006, 0)),
                        ((0, .214, 1.762), .052, (0, 1, .5), (0, .024, .012)), ((-.036, .186, 1.736), .044, (-.5, 1, 0), (-.008, .022, 0)),
                        ((.034, .190, 1.742), .044, (.5, 1, 0), (.008, .022, 0)), ((.004, .160, 1.716), .046, (0, 1, 0), (0, .026, 0))):
    P('hair_tail', an.leaf(ROOT, V(tip), w, 0.0165, bulge=V(bul), up=V(up), belly=0.42, base=0.46, dark=0.45, segs=6), 'MonkHair', bind='head', group='head', tone=0.85)

# ---------------------------------------------------------------- arms: one carved surface from the shoulder to the wrist, then the wraps
for s, sx in (('L', 1), ('R', -1)):
    A = ARMS[s]
    S_, E_, W_, H_, up_dir, lo_dir, axis_pt = A.S, A.E, A.W, A.H, A.up, A.lo, A.axis
    g = 'arm' + s
    arm_bind = chain('shoulder.' + s, 'upper_arm.' + s, 'forearm.' + s, 'hand.' + s, blend=0.045)
    full = ck.tube([axis_pt(u) for u in (1.0, 1.3, 1.6, 2.06)], [(RF(u) + .002, RL(u) + .002) for u in (1.0, 1.3, 1.6, 2.0)], n=18, up=V((0, -1, 0)), cap0=None, cap1=None)
    WS = an.Surface(ck.join(A.bm, full))
    for pts in ((((.252, 1.418), (.246, 1.372)), ((.232, 1.400), (.214, 1.356))) if sx > 0 else (((-.244, 1.410), (-.240, 1.374)),)):
        on_skin('scar', TS, pts, 0.0042, 'Scar', skin_bind, group=g, n=9, lift=0.0014)
    gp, gn = an.girdle(an.Surface(A.bm), S_.lerp(E_, 0.56), up_dir + V((-0.10 * sx, 0, 0)), 24, lift=0.001, reach=0.12)
    P('armband', an.strap(gp, gn, 0.0190, 0.0085, closed=True, under=0.006), 'MonkGold', bind='upper_arm.' + s, group=g, sharp=50)
    # bandages from below the elbow to the wrist, laid from the elbow down
    under = ck.tube([axis_pt(u) for u in (1.20, 1.3, 1.5, 1.75, 2.06)], [(RF(u) + .003, RL(u) + .003) for u in (1.20, 1.3, 1.5, 1.75, 2.0)], n=18, up=V((0, -1, 0)), cap0='flat', cap1=None)
    P('wrap_under', under, 'MonkWrap', bind=chain('forearm.' + s, 'hand.' + s, blend=0.03), group=g, tone=0.75)
    wrap_bind = chain('forearm.' + s, 'hand.' + s, blend=0.03)
    for i, lean in enumerate((.04, .13, .20, .15, .22, .16, .18, .08)):
        P('wrap', an.bandage(WS, axis_pt(1.180 + .104 * i), -lo_dir + V((lean * sx, .5 * lean, 0)), 0.0400, n=16, lift=0.0062, reach=0.12), 'MonkWrap', bind=wrap_bind, group=g, sharp=60)
    for u, lean in ((1.46, -.30), (1.70, -.34)):  # and two turns crossing back over the rest
        P('wrap', an.bandage(WS, axis_pt(u), -lo_dir + V((lean * sx, .5 * lean, 0)), 0.0270, n=16, lift=0.0092, reach=0.12), 'MonkWrap', bind=wrap_bind, group=g, sharp=60)

    palm_bind = chain('forearm.' + s, 'hand.' + s, blend=0.025)
    finger_bind = chain('hand.' + s, 'fingers.' + s, 'fingertips.' + s, blend=0.008)

    def thumb_bind(co, s=s, at=(s, W_ + lo_dir * 0.004, H_ - W_, V((-sx, 0.10, 0)))):
        q = an.hand_matrix(*at).inverted() @ V((co.x * sx, co.y, co.z)) / HAND_S
        k = smooth(-.024, -.050, q.y)
        return {'hand.' + s: 1 - k, 'thumb.' + s: k}
    # the glove lists its parts as palm, four fingers (skin, wrap), thumb (root, skin, wrap), knuckle bar
    for i, (bm, mt) in enumerate(an.glove(s, W_ + lo_dir * 0.004, H_ - W_, s=HAND_S, pose='relaxed', mat='MonkWrap', palm_in=V((-sx, 0.10, 0)), wraps=True, studs='MonkGold')):
        if mt == 'Skin':
            ck.tint(bm, lambda co, n: ck.burn(lerp(lit(n), 1, .4), .42))
        P('hand', bm, mt, bind=palm_bind if i == 0 else finger_bind if i < 9 else thumb_bind if i < 12 else 'hand.' + s, group=g)

# ---------------------------------------------------------------- waist: sash, corset panels piped in gold, rope, medallion, knot, hip drapes
WX = ck.K([(.78, .204), (.83, .206), (.90, .190), (.955, .173), (1.01, .1625), (1.08, .1600)])
WY = ck.K([(.78, .150), (.83, .150), (.90, .144), (.955, .136), (1.01, .1270), (1.08, .1235)])


def waist(deg, z, lift=0.0):
    """The waist's surface at an angle (0 front, 90 his left, 180 back) and height: (point, normal)."""
    a, e = rad(deg), 2 / 2.3
    sa, ca = math.sin(a), math.cos(a)
    x, y = WX(z) * math.copysign(abs(sa) ** e, sa), -WY(z) * math.copysign(abs(ca) ** e, ca)
    n = V((math.copysign(abs(x / WX(z)) ** 1.3, x) / WX(z), math.copysign(abs(y / WY(z)) ** 1.3, y) / WY(z), 0)).normalized()
    return V((x, y - .005, z)) + n * lift, n


def pants_bind(co):
    wl = smooth(-.045, .045, co.x)
    out = {}
    for s, ws in (('L', wl), ('R', 1 - wl)):
        if ws > 1e-4:
            for b, w in ck.chain_weights(co, ['hips', 'thigh.' + s, 'shin.' + s], BP, 0.075).items():
                out[b] = out.get(b, 0) + w * ws
    return out


NS = 36
rows = []
for j, z in enumerate((.930, .930, .946, .962, .984, 1.006, 1.028, 1.046, 1.058, 1.068, 1.070)):
    r = []
    for i in range(NS):
        deg = 360 * i / NS
        fr = gauss(math.sin(rad(deg)), .55) * (1 if math.cos(rad(deg)) > 0 else .2)
        zz = z + (.010 * (1 - fr) if j < 3 else 0) - (.004 * (1 - fr) if j > 8 else 0)
        lift = -.014 if j in (0, 10) else .0022 * math.sin(z * 190 + 1.6 * math.sin(rad(deg) * 2)) + .003 * fr
        r.append(waist(deg, zz, lift)[0])
    rows.append(r)
P('sash', ck.loft(rows), 'MonkSash', bind=chain('hips', 'spine', blend=0.05), tone=0.80)
TOPZ = ck.K([(18, 1.008), (24, 1.030), (31, 1.053), (50, 1.064), (90, 1.075), (125, 1.070), (151, 1.062), (162, 1.045), (171, 1.026)])
LOWZ = ck.K([(18, .962), (24, .946), (31, .936), (45, .940), (90, .956), (130, .957), (151, .962), (162, .975), (171, .992)])
HIPZ = ck.K([(33, .926), (43, .874), (56, .846), (90, .830), (118, .845), (138, .885), (150, .948)])
SASH_BIND = chain('hips', 'spine', blend=0.05)
for sx in (-1, 1):
    degs = [18, 21, 25, 30, 36, 45, 55, 66, 78, 90, 102, 114, 126, 138, 148, 156, 163, 171]
    P('corset', ck.sheet([[waist(sx * d, lerp(LOWZ(d), TOPZ(d), k / 3), .0085)[0] for d in degs] for k in range(4)], thickness=0.005), 'MonkSash', bind=SASH_BIND, tone=0.60)
    for K_ in (TOPZ, LOWZ):
        P('piping', ck.tube([waist(sx * d, K_(d), .0110)[0] for d in degs], 0.0080, n=6), 'MonkGold', bind=SASH_BIND)
    hd = [33, 36, 40, 45, 51, 58, 67, 78, 90, 102, 113, 123, 132, 139, 145, 150]
    P('drape', ck.sheet([[waist(sx * d, lerp(LOWZ(d) + .034, HIPZ(d), k / 6), lerp(.0030, .0060, smooth(0, 2, k)) + .003 * math.sin(d * .16 + k) * k / 6)[0] for d in hd] for k in range(7)], thickness=0.006),
      'MonkSash', bind=pants_bind, tone=0.56)
    P('piping', ck.tube([waist(sx * d, HIPZ(d), .0085)[0] for d in hd], 0.0084, n=6), 'MonkGold', bind=pants_bind)
    # the rope: a braid of short twisted lengths
    for i in range(17):
        d = 23 + 145 * i / 16
        q, nn = waist(sx * d, 1.006, .0135)
        tng = (waist(sx * (d + 2), 1.006)[0] - waist(sx * (d - 2), 1.006)[0]).normalized()
        P('rope', ck.xform(ck.ellipsoid(V(), (0.0092, 0.0092, 0.0185), u=6, v=5), polar(q, tng * .85 + V((0, 0, .52)))), 'MonkGold', bind=SASH_BIND)
    q, nn = waist(sx * 23, 0.992, .0150)
    P('rope_eye', ck.torus(q, 0.0165, 0.0072, seg=14, rseg=6, axis=nn), 'MonkGold', bind=SASH_BIND)
    P('rope_eye', ck.ellipsoid(q + nn * .003, (0.0095, 0.0095, 0.0095), u=10, v=6), 'MonkGold', bind=SASH_BIND)
    # its loose end hangs in front of the thigh, whipped and frayed into a tassel
    hang = an.spline([V((sx * .078, -.148, .974)), V((sx * .088, -.160, .915)), V((sx * .102, -.163, .852))], 15)
    tb = chain(*CHAINS['cord_l' if sx > 0 else 'cord_r'], blend=0.04)
    P('rope_end', ck.tube(hang, 0.0098, n=9, twist=sx * 9.0, fn=lambda t, th, x, y: (x * (1 + .20 * math.cos(3 * th)), y * (1 + .20 * math.cos(3 * th)))), 'MonkGold', bind=tb, group='flap')
    for dz in (0.0, -0.011):
        P('rope_whip', ck.torus(hang[-1] + V((0, 0, dz)), 0.0100, 0.0052, seg=10, rseg=5), 'MonkGold', bind=tb, group='flap')
    tq = hang[-1]
    P('tassel', ck.tube([tq + V((0, 0, -.008)), tq + V((sx * .002, 0, -.030)), tq + V((sx * .004, 0, -.055)), tq + V((sx * .005, 0, -.078))], [.0095, .0135, .0175, .0205], n=14, cap0=None, cap1='round',
                        fn=lambda t, th, x, y: (x * (1 + .16 * t * math.cos(7 * th)), y * .8 * (1 + .16 * t * math.cos(7 * th)))), 'MonkGold', bind=tb, group='flap')
# folds of the sash gathered under the medallion
for a, b, lo, tone, up in ((-34, 34, .940, .84, .0030), (-36, 8, .952, 1.0, .0050), (36, -8, .952, 1.0, .0060)):
    f = [waist(lerp(a, b, i / 11), lo + .030 * abs(lerp(a, b, i / 11) / 37) ** 1.6, lerp(up, -.0060, smooth(19, 33, abs(lerp(a, b, i / 11))))) for i in range(12)]
    P('sash_fold', an.strap([p for p, _ in f], [n for _, n in f], 0.026 if up < .004 else 0.017, 0.0060, under=0.008), 'MonkSash', bind='hips', tone=tone)
MED = V((0, -.147, .986))
med = ck.lathe([(.0, .012), (.012, .0125), (.024, .0095), (.0305, .0065), (.0345, .0060), (.0375, .0120), (.0430, .0165), (.0490, .0150), (.0525, .0080), (.0525, -.010)], seg=32)
ck.tint(med, lambda co, n: ck.burn(lerp(1.0, .50, gauss(math.hypot(co.x, co.y) - .0335, .0045)), .35))
P('medallion', ck.xform(med, polar(MED, V((0, -1, 0)))), 'MonkGold', bind='hips', sharp=60, ao=0.45)
for k in range(8):  # an eight-petaled boss
    a = 2 * PI * k / 8
    P('petal', ck.xform(ck.ellipsoid(V((0, .0185, .0115)), (.0044, .0095, .0040), u=6, v=4), Matrix.Translation(MED) @ Matrix.Rotation(rad(90), 4, 'X') @ Matrix.Rotation(a, 4, 'Z')), 'MonkGold', bind='hips')
P('boss', ck.xform(ck.ellipsoid(V((0, 0, .012)), (.0095, .0095, .0060), u=12, v=6), polar(MED, V((0, -1, 0)))), 'MonkGold', bind='hips')
KN = V((0, .138, 1.008))
kn = ck.rbox(V(), (0.070, 0.030, 0.060), bevel=0.013, seg=2)
ck.deform(kn, lambda p: V((p.x * (1 + 3.0 * abs(p.z)), p.y, p.z * (1 - 1.2 * abs(p.x) + 2.4 * p.x))))
ck.move(kn, KN)
P('sash_knot', kn, 'MonkSash', bind=SASH_BIND, tone=0.66)
for (x0, z0), (x1, z1), w in (((-.036, -.020), (.030, .036), .026), ((-.030, .012), (.012, .034), .016), ((-.010, -.034), (.038, .008), .018)):
    f = [KN + V((lerp(x0, x1, t), .0125 + .0060 * math.sin(PI * t), lerp(z0, z1, t))) for t in (0, .2, .4, .6, .8, 1)]
    P('sash_knot', an.strap(f, [V((0, 1, 0))] * 6, w, 0.0065, under=0.008), 'MonkSash', bind=SASH_BIND, tone=0.95)

# the front flap: a pointed apron with a stitched border
names = CHAINS['flap']
FLAP_BIND = bd.ribbon_bind(BP, {'f': names}, pin_bone='hips', pin_z=(0.92, 0.95), blend=0.07)
fc = an.spline([BP[b][0] for b in names] + [BP[names[-1]][1]], 25)


def flap_fold(u, t):
    """Cloth pulled into nested V folds where it hangs from the belt: -1 in the furrows, 1 on the ridges."""
    return math.cos((t * 1.35 - abs(u) * .85) * 2 * PI * 1.0) * smooth(.98, .60, abs(u)) * smooth(0, .12, t) * smooth(.95, .45, t)


def flap_pt(u, t, lift=0.0):
    """u -1..1 across, t 0 (belt) .. 1 (the point)."""
    side_t = 1 - .172 * abs(u)  # the hem runs down to a point in the middle
    tt = clamp(t * side_t) * 24
    i = min(int(tt), 23)
    c = fc[i].lerp(fc[i + 1], tt - i)
    fold = .0060 * math.cos(u * 4.6) * smooth(0, .35, t) * (1 - .4 * t) + .0040 * flap_fold(u, t)
    return V((u * .0845, c.y - fold - lift + .010 * u * u, c.z))


fl = ck.sheet([[flap_pt(2 * j / 10 - 1, i / 15) for j in range(11)] for i in range(16)], thickness=0.008)
top_, end_ = fc[0].z, fc[24].z
ck.tint(fl, lambda co, n: ck.burn(1 + .17 * flap_fold(clamp(co.x / .0845, -1, 1), clamp((top_ - co.z) / (top_ - end_) / (1 - .172 * abs(co.x) / .0845))), .25))
P('flap', fl, 'MonkSash', bind=FLAP_BIND, group='flap', tone=0.66)
bd_ = [flap_pt(-.80, t / 8 * .935, .0010) for t in range(9)] + [flap_pt(u, .935, .0010) for u in (-.4, 0, .4)] + [flap_pt(.80, t / 8 * .935, .0010) for t in range(8, -1, -1)]
P('flap_line', an.strap(bd_, [V((0, -1, 0))] * len(bd_), 0.0048, 0.0028, under=0.004), 'MonkSash', bind=FLAP_BIND, group='flap')
rim = [flap_pt(-1, t / 8) for t in range(9)] + [flap_pt(u, 1) for u in (-.5, 0, .5)] + [flap_pt(1, t / 8) for t in range(8, -1, -1)]
P('flap_rim', an.strap(rim, [V((0, -1, 0))] * len(rim), 0.012, 0.0045, under=0.010), 'MonkSash', bind=FLAP_BIND, group='flap', tone=0.86)

# ---------------------------------------------------------------- legs: baggy trousers bloused over wrapped shins, soft boots
PF = ck.K([(.384, .072), (.392, .094), (.412, .112), (.45, .115), (.50, .101), (.56, .102), (.68, .113), (.78, .118), (.88, .112), (.96, .098)])
PL = ck.K([(.384, .070), (.392, .089), (.412, .104), (.45, .105), (.50, .090), (.56, .091), (.68, .100), (.78, .101), (.84, .094), (.90, .084), (.96, .074)])
PX_ = ck.K([(.384, .138), (.45, .141), (.52, .131), (.60, .123), (.70, .115), (.80, .107), (.90, .100), (.96, .096)])
PY_ = ck.K([(.384, .006), (.45, .012), (.52, .002), (.60, .000), (.80, .003), (.96, .000)])
HX = ck.K([(.80, .203), (.83, .199), (.86, .192), (.90, .180), (.94, .166), (.985, .152)])
HY = ck.K([(.80, .134), (.83, .135), (.86, .134), (.90, .130), (.94, .124), (.985, .116)])
SF = ck.K([(.12, .053), (.17, .055), (.22, .060), (.27, .067), (.33, .074), (.42, .074)])
FOOT = [  # y, half width, top z: heel to toe
    (0.076, 0.018, 0.056), (0.068, 0.037, 0.086), (0.050, 0.049, 0.112), (0.022, 0.054, 0.134), (-0.012, 0.055, 0.138), (-0.045, 0.057, 0.124),
    (-0.082, 0.062, 0.104), (-0.118, 0.067, 0.092), (-0.152, 0.068, 0.084), (-0.182, 0.061, 0.074), (-0.202, 0.046, 0.060), (-0.213, 0.027, 0.046)]
def seat(z, back):
    return .020 * gauss(z - .858, .055) * back


def hip_pt(k, z):
    """The hips' outline, 36 columns: 0 front, 9 his left, 18 back."""
    a = 2 * PI * k / 36
    sa, ca = math.sin(a), math.cos(a)
    x, y = HX(z) * math.copysign(abs(sa) ** .9, sa), .003 - HY(z) * math.copysign(abs(ca) ** .9, ca)
    b = max(0.0, -ca)
    return V((x, y + seat(z, b ** .8) - .012 * gauss(x, .012) * b * smooth(.95, .90, z), z))


def leg_pt(k, z, sx):
    """One trouser leg, 24 columns: 0-18 run round the outside from the front seam to the back one, the
    rest return between the legs. It starts as half of the hips and rounds into a leg."""
    d = lerp(-50, 230, k / 18) if k <= 18 else lerp(230, 310, (k - 18) / 6)
    a = rad(d)
    sa, ca = math.sin(a), math.cos(a)
    f = 1.0 + .030 * math.sin(3 * a + z * 7 + .8) * smooth(.80, .70, z) * smooth(.50, .62, z)       # long folds down the thigh
    ridge = 1 - abs(math.sin(z * 43 + 1.1 * math.sin(a + .7) + .5 * math.sin(2 * a)))               # sharp creases round the knee
    f += .115 * (ridge - .45) * smooth(.64, .56, z) * smooth(.43, .47, z) * (.75 + .25 * abs(ca))
    f += .034 * math.cos(6 * a + 1.5 * math.sin(2 * a)) * smooth(.450, .405, z)                    # gathers at the hem
    leg = V((PX_(z) + PL(z) * sa * f, PY_(z) - PF(z) * ca * f, z + (.012 * math.sin(2 * a + .5) if .39 < z < .56 else 0)))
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
crotch = [pb_.verts.new(leg_pt(k, .80, 1) * 1.0) for k in range(19, 24)]
for v in crotch:
    v.co.x = 0.0
lz = [.785, .765, .74, .71, .68, .65, .625, .60, .58, .56, .543, .526, .510, .494, .478, .462, .447, .432, .418, .406, .397, .390, .385]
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
ck.tint(pb_, lambda co, n: (lerp(.55, 1.0, smooth(.0, .022, abs(co.x))) if co.z > .78 and co.y > .05 else 1.0)  # the back seam
        * lerp(.70, 1.0, smooth(-.7, .3, n.z)) * lerp(.78, 1.0, smooth(.02, .07, abs(co.x))))
P('pants', pb_, 'MonkPants', bind=pants_bind, group='legs')
for s, sx in (('L', 1), ('R', -1)):
    A_ = V((J['ankle'][0] * sx, J['ankle'][1], J['ankle'][2]))
    g = 'leg' + s
    fb = bd.foot_bind(BP, s)
    ax = A_.x
    sz = [.42, .36, .30, .24, .19, .15, .11]
    shin = ck.tube([V((lerp(ax, sx * .139, smooth(.12, .42, z)), .006, z)) for z in sz], [(SF(z), SF(z) * .97) for z in sz], n=18, cap0=None, cap1=None)
    SS = an.Surface(shin)
    P('shin', shin, 'MonkWrap', bind=fb, group=g, tone=0.8)
    for i, lean in enumerate((.04, .12, .20, .15, .20, .14, .10)):
        z = .380 - .0290 * i
        P('shin_wrap', an.bandage(SS, V((sx * .138, .006, z)), V((lean * sx, .4 * lean, 1)), 0.0420, n=18, lift=0.0064, reach=0.16), 'MonkWrap', bind=fb, group=g, sharp=60)
    for z, lean in ((.330, -.26), (.262, -.22)):
        P('shin_wrap', an.bandage(SS, V((sx * .138, .006, z)), V((lean * sx, .3 * lean, 1)), 0.0290, n=18, lift=0.0096, reach=0.16), 'MonkWrap', bind=fb, group=g, sharp=60)
    BOT = 0.016
    foot = ck.loft([ck.ring(V((ax, y, (top_ + BOT) / 2)), V((1, 0, 0)), V((0, 0, 1)), hw, (top_ - BOT) / 2, 18, p=2.4) for y, hw, top_ in FOOT],
                   pole0=V((ax, 0.079, 0.034)), pole1=V((ax, -0.216, 0.028)))
    FS = an.Surface(foot)
    P('boot', foot, 'Boot', bind=fb, group=g)

    def outline(z, grow):
        ks = an.spline([(hw, y, 0) for y, hw, _ in FOOT], 15)
        lf = [V((ax + q.x + grow, clamp(q.y * 1.02 + (grow if q.y > 0 else -grow) * 0.8, -0.222, 0.083), z)) for q in ks]
        return lf + [V((2 * ax - q.x, q.y, z)) for q in reversed(lf)]
    P('sole', ck.loft([outline(0.0, 0.000), outline(0.003, 0.0040), outline(0.017, 0.0055), outline(0.021, 0.0030), outline(0.022, -0.004)], close0=True), 'Sole', bind=fb, group=g, sharp=50)
    # seams: round the toe cap and up the instep
    cap_ = [FS.nearest(V((ax + .070 * math.cos(a), -.128 - .016 * math.sin(a), .050 + .050 * math.sin(a)))) for a in [PI * (-.10 + 1.20 * i / 14) for i in range(15)]]
    P('boot_seam', ck.tube([a + b * .0005 for a, b in cap_], 0.0026, n=5), 'Cord', bind=fb, group=g, tone=0.7)
    mid = [FS.ray(V((ax, y, .3)), V((0, 0, -1))) for y in (-.050, -.075, -.100, -.125, -.144)]
    P('boot_seam', ck.tube([a + b * .0005 for a, b in mid], 0.0024, n=5), 'Cord', bind=fb, group=g, tone=0.7)

    # the ankle flap: folded cloth, open in front, pinched by a cord
    def flare(ph, j, x, y, z):
        k = abs(z - .150) / .058
        gap = rad(lerp(2, 24 if z > .15 else 13, clamp(k) ** 1.1))
        a = gap + (2 * PI - 2 * gap) * ph / (2 * PI)
        r = math.hypot(x, y) * (1 + .035 * math.sin(a * 4 + (0 if z > .15 else 2)) * k)
        return math.sin(a) * r, -math.cos(a) * r, z + .010 * math.cos(a) * (-1 if z > .15 else 1.9) * k
    cuff = ck.lathe([(.0740, .104), (.0745, .116), (.0690, .134), (.0625, .149), (.0640, .160), (.0730, .182), (.0800, .207)], seg=18, phi0=0.0, phi1=2 * PI - 1e-4, c=V((ax, .004, 0)), fn=flare)
    ck.solid(cuff, 0.006)
    P('boot_cuff', cuff, 'Boot', bind=fb, group=g, sharp=60)
    P('boot_cord', ck.torus(V((ax, .004, .151)), .0665, .0056, seg=18, rseg=5), 'Cord', bind=fb, group=g)
    P('boot_cord', ck.ellipsoid(V((ax, -.0660, .151)), (.0125, .0080, .0080), u=10, v=6), 'Cord', bind=fb, group=g)

body, TRIS, TOP = ck.assemble('VeiledFist', rig, HEIGHT)

if OPTS['skip_anim']:
    if OPTS['out']:
        ck.export(rig, body, OPTS['out'])
    print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
    raise SystemExit

# ---------------------------------------------------------------- motion
BAND_COLL = bd.CAPSULES + [('sphere', 'head', (0, 0.0, 1.66), 0.135)]

# the apron is wide and hangs between the legs, so its middle is held clear of a thicker thigh
FLAP_COLL = [('capsule', 'thigh.L', 0.190), ('capsule', 'thigh.R', 0.190), ('capsule', 'shin.L', 0.150), ('capsule', 'shin.R', 0.150)]
CORD_COLL = [('capsule', 'thigh.L', 0.142), ('capsule', 'thigh.R', 0.142), ('capsule', 'shin.L', 0.110), ('capsule', 'shin.R', 0.110)]


class Apron(ck.Chain):
    """A chain for wide cloth over the legs: a lifted thigh pushes it forward and a little aside, but it
    never slips off to one side or flips up."""

    def collide(self, M, offset, i):
        super().collide(M, offset, i)
        A = M['hips']
        across = (A.to_quaternion() @ (self.rig.restq['hips'].inverted() @ V((1, 0, 0)))).normalized()
        off = (self.x[i] - offset - A.translation).dot(across)
        self.x[i] -= across * (off - clamp(off, -.055 * i, .055 * i))
        top = self.x[0].z - .45 * sum(self.lengths[:i])
        if self.x[i].z > top:
            self.x[i].z = top


def cloth(drag=0.03, stiff=0.04, damp=0.08, flutter=None):
    R = ck.Rig(rig)
    out = []
    for i, s in enumerate(('l', 'r')):
        out.append(ck.Chain(R, CHAINS['band_' + s], stiff=stiff * 0.7, damp=damp, drag=drag, falloff=0.6, colliders=BAND_COLL,
                            planes=bd.BACK_PLANES, flutter=flutter, seed=1.1 + 1.9 * i))
    for s in ('l', 'r'):
        out.append(ck.Chain(R, CHAINS['cord_' + s], stiff=stiff, damp=damp * 1.5, drag=drag * 0.5, falloff=0.4, colliders=CORD_COLL, planes=bd.FLOOR))
    out.append(Apron(R, CHAINS['flap'], stiff=stiff * 1.6, damp=damp, drag=drag * 0.6, falloff=0.4, colliders=FLAP_COLL,
                        planes=[('hips', (0, -0.15, 0.9), (0, -1, 0), 0.0), (None, None, None, 0.02)],
                        flutter=(flutter[0] * 0.3, flutter[1]) if flutter else None, seed=0.6))
    return out


arm, bend, clav, side = mo.arm, mo.bend, mo.clav, mo.side


def grip(L=None, R=None):
    """How far each hand is closed: 0 as modeled (open and relaxed) .. 1 a fist."""
    out = {}
    for s, k in (('L', L), ('R', R)):
        if k is not None:
            out['fingers_' + s], out['fingertips_' + s] = side(s, 0, 56 * k), side(s, 0, 84 * k)
            out['thumb_' + s] = side(s, 55 * k, 30 * k, -10 * k)
    return out


# a ready stance: left foot forward, weight low, left hand open in guard, right fist chambered at the ribs
IDLE = mo.pose(None,
               at_hips=(0.0, 0.01, -0.075), hips=(4, 0, -16), spine=(3, 0, 4), chest=(4, 0, 6), neck=(-2, 0, 2), head=(0, 0, 6),
               shoulder_L=clav('L', 2, 6), shoulder_R=clav('R', 0, -2),
               upper_arm_L=arm('L', 46, 10, 22), forearm_L=bend('L', 96), hand_L=bend('L', -6, 0),
               upper_arm_R=arm('R', 14, 14, 16), forearm_R=bend('R', 118), hand_R=bend('R', -10, 0), **grip(0.35, 1.0),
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
                upper_arm_R=arm('R', 10 + 50 * ca, 12, 8), forearm_R=bend('R', 86 + 18 * ca), hand_R=bend('R', -4 - 6 * sa), **grip(0.9, 0.9))
    p.update(legs)
    return mo.split(p)


# Attack: a straight right, the shoulder driving through, landing on frame 9.
A3 = mo.pose(IDLE, at_hips=(0.01, 0.03, -0.09), hips=(2, 0, -24), spine=(0, 0, -10), chest=(-2, 0, -16), head=(0, 0, 26),
             shoulder_R=clav('R', 2, -12), upper_arm_R=arm('R', -24, 18, 10), forearm_R=bend('R', 124), hand_R=bend('R', -6),
             upper_arm_L=arm('L', 60, 12, 20), forearm_L=bend('L', 70), **grip(L=0.35),
             leg_L=(0.17, -0.12, 0.1, 0, 0, 14), leg_R=(-0.16, 0.11, 0.1, 0, 0, -30))
A6 = mo.pose(A3, chest=(-3, 0, -20), upper_arm_R=arm('R', -28, 20, 10), leg_L=(0.17, -0.18, 0.14, -6, 0, 14))
A9 = mo.pose(IDLE, at_hips=(0, -0.08, -0.1), hips=(10, 0, 8), spine=(4, 0, 6), chest=(8, 0, 12), head=(-4, 0, -14),
             shoulder_R=clav('R', 4, 18), upper_arm_R=arm('R', 88, 4, 0), forearm_R=bend('R', 3), hand_R=bend('R', 0),
             upper_arm_L=arm('L', 10, 14, 30), forearm_L=bend('L', 122), **grip(L=1.0),
             leg_L=(0.17, -0.27, 0.1, -3, 0, 16), leg_R=(-0.15, 0.13, 0.14, 26, 24, -24))
A11 = mo.pose(A9, chest=(8, 0, 16), upper_arm_R=arm('R', 90, 4, 0), at_hips=(0, -0.09, -0.1))
A15 = mo.pose(A9, at_hips=(0, -0.06, -0.09), chest=(6, 0, 8), upper_arm_R=arm('R', 60, 10, 8), forearm_R=bend('R', 60))
ATTACK = mo.Timeline([(0, IDLE), (3, A3), (6, A6, 'e'), (9, A9), (11, A11), (15, A15, 'e'), (24, IDLE, 'e')], lag=LAG_HIT)

# Cast: a front kick off the right leg: chamber the knee, snap out at frame 9, hold, recoil.
C4 = mo.pose(IDLE, at_hips=(0.03, 0.02, -0.06), hips=(-6, -6, -8), spine=(-2, 0, 0), chest=(0, 0, 4), head=(6, 0, -2),
             upper_arm_L=arm('L', 54, 16, 24), forearm_L=bend('L', 96), upper_arm_R=arm('R', -10, 30, 0), forearm_R=bend('R', 90), **grip(L=0.8),
             leg_L=(0.1, 0.0, 0.1, 0, 0, 24), leg_R=(-0.09, -0.24, 0.52, -10, 0, -4))
C6 = mo.pose(C4, at_hips=(0.03, 0.03, -0.05), hips=(-10, -6, -6), leg_R=(-0.08, -0.3, 0.66, -14, 0, -2))
C9 = mo.pose(IDLE, at_hips=(0.03, 0.06, -0.05), hips=(-22, -6, -4), spine=(4, 0, 0), chest=(10, 0, 4), neck=(4, 0, 0), head=(8, 0, -4),
             shoulder_L=clav('L', 4, 6), shoulder_R=clav('R', 4, -4),
             upper_arm_L=arm('L', 50, 20, 26), forearm_L=bend('L', 104), upper_arm_R=arm('R', -30, 44, 0), forearm_R=bend('R', 60), **grip(L=1.0),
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
                upper_arm_R=arm('R', 78, 8, 6), forearm_R=bend('R', 14), hand_R=bend('R', 0), **grip(0.6, 1.0),
                leg_L=(0.12, 0.36, 0.42, 56, 30, 4), leg_R=(-0.1, -0.3, 0.62, -6, 0, -6))
DASH = mo.Timeline([(0, IDLE), (4, D_CROUCH), (8, D_FLY), (12, mo.pose(D_FLY, at_hips=(0, -0.05, 0.12), upper_arm_R=arm('R', 82, 8, 6)), 'e')], lag=LAG)

# Death: rocked back, buckles to the knees, falls forward on its face.
IDLE_FK = bd.no_legs(IDLE)
D0 = mo.merge(IDLE_FK, bd.legs_fk(-10, 14, -4, 6, 12, -6, 6, 8))
D3 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.05, -0.04), hips=(-8, 0, -10), spine=(-6, 0, 0), chest=(-12, 0, 6), head=(-20, 8, 8),
                      upper_arm_L=arm('L', 30, 40, 0), forearm_L=bend('L', 30), upper_arm_R=arm('R', 20, 40, 0), forearm_R=bend('R', 20)),
              bd.legs_fk(-6, 10, -2, 10, 16, -4, 6, 8))
D8 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.06, -0.14), hips=(-4, 6, -10), chest=(-6, 0, 4), head=(-10, 12, 6),
                      upper_arm_L=arm('L', 10, 25, 0), forearm_L=bend('L', 25), upper_arm_R=arm('R', 5, 25, 0), forearm_R=bend('R', 10), **grip(0.2, 0.3)),
              bd.legs_fk(-26, 42, 10, -16, 38, 8, 6, 8))
D14 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.02, -0.7), hips=(12, 4, -6), spine=(8, 0, 0), chest=(12, 0, 0), neck=(6, 0, 0), head=(18, 8, 0),
                       upper_arm_L=arm('L', 14, 12, 0), forearm_L=bend('L', 20), upper_arm_R=arm('R', 10, 20, 0), forearm_R=bend('R', 10), **grip(0.1, 0.15)),
               bd.legs_fk(-28, 108, 55, -22, 104, 55, 8, 8))
D22 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.2, -0.85), hips=(46, 14, -16), spine=(10, 4, 0), chest=(12, 0, 0), neck=(2, 0, 0), head=(4, 0, 24),
                       upper_arm_L=arm('L', 78, 28, 0), forearm_L=bend('L', 24), upper_arm_R=arm('R', 70, 30, 0), forearm_R=bend('R', 24), **grip(0.0, 0.0)),
               bd.legs_fk(-6, 82, 50, 2, 78, 50, 8, 8))
LIE = mo.pose(IDLE_FK, at_hips=(0, -0.4, -1.2), hips=(86, 18, -14), spine=(2, 4, 0), chest=(-2, 0, 0), neck=(-10, 0, 0), head=(-16, 0, 74),
              shoulder_L=clav('L', 8, 0), upper_arm_L=arm('L', 120, 44, 10), forearm_L=bend('L', 40), hand_L=bend('L', -20),
              upper_arm_R=arm('R', 40, 50, 0), forearm_R=bend('R', 30), hand_R=bend('R', 0), **grip(0.1, 0.1))
D29 = mo.merge(mo.pose(LIE, hips=(90, 18, -14), chest=(-6, 0, 0)), bd.legs_fk(4, 34, 40, -8, 26, 40, 12, 8))
D33 = mo.merge(mo.pose(LIE, at_hips=(0, -0.4, -1.14), hips=(83, 18, -14)), bd.legs_fk(0, 26, 35, -10, 20, 35, 12, 8))
D40 = mo.merge(LIE, bd.legs_fk(2, 22, 35, -10, 16, 35, 12, 8))
DEATH = mo.Timeline([(0, D0), (3, D3), (8, D8), (14, D14), (22, D22), (29, D29), (33, D33), (40, D40, 'e')], lag=LAG)

ck.bake_clip(rig, 'Idle', IDLE_N, idle_fn, loop=True, chains=cloth())
ck.bake_clip(rig, 'Run', RUN_N, run_fn, loop=True, velocity=(0, -RUN_SPEED, 0), chains=cloth(drag=0.025, stiff=0.01, damp=0.03, flutter=(16.0, RUN_N / 30)))
ck.bake_clip(rig, 'Attack', 24, lambda f: mo.split(ATTACK(f)), chains=cloth())
ck.bake_clip(rig, 'Cast', 20, lambda f: mo.split(CAST(f)), chains=cloth())
ck.bake_clip(rig, 'Dash', 12, lambda f: mo.split(DASH(f)), velocity=(0, -9.0, 0), chains=cloth(drag=0.03, stiff=0.022, damp=0.05, flutter=(11.0, 0.4)))
ck.bake_clip(rig, 'Death', 40, lambda f: mo.split(DEATH(f)), chains=cloth(), ground=bd.GROUND)

if OPTS['out']:
    ck.export(rig, body, OPTS['out'])
if OPTS['blend']:
    ck.save_blend(OPTS['blend'])
print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
