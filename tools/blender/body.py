"""
Humanoid pieces shared by the champion scripts: skin-weight helpers for the standard skeleton
(champkit.humanoid), the cloth colliders, the floor probes for death falls, and FK leg poses.
"""
import math
from mathutils import Vector as V

import champkit as ck
import motion as mo
from champkit import smooth, lerp


def chain(*bones, blend=0.05):
    """Bind a part along connected bones, cross-fading `blend` metres around each joint."""
    return {'chain': list(bones), 'blend': blend}


def torso_bind(BP, shoulder_x=(0.11, 0.18), shoulder_z=(1.30, 1.39), share=0.65, top='neck'):
    """Torso skin: blended up the spine, with the shoulders following the clavicles."""
    bones = ['hips', 'spine', 'chest'] + ([top] if top else [])

    def f(co):
        w = ck.chain_weights(co, bones, BP, 0.06)
        for s, sx in (('L', 1), ('R', -1)):
            k = share * smooth(shoulder_x[0], shoulder_x[1], co.x * sx) * smooth(shoulder_z[0], shoulder_z[1], co.z)
            if k > 0:
                w = {b: v * (1 - k) for b, v in w.items()}
                w['shoulder.' + s] = w.get('shoulder.' + s, 0) + k
        return w
    return f


def foot_bind(BP, s):
    """Boot skin: the shaft on the shin, the heel and instep on the foot, the toe box on the toe."""
    def f(co):
        A = BP['foot.' + s][0]
        Bl = BP['toe.' + s][0]
        up = smooth(A.z + 0.02, A.z + 0.09, co.z)
        toe = smooth(Bl.y + 0.025, Bl.y - 0.02, co.y) * (1 - up)
        return {'shin.' + s: up, 'foot.' + s: (1 - up) * (1 - toe), 'toe.' + s: toe}
    return f


def panel_bind(share, z_top=0.9, z_bottom=0.72):
    """A skirt or coat panel: on the hips, following the thighs more toward its hem."""
    def f(co):
        k = share * smooth(z_top, z_bottom, co.z)
        wl = smooth(-0.06, 0.06, co.x)
        return {'hips': 1 - k, 'thigh.L': k * wl, 'thigh.R': k * (1 - wl)}
    return f


def ribbon_bind(BP, chains, x_split=0.0, width=0.11, pin_bone=None, pin_z=None, blend=0.09):
    """A cloth sheet driven by side-by-side bone chains (cape, coat tails): cross-faded across
    by x, blended along each chain, and optionally pinned to a bone above pin_z=(lo, hi)."""
    names = list(chains)

    def f(co):
        out = {}
        if len(names) == 1:
            shares = {names[0]: 1.0}
        else:
            wl = smooth(x_split - width, x_split + width, co.x)
            shares = {names[0]: wl, names[1]: 1 - wl}
        for key, ws in shares.items():
            if ws < 1e-4:
                continue
            for b, w in ck.chain_weights(co, chains[key], BP, blend).items():
                out[b] = out.get(b, 0) + w * ws
        if pin_bone:
            pin = smooth(pin_z[0], pin_z[1], co.z)
            out = {b: w * (1 - pin) for b, w in out.items()}
            out[pin_bone] = out.get(pin_bone, 0) + pin
        return out
    return f


CAPSULES = [('capsule', 'hips', 0.2), ('capsule', 'spine', 0.15), ('capsule', 'chest', 0.15),
            ('capsule', 'thigh.L', 0.1), ('capsule', 'thigh.R', 0.1), ('capsule', 'shin.L', 0.075), ('capsule', 'shin.R', 0.075)]
BACK_PLANES = [('chest', (0, 0.105, 1.3), (0, 1, 0), 0.0), ('hips', (0, 0.16, 0.9), (0, 1, 0), 0.0), (None, None, None, 0.02)]
FLOOR = [(None, None, None, 0.02)]

GROUND = [('hips', 0.3, 0.13), ('chest', 0.5, 0.15), ('chest', 1.0, 0.1), ('head', 0.45, 0.13), ('shin.L', 0, 0.06), ('shin.R', 0, 0.06),
          ('shin.L', 1, 0.06), ('shin.R', 1, 0.06), ('toe.L', 1, 0.02), ('toe.R', 1, 0.02), ('hand.L', 0.9, 0.03), ('hand.R', 0.9, 0.03),
          ('forearm.L', 0, 0.05), ('forearm.R', 0, 0.05), ('thigh.L', 0.5, 0.09), ('thigh.R', 0.5, 0.09)]


def legs_fk(tL, sL, fL, tR, sR, fR, outL=4, outR=4):
    """Legs posed directly: thigh pitch (- swings forward), shin pitch (+ bends the knee),
    foot pitch (+ points the toe), and how far each thigh turns out to the side."""
    return {'thigh.L': mo.side('L', tL, -outL), 'shin.L': mo.side('L', sL), 'foot.L': mo.side('L', fL),
            'thigh.R': mo.side('R', tR, -outR), 'shin.R': mo.side('R', sR), 'foot.R': mo.side('R', fR)}


def no_legs(p):
    return {k: v for k, v in p.items() if not k.startswith('leg.')}
