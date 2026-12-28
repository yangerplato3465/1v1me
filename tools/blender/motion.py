"""
Motion helpers shared by the champion scripts: key-pose timelines with follow-through lag,
mirrored left/right poses, a run gait generator with planted feet, and ground clamping.

A pose is a flat dict of channels:
  'bone'      -> (pitch, roll, yaw) degrees in armature axes (see champkit.D)
  '@bone'     -> (x, y, z) location offset in armature axes (hips, root)
  'leg.L'     -> (x, y, z, foot_pitch, toe_bend, foot_yaw): IK target for the ankle
Channels a pose leaves out are zero (legs: their rest stance from the base pose).
"""
import math
from mathutils import Vector as V

import champkit as ck
from champkit import K, rad, smooth, clamp, lerp, PI


def side(s, pitch=0.0, roll=0.0, yaw=0.0):
    """A rotation written for the left side, mirrored for the right (roll and yaw flip)."""
    return (pitch, roll, yaw) if s == 'L' else (pitch, -roll, -yaw)


def arm(s, flex=0.0, abduct=0.0, twist=0.0):
    """Upper arm: flex swings it forward (+) or back (-), abduct lifts it out to the side,
    twist turns it about its length (+ turns the forearm in across the body)."""
    return side(s, -flex, -abduct, -twist)


def bend(s, flex=0.0, out=0.0, twist=0.0):
    """Forearm or hand: flex bends forward/up (+), out bends outward (+)."""
    return side(s, -flex, -out, -twist)


def clav(s, up=0.0, forward=0.0):
    """Clavicle: up shrugs the shoulder, forward rolls it forward."""
    return side(s, 0.0, -up, -forward)


def pose(base=None, **kw):
    """A pose from a base with channels replaced; keys with a trailing _L/_R or .L/.R become
    'bone.L'. Pass legs as leg_L=(x, y, z, pitch, toe, yaw)."""
    p = dict(base or {})
    for k, v in kw.items():
        name = k
        if name.startswith('leg_'):
            name = 'leg.' + name[4:]
        elif name.startswith('at_'):
            name = '@' + name[3:]
        elif name.endswith('_L') or name.endswith('_R'):
            name = name[:-2] + '.' + name[-1]
        p[name] = tuple(v)
    return p


def merge(*poses):
    out = {}
    for p in poses:
        out.update(p)
    return out


def add(a, b):
    """Channel-wise sum of two poses (for layering procedural motion on keys)."""
    out = dict(a)
    for k, v in b.items():
        if k in out:
            out[k] = tuple(x + y for x, y in zip(out[k], v))
        else:
            out[k] = tuple(v)
    return out


class Timeline:
    """Key poses over frames, interpolated per channel. keys: [(frame, pose)] or
    [(frame, pose, 'e')] for a held (eased) key. lag: channel -> frames of delay, for
    follow-through (forearms trail upper arms, hands trail forearms, hair trails heads)."""

    def __init__(self, keys, loop=None, lag=None, tension=0.0):
        chans = set()
        for k in keys:
            chans.update(k[1].keys())
        self.curves = {}
        for c in chans:
            ks = []
            for k in keys:
                p = k[1]
                if c in p:
                    v = p[c]
                else:
                    v = (0.0,) * (6 if c.startswith('leg.') else 3)
                    if c.startswith('leg.'):
                        raise KeyError('key at frame %s is missing %s' % (k[0], c))
                ks.append((k[0], tuple(v)) + ((k[2],) if len(k) > 2 else ()))
            self.curves[c] = K(ks, loop=loop, tension=tension)
        self.lag = lag or {}

    def __call__(self, f):
        return {c: cv(f - self.lag.get(c, 0.0)) for c, cv in self.curves.items()}


def split(p):
    """A pose dict -> (deltas, legs) as champkit.bake_clip's pose_fn returns them."""
    deltas = {}
    legs = {}
    for c, v in p.items():
        if c.startswith('leg.'):
            s = c[4:]
            legs[s] = {'ankle': V(v[0:3]), 'pitch': v[3], 'toe': v[4], 'yaw': v[5]}
        elif c.startswith('@'):
            deltas.setdefault(c[1:], {})['loc'] = tuple(v)
        else:
            deltas.setdefault(c, {})['rot'] = tuple(v)
    return deltas, (legs or None)


# ---------------------------------------------------------------- the run gait

def foot_lift(pitch, heel=(0.05, -0.085), ball=(-0.13, -0.07)):
    """How far the ankle must rise above its rest height so that, with the foot pitched by
    `pitch` degrees (+ heel up), neither heel nor ball dips below where it rests. heel and ball
    are (y, z) offsets from the ankle in the rest pose."""
    th = rad(pitch)
    need = 0.0
    for y, z in (heel, ball):
        zr = y * math.sin(th) + z * math.cos(th)
        need = max(need, z - zr)
    return need


def run_gait(f, period, speed, stance_x=0.1, contact=-0.24, duty=0.3, kick=0.3, knee_drive=0.16,
             ankle=0.1, phase=0.0, toe_out=6.0, heel=(0.05, -0.085), ball=(-0.13, -0.07)):
    """Legs for a run cycle at `speed` m/s over `period` frames, the left foot striking at frame 0
    (plus phase) and the right at half period. The planted foot moves back at exactly the travel
    speed, so it never slides, and rolls heel to toe. Returns {'leg.L': ..., 'leg.R': ...}."""
    T = period / ck.FPS
    span = speed * T * duty
    toe_off = contact + span
    out = {}
    for s, ph in (('L', 0.0), ('R', 0.5)):
        u = ((f / period) + ph + phase) % 1.0
        x = stance_x if s == 'L' else -stance_x
        if u < duty:
            k = u / duty
            y = contact + span * k
            pitch = lerp(-14.0, 0.0, smooth(0.0, 0.45, k)) + 36.0 * smooth(0.3, 1.0, k)
            toe = 34.0 * smooth(0.4, 1.0, k)
            z = ankle + foot_lift(pitch, heel, ball)
        else:
            k = (u - duty) / (1 - duty)
            mid = (toe_off + contact) / 2
            # the foot leaves and meets the ground moving back at ground speed (no stop at contact)
            slope = speed * T * (1 - duty)
            y = K([(0.0, toe_off, slope), (0.2, toe_off - 0.02), (0.58, mid - 0.16), (0.86, contact - 0.075), (1.0, contact, slope)])(k)
            pitch = K([(0.0, 36.0), (0.2, 62.0), (0.55, 22.0), (0.84, -10.0), (1.0, -14.0)])(k)
            toe = K([(0.0, 34.0), (0.15, 10.0), (0.5, 0.0), (1.0, 0.0)])(k)
            lift = K([(0.0, 0.0), (0.25, kick), (0.45, kick * 0.95), (0.7, knee_drive), (0.9, 0.035), (1.0, 0.0)])(k)
            z = ankle + foot_lift(pitch, heel, ball) + lift
        yaw = toe_out if s == 'L' else -toe_out
        out['leg.' + s] = (x, y, z, pitch, toe, yaw)
    return out


def bob(f, period, mid=-0.05, amp=0.07, lowest=0.12):
    """Hip offset through a run: two dips a cycle, lowest at `lowest` (fraction of the cycle,
    just after each foot strike), `amp` metres from low to high."""
    return mid - amp / 2 * math.cos(4 * PI * (f / period - lowest))
