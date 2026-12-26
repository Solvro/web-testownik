# rooms.py : the rooms behind the large windows as the film shows them, without a render
import re, math, random, numpy as np, OpenImageIO as oiio
s = open("town.py").read()
a = s.index("def pn("); b = s.index("BUILD ="); c = s.index("ROOMS ="); d = s.index("def pane(x")
exec(s[a:b] + s[c:d]); X, Z = np.meshgrid(np.linspace(-1, 1, 160), np.linspace(1, 0, 256)); row = []
for i in range(12):
    g = room(X, Z)[::-1] if False else room(X, Z); shown = 4 * g / (1 + 3 * g); shown[:, 78:82] = 0; shown[88:94] = 0
    small = shown.reshape(32, 8, 20, 8).mean((1, 3)); one = np.vstack([shown, np.repeat(np.repeat(small, 8, 0), 8, 1)]); v = one[..., None] * np.array([1.0, .72, .36]) * .9
    v = np.clip(v * (2.51 * v + .03) / (v * (2.43 * v + .59) + .14), 0, 1) ** (1 / 2.2); row.append(np.pad(v, ((4, 4), (6, 6), (0, 0))))
p = (np.hstack(row) * 255).astype(np.uint8); o = oiio.ImageOutput.create("cap/k/rooms.png"); o.open("cap/k/rooms.png", oiio.ImageSpec(p.shape[1], p.shape[0], 3, "uint8")); o.write_image(np.ascontiguousarray(p)); o.close(); print(p.shape)
