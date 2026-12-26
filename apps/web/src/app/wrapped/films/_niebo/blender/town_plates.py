# town_plates.py <render prefix> <out dir> [prefix of the lit windows]: the town's light as small pictures (square root of half the radiance).
import numpy as np, sys, os, json, subprocess, OpenImageIO as oiio
src, out = sys.argv[1:3]; tmp = os.path.join(os.path.dirname(os.path.abspath(src)), "png"); os.makedirs(tmp, exist_ok=True); os.makedirs(out, exist_ok=True)
def read(name):
    i = oiio.ImageInput.open(f"{src}-{name}.exr"); L = {}; k = 0
    while i.seek_subimage(k, 0):
        s = i.spec(); a = i.read_image(k, 0, 0, s.nchannels, "float"); full = np.zeros((s.full_height, s.full_width, s.nchannels), np.float32); full[s.y:s.y + s.height, s.x:s.x + s.width] = a
        for c, n in enumerate(s.channelnames): L[n] = full[..., c]
        k += 1
    return L
def rgb(L, l): return np.dstack([L[f"{l}.Combined.{c}"] for c in "RGB"])
def shrink(a): h, w = a.shape[0] // 2 * 2, a.shape[1] // 2 * 2; a = a[:h, :w]; return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
def fill(c, a):
    """Colour without coverage, continued behind the edges so that they stay clean."""
    if min(c.shape[:2]) < 4: return c / np.maximum(a, 1e-4)
    low = fill(shrink(c), shrink(a)); low = np.repeat(np.repeat(low, 2, 0), 2, 1); low = np.pad(low, ((0, c.shape[0] - low.shape[0]), (0, c.shape[1] - low.shape[1]), (0, 0)), mode="edge")
    k = np.clip(a * 1.6, 0, 1); return low * (1 - k) + c / np.maximum(a, 1e-3) * k
def save(name, a, *flags):
    a = (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8); a = a if a.ndim == 3 else a[..., None]; h, w, c = a.shape; f = f"{tmp}/{name}.png"
    o = oiio.ImageOutput.create(f); sp = oiio.ImageSpec(w, h, c, "uint8"); sp.attribute("oiio:UnassociatedAlpha", 1); o.open(f, sp); o.write_image(np.ascontiguousarray(a)); o.close()
    subprocess.run(["cwebp", "-quiet", "-m", "6", *flags, f, "-o", f"{out}/{name}.webp"], check=True); print(name, w, h, os.path.getsize(f"{out}/{name}.webp") // 1024, "KB")
def soften(c, knee=.3, top=1.15):
    """Inside the shade light falls off from the bulb to the rim, and keeps its colour."""
    m = c.max(-1); print("lamp", np.percentile(m[m > .5], (5, 25, 50, 75, 95, 100)).round(2)); y, x = np.nonzero(m > 20); cy, cx = y.mean(), x.mean(); y_, x_ = np.mgrid[0:c.shape[0], 0:c.shape[1]]; d = np.hypot(y_ - cy, x_ - cx); R = np.percentile(np.hypot(y - cy, x - cx), 99); print("shade", round(R / c.shape[0], 4), "at", round(cx / c.shape[1], 4), round(cy / c.shape[0], 4))
    n = np.where(m > knee, knee + (top - knee) * np.clip(np.log(np.maximum(m, knee) / knee) / np.log(900), 0, 1), m)
    n = np.where(d < R * 1.15, n * (.16 + .84 * np.exp(-(d / (R * .52)) ** 2)), n); return c * (n / np.maximum(m, 1e-6))[..., None]
S, T = read("sky"), read("town"); L = read("lamp") if os.path.exists(f"{src}-lamp.exr") else {k: v * 0 + 1e-4 for k, v in S.items()} # a rough bake has no lamp
has_lamp = os.path.exists(f"{src}-lamp.exr");
day = src; src = sys.argv[3] if len(sys.argv) > 3 else src; W = [read(f"win{g}") for g in range(3)]; src = day; H = S["far.Combined.A"].shape[0] // 2
code = lambda c: np.sqrt(np.clip(c, 0, 2) / 2); lum = lambda c: c @ np.array([.3, .5, .2])
for l, name in (("far", "town"), ("mid", "town-front")): # the front row alone, so that it can move before the rest
    a = S[f"{l}.Combined.A"][H:, :, None]; save(name, np.dstack([code(fill(rgb(S, l)[H:], a)), a]), "-q", "92", "-alpha_q", "90", "-exact")
for l in ("side", "near"):
    a = S[f"{l}.Combined.A"][..., None]; save(l, np.dstack([code(fill(rgb(S, l), a)), a]), "-q", "80", "-alpha_q", "80", "-exact")
    c = soften(rgb(L, l)) if l == "near" and has_lamp else rgb(L, l); save(f"{l}-lamp", code(fill(c, a) * (np.maximum(a, 0) > 0)), "-q", "84", "-sharp_yuv")
# Warm light: the town above, the front row below it in the same picture.
both = lambda x: [lum(rgb(x, l)[H:]) for l in ("far", "mid")]
save("town-alley", np.vstack([np.sqrt(np.clip(shrink(g[..., None]) if g.shape[1] > 1300 else g[..., None], 0, 4) / 4) for g in both(T)]), "-q", "80")
# The stars' light from their side, as a share of the sky's light on the same place: 1 on flat snow.
R = read("star"); parts = []; flat = None
for l in ("far", "mid"):
    a = S[f"{l}.Combined.A"][H:, :, None]; q = lum(fill(rgb(R, l)[H:], a)) / np.maximum(lum(fill(rgb(S, l)[H:], a)), 4e-3); snow = lum(fill(rgb(S, l)[H:], a)) > .5 * np.percentile(lum(rgb(S, l)[H:])[a[..., 0] > .9], 98); parts.append(q)
    if flat is None: flat = np.median(q[snow & (a[..., 0] > .9)]); print("star on the snow", flat, "all", np.percentile(q[a[..., 0] > .9] / flat, (5, 25, 50, 75, 95, 99)).round(2))
half_ = lambda g: shrink(g[..., None])[..., 0] if g.shape[1] > 1300 else g
save("town-star", np.vstack([np.sqrt(np.clip(half_(q / flat), 0, 4) / 4) for q in parts]), "-q", "82")
# Lit windows only stand in the middle of the town: that part, three groups side by side.
U0, U1 = .29, .73; w = S["far.Combined.A"].shape[1]; cut = slice(round(U0 * w), round(U1 * w)); light = [both(x) for x in W]
print("windows", [np.percentile(g[g > .01], (50, 90, 99, 100)).round(2) for q in light for g in q], "outside", [float(max(g[:, :cut.start].max(), g[:, cut.stop:].max())) for q in light for g in q])
save("town-windows", np.vstack([np.hstack([np.sqrt(np.clip(q[k][:, cut], 0, 4) / 4) for q in light]) for k in range(2)]), "-q", "86")
info = json.load(open(src + "-windows.json"))["windows"]; h, w = 256, 256; y, x = np.mgrid[0:h, 0:w]; u, v = U0 + (U1 - U0) * (x + .5) / w, .5 - (y + .5) / h * .5; who = []
for g in range(3):
    d = np.full((h, w), 9.); i = np.full((h, w), 255)
    for k, q in enumerate(info):
        if q["group"] == g: e = np.hypot(u - q["uv"][0], (v - q["uv"][1]) * 1.2); i = np.where(e < d, k, i); d = np.minimum(d, e)
    who.append(i)
save("town-who", np.dstack(who) / 255, "-lossless", "-exact")
print("all", sum(os.path.getsize(f"{out}/{x}") for x in os.listdir(out)) // 1024, "KB")
