"""
Shared body parts for the champion scripts: a stylized head with face features, hands with
posed fingers, boots, belts and straps that follow a surface, and hair clumps.

Axes as in champkit: Z up, the character faces -Y, its left is +X. Every builder returns a list
of (bmesh, material) pairs or a bmesh, so a script can bind each piece to its bone.
"""
import math
import bmesh
from mathutils import Vector as V, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

import champkit as ck
from champkit import rad, smooth, clamp, gauss, lerp, PI


# ---------------------------------------------------------------- surfaces

class Surface:
    """Nearest-point and ray queries on a bmesh, for placing details on it."""

    def __init__(self, bm):
        self.tree = BVHTree.FromBMesh(bm)

    def nearest(self, p):
        loc, nrm, _, _ = self.tree.find_nearest(V(p))
        return loc, nrm

    def ray(self, origin, direction, dist=2.0):
        loc, nrm, _, d = self.tree.ray_cast(V(origin), V(direction).normalized(), dist)
        return (loc, nrm) if loc is not None else (None, None)

    def front(self, x, z, direction=V((0, 1, 0)), start=-0.5):
        """The surface point hit by a ray along +Y (from the front) at (x, z); the nearest point
        to that spot when the ray misses (past the silhouette)."""
        loc, nrm = self.ray(V((x, start, z)), direction)
        if loc is None:
            loc, nrm = self.nearest(V((x, 0, z)))
        return loc, nrm

    def drape(self, pts, lift=0.0):
        """Project points onto the surface and lift them along its normals."""
        out = []
        for p in pts:
            loc, nrm = self.nearest(p)
            out.append((loc + nrm * lift, nrm))
        return out


def band(path, normals, height, thick, closed=True, up=V((0, 0, 1)), bm=None):
    """A flat strap along a path: `height` across (along `up`, or along the path's side for
    open straps), `thick` outward along normals. Rectangular profile, slightly rounded."""
    bm = bm or bmesh.new()
    rings = []
    n = len(path)
    for i in range(n):
        p = V(path[i])
        nr = V(normals[i]).normalized()
        if closed:
            side = (up - nr * up.dot(nr)).normalized()
        else:
            a = V(path[max(0, i - 1)])
            b = V(path[min(n - 1, i + 1)])
            tng = (b - a).normalized()
            side = nr.cross(tng).normalized()
        h = height / 2
        r = [p - side * h, p - side * h + nr * thick, p + side * h + nr * thick, p + side * h]
        rings.append([bm.verts.new(q) for q in r])
    cnt = n if closed else n - 1
    for i in range(cnt):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(4):
            bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
    if not closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def superellipse_path(cz, rx, ry, n=32, p=2.4, inflate=0.0, cx=0.0, cy=0.0):
    """Closed loop around the body at height cz: points and outward normals."""
    c = V((cx, cy, cz))
    pts = ck.ring(c, V((1, 0, 0)), V((0, 1, 0)), rx + inflate, ry + inflate, n, p)
    nrm = []
    for i, q in enumerate(pts):
        t = (pts[(i + 1) % n] - pts[i - 1]).normalized()
        nn = t.cross(V((0, 0, 1))).normalized()
        if nn.dot(q - c) < 0:
            nn = -nn
        nrm.append(nn)
    return pts, nrm


# ---------------------------------------------------------------- head and face

def head(c, s=1.0, jaw=1.0, chin=1.0, cheek=1.0, wide=1.0, u=36, v=24):
    """A stylized head centred at c: rounder cranium, tapered jaw, flattened face plane, cheek
    bones and brow ridge, eye sockets. Returns (bmesh, Surface)."""
    rx, ry, rz = 0.098 * s * wide, 0.108 * s, 0.128 * s

    def sculpt(un, p):
        x, y, z = p
        zn = un.z
        k = smooth(0.15, -0.95, zn)
        x *= 1 - 0.30 * jaw * k
        if un.y < 0:
            y *= 1 - 0.10 * k
            y *= 1 - 0.07 * smooth(-0.4, -0.95, un.y)
        if zn < -0.55 and un.y < -0.2:
            y -= 0.012 * s * chin * smooth(-0.55, -0.95, zn) * smooth(-0.2, -0.8, un.y)
        if un.y > 0:
            y *= 1 + 0.07 * un.y
            z += 0.01 * s * un.y * max(0.0, zn)
        if zn > 0:
            z *= 1.02
        q = V((x, y, z))
        n = un.copy()
        for sx in (-1, 1):
            q += n * 0.009 * s * cheek * gauss((un - V((0.62 * sx, -0.66, -0.12)).normalized()).length, 0.28)
            q -= n * 0.007 * s * gauss((un - V((0.36 * sx, -0.86, 0.16)).normalized()).length, 0.2)
        q += n * 0.006 * s * gauss((un - V((0, -0.88, 0.36)).normalized()).length, 0.32)
        return q

    bm = ck.ellipsoid(c, (rx, ry, rz), u=u, v=v, fn=sculpt)
    return bm, Surface(bm)


def on_face(surf, c, x, z, back=0.0):
    """The face surface point straight in front of (x, z) relative to head centre c."""
    o = V((c[0] + x, c[1] - 0.4, c[2] + z))
    loc, nrm = surf.ray(o, V((0, 1, 0)))
    return loc + nrm * back, nrm


def face(c, surf, s=1.0, eye_gap=0.042, eye_z=0.012, eye_size=1.0, iris='Eye', brow_tilt=8.0, brow_z=0.042,
         mouth=True, nose=1.0, ears=True, smirk=0.0):
    """Eyes (white, iris, catch-light), brows, nose, mouth and ears on a head from head().
    Returns [(bmesh, material)]."""
    out = []
    for sx in (-1, 1):
        loc, nrm = on_face(surf, c, sx * eye_gap * s, eye_z * s, back=-0.004 * s)
        yaw = math.atan2(nrm.x, -nrm.y)
        R = Matrix.Rotation(yaw, 4, 'Z')
        es = eye_size * s
        white = ck.ellipsoid(V(), (0.021 * es, 0.009 * es, 0.017 * es), u=12, v=8)
        ck.xform(white, Matrix.Translation(loc) @ R)
        out.append((white, 'EyeWhite'))
        iris_bm = ck.ellipsoid(V(), (0.012 * es, 0.006 * es, 0.0145 * es), u=10, v=6)
        ck.xform(iris_bm, Matrix.Translation(loc + nrm * 0.0045 * es + V((0, 0, -0.001 * es))) @ R)
        out.append((iris_bm, iris))
        hl = ck.ellipsoid(V(), (0.0035 * es, 0.002 * es, 0.0035 * es), u=6, v=4)
        ck.xform(hl, Matrix.Translation(loc + nrm * 0.0105 * es + V((sx * 0.004 * es, 0, 0.005 * es))) @ R)
        out.append((hl, 'EyeWhite'))
        # brow: a tapered stroke over the eye, tilted down toward the nose for a determined look
        pts = []
        for k in range(5):
            t = k / 4
            bx = sx * (eye_gap * s + lerp(-0.026, 0.028, t) * s)
            bz = brow_z * s + (0.006 * s * math.sin(t * PI)) - sx * 0 + (lerp(-1, 1, t) * math.tan(rad(brow_tilt)) * 0.027 * s)
            p_, n_ = on_face(surf, c, bx, bz, back=0.003 * s)
            pts.append(p_)
        out.append((ck.tube(pts, lambda t: (0.0055 * s * (1.1 - 0.5 * t), 0.0035 * s), n=6, cap0='round', cap1='point', up=V((0, 0, 1))), 'Brow'))
    if nose:
        top, _ = on_face(surf, c, 0, 0.004 * s, back=-0.004 * s)
        tip, tn = on_face(surf, c, 0, -0.04 * s * nose)
        tip = tip + V((0, -0.016 * s * nose, 0))
        base, _ = on_face(surf, c, 0, -0.052 * s * nose, back=-0.002 * s)
        out.append((ck.tube([top, (top + tip) / 2 + V((0, -0.004 * s, 0)), tip, base], [(0.006 * s, 0.008 * s), (0.008 * s, 0.01 * s), (0.012 * s, 0.014 * s), (0.008 * s, 0.012 * s)], n=8, up=V((0, -1, 0))), 'Skin'))
    if mouth:
        pts = []
        for k in range(5):
            t = k / 4
            mx = lerp(-0.024, 0.024, t) * s
            mz = (-0.075 + 0.006 * (2 * t - 1) ** 2 + smirk * 0.008 * (t - 0.5)) * s
            p_, _ = on_face(surf, c, mx, mz, back=0.0005 * s)
            pts.append(p_)
        out.append((ck.tube(pts, (0.003 * s, 0.0022 * s), n=6, up=V((0, -1, 0))), 'Mouth'))
    if ears:
        for sx in (-1, 1):
            e = ck.ellipsoid(V(), (0.011 * s, 0.022 * s, 0.032 * s), u=8, v=6)
            ck.xform(e, Matrix.Translation(V((c[0] + sx * 0.094 * s, c[1] + 0.012 * s, c[2] - 0.006 * s))) @ Matrix.Rotation(rad(-14 * sx), 4, 'Z') @ Matrix.Rotation(rad(8), 4, 'X'))
            out.append((e, 'Skin'))
    return out


# ---------------------------------------------------------------- hands

POSES = {
    #          index, middle, ring, pinky curls (deg per joint), thumb (base swing, curl), spread
    'fist': ((80, 100, 75), (82, 102, 75), (84, 104, 74), (86, 104, 72), (40, 55), 0),
    'grip': ((62, 82, 60), (64, 84, 60), (66, 86, 60), (68, 86, 60), (30, 35), 0),
    'relaxed': ((22, 32, 22), (26, 36, 24), (30, 40, 26), (34, 42, 28), (15, 15), 4),
    'open': ((6, 10, 6), (6, 10, 6), (8, 12, 8), (10, 12, 8), (-15, 5), 10),
    'claw': ((30, 55, 45), (30, 55, 45), (32, 58, 46), (34, 60, 48), (5, 40), 12),
}


def hand(side, wrist, direction, s=1.2, pose='relaxed', palm_mat='Skin', finger_mat='Skin', knuckle=None, palm_in=V((-1, 0, 0)), studs=None):
    """A hand at `wrist` with fingers along `direction`. Canonical build is the left hand
    (palm toward -X, thumb forward -Y); the right is mirrored. Returns [(bmesh, material)].
    knuckle: optional material for a plate over the knuckles.
    studs: optional material for a nub on each finger's main knuckle (a fist's striking face)."""
    out = []
    curls = POSES[pose]
    L = s
    palm = ck.rbox(V((0, 0, -0.046 * L)), (0.03 * L, 0.082 * L, 0.088 * L), bevel=0.011 * L, seg=2)
    ck.deform(palm, lambda p: V((p.x * (1 + 0.25 * smooth(0.0, -0.09 * L, p.z)), p.y * (1 + 0.12 * smooth(-0.01 * L, -0.08 * L, p.z)), p.z)))
    out.append((palm, palm_mat))
    lengths = [(0.033, 0.024, 0.019), (0.037, 0.026, 0.02), (0.034, 0.025, 0.019), (0.027, 0.02, 0.016)]
    ys = [-0.03, -0.01, 0.01, 0.029]
    spread = curls[5]
    for k in range(4):
        p = V((0.0, ys[k] * L * 1.05, -0.088 * L))
        d = V((0, 0, -1))
        d = Quaternion((1, 0, 0), rad(spread * (k - 1.5) / 1.5)) @ d
        pts = [p.copy()]
        for seg in range(3):
            ang = curls[k][seg]
            d = Quaternion((0, 1, 0), rad(ang)) @ d
            p = p + d * lengths[k][seg] * L
            pts.append(p.copy())
        r0 = 0.0105 * L * (1.0 if k < 3 else 0.88)
        out.append((ck.tube(pts, lambda t, r0=r0: r0 * (1 - 0.22 * t), n=6, up=V((1, 0, 0)), cap0='round', cap1='round'), finger_mat))
        if studs:
            out.append((ck.ellipsoid(pts[0] + V((0.006, 0, -0.006)) * L, (0.0085 * L, 0.0085 * L, 0.0085 * L), u=8, v=6), studs))
    # thumb: from the heel of the palm, forward and across
    swing, curl = curls[4]
    p = V((-0.008 * L, -0.036 * L, -0.026 * L))
    d = V((-0.25, -0.75, -0.62)).normalized()
    d = Quaternion((0, 0, 1), rad(-swing * 0.6)) @ Quaternion((1, 0, 0), rad(swing * 0.4)) @ d
    pts = [p.copy()]
    for seg, ln in enumerate((0.03, 0.026, 0.02)):
        if seg:
            d = Quaternion((0, 0, 1), rad(-curl * 0.6)) @ Quaternion((0, 1, 0), rad(curl * 0.5)) @ d
        p = p + d * ln * L
        pts.append(p.copy())
    out.append((ck.tube(pts, lambda t: 0.012 * L * (1 - 0.25 * t), n=6, up=V((1, 0, 0))), finger_mat))
    if knuckle:
        out.append((ck.rbox(V((0.016 * L, 0, -0.07 * L)), (0.014 * L, 0.086 * L, 0.04 * L), bevel=0.005 * L), knuckle))
    # place: canonical fingers point -Z, palm -X; rotate onto the bone direction. A right hand
    # is built as the left one at the mirrored spot, then mirrored across X.
    sx = 1 if side == 'L' else -1
    dirv = V((direction[0] * sx, direction[1], direction[2])).normalized()
    pin_want = V((palm_in[0] * sx, palm_in[1], palm_in[2]))
    w = V((wrist[0] * sx, wrist[1], wrist[2]))
    q = V((0, 0, -1)).rotation_difference(dirv)
    pin = q @ V((-1, 0, 0))
    want = pin_want - dirv * pin_want.dot(dirv)
    if want.length > 1e-6:
        q = pin.rotation_difference(want.normalized()) @ q
    M = Matrix.Translation(w) @ q.to_matrix().to_4x4()
    res = []
    for bm, m in out:
        ck.xform(bm, M)
        if side == 'R':
            bm2 = ck.mirror_x(bm)
            bm.free()
            bm = bm2
        res.append((bm, m))
    return res


# ---------------------------------------------------------------- feet

def boot(side, ankle, top=0.32, s=1.0, toe_len=0.2, mat='Boot', sole='Sole', cuff=None, cuff_mat=None, strap_mat=None, width=1.0):
    """A boot around the ankle: shaft from `top`, heel, instep and a rounded toe box, a darker
    sole, and an optional folded cuff and ankle strap. Returns [(bmesh, material)]."""
    sx = 1 if side == 'L' else -1
    ax, ay, az = ankle
    out = []
    path = [V((ax, ay + 0.004, top)), V((ax, ay + 0.004, top * 0.6 + az * 0.4)), V((ax, ay, az + 0.01)),
            V((ax, ay - 0.05 * s, az - 0.03)), V((ax, ay - 0.12 * s, 0.045)), V((ax, ay - toe_len * s, 0.04))]
    rad_ = [(0.058, 0.056), (0.054, 0.052), (0.056, 0.05), (0.05, 0.054), (0.04, 0.052), (0.022, 0.044)]
    rad_ = [(a * s, b * s * width) for a, b in rad_]
    out.append((ck.tube(path, rad_, n=12, p=2.2, up=V((0, -1, 0)), cap0='flat', cap1='round'), mat))
    heel = ck.ellipsoid(V((ax, ay + 0.026 * s, 0.055)), (0.048 * s * width, 0.045 * s, 0.05 * s), u=10, v=6)
    out.append((heel, mat))
    # sole: a slab under heel and toe
    sp = [V((ax, ay + 0.06 * s, 0.014)), V((ax, ay - 0.02 * s, 0.014)), V((ax, ay - 0.12 * s, 0.014)), V((ax, ay - (toe_len + 0.018) * s, 0.016))]
    out.append((ck.tube(sp, [(0.013, 0.052 * s * width), (0.012, 0.05 * s * width), (0.012, 0.054 * s * width), (0.012, 0.03 * s * width)], n=10, p=3.0, up=V((0, 0, 1)), cap0='round', cap1='round'), sole))
    if cuff:
        out.append((ck.torus(V((ax, ay + 0.004, top - 0.008)), 0.062 * s, 0.02 * s, seg=14, rseg=5,
                             fn=lambda a, b: 1.0 + 0.25 * math.cos(b) * (1 if math.sin(b) < 0 else 0)), cuff_mat or mat))
    if strap_mat:
        out.append((ck.torus(V((ax, ay - 0.006, az + 0.02)), 0.057 * s, 0.009 * s, seg=14, rseg=5, axis=V((0, -0.35, 1))), strap_mat))
    return out


# ---------------------------------------------------------------- hair

def spike(root, direction, length, width=0.03, thick=0.012, bend=V((0, 0, 0)), twist=0.0, n=8, segs=6, up=V((0, 0, 1))):
    """One tapered hair clump from `root` along `direction`, curving by `bend` (added along its
    length, quadratic), flattened (width x thick) and ending in a point."""
    d = V(direction).normalized()
    pts = []
    for i in range(segs + 1):
        t = i / segs
        pts.append(V(root) + d * length * t + V(bend) * (t * t))
    # thickness along `up` (the scalp normal), width across it, so clumps lie flat on the head
    return ck.tube(pts, lambda t: (thick * (1 - t) ** 0.7 + 0.0012, width * (1 - t) ** 0.85 + 0.0015), n=n, up=up, cap0='round', cap1='point', twist=twist)
