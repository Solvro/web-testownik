# A narrow old street at night, seen from the snow under a street lamp.
# blender -b --python street.py -- <size> <samples> <out.exr>
# Fisheye (equidistant, 180 degrees) straight up. +Y is where the feet point.
import bpy, sys, math, random, json
from mathutils import Vector, noise, Matrix
argv = sys.argv[sys.argv.index("--") + 1:]
SIZE, SPP, OUT = int(argv[0]), int(argv[1]), argv[2]
R = random.Random(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
near = bpy.data.collections.new("near"); far = bpy.data.collections.new("far"); both = bpy.data.collections.new("both")
for c in (near, far, both): sc.collection.children.link(c)

def mat(name, color, rough=0.8, noise_scale=0, dark=0.6, bump=0.0, spec=0.3):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n = m.node_tree.nodes; l = m.node_tree.links; b = n["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = spec
    if noise_scale:
        tc = n.new("ShaderNodeTexCoord"); t = n.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = noise_scale; t.inputs["Detail"].default_value = 8
        l.new(tc.outputs["Object"], t.inputs["Vector"])
        r = n.new("ShaderNodeMapRange"); r.inputs[1].default_value = 0.3; r.inputs[2].default_value = 0.7; r.inputs[3].default_value = dark; r.inputs[4].default_value = 1.0
        l.new(t.outputs["Fac"], r.inputs[0])
        mx = n.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"; mx.inputs[0].default_value = 1
        mx.inputs[6].default_value = (*color, 1); l.new(r.outputs[0], mx.inputs[7]); l.new(mx.outputs[2], b.inputs["Base Color"])
        if bump:
            bp = n.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = 0.03
            l.new(t.outputs["Fac"], bp.inputs["Height"]); l.new(bp.outputs[0], b.inputs["Normal"])
    return m

SNOW = mat("snow", (0.82, 0.86, 0.92), 0.55, 14, 0.94, 0.35, 0.25)
b = SNOW.node_tree.nodes["Principled BSDF"]
b.inputs["Subsurface Weight"].default_value = 0.25; b.inputs["Subsurface Radius"].default_value = (0.05, 0.07, 0.10); b.inputs["Subsurface Scale"].default_value = 0.4
PLASTER = [mat(f"plaster{i}", c, 0.9, 1.7, 0.62, 0.25) for i, c in enumerate([(0.42, 0.30, 0.17), (0.36, 0.33, 0.29), (0.40, 0.22, 0.15), (0.30, 0.31, 0.27), (0.46, 0.38, 0.24)])]
BRICK = mat("brick", (0.22, 0.10, 0.07), 0.9, 6, 0.5, 0.5)
TRIM = mat("trim", (0.50, 0.46, 0.40), 0.8, 3, 0.75, 0.1)
TILE = mat("tile", (0.16, 0.07, 0.05), 0.8, 9, 0.5, 0.5)
WOOD = mat("frame", (0.36, 0.33, 0.28), 0.6)
GLASS = mat("glass", (0.01, 0.012, 0.016), 0.06, spec=0.9)
IRON = mat("iron", (0.03, 0.035, 0.035), 0.42, 20, 0.6, 0.15, 0.6)
ENAMEL = mat("enamel", (0.85, 0.84, 0.80), 0.35)
BARK = mat("bark", (0.07, 0.055, 0.045), 0.95, 22, 0.5, 0.8)

def mesh(name, verts, faces, m, col, smooth=False):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.validate(); me.update()
    o = bpy.data.objects.new(name, me); me.materials.append(m); col.objects.link(o)
    if smooth:
        for p in me.polygons: p.use_smooth = True
    return o

def box(x0, x1, y0, y1, z0, z1, m, col=far, bevel=0):
    v = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    o = mesh("box", v, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], m, col)
    if bevel:
        k = o.modifiers.new("b", "BEVEL"); k.width = bevel; k.segments = 2
    return o

def prof(u, k=6): return max(0.0, 1 - abs(2 * u - 1) ** k) ** 0.5

def pillow(a, b_, c, d, thick, nu=24, nv=16, seed=0, col=far, lip=0.0, rough=0.35, ku=10, kv=6):
    """Snow lying on the quad a b c d (a-b is the lower edge), rounded at its rims."""
    a, b_, c, d = map(Vector, (a, b_, c, d)); vs = []; fs = []
    down = ((a + b_) - (c + d)).normalized()
    for j in range(nv + 1):
        v = j / nv; v2 = 0.5 - 0.5 * math.cos(math.pi * v)
        for i in range(nu + 1):
            u = i / nu
            p = a.lerp(b_, u).lerp(d.lerp(c, u), v2)
            n1 = noise.noise((p * 0.55) + Vector((seed, 0, 0))); n2 = noise.noise((p * 1.9) + Vector((0, seed, 0)))
            edge = prof(u, ku) * prof(v2, kv)
            h = thick * edge * (1 + rough * n1 + 0.45 * rough * n2)
            q = p + Vector((0, 0, h))
            if lip: # sags over the lower edge
                w = max(0, 1 - v2 * 7); wob = 0.6 + 0.8 * noise.noise(Vector((p.x * 0.9 + seed, p.y * 0.9, 3)))
                q += down * lip * w * edge * wob * 0.8 + Vector((0, 0, -0.35 * lip * w * w * edge * wob))
            vs.append(q)
    for j in range(nv):
        for i in range(nu):
            k = j * (nu + 1) + i; fs.append((k, k + 1, k + nu + 2, k + nu + 1))
    n = len(vs) # closed below
    ring = [i for i in range(nu + 1)] + [j * (nu + 1) + nu for j in range(1, nv + 1)] + [nv * (nu + 1) + i for i in range(nu - 1, -1, -1)] + [j * (nu + 1) for j in range(nv - 1, 0, -1)]
    fs.append(tuple(reversed(ring)))
    o = mesh("snow", vs, fs, SNOW, col, True)
    return o

windows = []
def window(side, x, y, z, w, h, arched=False):
    s = side
    # recess, frame, glass, sill with snow
    box(min(x, x + s * 0.16), max(x, x + s * 0.16), y - w / 2, y + w / 2, z, z + h, GLASS)
    windows.append([x, y, z, w, h])
    t = 0.05; e = -s * 0.012
    for yy in (y - w / 2, y + w / 2 - t, y - t / 2): box(min(x + e, x + s * .1), max(x + e, x + s * .1), yy, yy + t, z, z + h, WOOD)
    for zz in (z, z + h - t, z + h * 0.62): box(min(x + e, x + s * .1), max(x + e, x + s * .1), y - w / 2, y + w / 2, zz, zz + t, WOOD)
    f = -s * 0.07 # surround
    for yy in (y - w / 2 - 0.14, y + w / 2): box(min(x, x + f), max(x, x + f), yy, yy + 0.14, z - 0.05, z + h + 0.1, TRIM)
    box(min(x, x + f * 1.7), max(x, x + f * 1.7), y - w / 2 - 0.2, y + w / 2 + 0.2, z + h + 0.1, z + h + 0.24, TRIM)
    o = -s * 0.2
    box(min(x, x + o), max(x, x + o), y - w / 2 - 0.16, y + w / 2 + 0.16, z - 0.12, z - 0.04, TRIM)
    pillow((x + o * 1.06, y - w / 2 - .17, z - .05), (x + o * 1.06, y + w / 2 + .17, z - .05), (x + s * .02, y + w / 2 + .17, z - .05), (x + s * .02, y - w / 2 - .17, z - .05), R.uniform(.09, .16), 14, 6, R.random() * 99, kv=4)
    pillow((x + f * 1.75, y - w / 2 - .2, z + h + .24), (x + f * 1.75, y + w / 2 + .2, z + h + .24), (x + s * .01, y + w / 2 + .2, z + h + .24), (x + s * .01, y - w / 2 - .2, z + h + .24), R.uniform(.05, .09), 14, 5, R.random() * 99, kv=4)

def chimney(x, y, z0, z1, w=0.55, d=0.8):
    box(x - w / 2, x + w / 2, y - d / 2, y + d / 2, z0, z1, BRICK)
    box(x - w / 2 - .07, x + w / 2 + .07, y - d / 2 - .07, y + d / 2 + .07, z1 - .18, z1, BRICK)
    pillow((x - w / 2 - .08, y - d / 2 - .08, z1), (x + w / 2 + .08, y - d / 2 - .08, z1), (x + w / 2 + .08, y + d / 2 + .08, z1), (x - w / 2 - .08, y + d / 2 + .08, z1), R.uniform(.22, .36), 12, 12, R.random() * 99, ku=4, kv=4)

def house(side, y0, w, eave, pitch, kind, m, storeys):
    s = side; x = s * (4.35 + R.uniform(-.15, .25)); depth = 9.0
    xs = sorted((x, x + s * depth)); y1 = y0 + w; t = math.tan(math.radians(pitch))
    box(xs[0], xs[1], y0, y1, 0, eave, m)
    # cornice
    for k, (o, z) in enumerate(((.10, .55), (.20, .32), (.30, .12))): box(min(x - s * o, x), max(x - s * o, x), y0, y1, eave - z, eave - z + .17, TRIM)
    n = max(2, round(w / 2.1)); floor = (eave - 0.9) / storeys
    for f in range(storeys):
        for i in range(n):
            window(s, x, y0 + (i + .5) * w / n, 1.0 + f * floor, 1.0, min(1.65, floor * .58))
    if kind == "eave":
        ridge = eave + t * depth / 2; xr = x + s * depth / 2; xo = x - s * .38; zo = eave - .38 * t * .25
        v = [(xo, y0 - .1, eave), (xo, y1 + .1, eave), (xr, y1 + .1, ridge), (xr, y0 - .1, ridge), (x + s * depth, y0 - .1, eave), (x + s * depth, y1 + .1, eave)]
        mesh("roof", v, [(0, 1, 2, 3), (3, 2, 5, 4), (0, 3, 4), (1, 5, 2), (0, 4, 5, 1)], TILE, far)
        pillow((xo, y0 - .14, eave + .02), (xo, y1 + .14, eave + .02), (xr, y1 + .14, ridge + .02), (xr, y0 - .14, ridge + .02), R.uniform(.34, .5), int(w * 9), 40, R.random() * 99, lip=.3, kv=12, ku=26)
        for i in range(max(1, n - 2)): # dormers
            yy = y0 + w * (i + 1) / (max(1, n - 2) + 1); zz = eave + .75; dx = .75 / t; xx = x + s * (dx * .55); ww = .72
            box(min(xx, xx + s * 2.4), max(xx, xx + s * 2.4), yy - ww, yy + ww, zz, zz + 1.35, m)
            window(s, xx, yy, zz + .2, .85, 1.0)
            top = zz + 1.35; pk = top + .85
            mesh("dormer", [(xx - s * .2, yy - ww - .15, top - .05), (xx - s * .2, yy, pk), (xx - s * .2, yy + ww + .15, top - .05), (xx + s * 3, yy - ww - .15, top - .05), (xx + s * 3, yy, pk), (xx + s * 3, yy + ww + .15, top - .05)], [(0, 1, 4, 3), (1, 2, 5, 4), (0, 2, 1), (0, 3, 5, 2)], TRIM, far)
            for q in (-1, 1): pillow((xx - s * .24, yy + q * (ww + .2), top - .08), (xx + s * 3, yy + q * (ww + .2), top - .08), (xx + s * 3, yy - q * .04, pk + .02), (xx - s * .24, yy - q * .04, pk + .02), R.uniform(.2, .28), 24, 12, R.random() * 99, lip=.1, kv=8)
        chimney(xr + s * .2, y0 + w * R.uniform(.12, .3), ridge - 1, ridge + R.uniform(1.2, 1.8))
        if w > 6: chimney(xr - s * .7, y0 + w * R.uniform(.7, .88), ridge - 1.6, ridge + R.uniform(.8, 1.3), .5, 1.2)
    else:
        ridge = eave + t * w / 2; ym = y0 + w / 2; xb = x + s * depth
        mesh("gable", [(x, y0, eave), (x, y1, eave), (x, ym, ridge), (xb, y0, eave), (xb, y1, eave), (xb, ym, ridge)], [(0, 1, 2), (3, 5, 4), (0, 2, 5, 3), (1, 4, 5, 2)], m, far)
        # stepped or raked parapet with snow
        steps = 5 if kind == "step" else 0
        if steps:
            for i in range(steps):
                za = eave + (ridge - eave) * i / steps; zb = eave + (ridge - eave) * (i + 1) / steps + .45
                ya = y0 + (w / 2) * i / steps; yb = y1 - (w / 2) * i / steps
                box(min(x - s * .06, x + s * .34), max(x - s * .06, x + s * .34), ya, yb, za, zb, m)
                yn = y0 + (w / 2) * (i + 1) / steps
                for (p, q) in (((ya, yn), (y1 - (w / 2) * (i + 1) / steps, yb)) if i < steps - 1 else ((ya, yb),)):
                    box(min(x - s * .12, x + s * .4), max(x - s * .12, x + s * .4), p - .04, q + .04, zb, zb + .07, TRIM)
                    pillow((x - s * .14, p - .06, zb + .07), (x - s * .14, q + .06, zb + .07), (x + s * .42, q + .06, zb + .07), (x + s * .42, p - .06, zb + .07), R.uniform(.2, .32), 16, 10, R.random() * 99, ku=4, kv=4)
        for q, ya in ((-1, y0), (1, y1)):
            pillow((x + s * (.36 if steps else -.25), ya + q * .3, eave - .3 * t + .02), (xb, ya + q * .3, eave - .3 * t + .02), (xb, ym - q * .03, ridge + .02), (x + s * (.36 if steps else -.25), ym - q * .03, ridge + .02), R.uniform(.32, .46), 50, 40, R.random() * 99, lip=.28, kv=12, ku=24)
        for i in range(2 if w > 5.5 else 1):
            window(s, x, ym + (0 if w <= 5.5 else (i - .5) * 1.9), eave + .6, .95, 1.45)
        window(s, x, ym, eave + (ridge - eave) * .52, .75, 1.05)
        chimney(x + s * 2.4, ym + R.choice((-1, 1)) * w * .2, eave + 1, ridge + R.uniform(.3, .9))

def row(side, plan):
    y = plan[0]
    for w, eave, pitch, kind, m, st in plan[1]:
        house(side, y, w, eave, pitch, kind, m, st); y += w + .02
P = PLASTER
row(-1, (-13, [(7.4, 6.2, 52, "eave", P[1], 2), (6.0, 7.4, 56, "step", P[2], 2), (8.0, 6.0, 53, "eave", P[0], 2), (5.6, 7.6, 58, "step", P[4], 2), (7.6, 6.6, 54, "eave", P[3], 2), (6.0, 7.8, 55, "gable", P[2], 2), (8.4, 6.4, 52, "eave", P[1], 2), (6.6, 8.2, 57, "step", P[0], 2), (9, 7.2, 52, "eave", P[4], 2)]))
row(1, (-15, [(8.0, 6.4, 53, "eave", P[4], 2), (6.2, 7.6, 56, "gable", P[3], 2), (7.0, 6.2, 54, "eave", P[2], 2), (6.0, 8.0, 57, "step", P[1], 2), (5.4, 6.8, 58, "gable", P[0], 2), (8.6, 6.3, 53, "eave", P[4], 2), (6.2, 8.4, 56, "step", P[3], 2), (7.4, 6.6, 53, "eave", P[2], 2), (8, 7.4, 55, "gable", P[1], 2)]))

# A church tower closes the street.
tx, ty, tw, th = -2.6, 62, 3.1, 25
box(tx - tw, tx + tw, ty - tw, ty + tw, 0, th, BRICK)
for z in (9, 17, 24.4): box(tx - tw - .3, tx + tw + .3, ty - tw - .3, ty + tw + .3, z, z + .5, TRIM)
for z in (11, 19):
    for dx in (-1.3, 1.3): box(tx + dx - .5, tx + dx + .5, ty - tw - .1, ty - tw + .2, z, z + 3.6, GLASS)
ap = 21
base = [(tx + (tw + .5) * math.cos(math.pi / 8 + i * math.pi / 4) * 1.05, ty + (tw + .5) * math.sin(math.pi / 8 + i * math.pi / 4) * 1.05, th + .1) for i in range(8)]
mesh("spire", base + [(tx, ty, th + ap)], [(i, (i + 1) % 8, 8) for i in range(8)], TILE, far)
for i in range(8): pillow(base[i], base[(i + 1) % 8], (tx, ty, th + ap), (tx, ty, th + ap), .28, 10, 30, i * 9, ku=8, kv=10)

# ground, with banks
vs, fs, N = [], [], 90
for j in range(N + 1):
    for i in range(N + 1):
        x, y = -7 + 14 * i / N, -20 + 90 * j / N
        vs.append((x, y, .1 * noise.noise(Vector((x * .5, y * .5, 0))) + .4 * math.exp(-((abs(x) - 4.6) / .7) ** 2) - (.25 if math.hypot(x, y) < .8 else 0)))
for j in range(N):
    for i in range(N): k = j * (N + 1) + i; fs.append((k, k + 1, k + N + 2, k + N + 1))
mesh("ground", vs, fs, SNOW, both, True)

# ---- the lamp: a post, a swan neck and an enamel shade
def tube(points, radii, m, col, res=10, name="tube"):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = 1; cu.bevel_resolution = res // 3; cu.use_fill_caps = True
    sp = cu.splines.new("POLY"); sp.points.add(len(points) - 1)
    for p, q, r in zip(sp.points, points, radii): p.co = (*q, 1); p.radius = r
    sp.use_smooth = True
    o = bpy.data.objects.new(name, cu); cu.materials.append(m); col.objects.link(o); return o
def lathe(profile, center, m, col, n=64):
    vs = []; fs = []
    for r, z in profile:
        for i in range(n): a = 2 * math.pi * i / n; vs.append((center[0] + r * math.cos(a), center[1] + r * math.sin(a), center[2] + z))
    for j in range(len(profile) - 1):
        for i in range(n): fs.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    return mesh("lathe", vs, fs, m, col, True)
POST = Vector((1.12, 3.0, 0)); HEAD = Vector((0.60, 2.0, 4.40))
d = HEAD - POST; d.z = 0; L = d.length; d.normalize()
H = 4.62
tube([POST + Vector((0, 0, z)) for z in (0, .5, .9, 1, 2, 3, 4, H)], [.10, .10, .085, .06, .056, .052, .048, .045], IRON, near)
for z, r in ((.95, .1), (3.6, .065), (H - .02, .062)): lathe([(.0, -.05), (r, -.05), (r * 1.15, 0), (r, .05), (0, .05)], POST + Vector((0, 0, z)), IRON, near, 24)
arc = []
for i in range(25):
    a = math.pi * i / 24; rr = L / 2
    arc.append(POST + d * (rr - rr * math.cos(a)) + Vector((0, 0, H + rr * .95 * math.sin(a) - (max(0, i - 18) / 6) * 0)))
end = HEAD + Vector((0, 0, .16)); arc.append(end)
tube(arc, [.03] * len(arc), IRON, near)
# scroll
sc_ = []
for i in range(40):
    a = i / 39 * 2.2 * math.pi; r = .20 * (1 - i / 52)
    sc_.append(POST + d * (.03 + .21 - r * math.cos(a)) + Vector((0, 0, H - .32 + r * math.sin(a))))
tube(sc_, [.012] * 40, IRON, near)
lathe([(.0, .20), (.05, .20), (.055, .10), (.09, .08), (.11, .03), (.235, -.075), (.24, -.085), (.235, -.09)], HEAD, IRON, near)
lathe([(.235, -.09), (.228, -.083), (.105, .02), (.085, .06), (0, .07)], HEAD, ENAMEL, near)
bulb = lathe([(0, -.13), (.03, -.125), (.052, -.10), (.06, -.07), (.05, -.03), (.03, .01), (.025, .05)], HEAD, IRON, near, 32)
em = bpy.data.materials.new("bulb"); em.use_nodes = True; nt = em.node_tree; nt.nodes.clear()
e = nt.nodes.new("ShaderNodeEmission"); e.inputs[0].default_value = (1.0, .60, .27, 1); e.inputs[1].default_value = 900; o = nt.nodes.new("ShaderNodeOutputMaterial"); nt.links.new(e.outputs[0], o.inputs[0])
bulb.data.materials[0] = em
# snow on the shade and the neck
n = 64; vs = []; fs = []
prf = [(.246, -.075), (.253, -.04), (.24, .02), (.205, .075), (.155, .12), (.10, .155), (.06, .17), (.045, .165)]
for r, z in prf:
    for i in range(n):
        a = 2 * math.pi * i / n; w = 1 + .16 * noise.noise(Vector((math.cos(a) * 1.7, math.sin(a) * 1.7, z * 3)))
        vs.append((HEAD.x + r * math.cos(a) * (1 + .03 * (w - 1)), HEAD.y + r * math.sin(a) * (1 + .03 * (w - 1)), HEAD.z + (z + .075) * w - .075))
for j in range(len(prf) - 1):
    for i in range(n): fs.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
mesh("shadesnow", vs, fs, SNOW, near, True)
top = [p + Vector((0, 0, .035)) for p in arc[3:20]]
tube(top, [.012 + .03 * math.sin(math.pi * i / 16) ** .5 for i in range(17)], SNOW, near)
lathe([(0, .16), (.03, .15), (.06, .10), (.07, .05), (.05, .03)], POST + Vector((0, 0, H + .0)), SNOW, near, 24)

# ---- a bare tree to the left, snow on every branch
wood = []; snow = []
def grow(p, dr, r, length, depth, rng):
    pts = [p]; rs = [r]; n = 7
    for i in range(n):
        dr = (dr + Vector((rng.gauss(0, .13), rng.gauss(0, .13), rng.gauss(.03, .09)))).normalized()
        p = p + dr * length / n; pts.append(p); rs.append(r * (1 - .42 * (i + 1) / n))
        if depth < 5 and i > 0 and rng.random() < (.36 if depth else .62):
            ax = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, .5))).cross(dr).normalized()
            k = Matrix.Rotation(rng.uniform(.5, 1.05), 3, ax) @ dr
            grow(p, k, rs[-1] * rng.uniform(.5, .72), length * rng.uniform(.52, .78), depth + 1, rng)
    if depth >= 5: rs = [b_ * (1 - (i / n) ** 1.5 * .85) for i, b_ in enumerate(rs)]
    wood.append((pts, rs)); snow.append((pts, rs, depth))
    if depth < 5:
        for _ in range(2):
            ax = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, .5))).cross(dr).normalized()
            grow(p, Matrix.Rotation(rng.uniform(.25, .6), 3, ax) @ dr, rs[-1] * .8, length * rng.uniform(.6, .8), depth + 1, rng)
grow(Vector((-2.75, 1.9, 0)), Vector((.16, -.02, 1)), .10, 2.5, 0, random.Random(int(argv[3]) if len(argv) > 3 else 21))
print("branches", len(wood))
def fine(pts, rs, k=3):   # more points, so that snow can lie in clumps
    P, Q = [], []
    for i in range(len(pts) - 1):
        for j in range(k): P.append(pts[i].lerp(pts[i + 1], j / k)); Q.append(rs[i] + (rs[i + 1] - rs[i]) * j / k)
    return P + [pts[-1]], Q + [rs[-1]]
def curves(items, m, name, f):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = 1; cu.bevel_resolution = 1; cu.use_fill_caps = True
    for it in items:
        q = f(*it)
        if not q: continue
        sp = cu.splines.new("POLY"); sp.points.add(len(q) - 1); sp.use_smooth = True
        for a, (co, r) in zip(sp.points, q): a.co = (*co, 1); a.radius = r
    o = bpy.data.objects.new(name, cu); cu.materials.append(m); near.objects.link(o)
curves(wood, BARK, "wood", lambda p, r: [(a, max(.0014, b)) for a, b in zip(p, r)])
def snowon(p, r, depth):
    p, r = fine(p, r, 5); out = []; n = len(p)
    for i, (a, b_) in enumerate(zip(p, r)):
        t_ = (p[min(i + 1, n - 1)] - p[max(i - 1, 0)]).normalized(); flat = max(0, 1 - t_.z ** 2) ** 1.3
        lump = max(0, noise.noise(a * 11) + .25) * .8 + .7 * max(0, noise.noise(a * 31 + Vector((9, 0, 0))) + .15)
        end = min(1, (n - 1 - i) / 6 + (.05 if depth >= 5 else .6)) * min(1, i / 3 + .6)
        s = max(.0006, min(.05, .009 + .60 * b_) * (.52 + .75 * lump) * flat * end); out.append((a + Vector((0, 0, max(.002, b_) * .6 + s * .75)), s))
    return out
curves(snow, SNOW, "branchsnow", snowon)

# ---- light: the lamp and the sky, kept apart
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes["Background"]
bg.inputs[0].default_value = (.36, .50, 1.0, 1); bg.inputs[1].default_value = 1.0
cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co
co.location = (0, 0, .25); co.rotation_euler = (math.pi, 0, 0)
cam.type = "PANO"; cam.panorama_type = "FISHEYE_EQUIDISTANT"; cam.fisheye_fov = math.pi; cam.clip_start = .01
sc.render.engine = "CYCLES"; sc.render.resolution_x = sc.render.resolution_y = SIZE; sc.render.film_transparent = True
cy = sc.cycles; cy.samples = SPP; cy.use_adaptive_sampling = True; cy.adaptive_threshold = .02; cy.max_bounces = 5; cy.use_denoising = True; cy.denoiser = "OPENIMAGEDENOISE"; cy.sample_clamp_indirect = 8
cy.caustics_reflective = False; cy.caustics_refractive = False
pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices()
for dv in pr.devices: dv.use = dv.type == "METAL"
cy.device = "GPU"
# two layers, so that the lamp can pass by faster than the houses
v0 = bpy.context.view_layer; v0.name = "far"; v1 = sc.view_layers.new("near")
def lc(vl, name): return vl.layer_collection.children[name]
for vl, hide in ((v0, "near"), (v1, "far")):
    lc(vl, hide).indirect_only = True; lc(vl, "both").indirect_only = True
    vl.cycles.use_denoising = True
im = sc.render.image_settings
try: im.media_type = "MULTI_LAYER_IMAGE"
except Exception: pass
im.file_format = "OPEN_EXR_MULTILAYER"; im.color_depth = "16"; im.exr_codec = "ZIP"
json.dump(windows, open(OUT.replace(".exr", "-windows.json"), "w"))
for what in ("lamp", "sky"):   # each light alone, so that both come out clean
    e.inputs[1].default_value = 900 if what == "lamp" else 0
    bg.inputs[1].default_value = 0 if what == "lamp" else 1
    cy.samples = SPP if what == "lamp" else max(16, SPP // 3)
    sc.render.filepath = OUT.replace(".exr", f"-{what}.exr"); bpy.ops.render.render(write_still=True)
print("DONE")
