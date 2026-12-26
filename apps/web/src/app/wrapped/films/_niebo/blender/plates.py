# plates.py <render prefix> <out dir>: the street's light as small pictures (square root of radiance).
import numpy as np, sys, os, subprocess, OpenImageIO as oiio
src, out = sys.argv[1:3]; q = sys.argv[3] if len(sys.argv) > 3 else "82"; tmp = os.path.join(os.path.dirname(src), "png"); os.makedirs(tmp, exist_ok=True); os.makedirs(out, exist_ok=True)
def read(name):
    i = oiio.ImageInput.open(name); L = {}; k = 0
    while i.seek_subimage(k, 0):
        s = i.spec(); a = i.read_image(k, 0, 0, s.nchannels, "float")
        for c, n in enumerate(s.channelnames): L[n] = a[..., c]
        k += 1
    return L
if os.path.exists(src+"-lamp.exr"):
    A, B = read(src+"-lamp.exr"), read(src+"-sky.exr"); c3 = lambda L, l, g: np.dstack([L[f"{l}.Combined.{c}"] for c in "RGB"])
else:
    A = B = read(src+".exr"); c3 = lambda L, l, g: np.dstack([L[f"{l}.Combined_{g}.{c}"] for c in "RGB"])
def half(a): return (a[0::2, 0::2]+a[1::2, 0::2]+a[0::2, 1::2]+a[1::2, 1::2])/4
def png(name, a, quality=q, extra=()):
    a = (np.clip(a, 0, 1)*255+.5).astype(np.uint8); h, w, c = a.shape; f = f"{tmp}/{name}.png"
    o = oiio.ImageOutput.create(f); sp = oiio.ImageSpec(w, h, c, "uint8"); sp.attribute("oiio:UnassociatedAlpha", 1); o.open(f, sp); o.write_image(a); o.close()
    subprocess.run(["cwebp", "-quiet", "-m", "6", "-q", quality, "-alpha_q", "60", "-exact", *extra, f, "-o", f"{out}/{name}.webp"], check=True)
    print(name, w, os.path.getsize(f"{out}/{name}.webp")//1024, "KB")
al = lambda l: A[f"{l}.Combined.A"][..., None]
far, sky, near, nsky = c3(A, "far", "lamp"), c3(B, "far", "sky"), c3(A, "near", "lamp"), c3(B, "near", "sky")
print("percentiles far", np.percentile(far, (50, 90, 99, 99.9)), "sky", np.percentile(sky, (50, 90, 99)), "near", np.percentile(near, (99, 99.9, 100)))
small = lambda a: half(a) if a.shape[0] > 1100 else a
png("far-lamp", np.dstack([np.sqrt(np.clip(far, 0, 1)), al("far")]))
png("far-sky", np.sqrt(np.clip(small(sky), 0, 1)), "78")
png("near-lamp", np.dstack([np.sqrt(np.clip(near, 0, 2)/2), al("near")]), "88")
png("near-sky", np.sqrt(np.clip(small(nsky), 0, 1)), "78")
L = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lens")
subprocess.run(["cwebp", "-quiet", "-m", "6", "-q", "90", f"{L}/psf.png", "-o", f"{out}/psf.webp"], check=True); subprocess.run(["cwebp", "-quiet", "-q", "85", f"{L}/bokeh.png", "-o", f"{out}/bokeh.webp"], check=True)
print("all", sum(os.path.getsize(f"{out}/{x}") for x in os.listdir(out))//1024, "KB")
