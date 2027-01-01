"""
Shared builder for the champions' 3D models (one script per champion in this folder).

Each champion script builds its model from code, so every change is a number and the whole
model, skeleton, skin weights and animation clips rebuild with one command:

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      -P tools/blender/wayfinder.py -- --out public/models/wayfinder.glb --blend art/wayfinder.blend
  npm run models    # compresses what was exported

What lives here:
  * geometry: superellipse lofts and tubes, lathes, rounded boxes, ellipsoids, deformers;
  * materials by name (the game recolors the team material by name);
  * the skeleton, and skin weights blended along bone chains (so knees and elbows bend smoothly);
  * baked lighting in vertex colors: ambient occlusion per moving group plus the top-down
    gradient from reports/LoL top down character modeling.md (feet darker, head lighter);
  * painted tints (tint, edge_tint): vertex-color gradients and edge wear on top of that light;
  * animation: key-pose curves plus procedural layers, legs solved with two-bone IK so feet
    stay planted, and spring chains (capes, scarves, hair) simulated and baked per frame;
  * glTF export (one animation per action) and Workbench preview sheets.

Axes are Blender's: Z up, the character faces -Y, its left is +X. Units are metres.
"""
import bpy, bmesh, math, sys, os, json, random
from mathutils import Vector, Matrix, Quaternion, Euler
from mathutils.bvhtree import BVHTree

V = Vector
PI = math.pi
FPS = 30


def rad(d):
    return d * PI / 180


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, a=0.0, b=1.0):
    return a if x < a else b if x > b else x


def smooth(a, b, x):
    """Smoothstep from a to b."""
    if a == b:
        return 0.0 if x < a else 1.0
    t = clamp((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def gauss(d, s):
    return math.exp(-(d / s) ** 2)


# ---------------------------------------------------------------- command line and scene

def cli():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opts = {'out': None, 'blend': None, 'preview': None, 'skip_anim': False}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in ('--out', '--blend', '--preview'):
            opts[a[2:]] = argv[i + 1]
            i += 2
        elif a == '--skip-anim':
            opts['skip_anim'] = True
            i += 1
        else:
            i += 1
    return opts


PARTS = None


def reset():
    global PARTS
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.unit_settings.system = 'METRIC'
    PARTS = bpy.data.collections.new('parts')
    sc.collection.children.link(PARTS)
    MATS.clear()
    MAT_ORDER.clear()
    return sc


# ---------------------------------------------------------------- materials

MATS = {}
MAT_ORDER = []
GLOW = set()


def hexlin(h):
    h = h.lstrip('#')
    return tuple((int(h[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4))


def material(name, hexcol, rough=0.75, metal=0.0, emit=0.0, spec=0.35):
    """One material per paint slot. emit > 0 glows (and skips the baked shading)."""
    m = bpy.data.materials.new(name)
    col = hexlin(hexcol)
    m.diffuse_color = (*col, 1)
    m.roughness = rough
    m.metallic = metal
    nt = m.node_tree if m.node_tree else None
    if nt is None:
        try:
            m.use_nodes = True
        except Exception:
            pass
        nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*col, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if 'Specular IOR Level' in bsdf.inputs:
        bsdf.inputs['Specular IOR Level'].default_value = spec
    if emit > 0:
        bsdf.inputs['Emission Color'].default_value = (*col, 1)
        bsdf.inputs['Emission Strength'].default_value = emit
        GLOW.add(name)
    MATS[name] = m
    MAT_ORDER.append(name)
    return m


def mi(name):
    return MAT_ORDER.index(name)


def paint(bm, name, faces=None):
    idx = mi(name)
    for f in (faces if faces is not None else bm.faces):
        f.material_index = idx
    return bm


# ---------------------------------------------------------------- geometry

def ring(c, ax, ay, rx, ry, n, p=2.0, phase=0.0, fn=None):
    """Superellipse cross-section: |x/rx|^p + |y/ry|^p = 1, around centre c in the plane (ax, ay).
    p = 2 is an ellipse, larger is boxier. fn(theta, x, y) -> (x, y) sculpts it."""
    pts = []
    e = 2.0 / p
    for i in range(n):
        t = phase + 2 * PI * i / n
        ct, st = math.cos(t), math.sin(t)
        x = rx * math.copysign(abs(ct) ** e, ct)
        y = ry * math.copysign(abs(st) ** e, st)
        if fn:
            x, y = fn(t, x, y)
        pts.append(c + ax * x + ay * y)
    return pts


def loft(rings, pole0=None, pole1=None, close0=False, close1=False, bm=None):
    """Skin consecutive rings (lists of points of equal length) with quads. pole0/pole1 cap
    the ends with a fan to that point; close0/close1 cap them with one flat face."""
    bm = bm or bmesh.new()
    vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(rings[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if pole0 is not None:
        c = bm.verts.new(pole0)
        for i in range(n):
            bm.faces.new((vs[0][(i + 1) % n], vs[0][i], c))
    elif close0:
        bm.faces.new(list(reversed(vs[0])))
    if pole1 is not None:
        c = bm.verts.new(pole1)
        for i in range(n):
            bm.faces.new((vs[-1][i], vs[-1][(i + 1) % n], c))
    elif close1:
        bm.faces.new(vs[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def frames(path, up):
    """Parallel-transport frames along a polyline: (tangent, normal, binormal) per point.
    The normal starts as `up` made perpendicular to the first tangent."""
    out = []
    n = len(path)
    ts = []
    for i in range(n):
        a = path[max(0, i - 1)]
        b = path[min(n - 1, i + 1)]
        ts.append((b - a).normalized())
    N = (up - ts[0] * up.dot(ts[0]))
    N = N.normalized() if N.length > 1e-6 else ts[0].orthogonal().normalized()
    for i in range(n):
        if i > 0:
            q = ts[i - 1].rotation_difference(ts[i])
            N = (q @ N)
            N = (N - ts[i] * N.dot(ts[i])).normalized()
        out.append((ts[i], N, ts[i].cross(N).normalized()))
    return out


def tube(path, radii, n=12, p=2.0, up=V((0, -1, 0)), cap0='round', cap1='round', fn=None, twist=0.0, bm=None):
    """A tube along `path` (list of points). radii: per point a number or (r_normal, r_binormal),
    or a function of t in [0, 1]. The first radius axis follows `up` (default: forward, -Y).
    cap: 'round' (dome), 'flat', 'point' or None. fn(t, theta, x, y) -> (x, y) sculpts sections."""
    path = [V(p_) for p_ in path]
    m = len(path)
    fr = frames(path, V(up))
    rings = []

    def rr(i):
        # callable(t); a list (one entry per point); a tuple (rx, ry) for all; or a number
        t = i / (m - 1)
        if callable(radii):
            r = radii(t)
        elif isinstance(radii, list):
            r = radii[i]
        else:
            r = radii
        if isinstance(r, (int, float)):
            return r, r
        return r

    for i, P in enumerate(path):
        T, N, B = fr[i]
        t = i / (m - 1)
        rx, ry = rr(i)
        ang = twist * t
        Nn = N * math.cos(ang) + B * math.sin(ang)
        Bn = B * math.cos(ang) - N * math.sin(ang)
        f = (lambda th, x, y, t=t: fn(t, th, x, y)) if fn else None
        rings.append(ring(P, Nn, Bn, rx, ry, n, p, fn=f))
    pole0 = pole1 = None
    close0 = close1 = False
    # rounded caps: a few shrinking rings beyond the ends
    for end, cap in ((0, cap0), (1, cap1)):
        if cap not in ('round', 'point'):
            if cap == 'flat':
                if end == 0:
                    close0 = True
                else:
                    close1 = True
            continue
        i = 0 if end == 0 else m - 1
        T, N, B = fr[i]
        sgn = -1 if end == 0 else 1
        rx, ry = rr(i)
        r = max(rx, ry)
        if cap == 'round':
            k = 2 if n <= 8 else 3
            extra = []
            for s in range(1, k + 1):
                a = (PI / 2) * s / (k + 1)
                c = path[i] + T * sgn * r * 0.8 * math.sin(a)
                extra.append(ring(c, N, B, rx * math.cos(a), ry * math.cos(a), n, p))
            tip = path[i] + T * sgn * r * 0.8
        else:
            extra = []
            tip = path[i] + T * sgn * r * 1.6
        if end == 0:
            rings = list(reversed(extra)) + rings
            pole0 = tip
        else:
            rings = rings + extra
            pole1 = tip
    return loft(rings, pole0=pole0, pole1=pole1, close0=close0, close1=close1, bm=bm)


def lathe(profile, seg=24, phi0=0.0, phi1=2 * PI, c=V((0, 0, 0)), pole0=False, pole1=False, fn=None, bm=None):
    """Surface of revolution about the Z axis through c. profile: (radius, z) from bottom to top.
    phi 0 faces front (-Y) and grows toward the character's left (+X). Partial sweeps stay open.
    fn(phi, j, x, y, z) -> (x, y, z) sculpts it."""
    bm = bm or bmesh.new()
    full = abs(phi1 - phi0 - 2 * PI) < 1e-6
    cols = seg if full else seg + 1
    grid = []
    for i in range(cols):
        ph = phi0 + (phi1 - phi0) * i / seg
        col = []
        for j, (r, z) in enumerate(profile):
            x, y = math.sin(ph) * r, -math.cos(ph) * r
            zz = z
            if fn:
                x, y, zz = fn(ph, j, x, y, z)
            col.append(bm.verts.new(c + V((x, y, zz))))
        grid.append(col)
    for i in range(seg):
        a, b = grid[i], grid[(i + 1) % cols]
        for j in range(len(profile) - 1):
            bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
    if full:
        for flag, j in ((pole0, 0), (pole1, len(profile) - 1)):
            if flag:
                z = profile[j][1]
                cv = bm.verts.new(c + V((0, 0, z)))
                for i in range(cols):
                    bm.faces.new((grid[i][j], grid[(i + 1) % cols][j], cv))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def rbox(c, size, bevel=0.0, seg=2, bm=None):
    """Box centred on c with full size (sx, sy, sz), edges rounded by `bevel` metres."""
    bm2 = bmesh.new()
    bmesh.ops.create_cube(bm2, size=1.0, matrix=Matrix.Translation(V(c)) @ Matrix.Diagonal((size[0], size[1], size[2], 1)))
    if bevel > 0:
        bmesh.ops.bevel(bm2, geom=list(bm2.edges), offset=bevel, segments=seg, affect='EDGES', profile=0.5, clamp_overlap=True)
    return merge(bm, bm2) if bm else bm2


def ellipsoid(c, r, u=16, v=10, fn=None, bm=None):
    """Ellipsoid at c with radii r = (rx, ry, rz). fn(unit_vector, point) -> point sculpts it."""
    bm2 = bmesh.new()
    bmesh.ops.create_uvsphere(bm2, u_segments=u, v_segments=v, radius=1.0)
    for vt in bm2.verts:
        unit = vt.co.copy()
        p = V((unit.x * r[0], unit.y * r[1], unit.z * r[2]))
        if fn:
            p = fn(unit, p)
        vt.co = V(c) + p
    return merge(bm, bm2) if bm else bm2


def torus(c, R, r, seg=18, rseg=6, axis=V((0, 0, 1)), fn=None, bm=None):
    """Ring of major radius R and tube radius r around `axis` through c. fn(a, b) scales the tube."""
    bm2 = bmesh.new()
    q = V((0, 0, 1)).rotation_difference(V(axis).normalized())
    grid = []
    for i in range(seg):
        a = 2 * PI * i / seg
        col = []
        for j in range(rseg):
            b = 2 * PI * j / rseg
            k = fn(a, b) if fn else 1.0
            rr_ = r * k
            p = V((math.sin(a) * (R + rr_ * math.cos(b)), -math.cos(a) * (R + rr_ * math.cos(b)), rr_ * math.sin(b)))
            col.append(bm2.verts.new(V(c) + q @ p))
        grid.append(col)
    for i in range(seg):
        A, B = grid[i], grid[(i + 1) % seg]
        for j in range(rseg):
            bm2.faces.new((A[j], A[(j + 1) % rseg], B[(j + 1) % rseg], B[j]))
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    return merge(bm, bm2) if bm else bm2


def sheet(rows, close_cols=False, thickness=0.0, bm=None):
    """A grid surface through rows of points (all rows the same length); optional thickness."""
    bm2 = bmesh.new()
    vs = [[bm2.verts.new(V(p)) for p in r] for r in rows]
    n = len(rows[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(n - (0 if close_cols else 1)):
            j = (i + 1) % n
            bm2.faces.new((a[i], a[j], b[j], b[i]))
    if thickness:
        solid(bm2, thickness)
    return merge(bm, bm2) if bm else bm2


def solid(bm, thickness):
    """Give an open surface thickness along its normals."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=thickness)
    return bm


def merge(dst, src):
    """Append src into dst (both bmesh); src is freed."""
    if dst is None:
        return src
    me = bpy.data.meshes.new('tmp')
    src.to_mesh(me)
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)
    src.free()
    return dst


def join(*bms):
    out = None
    for b in bms:
        out = merge(out, b) if out is not None else b
    return out


def deform(bm, fn):
    for v in bm.verts:
        v.co = fn(v.co.copy())
    return bm


def xform(bm, M):
    bmesh.ops.transform(bm, matrix=M, verts=list(bm.verts))
    return bm


def move(bm, d):
    return xform(bm, Matrix.Translation(V(d)))


def rotate(bm, axis, angle, pivot=V((0, 0, 0))):
    P = V(pivot)
    M = Matrix.Translation(P) @ Matrix.Rotation(angle, 4, axis) @ Matrix.Translation(-P)
    return xform(bm, M)


def scale(bm, s, pivot=V((0, 0, 0))):
    P = V(pivot)
    if isinstance(s, (int, float)):
        s = (s, s, s)
    M = Matrix.Translation(P) @ Matrix.Diagonal((*s, 1)) @ Matrix.Translation(-P)
    return xform(bm, M)


def mirror_x(bm):
    """A mirrored copy across X (left <-> right) with normals fixed."""
    m2 = bm.copy()
    for v in m2.verts:
        v.co.x = -v.co.x
    bmesh.ops.reverse_faces(m2, faces=list(m2.faces))
    return m2


def bevel_edges(bm, width, seg=2, angle=30):
    """Round every edge sharper than `angle` degrees (hard-surface look that catches light)."""
    edges = [e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > rad(angle)]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=width, segments=seg, affect='EDGES', profile=0.5, clamp_overlap=True)
    return bm


# ---------------------------------------------------------------- painted tints

def tint(bm, fn):
    """Paint a color multiplier on the vertices: fn(co, normal) -> a number or (r, g, b), 1 = as is.
    Calls stack. bake_shading multiplies it into the baked light, so a material can carry painted
    gradients, creases and blush without a texture (values above 1 clip; start from a lighter base)."""
    lay = bm.verts.layers.float_color.get('tint')
    if lay is None:
        lay = bm.verts.layers.float_color.new('tint')
        for v in bm.verts:
            v[lay] = (1, 1, 1, 1)
    bm.normal_update()
    for v in bm.verts:
        c = fn(v.co, v.normal)
        c = (c, c, c) if isinstance(c, (int, float)) else c
        o = v[lay]
        v[lay] = (o[0] * c[0], o[1] * c[1], o[2] * c[2], 1)
    return bm


def burn(k, warm=0.35):
    """A painted shade of strength k (1 = none) that turns warmer, not grayer, as it darkens."""
    return (k ** (1 - warm), k, k ** (1 + 1.5 * warm))


def edge_tint(bm, amount=0.25, gain=2.2, warm=0.0):
    """Painted edge wear: ridges and rims keep the full color, flats lose half of `amount` and
    creases all of it. warm: see burn."""
    bm.normal_update()
    vals = []
    for v in bm.verts:
        ds = [(e.other_vert(v).co - v.co).normalized().dot(v.normal) for e in v.link_edges]
        vals.append(sum(ds) / len(ds) if ds else 0.0)
    it = iter(vals)
    return tint(bm, lambda co, n: burn(1 - amount * clamp(0.5 + gain * next(it)), warm))


# ---------------------------------------------------------------- parts

def part(name, bm, mat=None, bind='chest', group='core', sub=0, sharp=None, flat=False, ao=True):
    """Make a mesh object from bm. bind says how it follows the skeleton:
      'bone'                          rigid on one bone
      [('a', w), ('b', w)]            fixed mix
      {'chain': [...], 'blend': m}    blended along a chain of connected bones (smooth joints)
      callable(co) -> {bone: w}       anything else
    group: which pieces move together, for baked occlusion (non-core groups are shaded by
    themselves and the core; the core only by itself, so nothing leaves a shadow behind).
    ao: occlusion strength (True = 1, False = none).
    sub: subdivision levels; sharp: degrees above which edges stay hard; flat: faceted."""
    if mat:
        paint(bm, mat)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in MAT_ORDER:
        me.materials.append(MATS[m])
    o = bpy.data.objects.new(name, me)
    PARTS.objects.link(o)
    if sub:
        md = o.modifiers.new('sub', 'SUBSURF')
        md.levels = sub
        md.render_levels = sub
        apply_mods(o)
    me = o.data
    if flat:
        me.shade_flat()
    else:
        me.shade_smooth()
        if sharp is not None:
            me.set_sharp_from_angle(angle=rad(sharp))
    o['bind'] = json.dumps(bind) if not callable(bind) else ''
    o['group'] = group
    o['ao'] = ao
    BINDERS[o.name] = bind
    return o


BINDERS = {}


def apply_mods(o):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    old = o.data
    o.modifiers.clear()
    o.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return o


# ---------------------------------------------------------------- skeleton

def armature(name, bones):
    """bones: list of (name, head, tail, parent, deform=True). Rest pose in armature space."""
    data = bpy.data.armatures.new(name + '_Armature')
    rig = bpy.data.objects.new(name + '_Rig', data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = data.edit_bones
    for b in bones:
        nm, h, t, par = b[0], b[1], b[2], b[3]
        dfm = b[4] if len(b) > 4 else True
        e = eb.new(nm)
        e.head = V(h)
        e.tail = V(t)
        d = (e.tail - e.head).normalized()
        e.align_roll(V((0, 0, 1)) if abs(d.y) > 0.7 else V((0, -1, 0)))
        e.use_deform = dfm
        if par:
            e.parent = eb[par]
            e.use_connect = (e.parent.tail - e.head).length < 1e-5
    bpy.ops.object.mode_set(mode='OBJECT')
    rig.data.display_type = 'STICK'
    return rig


def humanoid(j):
    """Standard champion skeleton from a dict of joint positions (see the champion scripts).
    Adds clavicles and toes to the old 18-bone rig so shoulders shrug and feet roll."""
    B = [
        ('root', (0, 0, 0), (0, 0, 0.25), None),
        ('hips', j['hips'], j['spine'], 'root'),
        ('spine', j['spine'], j['chest'], 'hips'),
        ('chest', j['chest'], j['neck'], 'spine'),
        ('neck', j['neck'], j['head'], 'chest'),
        ('head', j['head'], j['crown'], 'neck'),
    ]
    for s, sx in (('L', 1), ('R', -1)):
        def m(p):
            return (p[0] * sx, p[1], p[2])
        B += [
            ('shoulder.' + s, m(j['clav']), m(j['shoulder']), 'chest'),
            ('upper_arm.' + s, m(j['shoulder']), m(j['elbow']), 'shoulder.' + s),
            ('forearm.' + s, m(j['elbow']), m(j['wrist']), 'upper_arm.' + s),
            ('hand.' + s, m(j['wrist']), m(j['hand']), 'forearm.' + s),
            ('thigh.' + s, m(j['hip']), m(j['knee']), 'hips'),
            ('shin.' + s, m(j['knee']), m(j['ankle']), 'thigh.' + s),
            ('foot.' + s, m(j['ankle']), m(j['ball']), 'shin.' + s),
            ('toe.' + s, m(j['ball']), m(j['toe']), 'foot.' + s),
        ]
    return B


# ---------------------------------------------------------------- skin weights

def chain_weights(co, chain, bone_pos, blend):
    """Weights for a point on a part that follows a chain of connected bones: full weight to the
    bone whose stretch it lies along, cross-faded within `blend` metres of each joint."""
    segs = [bone_pos[b] for b in chain]
    best = None
    lengths = []
    for (h, t) in segs:
        lengths.append((t - h).length)
    cum = [0.0]
    for L in lengths:
        cum.append(cum[-1] + L)
    for i, (h, t) in enumerate(segs):
        d = t - h
        L2 = max(d.length_squared, 1e-9)
        u = (co - h).dot(d) / L2
        uc = clamp(u)
        dist = (co - (h + d * uc)).length
        if best is None or dist < best[0] - 1e-6:
            uu = u if (i == 0 and u < 0) or (i == len(segs) - 1 and u > 1) else uc
            best = (dist, i, cum[i] + uu * lengths[i])
    s = best[2]
    w = {}
    for k in range(len(chain)):
        lo = cum[k]
        hi = cum[k + 1]
        a = 1.0 if k == 0 else smooth(lo - blend, lo + blend, s)
        b = 1.0 if k == len(chain) - 1 else 1.0 - smooth(hi - blend, hi + blend, s)
        wk = a * b
        if wk > 1e-4:
            w[chain[k]] = wk
    tot = sum(w.values()) or 1.0
    return {k: v / tot for k, v in w.items()}


def weights_for(bind, co, bone_pos):
    if callable(bind):
        return bind(co)
    if isinstance(bind, str):
        return {bind: 1.0}
    if isinstance(bind, (list, tuple)):
        tot = sum(w for _, w in bind)
        return {b: w / tot for b, w in bind}
    if isinstance(bind, dict) and 'chain' in bind:
        return chain_weights(co, bind['chain'], bone_pos, bind.get('blend', 0.05))
    raise ValueError(bind)


# ---------------------------------------------------------------- baked lighting

def _hemisphere(n=28, seed=3):
    rnd = random.Random(seed)
    dirs = []
    for i in range(n):
        u = (i + rnd.random()) / n
        v = rnd.random()
        r = math.sqrt(u)
        th = 2 * PI * v
        dirs.append(V((r * math.cos(th), r * math.sin(th), math.sqrt(max(0, 1 - u)))))
    return dirs


def bake_shading(objs, height, reach=0.16, floor=0.7, top=0.78, glow=GLOW, ground=True):
    """Ambient occlusion per vertex (ray-cast, by movement group) times the top-down gradient,
    written to the 'Color' attribute that the glTF exporter sends as COLOR_0 (three.js multiplies
    it into each material's color, so team recolors keep the shading)."""
    dg = bpy.context.evaluated_depsgraph_get()
    groups = {}
    for o in objs:
        groups.setdefault(o['group'], []).append(o)

    def bvh_of(objlist):
        verts, polys = [], []
        for o in objlist:
            me = o.data
            off = len(verts)
            mw = o.matrix_world
            verts += [mw @ v.co for v in me.vertices]
            polys += [[off + i for i in p.vertices] for p in me.polygons]
        if ground:
            off = len(verts)
            s = 3.0
            verts += [V((-s, -s, -0.001)), V((s, -s, -0.001)), V((s, s, -0.001)), V((-s, s, -0.001))]
            polys.append([off, off + 1, off + 2, off + 3])
        return BVHTree.FromPolygons(verts, polys)

    core = groups.get('core', [])
    trees = {}
    for g, members in groups.items():
        occ = members if g == 'core' else members + core
        trees[g] = bvh_of(occ)
    dirs = _hemisphere()
    up = V((0, 0, 1))
    for o in objs:
        me = o.data
        ca = me.color_attributes.get('Color') or me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        painted = me.color_attributes.get('tint')
        tints = [tuple(d.color)[:3] for d in painted.data] if painted else None
        tree = trees[o['group']]
        glow_idx = {i for i, m in enumerate(me.materials) if m and m.name in glow}
        glow_verts = set()
        for p in me.polygons:
            if p.material_index in glow_idx:
                glow_verts.update(p.vertices)
        mw = o.matrix_world
        nm = mw.to_3x3().inverted().transposed()
        for v in me.vertices:
            if v.index in glow_verts:
                ca.data[v.index].color = (1, 1, 1, 1)
                continue
            p = mw @ v.co
            n = (nm @ v.normal).normalized()
            q = up.rotation_difference(n)
            occl = 0.0
            if o['ao']:
                for d in dirs:
                    w = q @ d
                    hit = tree.ray_cast(p + n * 0.0015, w, reach)
                    if hit[0] is not None:
                        occl += 1.0 - (hit[3] / reach) ** 0.7
                occl *= float(o['ao']) / len(dirs)
            ao = clamp(1.0 - occl * 1.35)
            k_ao = 0.5 + 0.5 * ao ** 0.85
            g = lerp(floor, 1.0, smooth(0.0, height * top, p.z))
            # a little extra light on faces turned up toward the camera
            g *= 0.93 + 0.07 * max(0.0, n.z)
            k = clamp(k_ao * g, 0.0, 1.0)
            # warm, slightly desaturated shadows (Valve/Runeforge style), never pure black
            col = (k ** 0.92, k ** 1.0, k ** 1.12)
            if tints:
                col = tuple(clamp(a * b) for a, b in zip(col, tints[v.index]))
            ca.data[v.index].color = (*col, 1)
        if painted:
            me.color_attributes.remove(painted)
            ca = me.color_attributes['Color']
        me.color_attributes.active_color = ca


# ---------------------------------------------------------------- assembly

def assemble(name, rig, height):
    """Weights from each part's binding, baked shading, then one skinned mesh parented to the rig."""
    bone_pos = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}
    objs = list(PARTS.objects)
    by = {}
    for o in objs:
        k = o.name.split('.')[0]
        by[k] = by.get(k, 0) + sum(len(p.vertices) - 2 for p in o.data.polygons)
    print('PARTS ' + ' '.join('%s=%d' % kv for kv in sorted(by.items(), key=lambda kv: -kv[1])))
    bake_shading(objs, height)
    for o in objs:
        bind = BINDERS[o.name]
        me = o.data
        groups = {}
        for v in me.vertices:
            for b, w in weights_for(bind, o.matrix_world @ v.co, bone_pos).items():
                if b not in groups:
                    if b not in rig.data.bones:
                        raise KeyError('%s binds to missing bone %s' % (o.name, b))
                    groups[b] = o.vertex_groups.new(name=b)
                groups[b].add([v.index], w, 'REPLACE')
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, object=objs[0]):
        bpy.ops.object.join()
    body = objs[0]
    body.name = name
    body.data.name = name
    # drop unused material slots
    with bpy.context.temp_override(active_object=body, object=body, selected_editable_objects=[body]):
        bpy.ops.object.material_slot_remove_unused()
    ca = body.data.color_attributes.get('Color')
    if ca:
        body.data.color_attributes.active_color = ca
    body.parent = rig
    md = body.modifiers.new('Armature', 'ARMATURE')
    md.object = rig
    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    top = max((body.matrix_world @ v.co).z for v in body.data.vertices)
    print('BUILD %s tris=%d verts=%d top=%.3f' % (name, tris, len(body.data.vertices), top))
    return body, tris, top


# ---------------------------------------------------------------- animation: curves

class K:
    """A curve through keys [(frame, value)], value a number or tuple. Cubic Hermite with
    Catmull-Rom tangents (scaled by 1 - tension); keys marked with a third element 'e' ease
    (zero tangent: a held pose), 'l' go linear into the next key, and a number (or tuple) there
    is the key's slope (value per frame). loop=period wraps it."""

    def __init__(self, keys, loop=None, tension=0.0):
        self.keys = sorted(keys, key=lambda k: k[0])
        self.loop = loop
        self.tension = tension

    @staticmethod
    def _v(x):
        return x if isinstance(x, (tuple, list)) else (x,)

    def __call__(self, t):
        ks = self.keys
        if self.loop:
            P = self.loop
            t = t % P
            ext = [(k[0] - P,) + tuple(k[1:]) for k in ks[-2:]] + list(ks) + [(k[0] + P,) + tuple(k[1:]) for k in ks[:2]]
        else:
            if t <= ks[0][0]:
                return ks[0][1]
            if t >= ks[-1][0]:
                return ks[-1][1]
            ext = list(ks)
        for i in range(len(ext) - 1):
            if ext[i][0] <= t <= ext[i + 1][0]:
                break
        t0, v0 = ext[i][0], self._v(ext[i][1])
        t1, v1 = ext[i + 1][0], self._v(ext[i + 1][1])
        h = (t1 - t0) or 1.0
        u = (t - t0) / h

        def tangent(j):
            if len(ext[j]) > 2 and not isinstance(ext[j][2], str):
                return list(self._v(ext[j][2]))
            if j <= 0 or j >= len(ext) - 1:
                return [0.0] * len(v0)
            if len(ext[j]) > 2 and ext[j][2] == 'e':
                return [0.0] * len(v0)
            a, b = self._v(ext[j - 1][1]), self._v(ext[j + 1][1])
            dt = ext[j + 1][0] - ext[j - 1][0]
            return [(1 - self.tension) * (bb - aa) / dt for aa, bb in zip(a, b)]

        if len(ext[i]) > 2 and ext[i][2] == 'l':
            out = [a + (b - a) * u for a, b in zip(v0, v1)]
        else:
            m0, m1 = tangent(i), tangent(i + 1)
            h00 = 2 * u ** 3 - 3 * u ** 2 + 1
            h10 = u ** 3 - 2 * u ** 2 + u
            h01 = -2 * u ** 3 + 3 * u ** 2
            h11 = u ** 3 - u ** 2
            out = [h00 * a + h10 * h * ma + h01 * b + h11 * h * mb for a, b, ma, mb in zip(v0, v1, m0, m1)]
        return out[0] if len(out) == 1 else tuple(out)


def wave(t, period, phase=0.0):
    return math.sin(2 * PI * (t / period + phase))


# ---------------------------------------------------------------- animation: rig evaluation

def D(pitch=0.0, roll=0.0, yaw=0.0):
    """A rotation in armature axes from degrees: pitch about X (+ leans an upright bone forward,
    swings a hanging bone back), roll about Y (+ tips toward the character's left, +X), yaw
    about Z (+ turns toward the character's left)."""
    return (Quaternion((0, 0, 1), rad(yaw)) @ Quaternion((0, 1, 0), rad(roll)) @ Quaternion((1, 0, 0), rad(pitch)))


class Rig:
    """Pose evaluation outside Blender's depsgraph, so clips can be computed frame by frame."""

    def __init__(self, obj):
        self.obj = obj
        self.bones = obj.data.bones
        self.rest = {b.name: b.matrix_local.copy() for b in self.bones}
        self.restq = {k: m.to_quaternion() for k, m in self.rest.items()}
        self.parent = {b.name: (b.parent.name if b.parent else None) for b in self.bones}
        self.order = []
        seen = set()

        def visit(b):
            if b.name in seen:
                return
            if b.parent:
                visit(b.parent)
            seen.add(b.name)
            self.order.append(b.name)

        for b in self.bones:
            visit(b)
        self.rel = {}
        for n in self.order:
            p = self.parent[n]
            self.rel[n] = (self.rest[p].inverted() @ self.rest[n]) if p else self.rest[n].copy()

    def local_q(self, bone, Dq):
        r = self.restq[bone]
        return r.inverted() @ Dq @ r

    def local_loc(self, bone, loc_arm):
        return self.restq[bone].inverted() @ V(loc_arm)

    def fk(self, basis):
        """basis: bone -> (Quaternion, Vector) local. Returns armature-space pose matrices."""
        M = {}
        for n in self.order:
            q, l = basis.get(n, (Quaternion(), V()))
            b = Matrix.Translation(l) @ q.to_matrix().to_4x4()
            p = self.parent[n]
            M[n] = (M[p] @ self.rel[n] @ b) if p else (self.rel[n] @ b)
        return M

    def base(self, bone, M):
        """The matrix a bone would have with no rotation of its own (from its posed parent)."""
        p = self.parent[bone]
        return (M[p] @ self.rel[bone]) if p else self.rel[bone].copy()

    def aim(self, bone, M, direction, basis):
        """Rotate `bone` so its Y axis points along `direction` (minimal rotation); updates basis."""
        B = self.base(bone, M)
        Bq = B.to_quaternion()
        y = (Bq @ V((0, 1, 0))).normalized()
        dq = y.rotation_difference(direction.normalized())
        q = Bq.inverted() @ dq @ Bq
        loc = basis.get(bone, (None, V()))[1]
        basis[bone] = (q, loc)
        return q

    def orient(self, bone, M, world_q, basis):
        """Give `bone` the armature-space orientation world_q."""
        B = self.base(bone, M)
        q = B.to_quaternion().inverted() @ world_q
        loc = basis.get(bone, (None, V()))[1]
        basis[bone] = (q, loc)


def solve_leg(rig, side, M, basis, ankle, pole=V((0, -1, 0)), foot_pitch=0.0, toe_bend=0.0, foot_yaw=0.0):
    """Two-bone IK: place the ankle (shin tail) at `ankle` (armature space), knee toward `pole`,
    foot level (plus pitch about X: + lifts the heel) and toe bend for push-off."""
    th, sh, ft, to = 'thigh.' + side, 'shin.' + side, 'foot.' + side, 'toe.' + side
    l1 = (V(rig.bones[th].tail_local) - V(rig.bones[th].head_local)).length
    l2 = (V(rig.bones[sh].tail_local) - V(rig.bones[sh].head_local)).length
    H = rig.base(th, M).translation
    d = V(ankle) - H
    dist = clamp(d.length, abs(l1 - l2) + 1e-3, (l1 + l2) * 0.9995)
    dirv = d.normalized()
    a = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1)
    pp = pole - dirv * pole.dot(dirv)
    pp = pp.normalized() if pp.length > 1e-6 else V((0, -1, 0))
    Kn = H + dirv * (l1 * a) + pp * (l1 * math.sqrt(max(0.0, 1 - a * a)))
    F = H + dirv * dist
    rig.aim(th, M, Kn - H, basis)
    M = rig.fk(basis)
    rig.aim(sh, M, F - Kn, basis)
    M = rig.fk(basis)
    # foot: its rest orientation, turned by yaw and pitched by foot_pitch
    rq = rig.restq[ft]
    wq = Quaternion((0, 0, 1), rad(foot_yaw)) @ Quaternion((1, 0, 0), rad(foot_pitch)) @ rq
    rig.orient(ft, M, wq, basis)
    M = rig.fk(basis)
    basis[to] = (rig.local_q(to, D(pitch=-toe_bend)), V())
    return rig.fk(basis)


# ---------------------------------------------------------------- animation: spring chains

class Chain:
    """Secondary motion for a chain of bones (cape, scarf, hair): Verlet points pinned to the
    anchor, pulled back toward their posed rest shape, with gravity, air drag (the character
    moving through still air), distance constraints and sphere/capsule/plane colliders."""

    def __init__(self, rig, bones, stiff=0.05, damp=0.08, gravity=1.0, drag=0.03, falloff=0.5, colliders=(), planes=(), links=(),
                 flutter=None, seed=0.0):
        """stiff: share of the gap to the posed shape closed per 1/120 s step (the tip gets
        stiff * (1 - falloff)); damp: velocity lost per step relative to the posed motion (the
        bounce); drag: velocity lost per step relative to still air (trails behind a run)."""
        self.rig = rig
        self.bones = bones
        self.stiff = stiff
        self.damp = damp
        self.gravity = gravity
        self.drag = drag
        self.falloff = falloff
        self.gprev = None
        # flutter: (acceleration m/s^2, loop seconds): gusts at whole multiples of the loop so a
        # looping clip stays seamless, stronger toward the tip
        self.flutter = flutter
        self.seed = seed
        self.t = 0.0
        # colliders and planes are written in rest-pose armature space and carried by their bone:
        #   ('capsule', bone, radius)               along the bone
        #   ('sphere', bone, point, radius)
        #   planes: (bone, point, normal, offset)   bone None: the ground (z = offset)
        self.colliders = []
        for c in colliders:
            if c[0] == 'sphere':
                self.colliders.append(('sphere', c[1], rig.rest[c[1]].inverted() @ V(c[2]), c[3]))
            else:
                self.colliders.append(c)
        self.planes = []
        for bone, pt, nrm, off in planes:
            if bone is None:
                self.planes.append((None, None, None, off))
            else:
                self.planes.append((bone, rig.rest[bone].inverted() @ V(pt), rig.restq[bone].inverted() @ V(nrm), off))
        self.anchor = rig.parent[bones[0]]
        rest_anchor_inv = rig.rest[self.anchor].inverted()
        pts = [V(rig.bones[b].head_local) for b in bones] + [V(rig.bones[bones[-1]].tail_local)]
        self.local = [rest_anchor_inv @ p for p in pts]
        self.lengths = [(pts[i + 1] - pts[i]).length for i in range(len(pts) - 1)]
        self.x = None
        self.xp = None

    def goal(self, M):
        A = M[self.anchor]
        return [A @ p for p in self.local]

    def reset(self, M, offset):
        g = self.goal(M)
        self.x = [p + offset for p in g]
        self.xp = [p.copy() for p in self.x]
        self.gprev = None

    def collide(self, M, offset, i):
        p = self.x[i] - offset
        for c in self.colliders:
            kind = c[0]
            if kind == 'sphere':
                _, bone, loc, r = c
                ctr = M[bone] @ V(loc)
                d = p - ctr
                if d.length < r:
                    p = ctr + (d.normalized() if d.length > 1e-6 else V((0, 1, 0))) * r
            elif kind == 'capsule':
                _, bone, r = c
                h = M[bone].translation
                t = M[bone] @ V((0, (V(self.rig.bones[bone].tail_local) - V(self.rig.bones[bone].head_local)).length, 0))
                seg = t - h
                u = clamp((p - h).dot(seg) / max(seg.length_squared, 1e-9))
                q = h + seg * u
                d = p - q
                if d.length < r:
                    p = q + (d.normalized() if d.length > 1e-6 else V((0, 1, 0))) * r
        for bone, loc, nrm, off in self.planes:
            if bone is None:
                if p.z < off:
                    p = V((p.x, p.y, off))
                continue
            o_ = M[bone] @ V(loc)
            nn = (M[bone].to_quaternion() @ V(nrm)).normalized()
            dd = (p - o_).dot(nn)
            if dd < off:
                p = p + nn * (off - dd)
        self.x[i] = p + offset

    def step(self, M, offset, vel, dt):
        g = [p + offset for p in self.goal(M)]
        if self.gprev is None:
            self.gprev = g
        self.x[0] = g[0].copy()
        self.xp[0] = g[0].copy()
        grav = V((0, 0, -9.8 * self.gravity))
        n = len(self.x)
        self.t += dt
        for i in range(1, n):
            x, xp = self.x[i], self.xp[i]
            v = x - xp
            gv = g[i] - self.gprev[i]
            v = v - (v - gv) * self.damp - v * self.drag
            k = self.stiff * (1 - self.falloff * (i - 1) / max(1, n - 2))
            acc = grav
            if self.flutter:
                amp, per = self.flutter
                w = 2 * PI / per
                tip = i / (n - 1)
                acc = acc + V((amp * 0.5 * math.sin(3 * w * self.t + 1.7 * i + self.seed),
                               amp * 0.3 * math.sin(2 * w * self.t + 2.3 * i + self.seed),
                               amp * math.sin(4 * w * self.t + 1.1 * i + self.seed * 1.3))) * tip
            nx = x + v + acc * dt * dt
            nx = nx + (g[i] - nx) * k
            self.xp[i] = x
            self.x[i] = nx
        self.gprev = g
        for _ in range(4):
            for i in range(len(self.lengths)):
                a, b = self.x[i], self.x[i + 1]
                d = b - a
                L = d.length or 1e-9
                corr = d * ((L - self.lengths[i]) / L)
                if i == 0:
                    self.x[i + 1] = b - corr
                else:
                    self.x[i] = a + corr * 0.5
                    self.x[i + 1] = b - corr * 0.5
            for i in range(1, len(self.x)):
                self.collide(M, offset, i)

    def pose(self, M, offset, basis):
        for i, b in enumerate(self.bones):
            M = self.rig.fk(basis)
            dirv = (self.x[i + 1] - self.x[i])
            if dirv.length > 1e-6:
                self.rig.aim(b, M, dirv, basis)
        return self.rig.fk(basis)


# ---------------------------------------------------------------- animation: baking clips

def lowest(R, M, probes):
    """Lowest point over probes [(bone, t_along, radius)] in posed armature space."""
    lo = 1e9
    for b, t, r in probes:
        L = (V(R.bones[b].tail_local) - V(R.bones[b].head_local)).length
        p = M[b] @ V((0, L * t, 0))
        lo = min(lo, p.z - r)
    return lo


def bake_clip(rig, name, frames, pose_fn, loop=False, velocity=(0, 0, 0), chains=(), head_tilt=-9.0, warm=3, ground=None):
    """Compute a clip frame by frame and key it on the armature as action `name`.
    pose_fn(f) -> (deltas, legs): deltas maps bone -> dict(rot=(pitch, roll, yaw), loc=(x, y, z))
    in armature axes; legs maps 'L'/'R' -> dict(ankle=V, pitch=deg, toe=deg, yaw=deg) for IK, or
    is None for plain FK legs. velocity: the character's travel (m/s) for the chains' air drag.
    head_tilt tips every frame's head toward the camera (Riot's "angle heads upward")."""
    R = Rig(rig)
    vel = V(velocity)

    def evaluate(f):
        deltas, legs = pose_fn(f)
        basis = {}
        for b, d in deltas.items():
            if b not in R.rest:
                continue
            r = d.get('rot', (0, 0, 0))
            q = R.local_q(b, D(*r))
            loc = R.local_loc(b, d['loc']) if 'loc' in d else V()
            basis[b] = (q, loc)
        if head_tilt:
            q, l = basis.get('head', (Quaternion(), V()))
            basis['head'] = (q @ R.local_q('head', D(pitch=head_tilt)), l)
        M = R.fk(basis)
        if ground:
            # keep every probe at or above the floor by lifting the hips (FK poses like Death)
            lo = lowest(R, M, ground)
            if lo < 0:
                q, l = basis.get('hips', (Quaternion(), V()))
                basis['hips'] = (q, l + R.local_loc('hips', (0, 0, -lo)))
                M = R.fk(basis)
        if legs:
            for side, lg in legs.items():
                M = solve_leg(R, side, M, basis, lg['ankle'], pole=lg.get('pole', V((0, -1, 0))),
                              foot_pitch=lg.get('pitch', 0.0), toe_bend=lg.get('toe', 0.0), foot_yaw=lg.get('yaw', 0.0))
        return basis, M

    sub = 4
    dt = 1.0 / (FPS * sub)
    n_eval = frames + 1
    results = {}
    if chains:
        total = frames * (warm + 1) if loop else frames
        # pre-roll: settle the chains on the first pose
        b0, M0 = evaluate(0)
        for c in chains:
            c.reset(M0, V())
            c.t = 0.0
        settle = 45 if not loop else 0
        for s in range(settle * sub):
            for c in chains:
                c.step(M0, V(), V(), dt)
        rec = {}
        start_last = total - frames if loop else 0
        for step in range((total + 1) * sub if loop else (frames + 1) * sub):
            t = step / sub
            f = t % frames if loop else min(t, frames)
            basis, M = evaluate(f)
            off = vel * (t / FPS)
            for c in chains:
                c.step(M, off, vel, dt)
            if step % sub == 0:
                fr = int(round(t))
                snap = {}
                for c in chains:
                    snap[c.bones[0]] = [p - off for p in c.x]
                rec[fr] = snap
        for f in range(n_eval):
            basis, M = evaluate(f)
            if loop:
                cur = rec[start_last + f]
                prev = rec.get(start_last - frames + f, cur)
                a = f / frames
                for c in chains:
                    pc, pp = cur[c.bones[0]], prev[c.bones[0]]
                    c.x = [pc[i] * (1 - a) + pp[i] * a for i in range(len(pc))]
                    M = c.pose(M, V(), basis)
            else:
                cur = rec[f]
                for c in chains:
                    c.x = [p.copy() for p in cur[c.bones[0]]]
                    M = c.pose(M, V(), basis)
            results[f] = basis
    else:
        for f in range(n_eval):
            results[f] = evaluate(f)[0]
    # key it
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    prev = {}
    for f in range(n_eval):
        basis = results[f]
        for pb in rig.pose.bones:
            q, l = basis.get(pb.name, (Quaternion(), V()))
            q = q.normalized()
            if pb.name in prev and prev[pb.name].dot(q) < 0:
                q = -q
            prev[pb.name] = q
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = q
            pb.location = l
            pb.keyframe_insert('rotation_quaternion', frame=f, group=pb.name)
            pb.keyframe_insert('location', frame=f, group=pb.name)
    act.use_frame_range = True
    act.frame_start = 0
    act.frame_end = frames
    try:
        from bpy_extras import anim_utils
        bag = anim_utils.action_get_channelbag_for_slot(act, rig.animation_data.action_slot)
        curves = bag.fcurves
    except Exception:
        curves = act.fcurves
    for fc in curves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'LINEAR'
    print('CLIP %s frames=%d' % (name, frames))
    return act


def rest_pose(rig):
    for pb in rig.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion()
        pb.location = V()


# ---------------------------------------------------------------- output

def export(rig, body, path):
    """GLB with one animation per action, vertex colors as COLOR_0, no textures."""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    if rig.animation_data:
        rig.animation_data.action = None
    rest_pose(rig)
    for o in bpy.context.view_layer.objects:
        o.select_set(o in (rig, body))
    bpy.context.view_layer.objects.active = rig
    opts = dict(
        filepath=os.path.abspath(path), export_format='GLB', use_selection=True,
        export_animation_mode='ACTIONS', export_animations=True, export_force_sampling=True,
        export_frame_step=1, export_optimize_animation_size=True, export_def_bones=False,
        export_skins=True, export_influence_nb=4, export_normals=True, export_texcoords=False,
        export_vertex_color='ACTIVE', export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=True,
        export_materials='EXPORT', export_cameras=False, export_lights=False, export_apply=False,
        export_yup=True, export_extras=False)
    known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    dropped = [k for k in opts if k not in known]
    if dropped:
        print('EXPORT ignoring unknown options', dropped)
    bpy.ops.export_scene.gltf(**{k: v for k, v in opts.items() if k in known})
    print('EXPORT %s %d bytes' % (path, os.path.getsize(path)))


def save_blend(path):
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path), compress=True)
    print('SAVED', path)


def preview(path, objs, height, res=420):
    """Workbench sheet: front, left, back, three-quarter, and the game's 56-degree view."""
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'MATERIAL'
    sh.show_cavity = True
    sh.cavity_type = 'BOTH'
    sh.show_object_outline = True
    sh.show_shadows = False
    sc.render.film_transparent = False
    sc.world = sc.world or bpy.data.worlds.new('w')
    sc.render.resolution_x = res
    sc.render.resolution_y = int(res * 1.2)
    cam = bpy.data.objects.new('previewcam', bpy.data.cameras.new('previewcam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = height * 1.25
    views = [('front', 0), ('left', 90), ('back', 180), ('tq', 35), ('game', None)]
    files = []
    for nm, yaw in views:
        if yaw is None:
            cam.data.type = 'PERSP'
            cam.data.angle = rad(32)
            pitch = rad(56)
            dist = height * 3.4
            yawr = rad(-45)
            cam.rotation_euler = Euler((PI / 2 - pitch, 0, yawr), 'XYZ')
            fwd = cam.rotation_euler.to_matrix() @ V((0, 0, -1))
            cam.location = V((0, 0, height * 0.5)) - fwd * dist
        else:
            cam.data.type = 'ORTHO'
            r = rad(yaw)
            cam.location = V((math.sin(r) * 6, -math.cos(r) * 6, height * 0.52))
            cam.rotation_euler = Euler((PI / 2, 0, r), 'XYZ')
        f = path.replace('.png', '_%s.png' % nm)
        sc.render.filepath = f
        bpy.ops.render.render(write_still=True)
        files.append(f)
    bpy.data.objects.remove(cam)
    print('PREVIEW', ' '.join(files))
    return files
