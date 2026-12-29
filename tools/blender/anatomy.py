"""
Shared body parts for the champion scripts: stylized heads with face features, hands and gloves with
posed fingers, boots, belts, straps and trim that follow a surface, and hair clumps.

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


def spline(pts, n, closed=False):
    """n points along a Catmull-Rom curve through pts (points, or tuples of radii)."""
    P = [V(p) for p in pts]
    m = len(P)
    segs = m if closed else m - 1

    def at(j):
        if closed:
            return P[j % m]
        if j < 0:
            return P[0] * 2 - P[1]
        if j >= m:
            return P[-1] * 2 - P[-2]
        return P[j]

    out = []
    for k in range(n):
        s = k / (n if closed else n - 1) * segs
        i = min(int(s), segs - 1)
        u = s - i
        a, b, c, d = at(i - 1), at(i), at(i + 1), at(i + 2)
        out.append(0.5 * (b * 2 + (c - a) * u + (a * 2 - b * 5 + c * 4 - d) * u * u + (b * 3 - a - c * 3 + d) * u ** 3))
    return out


def strap(path, normals, width, thick, closed=False, under=0.0, bevel=0.35, taper=None):
    """A flat strap or trim with chamfered edges lying along a path: `width` across, `thick` out
    along the normals, `under` below them (so trim can wrap a sheet's edge). taper(t) scales the
    width along it."""
    bm = bmesh.new()
    n = len(path)
    rings = []
    for i in range(n):
        p = V(path[i])
        a = V(path[(i - 1) % n] if closed else path[max(0, i - 1)])
        b = V(path[(i + 1) % n] if closed else path[min(n - 1, i + 1)])
        tng = (b - a).normalized()
        nr = V(normals[i])
        nr = (nr - tng * nr.dot(tng)).normalized()
        side = nr.cross(tng).normalized()
        h = width / 2 * (taper(i / (n - 1)) if taper else 1.0)
        c = min(bevel * thick, h * 0.6)
        prof = [(-h, -under), (-h, thick - c), (-h + c, thick), (h - c, thick), (h, thick - c), (h, -under)]
        rings.append([bm.verts.new(p + side * x + nr * z) for x, z in prof])
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(6):
            bm.faces.new((a[k], a[(k + 1) % 6], b[(k + 1) % 6], b[k]))
    if not closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def girdle(surf, c, axis, n, lift=0.0, reach=0.4, front=V((0, -1, 0))):
    """The loop where a plane through c (normal `axis`) cuts a surface, found from the outside in:
    (points, outward directions), for straps and bands that wrap a limb."""
    ax = V(axis).normalized()
    u = (V(front) - ax * V(front).dot(ax)).normalized()
    w = ax.cross(u)
    pts, nrm = [], []
    for i in range(n):
        a = 2 * PI * i / n
        d = u * math.cos(a) + w * math.sin(a)
        loc, _ = surf.ray(V(c) + d * reach, -d, reach)
        if loc is None:
            loc, _ = surf.nearest(V(c) + d * 0.05)
        pts.append(loc + d * lift)
        nrm.append(d)
    return pts, nrm


def bandage(surf, c, axis, width, n=18, lift=0.006, reach=0.25, front=V((0, -1, 0))):
    """One turn of cloth wrapped round a limb: it follows the surface, its edge on the -axis side stands
    `lift` proud and the other lies flat, so turns laid one after another along -axis overlap like
    real wrapping. Painted darker where the turn before covers it."""
    ax = V(axis).normalized()
    u = (V(front) - ax * V(front).dot(ax)).normalized()
    w = ax.cross(u)
    rows = []
    for h, up in ((-.5, -.003), (-.5, lift), (0, lift * .75), (.5, lift * .2)):
        o = V(c) + ax * width * h
        r = []
        for i in range(n):
            a = 2 * PI * i / n
            d = u * math.cos(a) + w * math.sin(a)
            loc, _ = surf.ray(o + d * reach, -d, reach)
            if loc is None:
                loc, _ = surf.nearest(o + d * .05)
            r.append(loc + d * up)
        rows.append(r)
    bm = ck.loft(rows)
    ck.tint(bm, lambda co, nn: ck.burn(lerp(1.0, .42, smooth(-.05, .28, (co - V(c)).dot(ax) / width)), .25))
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


FEATURES = 0.92  # nose, lips and blush: their drop below the eyes, against the numbers below


def sculpted_head(c, s=1.0):
    """A youthful head sculpted as one surface: tapered jaw and chin, cheeks, brow ridge, eye
    sockets, a real nose with nostrils, and lips. c is between the eyes (their height, on the
    ear line); at s = 1 it runs from 0.15 below c (chin) to 0.15 above. The mesh is densest on the
    face. Returns (bmesh, Surface)."""
    W = ck.K([(-.150, .017), (-.143, .034), (-.130, .052), (-.108, .0725), (-.075, .0915), (-.035, .1015), (0, .1045), (.04, .1055), (.08, .099), (.115, .081), (.14, .052), (.152, .026)])
    YF = ck.K([(-.150, .068), (-.143, .083), (-.130, .0935), (-.108, .0975), (-.075, .1000), (-.035, .1035), (0, .1035), (.04, .107), (.08, .101), (.115, .081), (.14, .052), (.152, .026)])
    YB = ck.K([(-.150, -.03), (-.143, -.01), (-.130, .012), (-.108, .04), (-.075, .068), (-.035, .088), (0, .098), (.04, .104), (.08, .099), (.115, .08), (.14, .05), (.152, .026)])
    NOSE = ck.K([(-.076, 0), (-.0665, .002), (-.060, .0125), (-.053, .0215), (-.045, .0225), (-.036, .0175), (-.02, .0105), (-.004, .0060), (.012, .0030), (.024, 0)])
    NW = ck.K([(-.076, .011), (-.060, .0105), (-.046, .0105), (-.02, .0080), (.024, .0075)])
    zs = [-.150, -.1465, -.141, -.134, -.126, -.118, -.110] + [z * FEATURES for z in (-.1110, -.1045, -.0985, -.0945, -.0915, -.0885, -.085, -.080, -.074, -.0675, -.061, -.055, -.049, -.042)] + [-.032,
          -.025, -.015, -.005, .006, .018, .030, .043, .058, .078, .10, .122, .14, .152]
    n = 40
    rings = []
    for z in zs:
        w, yf, yb = W(z), YF(z), YB(z)
        r = []
        for i in range(n):
            u = 2 * PI * i / n
            a = u - 0.62 * math.sin(u)  # columns crowd toward the front
            ca, sa = math.cos(a), math.sin(a)
            e = 2 / 2.15
            x = w * math.copysign(abs(sa) ** e, sa)
            y = -yf * abs(ca) ** e if ca > 0 else yb * abs(ca) ** e
            zz = z
            if z < -.05:  # the jaw line climbs from the chin back to the ears
                zz += .066 * smooth(-.05, -.148, z) * smooth(.40, -.60, ca)
            if ca > 0:
                f = smooth(0.1, 0.5, ca)
                zf = z / FEATURES if z < 0 else z
                ax_ = abs(x)
                d = 0.0
                d += NOSE(zf) * gauss(x, NW(zf)) if -.076 < zf < .024 else 0.0
                d += .0075 * gauss(ax_ - .0118, .0058) * gauss(zf + .0578, .0068)          # nostril wings
                d -= .0085 * gauss(ax_ - .054, .025) * gauss(z - .002, .021)              # sockets
                d += .0035 * gauss(z - .033, .012) * smooth(.004, .03, ax_)               # brow ridge
                d += .004 * gauss(ax_ - .06, .028) * gauss(zf + .045, .028)                # cheeks
                d += .0045 * gauss(x, .032) * gauss(zf + .090, .020)                       # around the mouth
                d += .0034 * gauss(ax_ - .006, .017) * gauss(zf + .0862, .0042)            # upper lip
                d -= .0042 * gauss(x, .029) * gauss(zf + .0915, .0026)                     # between the lips
                d += .0050 * gauss(x, .0175) * gauss(zf + .0985, .0050)                    # lower lip
                d -= .0030 * gauss(x, .020) * gauss(zf + .1090, .0060)                     # under it
                d += .0055 * gauss(x, .021) * gauss(z + .1290, .0130)                     # chin
                y -= d * f
            r.append(V(c) + V((x, y, zz)) * s)
        rings.append(r)
    bm = ck.loft(rings, pole0=V(c) + V((0, -.028, -.150)) * s, pole1=V(c) + V((0, 0, .156)) * s)
    return bm, Surface(bm)


def face_tint(c, s=1.0, blush=(1.0, .80, .74), lids=(.80, .64, .57), lips=(.90, .62, .56)):
    """Painted skin for sculpted_head: warm cheeks, nose and ears, shaded lids, lips."""
    def fn(co, n):
        p = (co - V(c)) / s
        x, z = abs(p.x), p.z
        zf = z / FEATURES if z < 0 else z
        out = [1.0, 1.0, 1.0]

        def mix(col, k):
            for i in range(3):
                out[i] *= lerp(1.0, col[i], clamp(k))
        if p.y < 0.0:
            mix(blush, .75 * gauss(x - .062, .026) * gauss(zf + .040, .020))
            mix(blush, .8 * gauss(x, .017) * gauss(zf + .050, .014))
            mix(lids, .95 * gauss(x - .055, .030) * gauss(z - .020, .012))
            mix(lids, .45 * gauss(x - .054, .030) * gauss(z + .020, .010))
            mix(lids, .45 * gauss(x, .013) * gauss(zf + .0660, .0038))
            mix(lips, .95 * smooth(.034, .022, x) * gauss(zf + .0925, .0095))
            mix(lids, .4 * gauss(x, .018) * gauss(zf + .1095, .005))
        mix((.80, .64, .57), .8 * smooth(-.105, -.150, z) * smooth(-.085, -.045, p.y))
        return tuple(out)
    return fn


def sculpted_face(c, surf, s=1.0, iris='Eye', ink='Ink', white='EyeWhite', brow='Brow', mouth='Mouth', skin='Skin'):
    """Almond eyes with lids' lash line, iris, pupil and catch-lights, blocky brows, the mouth line and
    ears for a sculpted_head. Returns [(bmesh, material)]."""
    out = []

    def surf_y(x, z):
        loc, _ = surf.ray(V((c[0] + x, c[1] - 0.4 * s, c[2] + z)), V((0, 1, 0)))
        return loc.y if loc is not None else c[1]

    HW, UP, DN = .0290, .0200, .0185
    for sx in (-1, 1):
        ex, ez = .0520, .0005
        ey = surf_y(sx * ex * s, ez * s)
        slope = math.tan(rad(23))

        def line(u):
            return lerp(-.0095, .0085, (u + 1) / 2)

        def lid_up(u):
            return line(u) + UP * max(0.0, 1 - u * u) ** .72 * (1 + .10 * u)

        def lid_dn(u):
            return line(u) - DN * max(0.0, 1 - u * u) ** .85 * (1 + .08 * u)

        def at(u, z, lift):
            """The eyeball's surface at u (-1 inner corner, 1 outer) and height z, lifted off it."""
            dx = u * HW
            x = sx * (ex + dx)
            y = ey + (dx * slope + (dx * dx + (z - ez) ** 2) / .15) * s - .0012 * s
            y = min(y, surf_y(x * s, z * s) - .0007 * s)
            return V((c[0] + x * s, y - lift * s, c[2] + z * s))

        rows = []
        for j in range(7):
            v = j / 6
            rows.append([at(u, lerp(lid_dn(u), lid_up(u), v), 0) for u in [-1 + 2 * i / 12 for i in range(13)]])
        w = ck.sheet(rows)
        ck.tint(w, lambda co, n: lerp(1.0, .62, smooth(.006, .021, (co.z - c[2]) / s)))
        out.append((w, white))

        def disc(cu, cz, r, lift, seg, rings, squash=1.0):
            """A round patch on the eyeball, cut off where the lids cover it."""
            bm = bmesh.new()

            def pt(k, a):
                u = cu + r * k * math.cos(a) / HW
                z = cz + r * k * math.sin(a) * squash
                uu = clamp(u, -.98, .98)
                return at(u, clamp(z, lid_dn(uu) + .0004, lid_up(uu) - .0002), lift)
            ctr = bm.verts.new(pt(0, 0))
            prev = None
            for q in range(1, rings + 1):
                cur = [bm.verts.new(pt(q / rings, 2 * PI * i / seg)) for i in range(seg)]
                for i in range(seg):
                    j = (i + 1) % seg
                    if prev is None:
                        bm.faces.new((ctr, cur[i], cur[j]))
                    else:
                        bm.faces.new((prev[i], cur[i], cur[j], prev[j]))
                prev = cur
            return bm
        cu, cz = -.03, .0005
        ir = disc(cu, cz, .0172, .0010, 20, 4, 1.06)
        ic = at(cu, cz, 0)
        ck.tint(ir, lambda co, n: (lambda d, h: tuple(lerp(.30, 1.0, smooth(.0168, .0140, d)) * lerp(1.0, .42, smooth(-.010, .013, h)) * k for k in (1.0, 1.0, 1.0)))
                (math.hypot(co.x - ic.x, co.z - ic.z) / s, (co.z - ic.z) / s))
        out.append((ir, iris))
        out.append((disc(cu, cz + .0005, .0078, .0018, 14, 1, 1.08), ink))
        out.append((disc(cu - .20 * sx, cz + .0082, .0043, .0026, 10, 1), white))
        out.append((disc(cu + .20 * sx, cz - .0075, .0022, .0026, 8, 1), white))
        # upper lash line: thin at the nose, thick toward the temple, flicking out past the corner
        lo, hi = [], []
        for i in range(15):
            u = -1.0 + 2.0 * i / 14
            th = lerp(.0016, .0056, smooth(-1, .7, u))
            z = lid_up(u)
            lo.append(at(u, z - .0014, .0030))
            hi.append(at(u, z + th, .0024))
        lo.append(at(1.20, line(1.0) + .0052, .0024))
        hi.append(at(1.24, line(1.0) + .0088, .0020))
        out.append((ck.sheet([lo, hi]), ink))
        lo, hi = [], []
        for i in range(9):
            u = -.35 + 1.33 * i / 8
            hi.append(at(u, lid_dn(u) + .0006, .0024))
            lo.append(at(u, lid_dn(u) - lerp(.0002, .0018, i / 8), .0020))
        out.append((ck.sheet([lo, hi]), ink))
        # brow: a blocky stroke, low at the nose, peaking two thirds out, tapering down the temple
        bp = spline([(.0205, .0335, .0060), (.040, .0395, .0072), (.064, .0480, .0072), (.079, .0470, .0052), (.0920, .0390, .0012)], 11)
        rr = []
        for x, z, h in bp:
            y = surf_y(sx * x * s, z * s)
            yaw = V((sx * .55 * smooth(.02, .09, x), -1, 0)).normalized()
            rr.append([V((c[0] + sx * x * s, y, c[2] + (z + dz * h) * s)) + yaw * o * s for dz, o in ((-1, -.003), (-.92, .0035), (-.2, .0056), (.6, .0048), (1, .0022), (1, -.003))])
        b = ck.loft(rr, close0=True, close1=True)
        ck.tint(b, lambda co, n: lerp(.72, 1.0, smooth(-.3, .5, n.z)))
        out.append((b, brow))
        # ear: a shell with a rim and a hollow, tipped back
        def ear(un, p):
            k = smooth(.62, .25, math.hypot(un.y, un.z)) * smooth(.1, .5, un.x)
            return V((p.x - .008 * s * k, p.y, p.z * (1 + .1 * un.y)))
        e = ck.ellipsoid(V(), (.0125 * s, .0245 * s, .0375 * s), u=14, v=10, fn=ear)
        ck.tint(e, lambda co, n: (lambda k: (lerp(1, .84, k), lerp(1, .62, k), lerp(1, .55, k)))(smooth(.75, .2, math.hypot(co.y / .0245, co.z / .0375) / s)))
        if sx < 0:
            m = ck.mirror_x(e)
            e.free()
            e = m
        ck.xform(e, Matrix.Translation(V(c) + V((sx * .1075, .014, -.018)) * s) @ Matrix.Rotation(rad(24 * sx), 4, 'Z') @ Matrix.Rotation(rad(-12), 4, 'X'))
        out.append((e, skin))
    pts, rr = [], []
    for i in range(11):
        t = 2 * i / 10 - 1
        x = t * .0345
        z = -.0918 * FEATURES + .0040 * abs(t) ** 2.4 + .0009 * math.cos(t * PI * 2)
        pts.append(V((c[0] + x * s, surf_y(x * s, z * s) - .0002 * s, c[2] + z * s)))
        rr.append((.0012 * s, lerp(.0016, .0009, abs(t)) * s))
    out.append((ck.tube(pts, rr, n=6, up=V((0, -1, 0))), mouth))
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


def hand_matrix(side, wrist, direction, palm_in):
    """Where the canonical left hand (fingers -Z, palm -X, thumb -Y) goes on a wrist. For a right hand
    it is the mirrored spot: mirror the result across X."""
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
    return Matrix.Translation(w) @ q.to_matrix().to_4x4()


def hand_point(side, wrist, direction, palm_in, p):
    """A point of the canonical left hand, placed on the wrist (for finger bones)."""
    q = hand_matrix(side, wrist, direction, palm_in) @ V(p)
    return q if side == 'L' else V((-q.x, q.y, q.z))


def _place_hand(out, side, wrist, direction, palm_in):
    """Moves the pieces of a canonical left hand onto the wrist (mirrored for the right)."""
    M = hand_matrix(side, wrist, direction, palm_in)
    res = []
    for bm, m in out:
        ck.xform(bm, M)
        if side == 'R':
            bm2 = ck.mirror_x(bm)
            bm.free()
            bm = bm2
        res.append((bm, m))
    return res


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
    return _place_hand(out, side, wrist, direction, palm_in)


PALM = [(.0400, .0245, .0215), (-.018, .0345, .0195), (-.050, .0415, .0175), (-.076, .0435, .0155), (-.092, .0405, .0125)]


def palm_radii(z):
    """Half width (Y) and half thickness (X) of the canonical palm at height z."""
    for (z0, a0, b0), (z1, a1, b1) in zip(PALM, PALM[1:]):
        if z >= z1:
            break
    t = clamp((z0 - z) / (z0 - z1))
    return lerp(a0, a1, t), lerp(b0, b1, t)


def wrapped_palm(L, n=16):
    """The palm wound in bandage: one surface that steps out at the edge of each turn, so the turns can
    neither cut through each other nor through the hand."""
    turns = [(.050, .000), (.027, .0070), (.004, .0120), (-.019, .0140), (-.041, .0110), (-.062, .0050), (-.080, 0), (-.0935, 0)]
    rows, tones = [], []
    for (z0, k0), (z1, k1) in zip(turns, turns[1:]):
        for z, k, lift, tone in ((z0, k0, .0004, .42), (lerp(z0, z1, .22), lerp(k0, k1, .22), .0012, .86), (z1, k1, .0030, 1.0)):
            r = []
            for i in range(n):
                a = 2 * PI * i / n
                sa, ca = math.sin(a), math.cos(a)
                zz = z + k * (sa + .35 * ca)
                ry, rx = palm_radii(zz)
                r.append(V(((rx + lift) * math.copysign(abs(ca) ** (2 / 2.7), ca), (ry + lift) * math.copysign(abs(sa) ** (2 / 2.7), sa), zz)) * L)
            rows.append(r)
            tones += [tone] * n
    bm = ck.loft(rows, pole0=V((0, 0, .052)) * L, pole1=V((0, 0, -.097)) * L)
    it = iter(tones)
    ck.tint(bm, lambda co, nn: ck.burn(next(it, .8), .25))
    return bm


def glove(side, wrist, direction, s=1.2, pose='relaxed', mat='DarkLeather', skin='Skin', plate=None, palm_in=V((-1, 0, 0)), wraps=False, studs=None):
    """A hand in a fingerless glove: a shaped palm, leather to the first knuckle of each finger and
    of the thumb, bare fingertips, and an optional framed plate on the back of the hand.
    wraps: turns of bandage round the palm; studs: material of a riveted bar across the knuckles."""
    out = []
    curls = POSES[pose]
    L = s
    pr = [V((0, 0, .040)) * L, V((.001, 0, -.018)) * L, V((.001, 0, -.05)) * L, V((0, 0, -.076)) * L, V((-.002, 0, -.092)) * L]
    palm = ck.tube(pr, [(.0245 * L, .0215 * L), (.0345 * L, .0195 * L), (.0415 * L, .0175 * L), (.0435 * L, .0155 * L), (.0405 * L, .0125 * L)], n=12, p=2.7, up=V((0, -1, 0)))
    if wraps:
        palm.free()
        palm = wrapped_palm(L)
    out.append((palm, mat))
    lengths = [(.034, .025, .020), (.038, .027, .021), (.035, .026, .020), (.028, .021, .017)]
    ys = [-.0315, -.0105, .0105, .0300]

    def digit(p, dirs, lens, r0, glove_to):
        """One finger: skin along the bones, a leather sleeve over its first stretch."""
        pts = [p.copy()]
        for d, ln in zip(dirs, lens):
            p = p + d * ln * L
            pts.append(p.copy())
        fine = spline(pts, 6)
        out.append((ck.tube(fine, lambda t: r0 * (1 - .20 * t) * (1 + .05 * math.sin(t * PI * 3)), n=7, up=V((1, 0, 0)), cap0=None), skin))
        a, b = pts[0] - dirs[0] * .010 * L, pts[0].lerp(pts[1], glove_to)
        sl = ck.tube([a, a.lerp(b, .84), b], [r0 * 1.12, r0 * 1.17, r0 * 1.27], n=8, up=V((1, 0, 0)), cap0=None, cap1='flat')
        out.append((sl, mat))

    for k in range(4):
        d = Quaternion((1, 0, 0), rad(curls[5] * (k - 1.5) / 1.5)) @ V((0, 0, -1))
        dirs = []
        for seg in range(3):
            d = Quaternion((0, 1, 0), rad(curls[k][seg])) @ d
            dirs.append(d.copy())
        digit(V((-.001, ys[k] * L * 1.03, -.088 * L)), dirs, lengths[k], (.0118 if k < 3 else .0104) * L, .74)
    swing, curl = curls[4]
    d = V((-.26, -.56, -.78)).normalized()
    d = Quaternion((0, 0, 1), rad(-swing * .6)) @ Quaternion((1, 0, 0), rad(swing * .4)) @ d
    dirs = [d.copy()]
    for _ in range(2):
        d = Quaternion((0, 0, 1), rad(-curl * .6)) @ Quaternion((0, 1, 0), rad(curl * .5)) @ d
        dirs.append(d.copy())
    base = V((-.007 * L, -.028 * L, -.026 * L))
    out.append((ck.ellipsoid(base + dirs[0] * .010 * L, (.0155 * L, .021 * L, .024 * L), u=10, v=7), mat))
    digit(base, dirs, (.036, .027, .021), .0132 * L, .92)
    if plate or studs:
        def back(y, z):
            """How far the back of the palm stands out at (y, z)."""
            a, b = palm_radii(z)
            return b * (1 - min(.93, abs(y) / a) ** 2.7) ** (1 / 2.7)

        # a plate laid over the back of the hand, wider at the knuckles, with a raised panel in it
        for half, z0, z1, lift, th in ((.0300, .0000, -.0740, .0060, .0075), (.0215, -.0095, -.0645, .0095, .0060)) if plate else ():
            rows = []
            for i in range(6):
                z = z0 + (z1 - z0) * i / 5
                w = half * (.90 + .24 * i / 5)
                rows.append([V((back(w * (j / 3 - 1), z) * .55 + back(0, z) * .45 + lift, w * (j / 3 - 1), z)) * L for j in range(7)])
            out.append((ck.sheet(rows, thickness=th * L), plate))
        if studs:
            rows = [[V((back(y, z) * .8 + back(0, z) * .2 + .0095, y, z)) * L for y in [-.0435 + .087 * j / 8 for j in range(9)]] for z in (-.055, -.069, -.083)]
            out.append((ck.sheet(rows, thickness=.0085 * L), studs))
            for y in (-.0265, 0, .0265):
                out.append((ck.ellipsoid(V((back(y, -.069) * .8 + back(0, -.069) * .2 + .0105, y, -.069)) * L, (.0085 * L, .0088 * L, .0088 * L), u=10, v=6), studs))
    return _place_hand(out, side, wrist, direction, palm_in)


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


def leaf(root, tip, width, thick, bulge=V((0, 0, 0)), up=V((0, 0, 1)), belly=0.34, segs=7, base=0.78, dark=0.46, hook=V((0, 0, 0))):
    """One broad hair clump shaped like a leaf: it leaves `root`, arcs by `bulge` and ends exactly at
    `tip` (so clumps can be placed by where the silhouette needs a point), widest at `belly` of its
    length, with a soft ridge along the top. `hook` pulls the last third aside for an S-curve. Painted darker toward the root and in the grooves
    beside the ridge."""
    root, tip, bulge = V(root), V(tip), V(bulge)
    ctrl = (root + tip) / 2 + bulge
    ts = [(i / segs) ** .92 for i in range(segs + 1)]
    pts = [root * (1 - t) ** 2 + ctrl * 2 * t * (1 - t) + tip * t * t + V(hook) * (t * t * (1 - t) * 4) for t in ts]
    rings, shade = [], []
    prof = ((-1, 0), (-.60, .60), (-.20, .78), (0, 1.0), (.20, .78), (.60, .60), (1, 0), (0, -.55))
    tone = (.72, .97, .70, 1.0, .70, .97, .72, .70)
    for i, p in enumerate(pts[:-1]):
        t = ts[i]
        tng = (pts[min(segs, i + 1)] - pts[max(0, i - 1)]).normalized()
        n_ = (V(up) - tng * V(up).dot(tng)).normalized()
        side = tng.cross(n_).normalized()
        if t < belly:
            w = lerp(base, 1.0, math.sin(PI / 2 * t / belly))
        else:
            u = (t - belly) / (1 - belly)
            w = (1 - u) ** 1.12 * (1 + .62 * u)
        h = thick * w ** .85
        rings.append([p + side * x * width / 2 * w + n_ * z * h for x, z in prof])
        shade.append(lerp(dark, 1.0, smooth(0.0, .55, t)))
    bm = bmesh.new()
    lay = bm.verts.layers.float_color.new('tint')
    vs = []
    for r, k in zip(rings, shade):
        row = []
        for p, g in zip(r, tone):
            v = bm.verts.new(p)
            c = k * g
            v[lay] = (c ** .72, c, c ** 1.55, 1)  # shadows go orange, not gray
            row.append(v)
        vs.append(row)
    m = len(prof)
    for a, b in zip(vs, vs[1:]):
        for i in range(m):
            j = (i + 1) % m
            bm.faces.new((a[i], a[j], b[j], b[i]))
    end = bm.verts.new(tip)
    end[lay] = (1, 1, 1, 1)
    for i in range(m):
        bm.faces.new((vs[-1][i], vs[-1][(i + 1) % m], end))
    bm.faces.new(list(reversed(vs[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm
