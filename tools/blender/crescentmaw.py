"""
The Crescent Maw: a crocodile warlord. Green-scaled back with rows of dorsal spikes, pale belly, glowing
eyes over a long toothy snout, a bronze fan-crested helmet, mismatched pauldrons (gold on his left, slate
on his right), a wide belt with a skirt of leather and torn cloth, gold greaves over bare clawed feet, a
thick spiked tail, and a double-ended crescent blade as tall as he is. Modeled from a turnaround sheet.

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/crescentmaw.py -- \\
      --out public/models/crescentmaw.glb --blend art/crescentmaw.blend

Contract, from the sheet (metres; 1 px = 2.84 mm):
  crest top 1.96, eyes 1.74, chin 1.53, shoulders 1.47, belt 1.0-1.09, cloth hem 0.68, knees 0.53;
  half widths: crest .165, pauldrons .42, chest .23, belt .20, hem .30, feet .30 at the toes;
  snout tip .42 in front of the body's axis; tail 1.3 long; weapon 1.84 long, held upright in his right hand.
  Rigid: armor, weapon, teeth. Bends: skin, trousers, skirt (with the thighs). Swings: tail, front flap, beads.

Game spec (src/client/three/gltfChampion.ts): fileHeight 1.96, Attack (a chop) lands at frame 9, Cast (a
roar, arms thrown wide) at frame 8, runSpeed 345, team material 'Sash'. Spin is his whirl (Q), Rend the readied
strikes (W: they land at frames 6, 11 and 15), Dash holds its last frame through the rush.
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

HEIGHT = 1.96
RUN_SPEED = 345 * HEIGHT / (170 * 80 / 65)  # drawn bigger, like his radius

# ---------------------------------------------------------------- palette
ck.material('Hide', '#ecd38f', rough=0.62, spec=0.4)  # the pale belly; green is painted over it
ck.material('Spike', '#b9b179', rough=0.55, spec=0.5)
ck.material('Bronze', '#e6ae58', rough=0.38, spec=0.9)
ck.material('Slate', '#5f5d74', rough=0.45, spec=0.7)
ck.material('Leather', '#84543a', rough=0.75)
ck.material('Sash', '#5b5390', rough=0.85)
ck.material('Trousers', '#4a4744', rough=0.9)
ck.material('Steel', '#dfe5ec', rough=0.25, spec=1.0)
ck.material('Iron', '#9aa0a8', rough=0.4, spec=0.8)
ck.material('Gem', '#1fd486', rough=0.15, emit=0.55)
ck.material('Eye', '#ff7a12', rough=0.3, emit=1.1)
ck.material('Ink', '#17120f', rough=0.5)
ck.material('Mouth', '#a8443c', rough=0.5)
ck.material('Tooth', '#f6edd2', rough=0.4, spec=0.6)
ck.material('Claw', '#5a4a3a', rough=0.4, spec=0.7)

GREEN, DEEP = '#6ba56d', '#47805c'


def ratio(h, base='#ecd38f'):
    """The tint that turns the base color into h."""
    return tuple(clamp(a / b) for a, b in zip(ck.hexlin(h), ck.hexlin(base)))


G1, G2 = ratio(GREEN), ratio(DEEP)

# ---------------------------------------------------------------- skeleton
J = dict(hips=(0, 0, 0.93), spine=(0, 0, 1.05), chest=(0, 0.005, 1.2), neck=(0, 0.02, 1.50),
         head=(0, -0.055, 1.69), crown=(0, -0.055, 1.96),
         clav=(0.05, 0.0, 1.46), shoulder=(0.282, 0.015, 1.462), elbow=(0.385, 0.03, 1.215),
         wrist=(0.478, -0.025, 0.965), hand=(0.510, -0.05, 0.80),
         hip=(0.115, 0, 0.92), knee=(0.178, -0.015, 0.525), ankle=(0.205, 0.035, 0.13),
         ball=(0.222, -0.115, 0.04), toe=(0.236, -0.215, 0.035))
BONES = ck.humanoid(J)
BONES.append(('jaw', (0, -0.060, 1.640), (0, -0.385, 1.565), 'head'))
CHAINS = {}


def add_chain(name, pts, parent):
    names = ['%s.%d' % (name, i) for i in range(len(pts) - 1)]
    for i in range(len(names)):
        BONES.append((names[i], pts[i], pts[i + 1], parent if i == 0 else names[i - 1]))
    CHAINS[name] = names


TAIL = [(0, 0.10, 0.955), (0, 0.285, 0.815), (0, 0.445, 0.635), (0, 0.625, 0.470), (0, 0.835, 0.345), (0, 1.060, 0.270), (0, 1.300, 0.265)]
add_chain('tail', TAIL, 'hips')
add_chain('flap', [(0, -0.205, 0.965), (0, -0.225, 0.80), (0, -0.232, 0.635), (0, -0.232, 0.455)], 'hips')

# the weapon stands in his right fist: its frame at rest is fixed to the hand (up = the thumb's side)
HAND_S = 1.72
HAND_AT = {}
for s, sx in (('L', 1), ('R', -1)):
    e_, w_, h_ = (V((J[k][0] * sx, J[k][1], J[k][2])) for k in ('elbow', 'wrist', 'hand'))
    HAND_AT[s] = (s, w_ + (w_ - e_).normalized() * 0.004, h_ - w_, V((-sx, 0.12 if s == 'L' else 0.0, 0)))
HDIR = HAND_AT['R'][2].normalized()
GRIP = an.hand_point(*HAND_AT['R'], V((-.031, 0, -.080)) * HAND_S)
WUP = V((0, -1, 0))
WUP = (WUP - HDIR * WUP.dot(HDIR)).normalized()
WEDGE = V((-1, 0, 0))
WEDGE = (WEDGE - WUP * WEDGE.dot(WUP)).normalized()
WFLAT = WUP.cross(WEDGE).normalized()
WREST = Matrix((WEDGE, WFLAT, WUP)).transposed()  # columns: edge, flat, up
BONES.append(('weapon', tuple(GRIP), tuple(GRIP + WUP * 0.25), 'hand.R'))
BONES.append(('blade', tuple(GRIP), tuple(GRIP + WUP * 0.25), 'weapon'))  # turns the edge about the grip

rig = ck.armature('CrescentMaw', BONES)
BP = {b.name: (V(b.head_local), V(b.tail_local)) for b in rig.data.bones}
chain = bd.chain

# painted wear per material: how much darker flats and creases are than ridges, how sharply, how warm
PAINT = {'Bronze': (0.44, 2.0, 0.35), 'Slate': (0.45, 2.2, 0.0), 'Leather': (0.48, 2.6, 0.25), 'Sash': (0.40, 4.0, 0.0), 'Trousers': (0.5, 5.0, 0.0),
         'Steel': (0.35, 2.0, 0.0), 'Iron': (0.5, 2.0, 0.0), 'Spike': (0.35, 1.2, 0.2), 'Claw': (0.35, 1.5, 0.2), 'Tooth': (0.08, 1.0, 0.4)}


def P(name, bm, mat=None, bind='chest', group='core', tone=1.0, wear=1.0, **kw):
    """A part, painted for its material; tone darkens it."""
    if tone != 1.0:
        ck.tint(bm, lambda co, n: tone)
    if mat in PAINT:
        a, g, w = PAINT[mat]
        ck.edge_tint(bm, a * wear, g, w)
    return ck.part(name, bm, mat, bind=bind, group=group, **kw)


def polar(q, axis):
    """Turns a part built around +Z onto `axis` at q."""
    return Matrix.Translation(V(q)) @ V((0, 0, 1)).rotation_difference(V(axis).normalized()).to_matrix().to_4x4()


def frame(o, n, up):
    """Local axes on a surface: x across, y up, z out along n."""
    n = V(n).normalized()
    u = (V(up) - n * V(up).dot(n)).normalized()
    r = u.cross(n).normalized()
    return Matrix.Translation(V(o)) @ Matrix((r, u, n)).transposed().to_4x4()


def shield(outline, o, n, up, thick=0.014, rise=0.012, inset=0.80, under=0.012, curve=0.0):
    """A cast plate from a 2D outline (counter-clockwise): a rim, a groove inside it and a raised middle.
    curve bends its sides back round a limb."""
    c = sum((V((x, y, 0)) for x, y in outline), V()) / len(outline)

    def rg(k, z):
        return [V((c.x + (x - c.x) * k, c.y + (y - c.y) * k, z - curve * (c.x + (x - c.x) * k) ** 2)) for x, y in outline]
    g = (1 + inset) / 2
    bm = ck.loft([rg(1.0, -under), rg(1.0, thick * .6), rg(.965, thick), rg(g, thick), rg(inset, thick * .45), rg(inset * .5, thick * .45 + rise * .72)],
                 pole1=V((c.x, c.y, thick * .45 + rise)), close0=True)
    return ck.xform(bm, frame(o, n, up))


def gem(o, n, up, w, h, depth=0.014, group='core', bind='chest'):
    """A cut green stone in a bronze setting."""
    out = [(0, -h), (w, 0), (0, h), (-w, 0)]
    P('gem_set', shield([(x * 1.45, y * 1.35) for x, y in out], o, n, up, thick=depth * .8, rise=0, inset=.8), 'Bronze', bind=bind, group=group, sharp=30)
    q = V(o) + V(n).normalized() * depth * .55
    bm = ck.loft([[V((x, y, 0)) for x, y in out], [V((x * .55, y * .55, depth)) for x, y in out]], close0=True, close1=True)
    P('gem', ck.xform(bm, frame(q, n, up)), 'Gem', bind=bind, group=group, flat=True)


def scute(q, n, back, l, w, h):
    """One keeled scale: a diamond whose peak leans back."""
    n, d = V(n).normalized(), V(back)
    d = (d - n * d.dot(n)).normalized()
    r = d.cross(n).normalized()
    q = V(q) - n * .006
    base = [q - d * l * .5, q - d * l * .2 + r * w * .42, q + d * l * .15 + r * w * .5, q + d * l * .5, q + d * l * .15 - r * w * .5, q - d * l * .2 - r * w * .42]
    mid = [b.lerp(q + d * l * .16, .35) + n * h * .55 for b in base]
    return ck.loft([base, mid], pole1=q + d * l * .34 + n * (h + .006), close0=True)


def cells(co, size):
    """Distance to the nearest scale border, 0 on it, about 1 in the middle of a scale."""
    f = noise.voronoi(co / size)[0]
    return clamp((f[1] - f[0]) / .50)


PLATES = {}


def key(co):
    return tuple(round(a, 4) for a in co)


def plates(bm, cols, across=4, along=4):
    """Scales laid out on a tube's own grid like staggered bricks, so their borders fall on its edges and stay
    crisp: remembers how far each vertex is from a border (0 on it, 1 inside)."""
    bm.verts.index_update()
    for v in bm.verts:
        row, col = divmod(v.index, cols)
        band = row // along
        PLATES[key(v.co)] = 0.0 if row % along == 0 or (col + (band % 2) * (across // 2)) % across == 0 else 1.0


def hide(co, pale, size=.034, dark=.36):
    """Painted skin: green scales, fading into the pale belly as `pale` goes to 1."""
    c = PLATES.get(key(co))
    if c is None:
        c = smooth(.05, .95, cells(co, size))
    k = lerp(dark, 1.0, c)
    v = .5 + .5 * noise.noise(co * 9)
    g = [lerp(a, b, v * .75) for a, b in zip(G1, G2)]
    kp = lerp(.62, 1.0, c)
    p = ck.burn(kp, .6)
    return tuple(lerp(a * k, b, pale) for a, b in zip(g, p))


# ---------------------------------------------------------------- trunk: belly, chest and the thick neck in one skin
TP = [(0, 0, .885), (0, 0, .97), (0, 0, 1.06), (0, .002, 1.15), (0, .006, 1.24), (0, .012, 1.33), (0, .020, 1.42), (0, .018, 1.50), (0, .000, 1.575), (0, -.038, 1.645), (0, -.085, 1.700), (0, -.13, 1.735)]
TR = [(.165, .190), (.172, .198), (.180, .202), (.187, .207), (.199, .226), (.208, .250), (.204, .254), (.186, .214), (.172, .174), (.158, .152), (.140, .136), (.116, .122)]
NTR = 64
tpath = an.spline(TP, NTR)
trad = [(q.x, q.y) for q in an.spline([(a, b, 0) for a, b in TR], NTR)]
trunk = ck.tube(tpath, trad, n=84, p=2.25, up=V((0, -1, 0)), cap0='flat', cap1='flat')


def path_dist(px, pz, path):
    best = 9.0
    for (ax, az), (bx, bz) in zip(path, path[1:]):
        dx, dz = bx - ax, bz - az
        t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))
        best = min(best, math.hypot(px - ax - dx * t, pz - az - dz * t))
    return best


CUTS = [([(0, 1.02), (0, 1.40)], .007, .010, .45), ([(.01, 1.262), (.06, 1.240), (.12, 1.248), (.17, 1.285)], .012, .013, .60),
        ([(0, 1.200), (.05, 1.206), (.090, 1.196)], .006, .010, .42), ([(0, 1.130), (.05, 1.134), (.092, 1.126)], .006, .010, .42),
        ([(.098, 1.225), (.108, 1.15), (.100, 1.07)], .007, .012, .45)]


def front_cut(co):
    off, dark = 0.0, 1.0
    for path, depth, soft, paint in CUTS:
        g = gauss(path_dist(abs(co.x), co.z, path), soft)
        off -= depth * g
        dark *= 1 - paint * g
    off += .022 * gauss(abs(co.x) - .095, .065) * smooth(1.245, 1.285, co.z) * (1 - smooth(1.33, 1.43, co.z))
    return off, dark


def belly(co):
    return smooth(.045, -.05, co.y - lerp(0, -.05, smooth(1.5, 1.7, co.z))) * smooth(.222, .165, abs(co.x))


ck.deform(trunk, lambda p: p + V((0, -1, 0)) * front_cut(p)[0] * belly(p) if p.y < 0 else p + V((0, 1, 0)) * -.010 * gauss(p.x, .02) * smooth(1.0, 1.1, p.z) * smooth(1.5, 1.4, p.z))


def trunk_paint(co, n):
    pale = belly(co)
    c = hide(co, pale, .074)
    k = 1.0
    if co.y < .02:
        k *= lerp(1.0, front_cut(co)[1], pale)
        if co.z > 1.42:  # the throat's crossbands
            k *= lerp(1.0, .72, pale * smooth(.35, .0, abs(((co.z - co.y * .5) / .036) % 1 - .5)))
    k *= lerp(.62, 1.0, smooth(-.7, .35, n.z + .6 * abs(n.y)))
    return tuple(a * b for a, b in zip(c, ck.burn(k, .4)))


plates(trunk, 84)
ck.tint(trunk, trunk_paint)
TS = an.Surface(trunk)


def torso_bind(co):
    w = ck.chain_weights(co, ['hips', 'spine', 'chest', 'neck', 'head'], BP, 0.06)
    for s, sx in (('L', 1), ('R', -1)):
        k = 0.6 * smooth(0.13, 0.22, co.x * sx) * smooth(1.33, 1.42, co.z) * smooth(1.60, 1.52, co.z)
        if k > 0:
            w = {b: v * (1 - k) for b, v in w.items()}
            w['shoulder.' + s] = w.get('shoulder.' + s, 0) + k
    return w


P('trunk', trunk, 'Hide', bind=torso_bind, ao=0.85)


def body_pt(deg, z, lift=0.0):
    """The trunk's surface at an angle (0 front, 90 his left, 180 back) and height: (point, outward)."""
    a = rad(deg)
    d = V((math.sin(a), -math.cos(a), 0))
    loc, nn = TS.ray(V((0, .005, z)) + d * .6, -d, .6)
    if loc is None:
        loc, nn = TS.nearest(V((0, 0, z)) + d * .2)
    if nn.dot(d) < 0:
        nn = -nn
    return loc + nn * lift, nn


# ---------------------------------------------------------------- the tail
TN = 80
tailp = an.spline([(0, 0.02, 1.00)] + TAIL, TN)
TRAD = ck.K([(0, .155), (.12, .142), (.3, .114), (.5, .088), (.7, .060), (.88, .033), (1.0, .010)])
tail = ck.tube(tailp, lambda t: (TRAD(t) * .96, TRAD(t)), n=40, p=2.15, up=V((0, -1, 0)), cap0='flat', cap1='point')
TAILS = an.Surface(tail)


def tail_at(co):
    best = min(range(TN), key=lambda i: (tailp[i] - co).length_squared)
    return best / (TN - 1), tailp[best], (tailp[min(TN - 1, best + 1)] - tailp[max(0, best - 1)]).normalized()


def tail_paint(co, n):
    t, c, tg = tail_at(co)
    up = (V((0, 0, 1)) - tg * tg.z).normalized()
    u = (co - c).dot(up) / max(.01, TRAD(t))
    pale = smooth(-.30, -.62, u)
    c = hide(co, pale, .056)
    s = (co - V((0, .02, 1.0))).length
    k = lerp(1.0, .72, pale * smooth(.32, .02, abs((t * 26) % 1 - .5)))
    return tuple(a * b for a, b in zip(c, ck.burn(k, .4)))


plates(tail, 40)
ck.tint(tail, tail_paint)
TAIL_BIND = chain('hips', *CHAINS['tail'], blend=.07)
P('tail', tail, 'Hide', bind=TAIL_BIND, group='tail')
for i in range(19):
    t = .10 + .87 * i / 18
    j = t * (TN - 1)
    c = tailp[int(j)].lerp(tailp[min(TN - 1, int(j) + 1)], j % 1)
    tg = (tailp[min(TN - 1, int(j) + 2)] - tailp[max(0, int(j) - 1)]).normalized()
    up = (V((0, 0, 1)) - tg * tg.z).normalized()
    k = lerp(1.0, .42, t ** 1.3)
    for deg, s in ((0, 1.0), (38, .85), (-38, .85)):
        if deg and t > .86:
            continue
        d = Quaternion(tg, rad(deg)) @ up
        q = c + tg * (.018 if deg else 0) + d * TRAD(t) * .965
        P('scute', scute(q, d, tg, .090 * k * s, .068 * k * s, .064 * k * s), 'Spike', bind=[(bn, w) for bn, w in ck.chain_weights(q, ['hips'] + CHAINS['tail'], BP, .07).items() if w > .02], group='tail', sharp=25)
for t in (.52, .74):  # riveted iron rings
    j = int(t * (TN - 1))
    tg = (tailp[j + 1] - tailp[j - 1]).normalized()
    r = TRAD(t)
    b = max(ck.chain_weights(tailp[j], CHAINS['tail'], BP, .001).items(), key=lambda kv: kv[1])[0]
    P('tail_ring', ck.tube([tailp[j] - tg * .024, tailp[j] - tg * .020, tailp[j] + tg * .020, tailp[j] + tg * .024], [r + .004, r + .013, r + .012, r + .002], n=22, up=V((0, -1, 0)), cap0=None, cap1=None), 'Iron', bind=b, group='tail', sharp=40)
    for k in range(7):
        d = Quaternion(tg, 2 * PI * k / 7) @ (V((0, 0, 1)) - tg * tg.z).normalized()
        P('rivet', ck.ellipsoid(tailp[j] + d * (r + .013), (.008, .008, .008), u=6, v=4), 'Iron', bind=b, group='tail')

# ---------------------------------------------------------------- head: skull and upper jaw, lower jaw, teeth, eyes
SK_T = ck.K([(-.420, 1.655), (-.410, 1.678), (-.390, 1.698), (-.360, 1.706), (-.325, 1.703), (-.285, 1.707), (-.245, 1.722), (-.205, 1.752), (-.165, 1.790), (-.110, 1.826), (-.04, 1.842), (.03, 1.825), (.09, 1.775)])
SK_B = ck.K([(-.420, 1.632), (-.410, 1.620), (-.390, 1.612), (-.360, 1.612), (-.325, 1.620), (-.285, 1.622), (-.245, 1.617), (-.205, 1.612), (-.165, 1.606), (-.110, 1.590), (-.04, 1.575), (.03, 1.575), (.09, 1.60)])
SK_W = ck.K([(-.420, .030), (-.410, .050), (-.390, .067), (-.360, .076), (-.325, .073), (-.285, .078), (-.245, .087), (-.205, .100), (-.165, .116), (-.110, .130), (-.04, .134), (.03, .128), (.09, .10)])


def skull_pt(y, a, lift=0.0):
    """The skull's surface at depth y and an angle round the snout's axis (0 on top, 90 his left)."""
    top, bot, w = SK_T(y), SK_B(y), SK_W(y)
    zc = lerp(bot, top, .34)
    sa, ca = math.sin(a), math.cos(a)
    e = 2 / 2.5
    x = (w + lift) * math.copysign(abs(sa) ** e, sa)
    z = zc + ((top - zc + lift) if ca > 0 else (zc - bot + lift)) * math.copysign(abs(ca) ** e, ca)
    return V((x, y, z))


ys = [-.418, -.412, -.402, -.390, -.375] + [-.36 + .0125 * i for i in range(34)] + [.075, .09]
rows = []
for y in ys:
    r = []
    for i in range(44):
        a = 2 * PI * i / 44
        p = skull_pt(y, a)
        ax_ = abs(p.x)
        ca = math.cos(a)
        off = 0.0
        if ca > 0:
            off += .013 * gauss(ax_ - .034, .016) * gauss(y + .382, .022)                 # nostril mounds
            off += .020 * gauss(ax_ - .080, .026) * gauss(y + .172, .030)                 # brow ridges
            off -= .007 * gauss(ax_, .020) * gauss(y + .27, .06)                          # the bridge dips between two keels
            off += .004 * gauss(ax_ - .040, .012) * smooth(-.36, -.32, y) * smooth(-.2, -.24, y)
        p.z += off
        # the lip line waves, biting over the lower teeth
        if abs(ca) < .75 and y < -.16:
            p.x *= 1 + .05 * math.sin(y * 78) * smooth(-.16, -.2, y)
        r.append(p)
    rows.append(r)
skull = ck.loft(rows, pole0=V((0, -.4215, 1.645)), pole1=V((0, .10, 1.69)))


def head_paint(co, n):
    side = (co.z - SK_B(clamp(co.y, -.41, .09))) / max(.02, SK_T(clamp(co.y, -.41, .09)) - SK_B(clamp(co.y, -.41, .09)))
    pale = smooth(.36, .10, side)
    c = hide(co, pale, .040, dark=.46)
    ax_ = abs(co.x)
    k = 1 - .75 * gauss(ax_ - .092, .026) * gauss(co.y + .198, .030) * gauss(co.z - 1.728, .026)   # sockets
    k *= 1 - .55 * gauss(ax_ - .036, .010) * gauss(co.y + .394, .012) * smooth(1.66, 1.68, co.z)
    k *= lerp(.62, 1, smooth(-.8, .2, n.z))
    return tuple(a * b for a, b in zip(c, ck.burn(k, .4)))


SKULLS = an.Surface(skull)
# dorsal spikes: a tall middle row and two lower ones each side, from the nape to the belt
for i in range(13):
    t = lerp(.985, .24, i / 12)
    j = clamp(t) * (NTR - 1)
    c = tpath[int(j)].lerp(tpath[min(NTR - 1, int(j) + 1)], j % 1)
    a, b = tpath[max(0, int(j) - 1)], tpath[min(NTR - 1, int(j) + 2)]
    along = (a - b).normalized()  # down the back
    big = smooth(1.02, .80, t) * smooth(.10, .45, t)
    for col, (deg, s) in enumerate(((0, 1.0), (25, .82), (-25, .82), (50, .62), (-50, .62))):
        if col > 2 and (t > .90 or t < .40):
            continue
        d = Quaternion(along, rad(deg)) @ (V((0, 1, 0)) - along * along.y).normalized()
        cc = c + along * (.026 if col else 0) - along * .012 * (col > 2)
        hits = [h for h in (S.ray(cc + d * .5, -d, .5) for S in (TS, SKULLS)) if h[0] is not None]
        if not hits:
            continue
        loc, nn = max(hits, key=lambda h: (h[0] - cc).dot(d))
        k = s * lerp(.62, 1.0, big)
        bm = scute(loc, d, along, .092 * k, .074 * k, .058 * k)
        P('scute', bm, 'Spike', bind=[(bn, w) for bn, w in torso_bind(loc).items() if w > .02], sharp=25)

HEADG = 'head'
P('skull', ck.tint(skull, head_paint), 'Hide', bind='head', group=HEADG, ao=.9)
palate = ck.sheet([[V((SK_W(y) * .86 * u, y, SK_B(y) + .010 * (1 - u * u) - .003)) for u in (-1, -.6, -.2, .2, .6, 1)] for y in (-.40, -.37, -.33, -.28, -.23, -.18, -.12)], thickness=-.004)
P('palate', palate, 'Mouth', bind='head', group=HEADG, tone=.6)
P('throat', ck.ellipsoid(V((0, -.095, 1.612)), (.104, .085, .052), u=16, v=10), 'Mouth', bind=[('head', .5), ('jaw', .5)], group=HEADG, tone=.34)

JAW0, JAW1 = V((0, -.045, 1.628)), V((0, -.392, 1.553))
JD = (JAW1 - JAW0).normalized()
JU = (V((0, 0, 1)) - JD * JD.z).normalized()
JW = ck.K([(0, .126), (.15, .124), (.35, .104), (.55, .086), (.75, .077), (.90, .067), (.97, .048), (1, .026)])
JH = ck.K([(0, .092), (.15, .088), (.35, .068), (.55, .055), (.75, .050), (.90, .045), (.97, .034), (1, .020)])
JL = (JAW1 - JAW0).length
rows = []
for t in (0, .08, .16, .25, .34, .43, .52, .61, .70, .78, .85, .91, .95, .98, 1.0):
    c = JAW0 + JD * JL * t
    w, h = JW(t), JH(t)
    r = []
    for i in range(26):
        a = 2 * PI * i / 26
        sa, ca = math.sin(a), math.cos(a)
        x = w * math.copysign(abs(sa) ** .8, sa)
        z = -h * abs(ca) ** .8 if ca > 0 else .010 * smooth(1.0, .75, abs(sa)) * -1
        if t > .4:
            x *= 1 + .05 * math.sin(t * 27 + 1.5)
        r.append(c + V((x, 0, 0)) + JU * z)
    rows.append(r)
jaw = ck.loft(rows, pole0=JAW0 - JU * .04 - JD * .03, pole1=JAW1 + JD * .010 - JU * .008)


def jaw_paint(co, n):
    c = hide(co, .92, .044)
    k = lerp(.55, 1, smooth(-.9, .1, n.z)) * lerp(1.0, .75, smooth(.3, .0, abs(((co.y) / .036) % 1 - .5)) * smooth(-.2, -.7, n.z))
    return tuple(a * b for a, b in zip(c, ck.burn(k, .4)))


P('jaw', ck.tint(jaw, jaw_paint), 'Hide', bind='jaw', group=HEADG, ao=.9)
floor_ = ck.sheet([[JAW0 + JD * JL * t + V((JW(t) * .84 * u, 0, 0)) + JU * (-.006 * (1 - u * u) + .002) for u in (-1, -.6, -.2, .2, .6, 1)] for t in (.1, .25, .4, .55, .7, .85, .95)], thickness=.004)
P('gum', floor_, 'Mouth', bind='jaw', group=HEADG, tone=.62)
tongue = ck.tube([JAW0 + JD * JL * t + JU * z for t, z in ((.16, .010), (.35, .022), (.55, .022), (.72, .016), (.84, .012))], [(.012, .052), (.014, .050), (.014, .046), (.012, .038), (.007, .024)], n=12, up=JU)
P('tongue', tongue, 'Mouth', bind='jaw', group=HEADG)


def tooth(q, d, l, r, bend=V()):
    return ck.tube([V(q) - d * r * .6, V(q) + d * l * .45 + bend * .3, V(q) + d * l * .95 + bend], [r, r * .72, r * .12], n=7, cap0='flat', cap1='point')


for sx in (-1, 1):
    for i, (y, l) in enumerate(((-.402, .034), (-.383, .046), (-.358, .034), (-.334, .030), (-.308, .040), (-.281, .034), (-.255, .044), (-.229, .032), (-.204, .028))):
        x = sx * SK_W(y) * (.62 if i == 0 else .93)
        P('tooth', tooth(V((x, y, SK_B(y) + .010)), V((sx * .12, -.05, -1)).normalized(), l, .0098), 'Tooth', bind='head', group=HEADG)
    for i, (t, l) in enumerate(((.955, .032), (.90, .044), (.82, .030), (.74, .036), (.655, .028), (.57, .034), (.48, .026))):
        x = sx * JW(t) * (.70 if i == 0 else .88)
        P('tooth', tooth(JAW0 + JD * JL * t + V((x, 0, 0)) - JU * .006, (JU + V((sx * .10, 0, 0))).normalized(), l, .0088), 'Tooth', bind='jaw', group=HEADG)
    # the eye: a hot ember with a slit, tucked under a heavy lid
    e = V((sx * .0905, -.2035, 1.7315))
    en = V((sx * .70, -.68, .22)).normalized()
    P('eye', ck.xform(ck.ellipsoid(V(), (.0225, .0165, .0100), u=14, v=8), frame(e, en, V((0, 0, 1)))), 'Eye', bind='head', group=HEADG)
    P('pupil', ck.xform(ck.ellipsoid(V((0, 0, .0075)), (.0038, .0145, .0040), u=8, v=6), frame(e, en, V((0, 0, 1)))), 'Ink', bind='head', group=HEADG)
    lid = [V((sx * x, y, z)) for x, y, z in ((.062, -.232, 1.7360), (.080, -.224, 1.7500), (.099, -.204, 1.7600), (.112, -.178, 1.7620), (.120, -.150, 1.7540))]
    bm = ck.tube(an.spline(lid, 9), lambda t: (.0135 * math.sin(PI * clamp(t * .8 + .16)) + .003, .0125), n=8, up=V((0, 0, 1)))
    ck.tint(bm, lambda co, n: tuple(a * lerp(.7, 1.1, smooth(-.5, .5, n.z)) for a in G1))
    P('lid', bm, 'Hide', bind='head', group=HEADG)
    P('nostril', ck.xform(ck.ellipsoid(V(), (.0085, .0060, .0040), u=8, v=6), frame(V((sx * .037, -.397, 1.7065)), V((sx * .45, -.75, .55)), V((0, 0, 1)))), 'Ink', bind='head', group=HEADG)

# ---------------------------------------------------------------- the helmet: cap, brow, cheek guards and the fan crest
CB = 'head'


def cap_pt(u, v, lift):
    """u -1..1 from his right temple over the top to his left, v 0 (brow edge) .. 1 (back)."""
    a = u * rad(104)
    edge = -.232 + .092 * abs(u) ** .85 + .035 * smooth(.65, 1.0, abs(u))
    y = lerp(edge, -.020, v)
    p = skull_pt(clamp(y, -.41, .085), a, lift)
    p.z += .018 * gauss(u, .40) * smooth(0, .35, v) + .012 * smooth(.3, .0, v) * gauss(u, .5)
    return p


cap = ck.sheet([[cap_pt(-1 + 2 * i / 26, v, .016) for i in range(27)] for v in (0, .06, .13, .22, .33, .46, .60, .75, .88, 1.0)], thickness=-.010)
P('helm', cap, 'Bronze', bind=CB, group='helm', sharp=50)
rim = [cap_pt(-1 + 2 * i / 30, .0, .017) for i in range(31)]
P('helm_rim', ck.tube(rim, (.0110, .0085), n=8), 'Bronze', bind=CB, group='helm')
for v0 in (.30, .62):
    P('helm_rib', ck.tube([cap_pt(-1 + 2 * i / 24, v0, .019) for i in range(25)], .0052, n=6), 'Bronze', bind=CB, group='helm')
for sx in (-1, 1):
    CG = [(1.770, -.155, .000, .146), (1.725, -.140, -.020, .153), (1.680, -.140, -.045, .154), (1.635, -.155, -.080, .148), (1.595, -.170, -.115, .139), (1.565, -.172, -.150, .131)]
    rows = [[V((sx * (x + .006 * math.sin(PI * k / 4)), lerp(y0, y1, k / 4), z - (.012 * abs(k / 2 - 1) if z < 1.57 else 0))) for k in range(5)] for z, y0, y1, x in CG]
    P('cheek', ck.sheet(rows, thickness=.010 * -sx), 'Bronze', bind=CB, group='helm', sharp=50)
    edge = [r[0] for r in rows] + [r[4] for r in reversed(rows)]
    P('cheek_rim', ck.tube(an.spline([p + V((sx * .002, 0, 0)) for p in edge], 22), .0068, n=6), 'Bronze', bind=CB, group='helm')
    P('rivet', ck.ellipsoid(V((sx * .160, -.085, 1.722)), (.007, .012, .012), u=6, v=4), 'Bronze', bind=CB, group='helm')

FC, FU = V((0, -.160, 1.785)), V((0, .64, .77)).normalized()
FN = V((0, -FU.z, FU.y))  # the fan's face, forward and up


def fan_pt(th, k, lift=0.0):
    """th -1..1 across the fan, k 0 (hub) .. 1 (rim)."""
    a = th * rad(101)
    scallop = .010 * (abs(math.cos(a * 3.56)) ** .5 - .5)
    R = lerp(.150, .194, gauss(th, .20)) + scallop + .016 * smooth(.82, 1.0, abs(th))
    r = lerp(.045, R, k)
    dish = .030 * k * k
    return FC + V((1, 0, 0)) * math.sin(a) * r * .98 + FU * math.cos(a) * r + FN * (dish + lift)


NF = 42
fan = ck.sheet([[fan_pt(-1 + 2 * i / NF, k) for i in range(NF + 1)] for k in (0, .2, .4, .6, .8, .92, 1.0)], thickness=.012)
ck.tint(fan, lambda co, n: lerp(.62, 1.0, smooth(.05, .16, (co - FC).length)))
P('fan', fan, 'Bronze', bind=CB, group='helm', sharp=50)
P('fan_rim', ck.tube([fan_pt(-1 + 2 * i / NF, 1.0) for i in range(NF + 1)], .0085, n=7), 'Bronze', bind=CB, group='helm')
P('fan_rim', ck.tube([fan_pt(-1 + 2 * i / NF, .66, .001) for i in range(NF + 1)], .0055, n=6), 'Bronze', bind=CB, group='helm')
for i in range(8):
    th = -1 + 2 * i / 7
    P('fan_rib', ck.tube([fan_pt(th, k, .002) for k in (.02, .3, .65, 1.05)], [.0065, .0075, .0085, .0060], n=7, cap1='point'), 'Bronze', bind=CB, group='helm')
P('peak', shield([(0, -.052), (.030, -.012), (.022, .040), (0, .078), (-.022, .040), (-.030, -.012)], V((0, -.206, 1.806)), V((0, -.80, .60)), V((0, .3, 1)), thick=.016, rise=.004), 'Bronze', bind=CB, group='helm', sharp=30)
gem(V((0, -.219, 1.812)), V((0, -.80, .60)), V((0, .3, 1)), .015, .024, .013, group='helm', bind=CB)

# ---------------------------------------------------------------- arms
RF = ck.K([(-.1, .088), (.1, .102), (.3, .103), (.55, .094), (.8, .080), (1.0, .076), (1.15, .083), (1.35, .078), (1.6, .064), (1.85, .053), (2.0, .050)])
RL = ck.K([(-.1, .082), (.1, .096), (.3, .096), (.55, .088), (.8, .077), (1.0, .074), (1.15, .083), (1.35, .078), (1.6, .064), (1.85, .054), (2.0, .050)])


def claw_hand(side, at, curls, thumb):
    """A thick four-fingered reptile hand with claws; the canonical left hand, placed on the wrist."""
    L = HAND_S
    out = []
    pr = [V((0, 0, .030)) * L, V((.001, 0, -.018)) * L, V((.001, 0, -.05)) * L, V((0, 0, -.076)) * L, V((-.002, 0, -.090)) * L]
    palm = ck.tube(pr, [(.0265 * L, .0235 * L), (.0345 * L, .0215 * L), (.0415 * L, .0200 * L), (.0435 * L, .0180 * L), (.0405 * L, .0140 * L)], n=14, p=2.5, up=V((0, -1, 0)))
    out.append((palm, 'Hide'))

    def digit(p, dirs, lens, r0):
        pts = [p.copy()]
        for d, ln in zip(dirs, lens):
            p = p + d * ln * L
            pts.append(p.copy())
        fine = an.spline(pts, 8)
        out.append((ck.tube(fine, lambda t: r0 * (1 - .22 * t) * (1 + .09 * math.cos(t * PI * 4)), n=9, up=V((1, 0, 0))), 'Hide'))
        d = dirs[-1]
        hook = V((-1, 0, 0)) * .006 * L
        out.append((ck.tube([p - d * .004 * L, p + d * .014 * L + hook * .3, p + d * .030 * L + hook], [r0 * .82, r0 * .55, r0 * .10], n=7, cap0='round', cap1='point', up=V((1, 0, 0))), 'Claw'))

    for k in range(4):
        d = Quaternion((1, 0, 0), rad((k - 1.5) * 5)) @ V((0, 0, -1))
        dirs = []
        for seg in range(3):
            d = Quaternion((0, 1, 0), rad(curls[seg] + k * 2)) @ d
            dirs.append(d.copy())
        digit(V((-.001, (-.0325, -.0108, .0108, .0312)[k] * L * 1.03, -.084 * L)), dirs, ((.034, .025, .018), (.037, .027, .019), (.034, .025, .018), (.027, .021, .016))[k], (.0148 if k < 3 else .0130) * L)
    swing, curl = thumb
    d = V((-.26, -.56, -.78)).normalized()
    d = Quaternion((0, 0, 1), rad(-swing * .6)) @ Quaternion((1, 0, 0), rad(swing * .4)) @ d
    dirs = [d.copy()]
    for _ in range(2):
        d = Quaternion((0, 0, 1), rad(-curl * .6)) @ Quaternion((0, 1, 0), rad(curl * .5)) @ d
        dirs.append(d.copy())
    digit(V((-.007, -.026, -.030)) * L, dirs, (.034, .026, .019), .0158 * L)
    return an._place_hand(out, *at)


for s, sx in (('L', 1), ('R', -1)):
    S_, E_, W_, H_ = (V((J[k][0] * sx, J[k][1], J[k][2])) for k in ('shoulder', 'elbow', 'wrist', 'hand'))
    up_, lo_ = (E_ - S_).normalized(), (W_ - E_).normalized()
    g = 'arm' + s

    def axis(u, S_=S_, E_=E_, W_=W_):
        return S_.lerp(E_, u) if u < 1 else E_.lerp(W_, u - 1)

    us = [-.12 + 2.14 * i / 44 for i in range(45)]
    arm_bm = ck.tube([axis(u) for u in us], [(RF(u), RL(u)) for u in us], n=36, up=V((0, -1, 0)))

    def limb(p):
        a = clamp((p - S_).dot(up_) / (E_ - S_).length, -.2, 1)
        b = clamp((p - E_).dot(lo_) / (W_ - E_).length, 0, 1.1)
        u = a if a < 1 and b <= 0 else 1 + b
        d = p - axis(u)
        t = up_ if u < 1 else lo_
        return u, (d - t * d.dot(t)).normalized()

    def flesh(p):
        u, d = limb(p)
        f, o = -d.y, d.x * sx
        off = .018 * gauss(u - .62, .19) * max(0.0, f) ** 1.3 + .016 * gauss(u - .50, .22) * max(0.0, -f) ** 1.3 + .012 * gauss(u - 1.22, .18) * max(0.0, o)
        cut = gauss(f, .2) * smooth(.30, .45, u) * smooth(1.0, .85, u)
        return p + d * (off - .006 * cut)

    def arm_paint(co, n):
        u, d = limb(co)
        o, f = d.x * sx, -d.y
        pale = smooth(.15, -.45, o * .8 - f * .35) * smooth(1.95, 1.7, u)
        c = hide(co, pale, .054)
        k = lerp(.62, 1.0, smooth(-.7, .3, n.z + .5 * abs(n.y))) * (1 - .35 * gauss(f, .2) * smooth(.30, .45, u) * smooth(1.0, .85, u))
        return tuple(a * b for a, b in zip(c, ck.burn(k, .4)))
    ck.deform(arm_bm, flesh)
    plates(arm_bm, 36)
    ck.tint(arm_bm, arm_paint)
    AS = an.Surface(arm_bm)
    P('arm', arm_bm, 'Hide', bind=chain('shoulder.' + s, 'upper_arm.' + s, 'forearm.' + s, 'hand.' + s, blend=.055), group=g)
    fb = 'forearm.' + s
    # leather wound round the wrist, and the bronze guard over the back of the forearm
    for i in range(5):
        P('wrist_wrap', an.bandage(AS, axis(1.50 + .098 * i), -lo_ + V((.06 * sx, .05 * (-1) ** i, 0)), .042, n=18, lift=.0095, reach=.14), 'Leather', bind=fb, group=g, sharp=60)
    outn = (V((sx, -.10, 0)) - lo_ * V((sx, -.10, 0)).dot(lo_)).normalized()
    side_ = lo_.cross(outn).normalized()
    rows = []
    for u, half, lift in ((1.02, 38, .030), (1.10, 62, .026), (1.25, 74, .022), (1.42, 74, .020), (1.60, 66, .021), (1.74, 56, .026), (1.80, 40, .030)):
        r = []
        for k in range(9):
            a = rad(lerp(-half, half, k / 8))
            d = outn * math.cos(a) + side_ * math.sin(a)
            r.append(axis(u) + d * (RF(u) + lift + .010 * gauss(k - 4, 1.2)))
        rows.append(r)
    P('bracer', ck.sheet(rows, thickness=.012), 'Bronze', bind=fb, group=g, sharp=45)
    loop = [r[0] for r in rows] + rows[-1][1:-1] + [r[-1] for r in reversed(rows)] + list(reversed(rows[0][1:-1]))
    cen = axis(1.4)
    P('bracer_rim', ck.tube(loop + loop[:1], .0078, n=6), 'Bronze', bind=fb, group=g)
    P('bracer_rim', ck.tube([p + outn * .002 for p in rows[5]], .0060, n=6), 'Bronze', bind=fb, group=g)
    gem(axis(1.24) + outn * (RF(1.24) + .038), outn, -lo_, .013, .040, .012, group=g, bind=fb)
    for u in (1.55, 1.70):
        P('rivet', ck.ellipsoid(axis(u) + outn * (RF(u) + .036), (.010, .010, .010), u=6, v=4), 'Bronze', bind=fb, group=g)

    def hand_paint(co, n, at=HAND_AT[s], sx=sx):
        q = an.hand_matrix(*at).inverted().to_3x3() @ V((n.x * sx, n.y, n.z))
        c = hide(co, smooth(.1, .6, -q.x), .024)
        return tuple(a * lerp(.66, 1, smooth(-.8, .3, n.z)) for a in c)
    curls, thumb = ((30, 34, 26), (6, 26)) if s == 'L' else ((56, 80, 56), (28, 42))
    for bm, m in claw_hand(s, HAND_AT[s], curls, thumb):
        if m == 'Hide':
            ck.tint(bm, hand_paint)
        P('hand', bm, m, bind=chain('forearm.' + s, 'hand.' + s, blend=.025) if False else 'hand.' + s, group=g)

# ---------------------------------------------------------------- pauldrons: gold and spiked on his left, slate on his right
for s, sx in (('L', 1), ('R', -1)):
    S_ = V((J['shoulder'][0] * sx, J['shoulder'][1], J['shoulder'][2]))
    main, trim = ('Bronze', 'Bronze') if s == 'L' else ('Slate', 'Bronze')
    big = 1.17 if s == 'L' else 1.09
    PB = [('shoulder.' + s, .72), ('upper_arm.' + s, .28)]
    PB2 = [('shoulder.' + s, .35), ('upper_arm.' + s, .65)]

    def dome(az, el, R, drop=0.0, tilt=0.0):
        """A point over the shoulder: az across it (front to back), el from the outside (0) up toward the neck (90+)."""
        ca = math.cos(rad(az))
        d = V((sx * math.cos(rad(el)) * ca, -math.sin(rad(az)), math.sin(rad(el)) * ca))
        return S_ + V((-.018 * sx, 0, .000 - drop)) + V((d.x * R[0], d.y * R[1], d.z * R[2])) * big

    def lame(name, el0, el1, R, drop, bind, half=68, flare=.012, mat=main):
        rows = []
        for j in range(8):
            t = j / 7
            el = lerp(el0, el1, t)
            f = 1 + flare * 6 * (1 - t) ** 3
            rows.append([dome(lerp(-half, half, k / 14) * lerp(1.0, .86, t), el, (R[0] * f, R[1] * f, R[2] * f), drop) for k in range(15)])
        bm = ck.sheet(rows, thickness=.013 * sx)
        P(name, bm, mat, bind=bind, group='pad' + s, sharp=45)
        loop = rows[0] + [r[-1] for r in rows[1:-1]] + list(reversed(rows[-1])) + [r[0] for r in reversed(rows[1:-1])]
        P(name + '_rim', ck.tube(an.spline(loop, 44, closed=True) + [loop[0]], .0092, n=5), trim, bind=bind, group='pad' + s)
        return rows

    lame('pad3', -46, -6, (.122, .124, .120), .040, PB2, half=54, flare=.026)
    lame('pad2', -26, 18, (.134, .136, .130), .022, PB2, half=60, flare=.022)
    top_ = lame('pad1', 2, 116, (.146, .150, .152), .000, PB, half=66)
    if s == 'R':  # cracks in the slate, and a riveted band
        for v in (.35,):
            q = [dome(az, 34, (.153, .157, .159)) for az in range(-56, 57, 8)]
            P('pad_band', an.strap(q, [(p - S_).normalized() for p in q], .020, .005, under=.004), 'Bronze', bind=PB, group='pad' + s, sharp=40)
    # the fin that stands up beside the neck, its peak leaning out
    rows = []
    for j in range(5):
        t = j / 4
        rows.append([S_ + V((sx * (-.098 + .012 * t + .040 * t * t), lerp(-.118, .118, k / 8) * lerp(1, .42, t), .135 + (.112 if s == 'L' else .098) * t * (1 - .35 * abs(k / 4 - 1) ** 1.5))) for k in range(9)])
    P('fin', ck.sheet(rows, thickness=.014), main, bind=PB, group='pad' + s, sharp=45)
    edge = [r[0] for r in rows] + rows[-1][1:-1] + [r[-1] for r in reversed(rows)]
    P('fin_rim', ck.tube(edge, .0088, n=6), trim, bind=PB, group='pad' + s)
    if s == 'L':
        o = dome(-8, 46, (.153, .157, .159))
        d = (o - S_).normalized()
        P('pad_spike', ck.tube([o - d * .02, o + d * .012, o + d * .050 + V((0, 0, .010))], [.036, .030, .004], n=8, cap0=None, cap1='point'), 'Bronze', bind=PB, group='pad' + s, sharp=30)
        P('pad_boss', ck.torus(o, .036, .008, seg=14, rseg=6, axis=d), 'Bronze', bind=PB, group='pad' + s)
    for az, el in ((-44, 30), (40, 30)):
        o = dome(az, el, (.150, .154, .156))
        d = (o - S_).normalized()
        P('pad_boss', ck.torus(o, .017, .006, seg=12, rseg=5, axis=d), 'Bronze', bind=PB, group='pad' + s)
        P('rivet', ck.ellipsoid(o + d * .004, (.011, .011, .011), u=6, v=4), 'Iron' if s == 'R' else 'Bronze', bind=PB, group='pad' + s)

# ---------------------------------------------------------------- gorget, harness
GLOW_ = ck.K([(0, 1.302), (14, 1.330), (32, 1.372), (55, 1.398), (80, 1.415), (110, 1.440)])
GTOP = ck.K([(0, 1.500), (40, 1.505), (80, 1.520), (110, 1.530)])


def gorget_pt(deg, t, lift=.016):
    z = lerp(GLOW_(abs(deg)), GTOP(abs(deg)), t)
    q, nn = body_pt(deg, z, 0)
    d = V((math.sin(rad(deg)), -math.cos(rad(deg)), 0))
    return q + d * (lift + .010 * smooth(.75, 1.0, t)) + V((0, 0, .004)), d


degs = [-110 + 220 * i / 44 for i in range(45)]
P('gorget', ck.sheet([[gorget_pt(d, t)[0] for d in degs] for t in (0, .1, .25, .42, .6, .78, .9, 1.0)], thickness=.012), 'Bronze', bind=torso_bind, group='gorget', sharp=50)
for t, r in ((0, .0098), (1.0, .0105), (.80, .0055)):
    P('gorget_rim', ck.tube([gorget_pt(d, t, .021)[0] for d in degs], r, n=7), 'Bronze', bind=torso_bind, group='gorget')
for sx in (-1, 1):  # worked scrolls either side
    q = [gorget_pt(sx * a, t, .024)[0] for a, t in ((14, .38), (20, .56), (28, .62), (34, .48), (28, .36), (22, .44))]
    P('scroll', ck.tube(an.spline(q, 16), .0050, n=5), 'Bronze', bind=torso_bind, group='gorget')
    o, d = gorget_pt(sx * 47, .52, .020)
    gem(o, d, V((sx * .4, 0, 1)), .014, .019, .010, group='gorget', bind='chest')
o, d = gorget_pt(0, .46, .020)
P('beetle', shield([(0, -.036), (.021, -.020), (.026, .006), (.014, .030), (-.014, .030), (-.026, .006), (-.021, -.020)], o, d, V((0, 0, 1)), thick=.014, rise=.014), 'Bronze', bind='chest', group='gorget', sharp=30)
for sx in (-1, 1):
    for z0, z1 in ((.016, .044), (.002, .010), (-.014, -.034)):
        P('beetle_leg', ck.tube([o + V((sx * .018, -.010, z0)), o + V((sx * .036, -.012, (z0 + z1) / 2 + .008)), o + V((sx * .044, -.004, z1))], .0042, n=5), 'Bronze', bind='chest', group='gorget')
gem(o + V((0, -.012, .042)), V((0, -1, .1)), V((0, 0, 1)), .012, .017, .012, group='gorget', bind='chest')

HX = ck.K([(0, 1.272), (35, 1.225), (90, 1.170), (140, 1.215), (180, 1.300)])
for sx in (-1, 1):  # straps from the ring on his chest round the ribs to the chevron on his back
    f = [body_pt(sx * a, HX(a), .002) for a in [6 + 170 * i / 26 for i in range(27)]]
    P('strap', an.strap([p for p, _ in f], [n for _, n in f], .040, .012, under=.010), 'Leather', bind=torso_bind, group='harness', sharp=50)
    f = [body_pt(sx * a, z, .002) for a, z in ((172, 1.318), (160, 1.352), (150, 1.388), (141, 1.420), (131, 1.452))]
    P('strap', an.strap(an.spline([p for p, _ in f], 9), [body_pt(sx * lerp(172, 131, i / 8), 1.39)[1] for i in range(9)], .040, .012, under=.010), 'Leather', bind=torso_bind, group='harness', sharp=50)
    q, nn = body_pt(sx * 42, HX(42), .012)
    P('buckle', ck.xform(ck.torus(V(), .022, .0065, seg=4, rseg=6, axis=V((0, 0, 1))), frame(q, nn, V((sx * .3, 0, 1)))), 'Bronze', bind='chest', group='harness', sharp=40)
q, nn = body_pt(0, 1.272, .012)
P('ring', ck.torus(q, .031, .0095, seg=20, rseg=8, axis=nn), 'Bronze', bind='chest', group='harness')
q, nn = body_pt(180, 1.300, .010)
P('chevron', shield([(0, -.060), (.052, -.004), (.050, .040), (0, .000), (-.050, .040), (-.052, -.004)], q, nn, V((0, 0, 1)), thick=.018, rise=.004), 'Bronze', bind='chest', group='harness', sharp=30)

# ---------------------------------------------------------------- hips, belt, skirt
rows = []
for z, rx, ry in ((1.03, .188, .162), (.97, .196, .168), (.90, .202, .170), (.84, .196, .162), (.79, .170, .140), (.765, .120, .105)):
    rows.append(ck.ring(V((0, 0, z)), V((1, 0, 0)), V((0, -1, 0)), rx, ry, 36, 2.3))
P('seat', ck.loft(rows, pole1=V((0, 0, .752))), 'Trousers', bind='hips')
WX = ck.K([(.66, .322), (.74, .299), (.82, .274), (.90, .245), (.98, .218), (1.04, .206), (1.10, .200)])
WY = ck.K([(.66, .262), (.74, .244), (.82, .228), (.90, .208), (.98, .192), (1.04, .183), (1.10, .178)])


def waist(deg, z, lift=0.0):
    a, e = rad(deg), 2 / 2.35
    sa, ca = math.sin(a), math.cos(a)
    x, y = WX(z) * math.copysign(abs(sa) ** e, sa), -WY(z) * math.copysign(abs(ca) ** e, ca)
    n = V((x / WX(z) ** 2, y / WY(z) ** 2, 0)).normalized()
    return V((x, y, z)) + n * lift, n


ring_ = [waist(360 * i / 48, 1.045) for i in range(48)]
P('belt', an.strap([p for p, _ in ring_], [n for _, n in ring_], .086, .016, closed=True, under=.045), 'Leather', bind=[('hips', .7), ('spine', .3)], group='belt', sharp=50)
for z in (1.004, 1.087):
    f = [waist(360 * i / 48, z, .010) for i in range(48)]
    P('belt_rim', an.strap([p for p, _ in f], [n for _, n in f], .015, .011, closed=True, under=.010), 'Bronze', bind=[('hips', .7), ('spine', .3)], group='belt', sharp=50)
for i in range(14):
    d = 30 + 300 * i / 13
    q, nn = waist(d, 1.045, .017)
    P('rivet', ck.ellipsoid(q, (.013, .013, .013), u=6, v=4), 'Bronze', bind=[('hips', .7), ('spine', .3)], group='belt')
q, nn = waist(0, 1.045, .018)
BK = [(0, -.092), (.036, -.070), (.066, -.026), (.074, .020), (.056, .054), (.026, .070), (0, .078), (-.026, .070), (-.056, .054), (-.074, .020), (-.066, -.026), (-.036, -.070)]
P('buckle', shield(BK, q, nn, V((0, 0, 1)), thick=.022, rise=.020, inset=.78, under=.02), 'Bronze', wear=.5, bind='hips', group='belt', sharp=35)
for sx in (-1, 1):  # its brows, eyes and tusks
    P('buckle_brow', ck.tube([q + V((sx * a, -.030, b)) for a, b in ((.006, .000), (.026, .020), (.046, .030))], [.0075, .0085, .005], n=6), 'Bronze', bind='hips', group='belt')
    P('buckle_eye', ck.ellipsoid(q + V((sx * .025, -.030, .003)), (.010, .006, .005), u=8, v=5), 'Ink', bind='hips', group='belt')
    P('buckle_tusk', ck.tube([q + V((sx * a, -.026, b)) for a, b in ((.008, -.022), (.026, -.030), (.032, -.052))], [.006, .0055, .002], n=6), 'Bronze', bind='hips', group='belt')
gem(q + V((0, -.034, .034)), V((0, -1, 0)), V((0, 0, 1)), .009, .014, .010, group='belt', bind='hips')


def skirt_bind(co):
    k = .62 * smooth(.95, .72, co.z)
    wl = smooth(-.07, .07, co.x)
    return {'hips': 1 - k, 'thigh.L': k * wl, 'thigh.R': k * (1 - wl)}


def panel(name, d0, d1, z0, hem, lift, mat, nx, nz, fold=0.0, torn=0.0, trim=None, trim_w=.022, group='skirt', tone=1.0, seed=0.0, thick=.007, clip=0.0):
    """A hanging panel between two angles; hem(u) its lower edge for u 0..1 across; clip slants its sides in at the top."""
    def pt(u, t, up=0.0):
        bottom = hem(u)
        z = lerp(z0, bottom, t)
        deg = lerp(d0, d1, .5 + (u - .5) * (1 - clip * (1 - t)))
        f = fold * math.sin(u * PI * 5 + seed + 1.2 * t) * smooth(.1, .8, t)
        return waist(deg, max(.60, z), lift + f + up)[0] + V((0, 0, min(0, z - .60)))
    us = [i / nx for i in range(nx + 1)]
    rows = [[pt(u, j / nz) for u in us] for j in range(nz + 1)]
    if torn:
        for i, u in enumerate(us):
            rows[-1][i].z += torn * abs(((i * 7 + int(seed * 5)) % 5) / 4 - .5)
    bm = ck.sheet(rows, thickness=thick * (1 if d1 > d0 else -1))
    P(name, bm, mat, bind=skirt_bind, group=group, tone=tone, sharp=60)
    if trim:
        edge = [r[0] for r in rows] + rows[-1][1:-1] + [r[-1] for r in reversed(rows)]
        nr = [waist(math.degrees(math.atan2(p.x / 1.15, -p.y)), max(.60, p.z))[1] for p in edge]
        P(name + '_trim', an.strap(edge, nr, trim_w, .006, under=.010), trim, bind=skirt_bind, group=group, sharp=50)
    return rows


for sx in (-1, 1):
    # torn cloth underneath, hemmed in bronze, then leather plates over it
    panel('cloth', sx * 14, sx * 62, .99, lambda u: .672 + .030 * u, .004, 'Sash', 14, 9, fold=.010, torn=.020, trim='Bronze', seed=1.0 + sx, clip=.25)
    panel('cloth', sx * 60, sx * 112, .99, lambda u: .690 + .012 * u, .000, 'Sash', 14, 9, fold=.010, torn=.020, trim='Bronze', seed=2.0 + sx, clip=.10)
    panel('cloth', sx * 110, sx * 156, .99, lambda u: .700 + .02 * u, .004, 'Sash', 12, 9, fold=.010, torn=.020, trim='Bronze', seed=3.0 + sx, clip=.10)
    panel('tasset', sx * 20, sx * 57, .995, lambda u: .800 + .05 * abs(u - .45), .020, 'Leather', 9, 7, trim='Bronze', trim_w=.018, thick=.012, seed=.5, clip=.15)
    panel('tasset', sx * 62, sx * 108, .995, lambda u: .790 + .06 * abs(u - .5), .017, 'Leather', 9, 7, trim='Bronze', trim_w=.018, thick=.012, seed=.9, clip=.15)
    panel('tasset', sx * 113, sx * 150, .995, lambda u: .805 + .06 * abs(u - .5), .020, 'Leather', 8, 7, trim='Bronze', trim_w=.018, thick=.012, seed=.9, clip=.15)

FLAP_BIND = bd.ribbon_bind(BP, {'f': CHAINS['flap']}, pin_bone='hips', pin_z=(.93, .96), blend=.06)
fc = an.spline([BP[b][0] for b in CHAINS['flap']] + [BP[CHAINS['flap'][-1]][1]], 21)
rows = []
HEMV = (.10, -.02, .05, -.035, .02, -.05, .03, -.03, .07, -.01, .11)
for i in range(17):
    t = i / 16
    r = []
    for j in range(11):
        u = 2 * j / 10 - 1
        tt = clamp(t * (1 - .16 * abs(u)) - (HEMV[j] * .55 if i == 16 else 0)) * 20
        k = min(int(tt), 19)
        c = fc[k].lerp(fc[k + 1], tt - k)
        r.append(V((u * lerp(.066, .076, t) * (1 - .22 * smooth(.6, 1, t)), c.y - .007 * math.cos(u * 7) * smooth(0, .4, t) + .014 * u * u, c.z)))
    rows.append(r)
P('flap', ck.sheet(rows, thickness=.007), 'Sash', bind=FLAP_BIND, group='flap', sharp=60)
for x, low, big in ((-.052, .790, 0), (0, .742, 1), (.052, .790, 0)):  # strings of beads and their pendants
    n_ = int((.955 - low) / .021)
    for i in range(n_):
        z = .945 - .021 * i
        P('bead', ck.ellipsoid(V((x, -.232 - .010 * smooth(.95, .8, z) - abs(x) * -.12, z)), (.0085, .0085, .0105), u=6, v=4), 'Leather' if i % 3 else 'Bronze', bind=FLAP_BIND, group='flap')
    o = V((x, -.246 + abs(x) * .12, low - .012))
    if big:
        gem(o, V((0, -1, 0)), V((0, 0, 1)), .016, .026, .014, group='flap', bind='flap.1')
    else:
        P('pendant', shield([(0, -.030), (.015, -.010), (.013, .014), (0, .024), (-.013, .014), (-.015, -.010)], o, V((0, -1, 0)), V((0, 0, 1)), thick=.010, rise=.008), 'Bronze', bind='flap.1', group='flap', sharp=30)

# ---------------------------------------------------------------- legs: trousers, bronze knees and greaves, clawed feet
for s, sx in (('L', 1), ('R', -1)):
    H_, K_, A_, B_, T_ = (V((J[k][0] * sx, J[k][1], J[k][2])) for k in ('hip', 'knee', 'ankle', 'ball', 'toe'))
    g = 'leg' + s
    leg_bind = chain('hips', 'thigh.' + s, 'shin.' + s, blend=.07)
    pts = [H_ + V((0, 0, .02)), H_.lerp(K_, .25), H_.lerp(K_, .5), H_.lerp(K_, .75), K_, K_.lerp(A_, .15)]
    P('trouser', ck.tube(an.spline(pts, 16), lambda t: ck.K([(0, .125), (.25, .128), (.5, .118), (.8, .096), (1, .086)])(t), n=20, up=V((0, -1, 0)),
                         fn=lambda t, th, x, y: ((x * (1 + .035 * math.sin(3 * th + t * 9) + .03 * math.sin(t * 40 + th)),) + (y * (1 + .035 * math.sin(3 * th + t * 9)),))), 'Trousers', bind=leg_bind, group=g)
    sd = (A_ - K_).normalized()
    SH = ck.K([(0, .086), (.2, .092), (.45, .086), (.75, .066), (1.0, .062)])
    shin = ck.tube([K_.lerp(A_, t) for t in (0, .12, .25, .4, .55, .7, .85, 1.0)], [SH(t) for t in (0, .12, .25, .4, .55, .7, .85, 1.0)], n=20, up=V((0, -1, 0)))
    SS = an.Surface(shin)
    shb = 'shin.' + s
    P('shin', shin, 'Leather', bind=shb, group=g, tone=.75)
    for i in range(6):
        P('calf_wrap', an.bandage(SS, K_.lerp(A_, .20 + .135 * i), -sd + V((.05 * sx * (-1) ** i, .06, 0)), .060, n=20, lift=.009, reach=.16), 'Leather', bind=shb, group=g, sharp=60)
    # the greave: a ridged plate round the front of the shin, flaring at the ankle
    fr = (V((sx * .16, -1, 0)) - sd * V((sx * .16, -1, 0)).dot(sd)).normalized()
    sdw = sd.cross(fr).normalized()
    rows = []
    for t, half, lift in ((.13, 58, .024), (.25, 76, .022), (.42, 80, .020), (.60, 78, .018), (.76, 74, .018), (.90, 78, .026), (.97, 70, .034)):
        r = []
        for k in range(13):
            a = rad(lerp(-half, half, k / 12))
            r.append(K_.lerp(A_, t) + (fr * math.cos(a) + sdw * math.sin(a)) * (SH(t) + lift + .016 * gauss(k - 6, 1.1)) + sd * (.020 * (1 - abs(k / 6 - 1)) if t > .95 else 0))
        rows.append(r)
    P('greave', ck.sheet(rows, thickness=.013), 'Bronze', wear=.7, bind=shb, group=g, sharp=40)
    loop = [r[0] for r in rows] + rows[-1][1:-1] + [r[-1] for r in reversed(rows)] + list(reversed(rows[0][1:-1]))
    P('greave_rim', ck.tube(loop + loop[:1], .0085, n=6), 'Bronze', bind=shb, group=g)
    P('greave_rim', ck.tube([p + fr * .002 for p in rows[4]], .0065, n=6), 'Bronze', bind=shb, group=g)
    KB = [('thigh.' + s, .4), ('shin.' + s, .6)]
    o = K_ + fr * .092 + V((0, 0, .026))
    P('knee', shield([(0, -.100), (.056, -.066), (.084, .004), (.066, .066), (0, .122), (-.066, .066), (-.084, .004), (-.056, -.066)], o, fr + V((0, 0, .10)), V((0, 0, 1)), thick=.018, rise=.044, inset=.80, under=.034, curve=6.0), 'Bronze', wear=.4, bind=KB, group=g, sharp=28)
    # the foot: a broad pad, three long toes and a short inner one, all clawed
    fb = bd.foot_bind(BP, s)

    def foot_paint(co, n):
        c = hide(co, smooth(-.2, -.7, n.z), .030)
        return tuple(a * lerp(.72, 1, smooth(-.5, .4, n.z)) for a in c)
    fd = (T_ - A_)
    fd.z = 0
    fd.normalize()
    fs = V((0, 0, 1)).cross(fd).normalized() * -1   # toward his left
    G = V((A_.x, A_.y, 0))
    foot = ck.loft([ck.ring(G + fd * a + V((0, 0, h / 2 + .002)), fs, V((0, 0, 1)), w, h / 2, 20, p=2.5) for a, w, h in ((-.088, .034, .070), (-.074, .058, .110), (-.044, .072, .155), (.0, .077, .180), (.045, .082, .158), (.092, .096, .120), (.140, .110, .094), (.178, .108, .078))],
                   pole0=G + fd * -.097 + V((0, 0, .035)), pole1=G + fd * .192 + V((0, 0, .032)))
    P('foot', ck.tint(foot, foot_paint), 'Hide', bind=fb, group=g)
    for off, ang, l, r in ((-.076 * sx, -14 * sx, .112, .038), (-.004 * sx, 0, .134, .042), (.070 * sx, 14 * sx, .118, .040)):
        d = Quaternion((0, 0, 1), rad(ang)) @ fd
        b = G + fd * .135 + fs * off
        tp = [b + V((0, 0, .046)), b + d * l * .4 + V((0, 0, .060)), b + d * l * .8 + V((0, 0, .042)), b + d * l + V((0, 0, .034))]
        toe = ck.tube(an.spline(tp, 8), lambda t, r=r: r * (1 - .24 * t) * (1 + .07 * math.cos(t * PI * 3)), n=11, up=V((0, 0, 1)))
        P('toe', ck.tint(toe, foot_paint), 'Hide', bind=fb, group=g)
        q = tp[-1]
        P('toe_claw', ck.tube([q - d * .006 + V((0, 0, .006)), q + d * .030 + V((0, 0, .010)), q + d * .062 - V((0, 0, .018))], [r * .74, r * .50, .003], n=8, up=V((0, 0, 1)), cap1='point'), 'Claw', bind='toe.' + s, group=g)
    for z, r in ((.150, .073), (.185, .070)):
        P('ankle_strap', ck.torus(V((A_.x, A_.y - .004, z)), r, .009, seg=18, rseg=6), 'Leather', bind=fb, group=g)

# ---------------------------------------------------------------- the crescent blade: two of them on one grip
WM = Matrix.Translation(GRIP) @ WREST.to_4x4()   # local: x toward the edge, y through the flat, z up


def W(name, bm, mat, **kw):
    P(name, ck.xform(bm, WM), mat, bind='blade', group='weapon', **kw)


def half(k, name):
    """One blade; k scales and flips it along the grip."""
    OUT = an.spline([(.150, .140, 0), (.205, .112, 0), (.262, .126, 0), (.300, .110, 0), (.42, .120, 0), (.55, .112, 0), (.68, .086, 0), (.80, .040, 0), (.90, -.018, 0), (.985, -.092, 0)], 30)
    INN = an.spline([(.185, .020, 0), (.215, .020, 0), (.262, .020, 0), (.300, .018, 0), (.42, .010, 0), (.55, -.004, 0), (.67, -.022, 0), (.78, -.046, 0), (.87, -.068, 0), (.975, -.094, 0)], 30)
    rows = []
    for a, b in zip(OUT, INN):
        r = []
        for t, th in ((0, .0008), (.16, .0062), (.34, .0088), (1.0, .0088)):
            r.append((lerp(a.y, b.y, t), lerp(a.x, b.x, t), th))
        end = smooth(.93, .985, a.x)
        ring_ = [V((x, th * (1 - .85 * end), z * k)) for x, z, th in r] + [V((x, -th * (1 - .85 * end), z * k)) for x, z, th in reversed(r)]
        rows.append(ring_)
    W(name, ck.loft(rows, close0=True, close1=True), 'Steel', sharp=18)
    # the bronze spine it is set in, with its own points
    GO = an.spline([(.100, .022, 0), (.135, .036, 0), (.180, .062, 0), (.235, .050, 0), (.30, .058, 0), (.42, .046, 0), (.55, .030, 0), (.66, .006, 0), (.76, -.022, 0), (.85, -.060, 0)], 24)
    GI = an.spline([(.100, -.022, 0), (.135, -.040, 0), (.180, -.050, 0), (.235, -.080, 0), (.30, -.064, 0), (.42, -.066, 0), (.55, -.076, 0), (.66, -.100, 0), (.72, -.086, 0), (.86, -.078, 0)], 24)
    rows = []
    for a, b in zip(GO, GI):
        w = [(lerp(a.y, b.y, t), lerp(a.x, b.x, t), th) for t, th in ((0, .008), (.10, .0150), (.26, .0150), (.34, .0120), (.66, .0120), (.74, .0150), (.90, .0150), (1.0, .008))]
        rows.append([V((x, th, z * k)) for x, z, th in w] + [V((x, -th, z * k)) for x, z, th in reversed(w)])
    W(name + '_spine', ck.loft(rows, close0=True, close1=True), 'Bronze', sharp=25)
    for face in (1, -1):
        for zz, xx in ((.36, -.012), (.47, -.022), (.58, -.040)):  # worked lozenges down the spine
            o = WM @ V((xx, face * .0125, zz * k))
            n_, up = WM.to_3x3() @ V((0, face, 0)), WM.to_3x3() @ V((0, 0, 1))
            P('lozenge', shield([(0, -.040), (.015, 0), (0, .040), (-.015, 0)], o, n_, up, thick=.005, rise=.004, inset=.6, under=.002), 'Bronze', bind='blade', group='weapon', sharp=25)
        o = WM @ V((-.004, face * .014, .225 * k))
        gem(o, WM.to_3x3() @ V((0, face, 0)), WM.to_3x3() @ V((0, 0, 1)), .018, .036, .014, group='weapon', bind='blade')
    for z0, z1, r in ((.092, .118, .030), (.118, .128, .036)):
        W('collar', ck.tube([V((0, 0, z0 * k)), V((0, 0, lerp(z0, z1, .3) * k)), V((0, 0, lerp(z0, z1, .7) * k)), V((0, 0, z1 * k))], [r - .006, r, r, r - .006], n=16, up=V((1, 0, 0)), cap0='flat', cap1='flat'), 'Bronze', sharp=40)


half(1.0, 'blade')
half(-.88, 'blade_low')
W('grip', ck.tube([V((0, 0, z)) for z in (-.100, -.05, 0, .05, .100)], .0215, n=14, up=V((1, 0, 0)), cap0='flat', cap1='flat'), 'Leather', tone=.7)
gr = []
for i in range(49):
    t = i / 48
    a = t * 9 * 2 * PI
    gr.append(V((math.cos(a) * .0225, math.sin(a) * .0225, lerp(-.094, .094, t))))
W('grip_wrap', ck.tube(gr, (.0045, .0085), n=5, up=V((1, 0, 0))), 'Leather')

body, TRIS, TOP = ck.assemble('CrescentMaw', rig, HEIGHT)

if OPTS['skip_anim']:
    if OPTS['out']:
        ck.export(rig, body, OPTS['out'])
    print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
    raise SystemExit

# ---------------------------------------------------------------- motion
FOOT = dict(ankle=J['ankle'][2], heel=(0.09, -0.13), ball=(-0.15, -0.09))
AZ = J['ankle'][2]
GROUND = [('hips', 0.3, 0.17), ('chest', 0.5, 0.20), ('chest', 1.0, 0.15), ('jaw', 1.0, 0.05), ('head', 0.45, 0.13), ('shin.L', 0, 0.09), ('shin.R', 0, 0.09),
          ('shin.L', 1, 0.08), ('shin.R', 1, 0.08), ('toe.L', 1, 0.03), ('toe.R', 1, 0.03), ('hand.L', 0.9, 0.04), ('hand.R', 0.9, 0.04),
          ('forearm.L', 0, 0.07), ('forearm.R', 0, 0.07), ('thigh.L', 0.5, 0.11), ('thigh.R', 0.5, 0.11)]


class Tail(ck.Chain):
    """The tail: muscle, not cloth. It holds a curve of its own that sways in a travelling wave, and lags behind the hips."""

    def __init__(self, *a, turn=0.0, lift=0.0, sway=8.0, period=2.4, limp=False, **kw):
        super().__init__(*a, **kw)
        self.limp = limp and self.stiff
        self.turn, self.lift, self.sway, self.period = turn, lift, sway, period
        self.pts = [V(self.rig.bones[b].head_local) for b in self.bones] + [V(self.rig.bones[self.bones[-1]].tail_local)]
        self.inv = self.rig.rest[self.anchor].inverted()

    def step(self, M, offset, vel, dt):
        if self.limp:  # dying, it goes slack (the clip starts after 1.5 s of settling)
            self.stiff = lerp(self.limp, .0004, smooth(1.7, 2.3, self.t))
            self.gravity = lerp(.12, 1.0, smooth(1.7, 2.3, self.t))
        super().step(M, offset, vel, dt)

    def goal(self, M):
        A, n = M[self.anchor], len(self.pts)
        q, p, out = Quaternion(), self.pts[0], [self.pts[0]]
        for i in range(1, n):
            w = self.turn / (n - 1) * (.5 + i / n) + self.sway / (n - 1) * math.sin(2 * PI * self.t / self.period - i * .85) * (.6 + i / n)
            q = Quaternion((0, 0, 1), rad(w)) @ Quaternion((1, 0, 0), rad(self.lift / (n - 1))) @ q
            p = p + q @ (self.pts[i] - self.pts[i - 1])
            out.append(p)
        return [A @ (self.inv @ p) for p in out]


class Apron(ck.Chain):
    """The front cloth lies on whichever thigh is lifted higher and slips aside only a little."""

    def collide(self, M, offset, i):
        super().collide(M, offset, i)
        A = M['hips']
        turn = A.to_quaternion() @ self.rig.restq['hips'].inverted()
        across, ahead = (turn @ V((1, 0, 0))).normalized(), (turn @ V((0, -1, 0))).normalized()
        p = self.x[i] - offset
        if i > 1:
            d = self.x[i - 1] - self.x[i - 2]
            p = p.lerp(self.x[i - 1] - offset + d.normalized() * self.lengths[i - 1], .30)
        for bone, r in (('thigh.L', .150), ('thigh.R', .150), ('shin.L', .125), ('shin.R', .125)):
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
        p = p - across * (off - clamp(off, -.03 * i, .03 * i))
        self.x[i] = p + offset
        top = self.x[0].z - .22 * sum(self.lengths[:i])
        if self.x[i].z > top:
            self.x[i].z = top


def moving(flutter=None, tail=None, falling=False):
    """The parts that follow: the tail and the front cloth. tail: overrides for its curve."""
    R = ck.Rig(rig)
    kw = dict(turn=-38, lift=4, sway=13, period=2.4, stiff=.05, damp=.10, gravity=.12, drag=.012, falloff=.55, planes=[(None, None, None, .05)])
    kw.update(tail or {})
    out = [Tail(R, CHAINS['tail'], **kw)]
    planes = [('hips', (0, -.190, .9), (0, -1, 0), 0.0), (None, None, None, .02)]
    if falling:
        out.append(ck.Chain(R, CHAINS['flap'], stiff=.06, damp=.10, drag=.02, falloff=.4, planes=planes))
    else:
        out.append(Apron(R, CHAINS['flap'], stiff=.06, damp=.09, drag=.02, falloff=.4, planes=planes, flutter=flutter, seed=.6))
    return out


arm, bend, clav, side = mo.arm, mo.bend, mo.clav, mo.side

# He stands square and heavy, the crescent blade upright beside him.
IDLE = mo.pose(None,
               at_hips=(0.0, 0.0, -0.045), hips=(3, 0, -5), spine=(3, 0, 2), chest=(5, 0, 3), neck=(2, 0, 0), head=(0, 0, 3),
               shoulder_L=clav('L', -2, 3), shoulder_R=clav('R', -2, 0),
               upper_arm_L=arm('L', 4, 12, 8), forearm_L=bend('L', 30), hand_L=bend('L', 6, 4),
               upper_arm_R=arm('R', -10, 14, 0), forearm_R=bend('R', 62), hand_R=bend('R', 14, 0), weapon=(-23, 0, -11), blade=(0, 0, 0), jaw=(-3, 0, 0),
               leg_L=(0.225, 0.0, AZ, 0, 0, 10), leg_R=(-0.225, 0.075, AZ, 0, 0, -14))
LAG = {'forearm.L': 0.7, 'forearm.R': 0.7, 'hand.L': 1.2, 'hand.R': 1.2, 'head': 0.8, 'neck': 0.4}
LAG_HIT = {'forearm.L': 0.25, 'forearm.R': 0.25, 'hand.L': 0.5, 'hand.R': 0.5, 'head': 0.6, 'neck': 0.3}

IDLE_N = 72


def idle_fn(f):
    ph = 2 * PI * f / IDLE_N
    b = math.sin(ph)
    layer = mo.pose(None,
                    at_hips=(0.008 * math.sin(ph + 0.3), 0, 0.006 * math.cos(ph)), hips=(0, 0.8 * math.sin(ph + 0.3), 0), spine=(0.8 * b, 0, 0), chest=(2.0 * b, 0, 0),
                    shoulder_L=clav('L', 2.2 * math.sin(ph - 0.4)), shoulder_R=clav('R', 1.4 * math.sin(ph - 0.4)),
                    upper_arm_L=arm('L', 2 * math.sin(ph - 0.7), 1.6 * math.sin(ph - 0.6)), forearm_L=bend('L', 3 * math.sin(ph - 1.0)), hand_L=bend('L', 5 * math.sin(ph - 1.4)),
                    neck=(-1.0 * b, 0, 0), head=(-1.0 * math.sin(ph - 0.9), 1.0 * math.sin(ph), 5 * math.sin(ph + 0.5)),
                    jaw=(4.0 * math.sin(ph - 0.6), 0, 0))
    return mo.split(mo.add(IDLE, layer))


RUN_N = 22


def run_fn(f):
    f = f + 3
    c = math.cos(2 * PI * f / RUN_N)
    ca = math.cos(2 * PI * (f - 1) / RUN_N)
    sa = math.sin(2 * PI * (f - 1) / RUN_N)
    legs = mo.run_gait(f, RUN_N, RUN_SPEED, stance_x=0.16, contact=-0.27, duty=0.36, kick=0.26, knee_drive=0.18, toe_out=9, **FOOT)
    p = mo.pose(None,
                at_hips=(0.02 * c, -0.03, mo.bob(f, RUN_N, mid=-0.085, amp=0.06, lowest=0.12)),
                hips=(15, -4 * math.cos(2 * PI * (f - 3) / RUN_N), -10 * c), spine=(7, 0, 4 * c), chest=(8, 0, 9 * c),
                neck=(-9, 0, -3 * c), head=(-12, 0, -4 * c), jaw=(3 + 3 * math.cos(4 * PI * f / RUN_N), 0, 0),
                shoulder_L=clav('L', 2, -6 * ca), shoulder_R=clav('R', 4, 4 * ca),
                upper_arm_L=arm('L', 2 - 44 * ca, 18, 8), forearm_L=bend('L', 66 - 16 * ca), hand_L=bend('L', 4 + 10 * sa),
                upper_arm_R=arm('R', -12 + 16 * ca, 24, 0), forearm_R=bend('R', 34 + 8 * ca), hand_R=bend('R', 4 + 4 * sa), weapon=(8, 0, 0), blade=(0, 0, 0))
    p.update(legs)
    return mo.split(p)


def L(x, y, lift=0.0, pitch=0, toe=0, yaw=0):
    return (x, y, AZ + lift, pitch, toe, yaw)


# Attack: the blade heaved up over his right shoulder and chopped down through the front, landing on frame 9.
A3 = mo.pose(IDLE, at_hips=(0.01, 0.04, -0.06), hips=(-2, 0, -16), spine=(-3, 0, -8), chest=(-6, 0, -18), neck=(2, 0, 6), head=(4, 0, 20), jaw=(2, 0, 0),
             shoulder_R=clav('R', 14, -8), upper_arm_R=arm('R', 112, 26, 0), forearm_R=bend('R', 62), hand_R=bend('R', 0), weapon=(22, 0, 0), blade=(0, -90, 0),
             upper_arm_L=arm('L', 38, 18, 22), forearm_L=bend('L', 58), leg_L=L(.225, -.06, .02, -4, 0, 10), leg_R=L(-.225, .10, 0, 0, 0, -16))
A6 = mo.pose(A3, chest=(-9, 0, -24), upper_arm_R=arm('R', 128, 26, 0), forearm_R=bend('R', 70), weapon=(18, 0, 0), leg_L=L(.225, -.14, .05, -8, 0, 10))
A9 = mo.pose(IDLE, at_hips=(0, -0.10, -0.12), hips=(12, 0, 8), spine=(8, 0, 6), chest=(14, 0, 12), neck=(-6, 0, -4), head=(-8, 0, -12), jaw=(10, 0, 0),
             shoulder_R=clav('R', 2, 16), upper_arm_R=arm('R', 72, 4, 4), forearm_R=bend('R', 12), hand_R=bend('R', 0), weapon=(38, 0, 0), blade=(0, -90, 0),
             upper_arm_L=arm('L', -22, 34, 0), forearm_L=bend('L', 44), leg_L=L(.225, -.25, 0, 0, 0, 12), leg_R=L(-.215, .15, .02, 18, 16, -18))
A11 = mo.pose(A9, at_hips=(0, -0.11, -0.14), chest=(20, 0, 20), upper_arm_R=arm('R', 46, 0, 18), forearm_R=bend('R', 14), weapon=(46, 0, 0))
A15 = mo.pose(A11, at_hips=(0, -0.09, -0.12), chest=(16, 0, 18), upper_arm_R=arm('R', 36, 4, 18), forearm_R=bend('R', 26), weapon=(34, 0, 0), jaw=(2, 0, 0))
A19 = mo.pose(IDLE, at_hips=(0, -0.04, -0.07), chest=(9, 0, 8), upper_arm_R=arm('R', 12, 14, 6), forearm_R=bend('R', 48), weapon=(10, 0, 0), blade=(0, -36, 0), leg_L=L(.225, -.10, .04, -4, 0, 12))
ATTACK = mo.Timeline([(0, IDLE), (3, A3), (6, A6, 'e'), (9, A9), (11, A11), (15, A15, 'e'), (19, A19), (24, IDLE, 'e')], lag=LAG_HIT)

# Cast: he throws his arms wide and roars at the sky, landing on frame 8.
C3 = mo.pose(IDLE, at_hips=(0, -0.02, -0.17), hips=(16, 0, 0), spine=(12, 0, 0), chest=(16, 0, 0), neck=(4, 0, 0), head=(8, 0, 0), jaw=(-8, 0, 0),
             shoulder_L=clav('L', 0, 16), shoulder_R=clav('R', 0, 16), upper_arm_L=arm('L', 30, 4, 30), forearm_L=bend('L', 86), hand_L=bend('L', 20),
             upper_arm_R=arm('R', 22, 10, 8), forearm_R=bend('R', 70), weapon=(-8, 0, 0))
C8 = mo.pose(IDLE, at_hips=(0, -0.02, -0.08), hips=(-7, 0, 0), spine=(-9, 0, 0), chest=(-15, 0, 0), neck=(-10, 0, 0), head=(-20, 0, 0), jaw=(17, 0, 0),
             shoulder_L=clav('L', 12, -14), shoulder_R=clav('R', 12, -14), upper_arm_L=arm('L', 14, 68, -20), forearm_L=bend('L', 52), hand_L=bend('L', -20),
             upper_arm_R=arm('R', 12, 66, -16), forearm_R=bend('R', 46), hand_R=bend('R', 6), weapon=(-20, 0, 0), leg_L=L(.26, -.04, 0, 0, 0, 14), leg_R=L(-.26, .08, 0, 0, 0, -18))
C12 = mo.pose(C8, chest=(-18, 0, 0), head=(-22, 0, 4), upper_arm_L=arm('L', 14, 74, -20), upper_arm_R=arm('R', 12, 72, -16))
C16 = mo.pose(C8, chest=(-15, 0, 0), head=(-19, 0, -5), jaw=(14, 0, 0))
CAST = mo.Timeline([(0, IDLE), (3, C3, 'e'), (8, C8), (12, C12), (16, C16, 'e'), (24, IDLE, 'e')], lag=LAG_HIT)

# Dash: jaws first, low, the blade trailing at his side; the game holds the last frame.
D3 = mo.pose(IDLE, at_hips=(0, 0.0, -0.18), hips=(26, 0, -10), spine=(8, 0, -4), chest=(10, 0, -8), head=(-14, 0, 6), upper_arm_R=arm('R', -28, 26, 0), forearm_R=bend('R', 30), weapon=(20, 0, 0),
             leg_L=L(.21, -.18, 0, 0, 0, 10), leg_R=L(-.20, .20, .02, 20, 20, -14))
D7 = mo.pose(None, at_hips=(0, -0.08, -0.16), hips=(34, 0, -6), spine=(10, 0, 0), chest=(10, 0, 6), neck=(-16, 0, 0), head=(-26, 0, 0), jaw=(15, 0, 0),
             shoulder_L=clav('L', 2, 10), shoulder_R=clav('R', 6, 4),
             upper_arm_L=arm('L', 70, 26, 8), forearm_L=bend('L', 34), hand_L=bend('L', -26),
             upper_arm_R=arm('R', -26, 40, 0), forearm_R=bend('R', 20), hand_R=bend('R', 0), weapon=(38, 0, 0), blade=(0, -60, 0),
             leg_L=L(.19, -.34, .03, -8, 0, 10), leg_R=L(-.18, .42, .10, 44, 30, -12))
DASH = mo.Timeline([(0, IDLE), (3, D3), (7, D7), (12, mo.pose(D7, at_hips=(0, -0.08, -0.17), hips=(36, 0, -6), jaw=(18, 0, 0)), 'e')], lag=LAG)

# Spin: one low whirl with the blade held out; it strikes as it starts, so it begins fast.
S_OUT = mo.pose(IDLE, at_hips=(0, 0, -0.15), hips=(10, 0, 0), spine=(4, 0, 6), chest=(6, 0, 12), neck=(-4, 0, 0), head=(-8, 0, 16), jaw=(12, 0, 0),
                shoulder_L=clav('L', 4, 0), shoulder_R=clav('R', 6, 4),
                upper_arm_L=arm('L', 6, 56, 0), forearm_L=bend('L', 40), hand_L=bend('L', -10),
                upper_arm_R=arm('R', 22, 68, 0), forearm_R=bend('R', 10), hand_R=bend('R', 0), weapon=(52, 0, 0), blade=(0, -90, 0),
                leg_L=L(.27, -.06, 0, 0, 0, 14), leg_R=L(-.27, .06, 0, 0, 0, -14))
SPIN_POSE = mo.Timeline([(0, mo.pose(IDLE, blade=(0, -30, 0))), (3, S_OUT), (11, S_OUT), (15, mo.pose(S_OUT, chest=(6, 0, 24), upper_arm_R=arm('R', 20, 48, 10))), (22, IDLE, 'e')], lag=LAG_HIT)
SPIN_N = 22


def spin_fn(f):
    p = dict(SPIN_POSE(f))
    a = 360 * (1 - (1 - clamp(f / 15)) ** 1.7)
    q = Quaternion((0, 0, 1), rad(a))
    h = p['hips']
    p['hips'] = (h[0], h[1], h[2] + a)
    p['@hips'] = tuple(q @ V(p['@hips']))
    step = smooth(0, 3, f) * smooth(15, 12, f)
    for s in ('leg.L', 'leg.R'):
        x, y, z, pi_, toe, yaw = p[s]
        o = q @ V((x, y, 0))
        up = .05 * step * (.5 + .5 * math.sin(rad(a * 2) + (0 if s == 'leg.L' else PI)))
        p[s] = (o.x, o.y, z + up, pi_, toe, yaw + a)
    deltas, legs = mo.split(p)
    for lg in legs.values():
        lg['pole'] = q @ V((0, -1, 0))
    return deltas, legs


# Rend: chop, backswing with the lower blade, chop again: they land on frames 6, 11 and 15.
W3 = mo.pose(A6, leg_L=L(.225, -.10, .05, -6, 0, 10))
W6 = A9
W8 = mo.pose(A9, chest=(12, 0, -4), spine=(6, 0, 0), upper_arm_R=arm('R', 96, 14, 0), forearm_R=bend('R', 40), weapon=(6, 0, 0))
W11 = mo.pose(A9, at_hips=(0, -0.12, -0.13), hips=(12, 0, -4), chest=(12, 0, -10), head=(-8, 0, 8), upper_arm_R=arm('R', 66, 10, 0), forearm_R=bend('R', 14), weapon=(-78, 0, 0), jaw=(14, 0, 0))
W13 = mo.pose(A6, at_hips=(0, -0.06, -0.06), hips=(0, 0, -8), leg_L=L(.225, -.25, 0, 0, 0, 12), leg_R=L(-.215, .15, .02, 18, 16, -18), weapon=(4, 0, 0))
W15 = mo.pose(A9, at_hips=(0, -0.13, -0.17), hips=(16, 0, 10), chest=(20, 0, 16), weapon=(42, 0, 0), jaw=(18, 0, 0))
W17 = mo.pose(A11, at_hips=(0, -0.13, -0.18))
REND = mo.Timeline([(0, IDLE), (3, W3, 'e'), (6, W6), (8, W8), (11, W11), (13, W13), (15, W15), (17, W17), (20, A15, 'e'), (27, IDLE, 'e')], lag=LAG_HIT)

# Death: rocked back, down on his knees, then forward on his jaw; the blade drops beside him.
IDLE_FK = bd.no_legs(IDLE)
D0 = mo.merge(IDLE_FK, bd.legs_fk(-8, 12, -4, 4, 12, -6, 6, 6))
K3 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.05, -0.04), hips=(-8, 0, -8), spine=(-6, 0, 0), chest=(-14, 0, 6), neck=(-8, 0, 0), head=(-22, 8, 8), jaw=(16, 0, 0),
                      upper_arm_L=arm('L', 26, 42, 0), forearm_L=bend('L', 30), upper_arm_R=arm('R', 10, 44, 0), forearm_R=bend('R', 40)), bd.legs_fk(-6, 10, -2, 10, 16, -4, 6, 6))
K9 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, 0.05, -0.16), hips=(2, 5, -8), chest=(4, 0, 4), head=(-4, 10, 4), jaw=(8, 0, 0),
                      upper_arm_L=arm('L', 6, 22, 0), forearm_L=bend('L', 24), upper_arm_R=arm('R', 0, 30, 0), forearm_R=bend('R', 34)), bd.legs_fk(-30, 48, 8, -20, 44, 8, 6, 6))
K15 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.02, -0.55), hips=(16, 3, -4), spine=(8, 0, 0), chest=(14, 0, 0), neck=(6, 0, 0), head=(12, 6, 0), jaw=(2, 0, 0),
                       upper_arm_L=arm('L', 14, 14, 0), forearm_L=bend('L', 20), upper_arm_R=arm('R', 6, 26, 0), forearm_R=bend('R', 20)), bd.legs_fk(-28, 106, 50, -22, 104, 50, 8, 8))
K23 = mo.merge(mo.pose(IDLE_FK, at_hips=(0, -0.2, -0.6), hips=(50, 8, -8), spine=(10, 2, 0), chest=(10, 0, 0), neck=(-6, 0, 0), head=(-6, 0, 12), jaw=(6, 0, 0),
                       upper_arm_L=arm('L', 74, 30, 0), forearm_L=bend('L', 24), hand_L=bend('L', -40), upper_arm_R=arm('R', 44, 40, 0), forearm_R=bend('R', 14)), bd.legs_fk(-6, 82, 50, 2, 78, 50, 10, 10))
LIE = mo.pose(IDLE_FK, at_hips=(0, -0.4, -0.75), hips=(84, 10, -8), spine=(2, 2, 0), chest=(-2, 0, 0), neck=(-14, 0, 0), head=(-34, 0, 26), jaw=(4, 0, 0),
              shoulder_L=clav('L', 8, 0), upper_arm_L=arm('L', 118, 44, 10), forearm_L=bend('L', 40), hand_L=bend('L', -20),
              upper_arm_R=arm('R', 40, 62, 0), forearm_R=bend('R', 14), hand_R=bend('R', 0))
K30 = mo.merge(mo.pose(LIE, hips=(88, 10, -8), chest=(-6, 0, 0)), bd.legs_fk(-4, 16, 40, -10, 14, 40, 14, 10))
K34 = mo.merge(mo.pose(LIE, at_hips=(0, -0.4, -0.70), hips=(82, 10, -8)), bd.legs_fk(-8, 8, 40, -12, 8, 40, 14, 10))
K40 = mo.merge(LIE, bd.legs_fk(-8, 8, 40, -12, 8, 40, 14, 10))
DEATH = mo.Timeline([(0, D0), (3, K3), (9, K9), (15, K15), (23, K23), (30, K30), (34, K34), (40, K40, 'e')], lag=LAG)
FK = ck.Rig(rig)


def dropped(f):
    """The fall, with the blade tipping out of his hand until it lies flat beside him."""
    deltas, legs = mo.split(DEATH(f))
    k = smooth(9, 25, f)
    if k > 0:
        basis = {b: (FK.local_q(b, ck.D(*d.get('rot', (0, 0, 0)))), FK.local_loc(b, d['loc']) if 'loc' in d else V()) for b, d in deltas.items() if b in FK.rest}
        M = FK.fk(basis)
        low = min(0.0, ck.lowest(FK, M, GROUND))
        base = FK.base('weapon', M)
        here, q0 = M['weapon'].translation.copy(), M['weapon'].to_quaternion()
        lie = Quaternion((0, 0, 1), rad(18)) @ Quaternion((0, 1, 0), rad(90)) @ FK.restq['weapon']   # along the ground, flat side down
        want = V((-.86, lerp(here.y, -.45, .8), .035))
        pos = here.lerp(want + V((0, 0, low)), k * k)
        pos.z = max(pos.z, low + .035 + .85 * (1 - k))
        q = q0.slerp(lie, k)
        turn = FK.restq['weapon'] @ (base.to_quaternion().inverted() @ q) @ FK.restq['weapon'].inverted()
        deltas.setdefault('weapon', {})['rot'] = tuple(math.degrees(a) for a in turn.to_euler('XYZ'))
        deltas['weapon']['loc'] = tuple(FK.restq['weapon'] @ (base.to_quaternion().inverted() @ (pos - here)))
        deltas['blade'] = {'rot': (0, 0, 0)}
    return deltas, legs


ck.bake_clip(rig, 'Idle', IDLE_N, idle_fn, loop=True, chains=moving(tail=dict(period=IDLE_N / 30)))
ck.bake_clip(rig, 'Run', RUN_N, run_fn, loop=True, velocity=(0, -RUN_SPEED, 0), chains=moving(tail=dict(turn=0, lift=16, sway=30, period=RUN_N / 30, drag=.004), flutter=(8.0, RUN_N / 30)))
ck.bake_clip(rig, 'Attack', 24, lambda f: mo.split(ATTACK(f)), chains=moving(tail=dict(sway=6)))
ck.bake_clip(rig, 'Cast', 24, lambda f: mo.split(CAST(f)), chains=moving(tail=dict(lift=30, sway=20, period=.5)))
ck.bake_clip(rig, 'Dash', 12, lambda f: mo.split(DASH(f)), velocity=(0, -6.0, 0), chains=moving(tail=dict(turn=0, lift=10, sway=10, drag=.006), flutter=(8.0, .4)))
ck.bake_clip(rig, 'Spin', SPIN_N, spin_fn, chains=moving(tail=dict(turn=-20, lift=18, sway=0, stiff=.03, damp=.05)))
ck.bake_clip(rig, 'Rend', 27, lambda f: mo.split(REND(f)), chains=moving(tail=dict(sway=8)))
ck.bake_clip(rig, 'Death', 40, dropped, chains=moving(falling=True, tail=dict(sway=0, limp=True)), ground=GROUND)

if OPTS['out']:
    ck.export(rig, body, OPTS['out'])
if OPTS['blend']:
    ck.save_blend(OPTS['blend'])
print('@@JSON@@{"tris": %d, "top": %.3f}' % (TRIS, TOP))
