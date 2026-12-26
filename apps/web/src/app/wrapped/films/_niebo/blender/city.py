# Rows of plain Wroclaw tenements on a slope under snow, seen by someone lying in it under a lamp.
# blender -b --python city.py -- <size> <samples> <out prefix> [passes: sky,lamp,town,win] [layers: far,mid,side,near]
# Rectilinear camera, tilted 45 degrees up, half extent HALF. +Y is where the feet point.
import bpy, sys, math, random, json, time
import numpy as np
from mathutils import Vector, Matrix, noise
argv = sys.argv[sys.argv.index("--") + 1:]
SIZE, SPP, OUT = int(argv[0]), int(argv[1]), argv[2]
PASSES = (argv[3] if len(argv) > 3 else "sky,lamp,town,star,win").split(",")
LAYERS = (argv[4] if len(argv) > 4 else "far,mid,side,near").split(",")
HALF, PITCH, YAW = 1.25, 45.0, -2.0
HEAD_PHONE = -10.0   # where the eye looks once the lamp is off
R = random.Random(11); T0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
COL = {n: bpy.data.collections.new(n) for n in ("far", "mid", "side", "near", "both")}
for c in COL.values(): sc.collection.children.link(c)
FAR, MID, SIDE, NEAR, BOTH = (COL[n] for n in ("far", "mid", "side", "near", "both"))

# ---------------------------------------------------------------- materials
def mat(name, color, rough=0.8, noise_scale=0, dark=0.6, bump=0.0, spec=0.3, dist=.03, wave=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n = m.node_tree.nodes; l = m.node_tree.links; b = n["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = spec
    if noise_scale:
        g = n.new("ShaderNodeNewGeometry"); t = n.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = noise_scale; t.inputs["Detail"].default_value = 9; t.inputs["Roughness"].default_value = .62
        l.new(g.outputs["Position"], t.inputs["Vector"])
        r = n.new("ShaderNodeMapRange"); r.inputs[1].default_value = 0.32; r.inputs[2].default_value = 0.68; r.inputs[3].default_value = dark; r.inputs[4].default_value = 1.0
        l.new(t.outputs["Fac"], r.inputs[0])
        mx = n.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"; mx.inputs[0].default_value = 1
        mx.inputs[6].default_value = (*color, 1); l.new(r.outputs[0], mx.inputs[7]); l.new(mx.outputs[2], b.inputs["Base Color"])
        if bump:
            bp = n.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = dist
            l.new(t.outputs["Fac"], bp.inputs["Height"]); l.new(bp.outputs[0], b.inputs["Normal"])
    return m
SNOW = mat("snow", (0.80, 0.84, 0.90), 0.6, 9, 0.93, 0.7, 0.2, .05)
b = SNOW.node_tree.nodes["Principled BSDF"]
b.inputs["Subsurface Weight"].default_value = 0.2; b.inputs["Subsurface Radius"].default_value = (0.05, 0.07, 0.10); b.inputs["Subsurface Scale"].default_value = 0.4
SNOW_CLOSE = mat("snow close", (0.80, 0.84, 0.90), 0.6, 5, 0.86, 0.9, 0.2, .09)
b = SNOW_CLOSE.node_tree.nodes["Principled BSDF"]
b.inputs["Subsurface Weight"].default_value = 0.2; b.inputs["Subsurface Radius"].default_value = (0.05, 0.07, 0.10); b.inputs["Subsurface Scale"].default_value = 0.4
WALL = [mat(f"wall{i}", c, 0.95, 1.1, 0.45, 0.35) for i, c in enumerate([(0.27, 0.225, 0.155), (0.23, 0.22, 0.205), (0.215, 0.155, 0.125), (0.185, 0.19, 0.18), (0.30, 0.27, 0.21), (0.16, 0.12, 0.10), (0.21, 0.215, 0.185)])]
BRICK = mat("brick", (0.17, 0.085, 0.06), 0.95, 5, 0.4, 0.5)
TRIM = mat("trim", (0.30, 0.27, 0.23), 0.85, 3, 0.6, 0.15)
TILE = mat("tile", (0.10, 0.05, 0.04), 0.85, 9, 0.4, 0.8)
WOOD = mat("frame", (0.30, 0.28, 0.24), 0.6)
GLASS = mat("glass", (0.012, 0.014, 0.018), 0.08, spec=0.9)
IRON = mat("iron", (0.03, 0.035, 0.035), 0.42, 20, 0.6, 0.15, 0.6)
ENAMEL = mat("enamel", (0.62, 0.60, 0.55), 0.38)
BARK = mat("bark", (0.07, 0.055, 0.045), 0.95, 22, 0.5, 0.8)
ICE = mat("ice", (0.55, 0.62, 0.70), 0.12, spec=1.0)

# ---------------------------------------------------------------- shapes
def pn(x, y, s=0):   # gradient noise, vectorised, about -1..1
    x = np.asarray(x, float) + 1000.5 + s * 17.13; y = np.asarray(y, float) + 1000.5 + s * 9.71
    i, j = np.floor(x), np.floor(y); f, g = x - i, y - j
    def grad(a, b_, p, q):
        h = np.sin(a * 127.1 + b_ * 311.7) * 43758.5453; h = (h - np.floor(h)) * 2 * np.pi
        return np.cos(h) * p + np.sin(h) * q
    u, v = f * f * f * (f * (f * 6 - 15) + 10), g * g * g * (g * (g * 6 - 15) + 10)
    a = grad(i, j, f, g) * (1 - u) + grad(i + 1, j, f - 1, g) * u; c = grad(i, j + 1, f, g - 1) * (1 - u) + grad(i + 1, j + 1, f - 1, g - 1) * u
    return (a * (1 - v) + c * v) * 1.55
def st(a, b_, x): t = np.clip((x - a) / (b_ - a), 0, 1); return t * t * (3 - 2 * t)

BUILD = {"m": Matrix.Identity(4), "col": FAR, "close": False}
def mesh(name, verts, faces, m, smooth=False, col=None):
    me = bpy.data.meshes.new(name)
    v = np.asarray(verts, float); M = np.array(BUILD["m"]); v = v @ M[:3, :3].T + M[:3, 3]
    if isinstance(faces, np.ndarray):
        nf = len(faces); me.vertices.add(len(v)); me.vertices.foreach_set("co", v.ravel()); me.loops.add(nf * 4); me.loops.foreach_set("vertex_index", faces.ravel())
        me.polygons.add(nf); me.polygons.foreach_set("loop_start", np.arange(nf) * 4)
    else: me.from_pydata([tuple(p) for p in v], [], faces)
    me.validate(); me.update()
    o = bpy.data.objects.new(name, me); me.materials.append(m); (col or BUILD["col"]).objects.link(o)
    if smooth: me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool))
    return o
def box(x0, x1, y0, y1, z0, z1, m):
    x0, x1 = min(x0, x1), max(x0, x1); y0, y1 = min(y0, y1), max(y0, y1)
    v = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    return mesh("box", v, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], m)
def grid_faces(nu, nv):
    k = (np.arange(nv)[:, None] * (nu + 1) + np.arange(nu)[None]).ravel(); return np.stack([k, k + 1, k + nu + 2, k + nu + 1], 1)

def relief(x, y, W, H, seed):
    """What a smooth cushion lacks: ripples across the slope, a crust that has sunk in places, lumps with their tracks."""
    bend = .5 * pn(x * .6, y * .6, seed + 20); r = 1 - np.abs(pn(x * .75 + 4, y * 2.3 + bend * 2, seed + 21)); f = 1 - np.abs(pn(x * 2.1, y * 5.2 + bend * 4, seed + 22))
    h = .075 * (r ** 3 - .45) + .030 * (f ** 2 - .5) + .022 * pn(x * 6.5, y * 8, seed + 23)
    sunk = st(.18, .42, pn(x * .9, y * 1.3, seed + 24)); h -= .055 * sunk
    q = random.Random(int(seed * 1000))
    for _ in range(int(W * 1.1)):
        px, top, end = q.uniform(.2, W - .2), q.uniform(.45, .98) * H, 0; end = max(.1, top - q.uniform(.5, 3.2)); rad = q.uniform(.05, .11); way = px + .10 * np.sin(y * q.uniform(1, 3) + px)
        t = (y > end) * (y < top) * np.exp(-((x - way) / (rad * .8)) ** 2); h -= .055 * t; h += .03 * (y > end) * (y < top) * np.exp(-((np.abs(x - way) - rad * 1.7) / (rad * .5)) ** 2)
        h += rad * 1.3 * np.exp(-(((x - px - .10 * math.sin(end * 2 + px)) / rad) ** 2 + ((y - end) / rad) ** 2) ** 2)
    return h
def snow(a, b_, c, d, thick, res=.09, seed=0, lip=.0, bare=0.0, holes=(), ragged=.12):
    """Snow on the plane a b c d (a-b is the lower edge, d-c the ridge). It sags over the edge, has slid off in places and is thin near chimneys."""
    a, b_, c, d = (np.array(p, float) for p in (a, b_, c, d)); W = np.linalg.norm(b_ - a); H = np.linalg.norm(d - a)
    close = BUILD["close"] and res < .11; res = .038 if close else res
    nu, nv = max(6, min(300 if close else 170, int(W / res))), max(4, min(240 if close else 130, int(H / res)))
    u, v = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1)); v = .5 * v + .5 * (.5 - .5 * np.cos(np.pi * v))
    x, y = u * W, v * H
    P = (a[None, None] * (1 - u)[..., None] + b_[None, None] * u[..., None]) * (1 - v)[..., None] + (d[None, None] * (1 - u)[..., None] + c[None, None] * u[..., None]) * v[..., None]
    h = thick * (.85 + .42 * pn(x * .45, y * .45, seed) + .22 * pn(x * 1.3, y * 1.1, seed + 1) + .09 * pn(x * 3.7, y * 2.9, seed + 2) + .05 * pn(x * 9, y * 9, seed + 3))
    if close: h = h + relief(x, y, W, H, seed)
    side = np.minimum(x, W - x) + ragged * .6 * pn(y * 1.7, x * 0 + seed, seed + 4) - .02
    h = h * np.sqrt(np.clip(st(-.05, .30, side), 0, 1)) - .10 * (1 - st(-.02, .10, side))
    low = y + .22 * pn(x * .8, x * 0 + 3, seed + 5)
    h *= .55 + .45 * st(0, .55, low) + .25 * np.exp(-((low - .28) / .2) ** 2)
    if bare > 0: # where it has slid down
        s = pn(x * .33, x * 0 + 7.7, seed + 6) + .35 * pn(x * 1.4, y * .6, seed + 7); reach = H * np.clip((s - (1 - bare)) * 1.6, 0, .75)
        gone = st(-.12, .12, reach - y + .1 * pn(x * 3, y * 3, seed + 8)); h = h * (1 - gone) - .09 * gone
        h += .5 * thick * np.exp(-((y - reach - .25) / .22) ** 2) * (reach > .2)
    for hu, hv, rad in holes:
        q = np.hypot(x - hu * W, (y - hv * H) * .8); h = h * st(rad * .55, rad * 1.25, q) - .06 * (1 - st(rad * .4, rad * .8, q))
    dn = (a + b_ - c - d); dn /= np.linalg.norm(dn); nrm = np.cross(b_ - a, d - a); nrm /= np.linalg.norm(nrm); nrm = nrm if nrm[2] > 0 else -nrm
    up = nrm * .55 + np.array([0, 0, 1.0]) * .45
    Q = P + h[..., None] * up
    if lip:
        w = np.clip(1 - y / .7, 0, 1) ** 1.6; wob = np.clip(.75 + .9 * pn(x * .7, x * 0, seed + 9) + .35 * pn(x * 2.4, x * 0, seed + 10), .05, 2) * np.clip(h / thick * 1.6, 0, 1)
        Q += dn * (lip * w * wob)[..., None]; Q[..., 2] -= .55 * lip * w * w * wob
    V = Q.reshape(-1, 3); F = grid_faces(nu, nv)
    # close the front edge down to the roof
    base = P[0] + dn * .02 * (1 if lip else 0) - np.array([0, 0, .03]); n0 = len(V); V = np.vstack([V, base]); k = np.arange(nu)
    F = np.vstack([F, np.stack([n0 + k, n0 + k + 1, k + 1, k], 1)])
    mesh("snow", V, F, SNOW_CLOSE if close else SNOW, True)
    return h[0], Q[0]
def cap(x0, x1, y0, y1, z, t, res=.05): # a cushion on something small
    nu, nv = max(6, min(40, int((x1 - x0) / res))), max(6, min(40, int((y1 - y0) / res))); s = R.random() * 99
    u, v = np.meshgrid(np.linspace(-1, 1, nu + 1), np.linspace(-1, 1, nv + 1))
    e = np.clip(1 - np.abs(u) ** 4, 0, 1) ** .5 * np.clip(1 - np.abs(v) ** 4, 0, 1) ** .5; X = (x0 + x1) / 2 + u * (x1 - x0) / 2 * (1 + .05 * e); Y = (y0 + y1) / 2 + v * (y1 - y0) / 2 * (1 + .05 * e)
    Z = z + t * e * (1 + .3 * pn(X * 1.7, Y * 1.7, s) + .12 * pn(X * 6, Y * 6, s))
    mesh("cap", np.stack([X, Y, Z], -1).reshape(-1, 3), grid_faces(nu, nv), SNOW, True)
def icicles(p, q, density, longest):
    p, q = np.array(p, float), np.array(q, float); L = np.linalg.norm(q - p); vs, fs = [], []; s = R.random() * 99
    for _ in range(int(L * density)):
        t = R.random(); w = max(0, float(pn(t * L * .9, s)) + .35); ln = longest * w * R.uniform(.25, 1) ** 1.5
        if ln < .04: continue
        c = p + (q - p) * t + np.array([0, R.uniform(-.02, .02), 0]); r = .010 + .028 * ln; k = len(vs)
        for z, rr in ((0.03, r * 1.2), (-ln * .35, r * .75), (-ln * .75, r * .35)):
            for i in range(5): vs.append((c[0] + rr * math.cos(i * 1.2566), c[1] + rr * math.sin(i * 1.2566), c[2] + z))
        vs.append((c[0], c[1], c[2] - ln))
        for j in range(2):
            for i in range(5): fs.append((k + j * 5 + i, k + j * 5 + (i + 1) % 5, k + j * 5 + 5 + (i + 1) % 5, k + j * 5 + 5 + i))
        for i in range(5): fs.append((k + 10 + i, k + 10 + (i + 1) % 5, k + 15))
    if vs: mesh("ice", vs, fs, ICE, True)
def rod(points, r, m, col=None):
    cu = bpy.data.curves.new("rod", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = r; cu.bevel_resolution = 1
    for run in points:
        sp = cu.splines.new("POLY"); sp.points.add(len(run) - 1)
        for a, p in zip(sp.points, run): a.co = (*(BUILD["m"] @ Vector(p)), 1)
    o = bpy.data.objects.new("rod", cu); cu.materials.append(m); (col or BUILD["col"]).objects.link(o)

WINDOWS = []     # world position, half width, height, object of the pane
def pane_mat():
    m = bpy.data.materials.new("pane"); m.use_nodes = True; n = m.node_tree.nodes; l = m.node_tree.links; b = n["Principled BSDF"]
    b.inputs["Base Color"].default_value = (.012, .014, .018, 1); b.inputs["Roughness"].default_value = .08; b.inputs["Specular IOR Level"].default_value = .8
    a = n.new("ShaderNodeVertexColor"); a.layer_name = "glow"; l.new(a.outputs[0], b.inputs["Emission Color"])
    o = n.new("ShaderNodeObjectInfo"); s = n.new("ShaderNodeSeparateColor"); l.new(o.outputs["Color"], s.inputs[0]); l.new(s.outputs[0], b.inputs["Emission Strength"])
    return m
PANE = pane_mat()
ROOMS = random.Random(8); LAST = [None]
def room(X, Z):
    """Close enough to see in: a lamp, curtains tied to the sides or a short one, something on the sill."""
    q = ROOMS; kind = q.choice([k for k in ("pendant", "table", "blind", "tied", "tied") if k != LAST[0]]); LAST[0] = kind; s = q.random() * 99
    lx = q.uniform(-.35, .35); lz = .78 if kind == "pendant" else q.uniform(.34, .42)
    d = np.hypot((X - lx) * .8, (Z - lz) * 1.6); g = .055 + .62 * np.exp(-(d / .55) ** 2) + .03 * (Z > .5)
    half = .30 if kind == "pendant" else .24; top = lz + .10; low = lz - .05; k = np.clip((top - Z) / (top - low), 0, 1); shade = (Z > low) * (Z < top) * (np.abs(X - lx) < half * (.45 + .55 * k)); g = np.where(shade, 1.9, g)
    if kind == "pendant": g = np.where((np.abs(X - lx) < .025) * (Z >= top), .05, g); g *= 1 - .45 * (Z >= top + .02)
    else: g = np.where((np.abs(X - lx) < .035) * (Z <= low), .06, g)
    for _ in range(q.choice((1, 2))):     # frames or shelves on the wall behind
        cx, cz, a, b_ = q.uniform(-.8, .8), q.uniform(.45, .75), q.uniform(.12, .22), q.uniform(.06, .12); g *= 1 - .5 * (np.abs(X - cx) < a) * (np.abs(Z - cz) < b_) * (1 - shade)
    folds = .62 + .38 * np.sin(X * 26 + 1.6 * pn(X * 2, Z * .8, s)); cloth = (.055 + .15 * np.exp(-(d / .7) ** 2)) * folds
    if kind in ("tied", "pendant", "table"):
        tie = .34; open_ = np.where(Z > tie, .30 + .62 * np.clip(1 - (Z - tie) / (1 - tie), 0, 1) ** .55, .92 - .22 * np.clip((tie - Z) / tie, 0, 1)); open_ = open_ if kind == "tied" else np.full_like(X, q.uniform(.62, .74)) + .03 * np.sin(Z * 5 + s)
        e = st(open_ - .015, open_ + .015, np.abs(X)); g = g * (1 - e) + cloth * e; g *= 1 - .5 * np.exp(-((np.abs(X) - open_) / .035) ** 2)
    else:
        low = .46 + .025 * np.abs(np.sin(X * 11)); e = st(low + .01, low - .01, Z); g = g * (1 - e) + (cloth * 1.5 + .05) * e; g *= 1 - .4 * np.exp(-((Z - low) / .012) ** 2)
    if kind != "blind" and q.random() < .6:   # a plant
        cx = q.choice((-1, 1)) * q.uniform(.30, .5); r = np.hypot((X - cx) / .24, (Z - .20) / .13); leaf = r + .55 * np.abs(np.sin(np.arctan2(Z - .13, X - cx) * 4.5 + s)); g *= 1 - .92 * st(1.05, .92, leaf) ; g *= 1 - .92 * (np.abs(X - cx) < .10) * (Z < .10)
    return np.clip(g, .015, 2)
LOOKS = random.Random(21); BAG = []
def dressed(g, X, Z):
    """No two neighbours live alike: an open room, a net, one curtain drawn, a blind half down, both to the sides, drawn but for a slit, one low lamp."""
    q = LOOKS
    if not BAG: BAG.extend(q.sample(("open", "net", "half", "blind", "sides", "slit", "lamp", "half", "net", "blind"), 10))
    kind = BAG.pop(); f = q.uniform(15, 25); s = q.random() * 9; folds = .74 + .26 * np.sin(X * f + s + .5 * np.sin(Z * 3 + s)); heavy = q.uniform(.02, .05) * folds; side = q.choice((-1, 1))
    if kind == "net": return .30 * g + q.uniform(.26, .42) * folds * (.72 + .28 * Z)
    if kind == "half": e = st(-.03, .03, X * side - q.choice((0, 0, .25))); return g * (1 - e) + heavy * e
    if kind == "blind": low = q.uniform(.32, .66); e = st(low - .012, low + .012, Z); return (g * 1.1 + .06) * (1 - e) + q.uniform(.03, .10) * (1 - .25 * (Z - low)) * e
    if kind == "sides": a = q.uniform(.40, .62); e = st(a - .03, a + .03, np.abs(X)); return g * (1 - e) + heavy * e
    if kind == "slit": e = st(.02, .07, np.abs(X - .22 * side)); return g * (1 - e) + heavy * 3 * e
    if kind == "lamp": return .02 + .05 * Z + 1.5 * np.exp(-(((X - .45 * side) / .34) ** 2 + ((Z - .30) / .22) ** 2))
    return g
def pane(x, y, z, w, h):
    """The room behind: a lamp somewhere, curtains at the sides, a darker sill with things on it."""
    nx, nz = (60, 90) if BUILD["close"] else (22, 26); X, Z = np.meshgrid(np.linspace(-1, 1, nx + 1), np.linspace(0, 1, nz + 1)); s = R.random() * 99
    lx, lz = R.uniform(-.5, .5), R.uniform(.55, .95); g = .38 + .95 * np.exp(-(((X - lx) / .75) ** 2 + ((Z - lz) / .42) ** 2))
    drawn = R.choice((0, .35, .5, .62, 1.0)); folds = .72 + .28 * np.sin(X * R.uniform(14, 24) + 2.2 * pn(X * 2, Z * .6, s)); edge = st(1 - drawn - .06, 1 - drawn + .06, np.abs(X)) if drawn else np.zeros_like(X)
    g = g * (1 - edge) + edge * folds * (.62 + .5 * np.exp(-((Z - lz) / .5) ** 2) * np.exp(-((X - lx) / .9) ** 2))
    if R.random() < .35: g *= 1 - .8 * st(.02, -.02, Z - .16 - .12 * np.abs(pn(X * 3, X * 0, s)))      # plants on the sill
    if R.random() < .25: g *= 1 - .55 * st(R.uniform(.45, .8) - .01, 1, Z)                                # a half-drawn blind
    g = np.clip(g * (1 + .12 * pn(X * 4, Z * 4, s)), .02, 2)
    if BUILD["close"]: g = room(X, Z)
    g = np.clip(dressed(g, X, Z), .02, 2)
    V = np.stack([x + X * w / 2, np.full_like(X, y), z + Z * h], -1).reshape(-1, 3); o = mesh("pane", V, grid_faces(nx, nz), PANE)
    at = o.data.color_attributes.new("glow", "FLOAT_COLOR", "POINT"); at.data.foreach_set("color", np.repeat(g.reshape(-1, 1), 4, 1).ravel().astype(np.float32))
    o.color = (0, 0, 0, 1); c = BUILD["m"] @ Vector((x, y - .16, z + h / 2)); WINDOWS.append({"mid": BUILD["col"] == MID, "at": list(c), "w": w, "h": h, "o": o, "front": list((BUILD["m"].to_3x3() @ Vector((0, -1, 0))))})
def window(x, y, z, w, h, plain=False):
    """On a wall that faces -y: the walls are solid, so everything stands a hand's breadth before them."""
    y -= .17
    pane(x, y + .15, z, w, h); box(x - w / 2 - .02, x + w / 2 + .02, y + .16, y + .2, z - .02, z + h + .02, GLASS)
    for q in (-1, 1): box(x + q * w / 2, x + q * (w / 2 - .05), y + .02, y + .13, z, z + h, WOOD)
    box(x - .03, x + .03, y + .03, y + .11, z, z + h, WOOD)
    for zz, t in ((z, .06), (z + h - .05, .05), (z + h * .64, .045)): box(x - w / 2, x + w / 2, y + .03, y + .12, zz, zz + t, WOOD)
    if not plain:
        for q in (-1, 1): box(x + q * w / 2, x + q * (w / 2 + .13), y - .05, y, z - .03, z + h + .1, TRIM)
        box(x - w / 2 - .18, x + w / 2 + .18, y - .10, y, z + h + .1, z + h + .22, TRIM); cap(x - w / 2 - .2, x + w / 2 + .2, y - .12, y + .02, z + h + .22, R.uniform(.03, .08))
    box(x - w / 2 - .15, x + w / 2 + .15, y - .17, y, z - .11, z - .04, TRIM); cap(x - w / 2 - .17, x + w / 2 + .17, y - .2, y + .06, z - .05, R.uniform(.07, .17))
def chimney(x, y, z0, z1, w=.6, d=.85):
    box(x - w / 2, x + w / 2, y - d / 2, y + d / 2, z0, z1, BRICK); box(x - w / 2 - .06, x + w / 2 + .06, y - d / 2 - .06, y + d / 2 + .06, z1 - .2, z1 - .02, BRICK)
    n = R.choice((0, 1, 2, 2))
    for i in range(n): # pots stand clear of the snow
        xx = x + (i - (n - 1) / 2) * .27; rod([[(xx, y, z1), (xx, y, z1 + R.uniform(.3, .5))]], .085, BRICK)
    cap(x - w / 2 - .09, x + w / 2 + .09, y - d / 2 - .09, y + d / 2 + .09, z1 - .02, R.uniform(.12, .3))
def aerial(x, y, z):
    h = R.uniform(1.5, 2.6); a = R.uniform(-.6, .6); dx, dy = math.cos(a), math.sin(a); runs = [[(x, y, z - .6), (x, y, z + h)]]
    for zz, L, n in ((h - .1, 1.3, 9), (h - .75, .8, 4)):
        if zz < .5 or (n == 4 and R.random() < .5): continue
        runs.append([(x - dx * L * .35, y - dy * L * .35, z + zz), (x + dx * L * .65, y + dy * L * .65, z + zz)])
        for i in range(n):
            t = -.35 + i / (n - 1); e = .34 - .13 * i / n; runs.append([(x + dx * L * t - dy * e, y + dy * L * t + dx * e, z + zz), (x + dx * L * t + dy * e, y + dy * L * t - dx * e, z + zz)])
    rod(runs, .014, IRON)

def house(w, depth, eave, pitch, kind, m, storeys, res, base=0.0, dormers=None):
    """Front at y = 0 facing -y, x from -w/2 to w/2."""
    t = math.tan(math.radians(pitch)); x0, x1 = -w / 2, w / 2; box(x0, x1, 0, depth, -4, eave, m)
    for o, z in ((.08, .5), (.18, .28), (.27, .10)): box(x0 - .02, x1 + .02, -o, .1, eave - z, eave - z + .16, TRIM)
    n = max(2, round(w / 2.05)); fl = (eave - .7 - base) / storeys
    for f in range(storeys):
        for i in range(n):
            if R.random() < .06: continue
            window(x0 + (i + .5) * w / n + R.uniform(-.05, .05), 0, base + .95 + f * fl, 1.0, min(1.6, fl * .56))
    if R.random() < .8: rod([[(x1 - .12, -.12, -2), (x1 - .12, -.12, eave - .3), (x1 - .12, -.38, eave - .05)]], .05, IRON)
    if kind == "eave":
        run = depth / 2; ridge = eave + t * run; yo = -.42; zo = eave - .10
        mesh("roof", [(x0 - .12, yo, zo), (x1 + .12, yo, zo), (x1 + .12, run, ridge), (x0 - .12, run, ridge), (x0 - .12, depth + .4, zo), (x1 + .12, depth + .4, zo)], [(0, 1, 2, 3), (3, 2, 5, 4), (0, 3, 4), (1, 5, 2), (0, 4, 5, 1)], TILE)
        rod([[(x0 - .15, yo - .07, zo + .0), (x1 + .15, yo - .07, zo - .02)]], .065, IRON)
        stacks = [(R.uniform(.12, .3), .97, .55), (R.uniform(.7, .9), R.uniform(.62, .8), .6)][:1 + (w > 6)]
        k = dormers if dormers is not None else max(1, n - 2); dz = .62; pos = [((i + 1) / (k + 1) + R.uniform(-.02, .02), dz / (ridge - zo)) for i in range(k)]
        snow((x0 - .16, yo, zo + .02), (x1 + .16, yo, zo + .02), (x1 + .16, run, ridge + .02), (x0 - .16, run, ridge + .02), R.uniform(.26, .42), res, R.random() * 99, R.uniform(.16, .34), R.choice((0, .12, .3, .45)), stacks)
        snow((x1 + .16, depth + .4, zo + .02), (x0 - .16, depth + .4, zo + .02), (x0 - .16, run, ridge + .02), (x1 + .16, run, ridge + .02), .34, res * 2, R.random() * 99, .2)
        icicles((x0, yo - .1, zo - .02), (x1, yo - .1, zo - .02), 9, R.uniform(.25, .8))
        for hu, hv, _ in stacks:
            yy = yo + (run - yo) * hv; chimney(x0 + w * hu, yy + .2, zo + (ridge - zo) * hv - .9, ridge + R.uniform(.9, 1.7))
        for u, _ in pos:
            xx = x0 + w * u; zz = eave + dz; ww = .66; yy = yo + (zz - zo) / t; hh = 1.3; top = zz + hh; pk = top + .62
            box(xx - ww, xx + ww, yy, yy + 2.2, zz - .5, top, m); window(xx, yy, zz + .16, .82, .98, True)
            mesh("dormer", [(xx - ww - .16, yy - .22, top - .06), (xx, yy - .22, pk), (xx + ww + .16, yy - .22, top - .06), (xx - ww - .16, yy + 2.4, top - .06), (xx, yy + 2.4, pk), (xx + ww + .16, yy + 2.4, top - .06)], [(0, 1, 4, 3), (1, 2, 5, 4), (0, 2, 1), (0, 3, 5, 2)], TRIM)
            for q in (-1, 1): snow((xx + q * (ww + .2), yy - .27, top - .08), (xx + q * (ww + .2), yy + 2.3, top - .08), (xx, yy + 2.3, pk + .02), (xx, yy - .27, pk + .02), R.uniform(.17, .27), res * .8, R.random() * 99, .1)
            cap(xx - .3, xx + .3, yy - .25, yy + 2.2, pk - .02, R.uniform(.13, .22), res)
            if R.random() < .7: icicles((xx - ww, yy - .24, top - .1), (xx + ww, yy - .24, top - .1), 8, .3)
        cap(x0 - .1, x1 + .1, run - .28, run + .28, ridge + .03, R.uniform(.2, .32), res)
        if R.random() < .55: aerial(x0 + w * R.uniform(.35, .65), run, ridge)
    else:
        run = w / 2; ridge = eave + t * run; yo = -.34; zl = eave - .34 * t * .6
        mesh("gable", [(x0, 0, eave), (x1, 0, eave), (0, 0, ridge), (x0, depth, eave), (x1, depth, eave), (0, depth, ridge)], [(0, 1, 2), (3, 5, 4)], m)
        for q in (-1, 1):
            X = q * (run + .3); mesh("roof", [(X, yo, eave - .3 * t), (0, yo, ridge), (0, depth, ridge), (X, depth, eave - .3 * t), (X, yo, eave - .3 * t - .12), (0, yo, ridge - .12)], [(0, 1, 2, 3), (0, 4, 5, 1)], TILE)
            box  # verge
            snow((X, yo - .05, eave - .3 * t + .02), (X, depth, eave - .3 * t + .02), (0, depth, ridge + .02), (0, yo - .05, ridge + .02), R.uniform(.24, .4), res, R.random() * 99, R.uniform(.12, .26), R.choice((0, .1, .3)), [(.3, .6, .6)] if q > 0 else ())
            rod([[(X, yo, eave - .3 * t - .1), (X, depth, eave - .3 * t - .1)]], .06, IRON)
        cap(-.3, .3, yo - .06, depth, ridge + .02, R.uniform(.2, .32), res)
        k = 2 if w > 5.4 else 1
        for i in range(k): window((i - (k - 1) / 2) * 1.9, 0, eave + .45, .95, 1.35)
        if (ridge - eave) > 3.4: window(0, 0, eave + (ridge - eave) * .56, .68, .9)
        chimney(run * .42, depth * .3 + yo, eave + 1, ridge + R.uniform(.5, 1.2))
        if R.random() < .5: aerial(-.2, depth * .55, ridge)

def tenement(w, depth, eave, pitch, m, storeys, res, show=9, surround=True, dormers=0, low=0.0):
    """A plain house in a row: windows straight above each other, a cornice, one long roof along the street. Front at y = 0."""
    t = math.tan(math.radians(pitch)); x0, x1 = -w / 2, w / 2; box(x0, x1, 0, depth, -6, eave, m)
    for o, z, h in ((.10, .62, .10), (.20, .44, .16), (.34, .26, .14), (.44, .12, .12)): box(x0, x1, -o, .1, eave - z, eave - z + h, TRIM)
    fl = (eave - .95 - low) / storeys; n = max(3, round((w - .7) / R.uniform(1.85, 2.15))); step = (w - .9) / n
    ww, hh = R.uniform(.98, 1.12), min(1.95, fl * .60)
    for f in range(max(0, storeys - show), storeys):
        z = low + f * fl
        if f and (f == 1 or R.random() < .3): box(x0, x1, -.09, .05, z + .28, z + .42, TRIM)
        for i in range(n): window(x0 + .45 + (i + .5) * step, 0, z + .88, ww, hh * (.86 if f == storeys - 1 else 1), not surround)
    rod([[(x1 - .14, -.12, -3), (x1 - .14, -.12, eave - .7), (x1 - .14, -.5, eave - .1)]], .055, IRON)
    run = depth / 2; ridge = eave + t * run; yo = -.52; zo = eave - .02
    mesh("roof", [(x0, yo, zo), (x1, yo, zo), (x1, run, ridge), (x0, run, ridge), (x0, depth + .4, zo), (x1, depth + .4, zo)], [(0, 1, 2, 3), (3, 2, 5, 4), (0, 3, 4), (1, 5, 2), (0, 4, 5, 1)], BRICK)
    rod([[(x0, yo - .08, zo - .03), (x1, yo - .08, zo - .05)]], .075, IRON)
    stacks = [(.35 / w, R.uniform(.55, .9), .5)] + ([(R.uniform(.4, .65), R.uniform(.7, .92), .5)] if w > 11 else [])
    thick = R.uniform(.15, .24)
    snow((x0 - .02, yo, zo + .02), (x1 + .02, yo, zo + .02), (x1 + .02, run, ridge + .02), (x0 - .02, run, ridge + .02), thick, res, R.random() * 99, R.uniform(.03, .10), R.choice((0, 0, .15, .35, .5)), stacks, ragged=.03)
    snow((x1, depth + .4, zo + .02), (x0, depth + .4, zo + .02), (x0, run, ridge + .02), (x1, run, ridge + .02), .2, res * 2, R.random() * 99, .1)
    if R.random() < .45: icicles((x0, yo - .1, zo - .06), (x1, yo - .1, zo - .06), 4, R.uniform(.15, .45))
    for hu, hv, _ in stacks: # broad stacks along the party walls
        yy = yo + (run - yo) * hv; chimney(x0 + w * hu, yy + .3, zo + (ridge - zo) * hv - 1.2, ridge + R.uniform(.7, 1.5), .62, R.uniform(1.2, 2.1))
    for i in range(dormers):
        xx = x0 + w * (i + 1) / (dormers + 1); dz = .75; zz = eave + dz; a = .72; yy = yo + (zz - zo) / t; top = zz + 1.45
        box(xx - a, xx + a, yy, yy + 2.6, zz - .5, top, m); window(xx, yy, zz + .2, .92, 1.05, True)
        box(xx - a - .16, xx + a + .16, yy - .24, yy + 2.8, top, top + .12, TRIM); cap(xx - a - .18, xx + a + .18, yy - .27, yy + 2.8, top + .1, R.uniform(.12, .2), res)
    cap(x0, x1, run - .2, run + .2, ridge + .0, R.uniform(.12, .2), res)
    if R.random() < .4: aerial(x0 + w * R.uniform(.3, .7), run, ridge)

def put(col, x, y, z, turn): BUILD["col"] = col; BUILD["m"] = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(turn), 4, "Z")
def reset(col): BUILD["col"] = col; BUILD["m"] = Matrix.Identity(4)

# ---------------------------------------------------------------- the town on its slope
def hill(x, y):
    k = np.clip((np.asarray(y, float) - 30) / 85, 0, 1.25); lean = 1 + .13 * np.sin(np.asarray(x, float) / 33 + .4)
    return 47 * (k ** 1.1) * lean
if "far" in LAYERS or True:
    trees = []; last = None
    for D, res, along in ((34, .085, -3), (50, .11, 4), (70, .15, -2), (94, .19, 3), (118, .24, -2)):
        reach = D * 1.15 + 8; x = -reach + R.uniform(0, 6)
        while x < reach:
            w = R.uniform(8.2, 13.5); cx = x + w / 2; y = D + math.tan(math.radians(along)) * cx + R.choice((0, 0, .35)); g = float(hill(cx, y)) - .4
            if D > 40 and R.random() < .10: trees.append((x + 2, y + 2, g, R.uniform(.8, 1.2))); x += R.uniform(4, 6); continue
            BUILD["close"] = D < 45; put(MID if D < 40 else FAR, cx, y, g, along)
            storeys = R.choice((3, 3, 4)) if D < 60 else 3; fl = R.uniform(2.95, 3.45); m = R.choice([q for q in WALL if q != last]); last = m
            tenement(w, R.uniform(9.5, 12), storeys * fl + 1.0, R.uniform(36, 46), m, storeys, res, 4 if D < 40 else 2, R.random() < .6, R.choice((0, 0, 0, 1, 2)))
            x += w + (R.uniform(2.5, 4.5) if R.random() < (.12 if D < 40 else .2) else 0)
    BUILD["close"] = False; reset(FAR)
    nu, nv = 150, 120; X, Y = np.meshgrid(np.linspace(-150, 150, nu + 1), np.linspace(20, 150, nv + 1)); Z = hill(X, Y) + .35 * pn(X * .3, Y * .3, 5)
    mesh("slope", np.stack([X, Y, Z], -1).reshape(-1, 3), grid_faces(nu, nv), SNOW, True)
# ---------------------------------------------------------------- the houses beside us
for x, y, turn, w, st_, e in ((-14.5, 6, 84, 13, 4, 13.2), (-15.5, 19.5, 80, 12, 3, 11.4), (16.5, 7, -86, 13, 3, 11.6), (17.5, 20.5, -78, 12, 4, 13.6)):
    BUILD["close"] = True; put(SIDE, x, y, 0, turn); tenement(w, 10, e, 42, R.choice(WALL), st_, .07)
BUILD["close"] = False; reset(BOTH)
nu, nv = 120, 120; X, Y = np.meshgrid(np.linspace(-24, 24, nu + 1), np.linspace(-20, 30, nv + 1)); Z = .10 * pn(X * .5, Y * .5) - .25 * np.exp(-(np.hypot(X, Y) / .8) ** 4)
mesh("ground", np.stack([X, Y, Z], -1).reshape(-1, 3), grid_faces(nu, nv), SNOW, True)

# ---------------------------------------------------------------- the lamp
def tube(points, radii, m, col, res=10, name="tube"):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = 1; cu.bevel_resolution = res // 3; cu.use_fill_caps = True
    sp = cu.splines.new("POLY"); sp.points.add(len(points) - 1)
    for p, q, r in zip(sp.points, points, radii): p.co = (*q, 1); p.radius = r
    sp.use_smooth = True; o = bpy.data.objects.new(name, cu); cu.materials.append(m); col.objects.link(o); return o
def lathe(profile, center, m, col, n=64):
    vs = []; fs = []
    for r, z in profile:
        for i in range(n): a = 2 * math.pi * i / n; vs.append((center[0] + r * math.cos(a), center[1] + r * math.sin(a), center[2] + z))
    for j in range(len(profile) - 1):
        for i in range(n): fs.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    return mesh("lathe", vs, fs, m, True, col)
POST = Vector((1.83, 2.95, 0)); HEAD = Vector((1.25, 2.0, 4.20))
d = HEAD - POST; d.z = 0; L = d.length; d.normalize(); H = 4.42
tube([POST + Vector((0, 0, z)) for z in (0, .5, .9, 1, 2, 3, 4, H)], [.10, .10, .085, .06, .056, .052, .048, .045], IRON, NEAR)
for z, r in ((.95, .1), (3.6, .065), (H - .02, .062)): lathe([(.0, -.05), (r, -.05), (r * 1.15, 0), (r, .05), (0, .05)], POST + Vector((0, 0, z)), IRON, NEAR, 24)
arc = []
for i in range(25): a = math.pi * i / 24; rr = L / 2; arc.append(POST + d * (rr - rr * math.cos(a)) + Vector((0, 0, H + rr * .95 * math.sin(a))))
arc.append(HEAD + Vector((0, 0, .16))); tube(arc, [.03] * len(arc), IRON, NEAR)
sc_ = []
for i in range(40): a = i / 39 * 2.2 * math.pi; r = .20 * (1 - i / 52); sc_.append(POST + d * (.03 + .21 - r * math.cos(a)) + Vector((0, 0, H - .32 + r * math.sin(a))))
tube(sc_, [.012] * 40, IRON, NEAR)
lathe([(.0, .20), (.05, .20), (.055, .10), (.09, .08), (.11, .03), (.235, -.075), (.24, -.085), (.235, -.09)], HEAD, IRON, NEAR)
lathe([(.235, -.09), (.228, -.083), (.105, .02), (.085, .06), (0, .07)], HEAD, ENAMEL, NEAR)
bulb = lathe([(0, -.13), (.03, -.125), (.052, -.10), (.06, -.07), (.05, -.03), (.03, .01), (.025, .05)], HEAD, IRON, NEAR, 32)
em = bpy.data.materials.new("bulb"); em.use_nodes = True; nt = em.node_tree; nt.nodes.clear()
e = nt.nodes.new("ShaderNodeEmission"); e.inputs[0].default_value = (1.0, .60, .27, 1); e.inputs[1].default_value = 900; o = nt.nodes.new("ShaderNodeOutputMaterial"); nt.links.new(e.outputs[0], o.inputs[0]); bulb.data.materials[0] = em
n = 64; vs = []; fs = []; prf = [(.246, -.075), (.253, -.04), (.24, .02), (.205, .075), (.155, .12), (.10, .155), (.06, .17), (.045, .165)]
for r, z in prf:
    for i in range(n):
        a = 2 * math.pi * i / n; w = 1 + .3 * noise.noise(Vector((math.cos(a) * 1.7, math.sin(a) * 1.7, z * 3))) + .12 * noise.noise(Vector((math.cos(a) * 6, math.sin(a) * 6, z * 9)))
        vs.append((HEAD.x + r * math.cos(a) * (1 + .05 * (w - 1)), HEAD.y + r * math.sin(a) * (1 + .05 * (w - 1)), HEAD.z + (z + .075) * w - .075))
for j in range(len(prf) - 1):
    for i in range(n): fs.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
mesh("shadesnow", vs, fs, SNOW, True, NEAR)
top = [p + Vector((0, 0, .035)) for p in arc[3:20]]; tube(top, [(.012 + .03 * math.sin(math.pi * i / 16) ** .5) * (1 + .5 * noise.noise(Vector((i * .7, 0, 0)))) for i in range(17)], SNOW, NEAR)
lathe([(0, .16), (.03, .15), (.06, .10), (.07, .05), (.05, .03)], POST + Vector((0, 0, H)), SNOW, NEAR, 24)

# ---------------------------------------------------------------- trees, snow on every branch
def seen_at(p, pitch, yaw, half=.7265):
    a, e_ = math.radians(yaw), math.radians(pitch); x = p.x * math.cos(a) - p.y * math.sin(a); f = p.x * math.sin(a) + p.y * math.cos(a); z = p.z - .25
    d_ = f * math.cos(e_) + z * math.sin(e_); return (x / d_ / half, (z * math.cos(e_) - f * math.sin(e_)) / d_ / half) if d_ > .05 else (-9, 0)
def words(p):
    """Would a twig here cross words or the stars? In the opening and later, on a phone and on a wide screen. Only the left edge is free."""
    x, y = seen_at(p, 53, 3)
    if x > -.44 and y > -.9: return True
    for pitch in (39.4, 47, 53):
        x, y = seen_at(p, pitch, HEAD_PHONE)
        if x > -.38 and -.95 < y: return True
    for pitch, yaw in ((33.4, -6), (44, -6), (48, 6)):
        x, y = seen_at(p, pitch, yaw, .45)
        if x > -.85 - .25 * max(0, -y) and -1.05 < y: return True
    return False
def grow(p, dr, r, length, depth, rng, wood, deepest=5, stop=None):
    pts = [p]; rs = [r]; n = 7
    for i in range(n):
        dr = (dr + Vector((rng.gauss(0, .13), rng.gauss(0, .13), rng.gauss(.03, .09)))).normalized()
        p = p + dr * length / n
        if stop and stop(p):
            if len(pts) > 1: wood.append((pts, [q * (1 - (k / (len(pts) - 1)) ** 1.5 * .85) for k, q in enumerate(rs)], 5))
            return
        pts.append(p); rs.append(r * (1 - .42 * (i + 1) / n))
        if depth < deepest and i > 0 and rng.random() < (.36 if depth else .62):
            ax = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, .5))).cross(dr).normalized()
            grow(p, Matrix.Rotation(rng.uniform(.5, 1.05), 3, ax) @ dr, rs[-1] * rng.uniform(.5, .72), length * rng.uniform(.52, .78), depth + 1, rng, wood, deepest, stop)
    if depth >= deepest: rs = [b_ * (1 - (i / n) ** 1.5 * .85) for i, b_ in enumerate(rs)]
    wood.append((pts, rs, depth))
    if depth < deepest:
        for _ in range(2):
            ax = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, .5))).cross(dr).normalized()
            grow(p, Matrix.Rotation(rng.uniform(.25, .6), 3, ax) @ dr, rs[-1] * .8, length * rng.uniform(.6, .8), depth + 1, rng, wood, deepest, stop)
def fine(pts, rs, k=3):
    P, Q = [], []
    for i in range(len(pts) - 1):
        for j in range(k): P.append(pts[i].lerp(pts[i + 1], j / k)); Q.append(rs[i] + (rs[i + 1] - rs[i]) * j / k)
    return P + [pts[-1]], Q + [rs[-1]]
def curves(items, m, col, f):
    cu = bpy.data.curves.new("tree", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = 1; cu.bevel_resolution = 1; cu.use_fill_caps = True
    for it in items:
        q = f(*it); sp = cu.splines.new("POLY"); sp.points.add(len(q) - 1); sp.use_smooth = True
        for a, (co, r) in zip(sp.points, q): a.co = (*co, 1); a.radius = r
    o = bpy.data.objects.new("tree", cu); cu.materials.append(m); col.objects.link(o)
def snowon(deepest, least, k):
    def f(p, r, depth):
        p, r = fine(p, r, k); out = []; n = len(p)
        for i, (a, b_) in enumerate(zip(p, r)):
            t_ = (p[min(i + 1, n - 1)] - p[max(i - 1, 0)]).normalized(); flat = max(0, 1 - t_.z ** 2) ** 1.3
            lump = max(0, noise.noise(a * 11) + .25) * .8 + .7 * max(0, noise.noise(a * 31 + Vector((9, 0, 0))) + .15)
            end = min(1, (n - 1 - i) / 6 + (.05 if depth >= deepest else .6)) * min(1, i / 3 + .6)
            s = max(.0006, min(.05, least + .60 * b_) * (.52 + .75 * lump) * flat * end); out.append((a + Vector((0, 0, max(.002, b_) * .6 + s * .75)), s))
        return out
    return f
wood = []; grow(Vector((-2.75, 1.9, 0)), Vector((.16, -.02, 1)), .10, 2.5, 0, random.Random(21), wood, 5, words)
curves(wood, BARK, NEAR, lambda p, r, _: [(a, max(.0014, b)) for a, b in zip(p, r)]); curves(wood, SNOW, NEAR, snowon(5, .009, 5))
for i, (x, y, g, s) in enumerate(trees):
    wood = []; grow(Vector((x, y, g - .3)), Vector((R.uniform(-.1, .1), 0, 1)), .17 * s, 2.7 * s, 0, random.Random(40 + i), wood, 4)
    where = MID if y < 35 else FAR; curves(wood, BARK, where, lambda p, r, _: [(a, max(.012, b)) for a, b in zip(p, r)]); curves(wood, SNOW, where, snowon(4, .02, 2))
print("built", round(time.time() - T0), "s, windows", len(WINDOWS), "trees", len(trees), flush=True)

# ---------------------------------------------------------------- light
GLOW = Vector((.30, 1, .13)).normalized()   # the lights of a larger town behind the hill
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes["Background"]
def node(kind, **k):
    q = nt.nodes.new(kind)
    for a, v in k.items(): setattr(q, a, v)
    return q
tc = node("ShaderNodeTexCoord"); dt = node("ShaderNodeVectorMath", operation="DOT_PRODUCT"); dt.inputs[1].default_value = GLOW; nt.links.new(tc.outputs["Generated"], dt.inputs[0])
ac = node("ShaderNodeMath", operation="ARCCOSINE"); nt.links.new(dt.outputs["Value"], ac.inputs[0]); dv = node("ShaderNodeMath", operation="DIVIDE"); nt.links.new(ac.outputs[0], dv.inputs[0]); dv.inputs[1].default_value = -.42
ex = node("ShaderNodeMath", operation="EXPONENT"); nt.links.new(dv.outputs[0], ex.inputs[0])
mx = node("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "ADD"; mx.inputs[0].default_value = 1; mx.inputs[6].default_value = (.17, .235, .36, 1)
sc_n = node("ShaderNodeMix"); sc_n.data_type = "RGBA"; sc_n.blend_type = "MULTIPLY"; sc_n.inputs[0].default_value = 1; sc_n.inputs[6].default_value = (1.25, 1.12, 1.05, 1); nt.links.new(ex.outputs[0], sc_n.inputs[7]); nt.links.new(sc_n.outputs[2], mx.inputs[7])
nt.links.new(mx.outputs[2], bg.inputs[0]); bg.inputs[1].default_value = 1
rake = bpy.data.lights.new("rake", "SUN"); rake.color = (.62, .80, 1); rake.angle = .35; rk = bpy.data.objects.new("rake", rake); rk.rotation_euler = Vector((.92, .12, -.38)).to_track_quat("-Z", "Y").to_euler(); sc.collection.objects.link(rk)
star = bpy.data.lights.new('star', 'SUN'); star.color = (1, 1, 1); star.angle = .19; so = bpy.data.objects.new('star', star); q = math.radians(51.1); a = math.radians(-7); so.rotation_euler = (-Vector((math.sin(a) * math.cos(q), math.cos(a) * math.cos(q), math.sin(q)))).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(so); so.hide_render = True
alleys = []
for x, y, z, p in ((-11, 43, 4.5, 900), (9, 43, 4.5, 800), (-24, 44, 5, 900), (26, 43, 5, 900), (-2, 61, 5, 1300), (19, 62, 5, 1300), (-22, 62, 5, 1300), (6, 84, 6, 2200), (-16, 84, 6, 2200), (28, 84, 6, 2200), (-4, 108, 7, 2800), (20, 108, 7, 2800)):
    li = bpy.data.lights.new("alley", "POINT"); li.color = (1, .62, .30); li.energy = p; li.shadow_soft_size = .15; o = bpy.data.objects.new("alley", li); o.location = (x, y, float(hill(x, y)) + z); FAR.objects.link(o); alleys.append(o)

# ---------------------------------------------------------------- camera
cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co
EYE = Vector((0, 0, .25)); co.location = EYE; co.rotation_euler = (math.radians(90 + PITCH), 0, math.radians(-YAW)); cam.lens_unit = "FOV"; cam.angle = 2 * math.atan(HALF); cam.clip_start = .01; cam.clip_end = 500
bpy.context.view_layer.update(); RT = co.matrix_world.to_3x3()
def plate(p): q = RT.transposed() @ (Vector(p) - EYE); return (.5 + .5 * q.x / -q.z / HALF, .5 + .5 * q.y / -q.z / HALF)
# which windows can be seen, and which sixty of them may be lit, in what order
dg = bpy.context.evaluated_depsgraph_get(); seen = []
for k, q in enumerate(WINDOWS):
    c = Vector(q["at"]); s = c - EYE; az = math.degrees(math.atan2(s.x, s.y)); el = math.degrees(math.asin(s.normalized().z)); f = Vector(q["front"]); side = Vector((-f.y, f.x, 0)); free = 0
    for a in (-.4, 0, .4):
        for b_ in (-.4, 0, .4):
            p = c + side * a * q["w"] + Vector((0, 0, b_ * q["h"])) + f * .03; di = p - EYE; hit = sc.ray_cast(dg, EYE + di.normalized() * 6.5, di.normalized(), distance=di.length - 6.5 - .05); free += not hit[0]
    q.update(az=az, el=el, free=free, d=s.length)
    if free >= 6 and q["d"] > 15: seen.append(k)
def in_phone(q, pitch, low, yaw=HEAD_PHONE): # inside the narrow frame, with a margin
    a, e_, p = math.radians(q["az"] - yaw), math.radians(q["el"]), math.radians(pitch); v = (math.sin(a) * math.cos(e_), math.cos(a) * math.cos(e_), math.sin(e_)); z = v[1] * math.cos(p) + v[2] * math.sin(p); y = -v[1] * math.sin(p) + v[2] * math.cos(p)
    return abs(v[0] / z) < .335 * .96 and low < y / z / .7265 < 1
good = [k for k in seen if in_phone(WINDOWS[k], 39, -.80)]; print("seen", len(seen), "in the phone's frame", len(good), flush=True)
free_ = [k for k in good if in_phone(WINDOWS[k], 39, -.56)]; print('above the buttons', len(free_), flush=True); rng = random.Random(5); first = [k for k in good if in_phone(WINDOWS[k], 53, -.97, 0)]; order = []; pool = set(good)
while pool and len(order) < 60:  # each next one far from those already lit, with some chance
    best = max(pool, key=lambda k: (k in first) * (len(order) < 3) * 50 + (k in free_) * 20 + min([math.hypot(WINDOWS[k]["az"] - WINDOWS[j]["az"], WINDOWS[k]["el"] - WINDOWS[j]["el"]) for j in order] or [9]) * rng.uniform(.35, 1)); order.append(best); pool.discard(best)
if len(order) < 60: order += sorted(set(seen) - set(order), key=lambda k: abs(WINDOWS[k]["az"]))[:60 - len(order)]
# three groups in which no two windows light the same snow
group = {}
for i, k in enumerate(order):
    near_ = [min([(Vector(WINDOWS[k]["at"]) - Vector(WINDOWS[j]["at"])).length for j in order[:i] if group[j] == g] or [99]) for g in range(3)]; group[k] = int(np.argmax(near_))
json.dump({"half": HALF, "pitch": PITCH, "yaw": YAW, "windows": [{"uv": plate(WINDOWS[k]["at"]), "group": group[k], "az": WINDOWS[k]["az"], "el": WINDOWS[k]["el"], "d": WINDOWS[k]["d"], "mid": WINDOWS[k]["mid"], "at": WINDOWS[k]["at"], "h": WINDOWS[k]["h"]} for k in order]}, open(OUT + "-windows.json", "w"))
print("lit", len(order), "order 0-2", [(round(WINDOWS[k]["az"]), round(WINDOWS[k]["el"])) for k in order[:3]], flush=True)

# ---------------------------------------------------------------- render
sc.render.engine = "CYCLES"; sc.render.resolution_x = sc.render.resolution_y = SIZE; sc.render.film_transparent = True
cy = sc.cycles; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .02; cy.max_bounces = 4; cy.use_denoising = True; cy.denoiser = "OPENIMAGEDENOISE"; cy.sample_clamp_indirect = 6; cy.caustics_reflective = False; cy.caustics_refractive = False; cy.use_light_tree = True
pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices()
for dv_ in pr.devices: dv_.use = dv_.type == "METAL"
cy.device = "GPU"; sc.render.use_persistent_data = True
VL = {"far": bpy.context.view_layer}; VL["far"].name = "far"
for n_ in ("mid", "side", "near"): VL[n_] = sc.view_layers.new(n_)
for n_, vl in VL.items():
    for other in COL:
        if other != n_: vl.layer_collection.children[other].indirect_only = True
    vl.cycles.use_denoising = True
im = sc.render.image_settings
try: im.media_type = "MULTI_LAYER_IMAGE"
except Exception: pass
im.file_format = "OPEN_EXR_MULTILAYER"; im.color_depth = "16"; im.exr_codec = "ZIP"
def render(name, layers, spp, sky=0, lamp=0, town=0, lit=(), shine=0):
    layers = [x for x in layers if x in LAYERS]
    if not layers: return
    t = time.time(); bg.inputs[1].default_value = sky; rake.energy = .42 * sky; rk.hide_render = not sky; star.energy = 3.0; so.hide_render = not shine; e.inputs[1].default_value = 900 * lamp
    for a in alleys: a.hide_render = not town
    for k, q in enumerate(WINDOWS): q["o"].color = (4.0 if k in lit else 0, 0, 0, 1)
    for n_, vl in VL.items(): vl.use = n_ in layers
    sc.render.use_border = not {"side", "near"} & set(layers); sc.render.use_crop_to_border = False
    sc.render.border_min_x, sc.render.border_max_x, sc.render.border_min_y, sc.render.border_max_y = 0, 1, 0, .5
    cy.samples = spp; sc.render.filepath = f"{OUT}-{name}.exr"; bpy.ops.render.render(write_still=True); print("PASS", name, round(time.time() - t), "s", flush=True)
if "sky" in PASSES: render("sky", ("far", "mid", "side", "near"), max(24, SPP // 2), sky=1)
if "lamp" in PASSES: render("lamp", ("side", "near"), SPP, lamp=1)
if "town" in PASSES: render("town", ("far", "mid"), SPP, town=1)
if "star" in PASSES: render("star", ("far", "mid", "side"), SPP, shine=1)
if "win" in PASSES:
    for g in range(3): render(f"win{g}", ("far", "mid"), SPP, lit={k for k in order if group[k] == g})
print("DONE", round(time.time() - T0), "s", flush=True)
