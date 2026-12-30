# Packs the avatars made by people.py: one sheet of their drawings and one file of shapes, joints and motions.
#   python -I pipeline/town/people_sheet.py <raw> <work> <out>
# Out: <out>/people.bin, <out>/people.webp and <out>/people.txt (the licence of the models).
import json, os, sys
from multiprocessing import Pool
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

BODY, HEAD, HAIR = 0, 1, 2
CW, CH, COLS = 768, 512, 5
CELL = {BODY: (0, 0, 512, 512), HEAD: (512, 0, 256, 256), HAIR: (512, 256, 256, 256)}
CHEST, LEGS, HANDS, SKULL = {1, 2, 3, 4, 6, 7, 8, 10, 11, 12}, {0, 14, 15, 18, 19}, {9, 13}, 5
# Who is who: kind of person, hair (dark, brown, grey) and how strong its own colour stays.
CAST = [('Male_Adult_01', 'man', 'dark'), ('Male_Adult_02', 'man', 'dark'), ('Male_Adult_08', 'man', 'dark'), ('Male_Adult_09', 'man', None), ('Male_Adult_10', 'man', None), ('Male_Adult_20', 'man', 'dark'),
        ('Business_Male_02', 'suit', None), ('Business_Male_03', 'suit', None), ('Business_Male_06', 'suit', None), ('Male_Adult_03', 'oldman', None), ('Male_Adult_14', 'oldman', 'grey'),
        ('Female_Adult_02', 'woman', 'dark'), ('Female_Adult_05', 'woman', None), ('Female_Adult_08', 'woman', 'dark'), ('Female_Adult_09', 'woman', 'dark'), ('Female_Adult_12', 'woman', 'brown'), ('Female_Adult_14', 'woman', 'brown'), ('Business_Female_04', 'woman', 'dark'),
        ('Business_Female_02', 'oldwoman', 'grey'), ('Business_Female_03', 'oldwoman', 'dark'), ('Male_Child_01', 'boy', 'dark'), ('Female_Child_01', 'girl', 'dark')]
BARE = {'Male_Adult_01', 'Male_Adult_09', 'Female_Adult_08'}          # short sleeves
SHADE = {'dark': ((1., .80, .69), .020), 'brown': ((1., .72, .54), .036), 'grey': ((1., .98, .94), .20)}


def linear(a): a = a.astype(np.float32) / 255; return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)
def srgb(a): a = np.clip(a, 0, 1); return np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)
def lum(a): return a[..., 0] * .2126 + a[..., 1] * .7152 + a[..., 2] * .0722
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def cover(uv, tris, n):
    im = Image.new('L', (n, n)); d = ImageDraw.Draw(im); p = np.stack([uv[:, 0] * n, (1 - uv[:, 1]) * n], 1)
    for t in tris: d.polygon([tuple(p[i]) for i in t], fill=255)
    return np.array(im) > 0


def paint(uv, tris, value, n):
    # A value per corner spread over the drawing: flat per triangle is enough for masks.
    im = Image.new('F', (n, n)); d = ImageDraw.Draw(im); p = np.stack([uv[:, 0] * n, (1 - uv[:, 1]) * n], 1)
    for t in tris: d.polygon([tuple(p[i]) for i in t], fill=float(value[t].mean()))
    return np.array(im)


def islands(tris, n):
    up = np.arange(n)
    def root(i):
        while up[i] != i: up[i] = up[up[i]]; i = up[i]
        return i
    for a, b, c in tris: up[root(a)] = root(b); up[root(b)] = root(c)
    return np.array([root(i) for i in range(n)])


def spread(img, mask):
    # Colour runs on past the edge of each piece, so that nothing dark creeps in when it is seen small.
    m = nd.binary_erosion(mask, iterations=2) if mask.mean() < .97 else mask
    if not m.any(): return img
    _, (iy, ix) = nd.distance_transform_edt(~m, return_indices=True); return img[iy, ix]


def avatar(job):
    raw, work, name, folk, hair = job; z = np.load(os.path.join(work, name + '.npz')); mats = [str(m) for m in z['mats']]; what = np.array([HAIR if 'opacity' in m else HEAD if 'head' in m else BODY for m in mats]); code = mats[0].split('_')[0]
    P, U, W, I = z['p0'], z['u0'], z['w0'], z['i0']; K = what[z['k0']]; kt = K[I[:, 0]]; cell = np.zeros((CH, CW, 4), np.float32); cell[..., 3] = 1; dress = 0; notes = []
    if (np.abs(U - .5) > .5005).any(): notes.append('uv outside 0..1')
    for part in (BODY, HEAD, HAIR):
        t = I[kt == part]; x, y, w, h = CELL[part]
        if not len(t): continue
        file = os.path.join(raw, name, code + {BODY: '_body', HEAD: '_head', HAIR: '_opacity'}[part] + '_color.tga'); im = Image.open(file); n = 1024; im = im.convert('RGBA' if part == HAIR else 'RGB').resize((n, n), Image.BOX, reducing_gap=None); a = np.array(im); alpha = a[..., 3].astype(np.float32) / 255 if part == HAIR else None
        c = linear(a[..., :3]); mask = cover(U, t, n); flag = np.ones((n, n), np.float32)
        if part == HAIR:
            solid = mask & (alpha > .35)
            if hair and solid.any(): tone, goal = SHADE[hair]; l = lum(c); m = l[solid].mean(); g = np.clip(l / m, 0, 5) ** .8; c = np.stack([np.array(tone, np.float32)[i] * g * goal for i in range(3)], 2)
            c = spread(c, solid if solid.any() else mask); flag = np.where(mask, alpha, 0)
        elif part == HEAD:
            pos = P - z['bindP'][SKULL]; Y = paint(U, t, pos[:, 1], n); Z = paint(U, t, pos[:, 2], n); X = paint(U, t, np.abs(pos[:, 0]), n); s = z['height'] / 1.8; l = lum(c)
            cheek = mask & (np.abs(Y - .035 * s) < .02) & (Z > .05 * s) & (X > .025) & (X < .06); skin = np.median(c[cheek], 0) if cheek.any() else np.array([.5, .3, .2]); ls = lum(skin)
            if hair:
                # Hair: anything on top or behind that is not coloured like the cheeks.
                top = np.clip(step(.105 * s, .15 * s, Y) + step(-.02 * s, -.06 * s, Z) * step(-.02, .03, Y) + step(.055, .066, X) * step(.05 * s, .09 * s, Y) * step(.05, .0, Z), 0, 1); chroma = c / np.maximum(c.sum(2, keepdims=True), 1e-4); cs = skin / skin.sum(); far = np.abs(chroma - cs).sum(2)
                like = step(.62, .95, l / ls) * step(.16, .05, far); h_ = np.clip(top * (1 - like * .97), 0, 1); free = step(.55, .3, l / ls) * step(.0, .04, .105 * s - Y + 1) * (step(.045, .065, X) + step(.0, -.02, Z)); h_ = np.clip(np.maximum(h_, free * step(-.12, -.05, Y)), 0, 1)
                # Loose tails and buns are drawn apart from the head.
                comp = islands(t, len(P)); eye = lambda i: U[i, 0] < .36 and U[i, 1] < .16; face = {comp[i] for q in t for i in q if .02 < pos[i, 1] < .06 and pos[i, 2] > .06 and not eye(i)}; loose = [q for q in t if comp[q[0]] not in face and not eye(q[0])]; h_ = np.where(cover(U, loose, n), 1, h_) if loose else h_; h_ = nd.gaussian_filter(h_.astype(np.float32), 1.6); tone, goal = SHADE[hair]; sel = mask & (h_ > .6); m = l[sel].mean() if sel.any() else .1; g = np.clip(l / m, 0, 5) ** .8; col = np.stack([np.array(tone, np.float32)[i] * g * goal for i in range(3)], 2); c = c * (1 - h_[..., None]) + col * h_[..., None]; notes.append('hair %.0f%%' % (100 * sel.sum() / mask.sum()))
            # Dark brown eyes. The eyeball sits by itself at the foot of the drawing.
            yy, xx = np.mgrid[0:n, 0:n] / n; ball = (xx > .19) & (xx < .345) & (yy > .85); l = lum(c); grey = step(.55, .3, l) * step(.35, .2, (c.max(2) - c.min(2)) / np.maximum(c.max(2), .02)) * ball; iris = nd.gaussian_filter(nd.grey_closing(grey.astype(np.float32), 5), 1.2); c = c * (1 - iris[..., None]) + np.stack([.050 * l / .16, .024 * l / .16, .012 * l / .16], 2) * iris[..., None]
            c = spread(c, mask)
        else:
            # The upper garment may be dyed: its pieces of the drawing, less any skin in them.
            comp = islands(I, len(P)); low = np.argmax(W, 1); area = {}
            for tri in t:
                d, f = U[tri[1]] - U[tri[0]], U[tri[2]] - U[tri[0]]; q = abs(d[0] * f[1] - d[1] * f[0]); k = comp[tri[0]]; g = low[tri]; e = area.setdefault(k, np.zeros(3)); e[0] += q * sum(int(b) in CHEST for b in g); e[1] += q * sum(int(b) in LEGS for b in g); e[2] += q * sum(int(b) in HANDS for b in g)
            palm = [k for k, e in area.items() if e[2] > e[0] + e[1]]; tops = [k for k, e in area.items() if e[0] > e[1] and e[0] > e[2]]; hm = cover(U, [q for q in t if comp[q[0]] in palm], n) if palm else mask; skin = np.median(c[hm], 0); cs = skin / skin.sum(); chroma = c / np.maximum(c.sum(2, keepdims=True), 1e-4); l = lum(c)
            if name == 'Female_Child_01': m = step(.02, .06, chroma[..., 2] - chroma[..., 1]) * step(.02, .08, np.minimum(chroma[..., 0], chroma[..., 2]) - chroma[..., 1]); g = l / .11; c = c * (1 - m[..., None]) + np.stack([.62 * g, .23 * g, .27 * g], 2) * m[..., None]; l = lum(c); chroma = c / np.maximum(c.sum(2, keepdims=True), 1e-4)
            bare = name in BARE; far = np.abs(chroma - cs).sum(2); like = step(.16, .1, far) * step(.2, .4, l / lum(skin)) if bare else step(.075, .035, far) * step(.35, .6, l / lum(skin)) * step(2.6, 1.7, l / lum(skin)); like = nd.median_filter((like > .5).astype(np.float32), 9)
            # Bare skin shows at the neck, and below the elbow where the sleeves are short.
            pos = P - z['bindP'][4]; open_ = (paint(U, t, pos[:, 1], n) > -.2) & (paint(U, t, np.abs(pos[:, 0]), n) < .13); arm = cover(U, [q for q in t if all(int(b) in (8, 9, 12, 13) for b in low[q])], n); up = cover(U, [q for q in t if any(int(b) in (7, 11) for b in low[q])], n); like = np.where(open_ | (up & bare), like, 0); like = nd.gaussian_filter(np.where(arm & bare, 1, like).astype(np.float32), 1.5); tm = cover(U, [q for q in t if comp[q[0]] in tops], n) if tops else np.zeros((n, n), bool); dye = np.clip(tm * (1 - like * 1.3), 0, 1).astype(np.float32); dye = np.where(nd.gaussian_filter(dye, 6) < .3, 0, dye)
            dress = float(l[(dye > .8)].mean()) if (dye > .8).sum() > 400 else 0; notes.append('top %.0f%% at %.3f' % (100 * (dye > .5).mean(), dress)); c = spread(c, mask); flag = 1 - .25 * spread(dye, mask)
        k = n // w; out = np.concatenate([c, flag[..., None].astype(np.float32)], 2).reshape(h, k, w, k, 4)
        if part == HAIR: wa = out[..., 3:]; col = (out[..., :3] * (wa + 1e-3)).sum((1, 3)) / (wa + 1e-3).sum((1, 3)); cell[y:y + h, x:x + w, :3] = col; cell[y:y + h, x:x + w, 3] = wa.mean((1, 3))[..., 0]
        else: cell[y:y + h, x:x + w] = out.mean((1, 3))
    img = np.concatenate([srgb(cell[..., :3]), cell[..., 3:]], 2); return name, (img * 255 + .5).astype(np.uint8), dress, notes


def quats(q): return np.round(q / np.linalg.norm(q, axis=-1, keepdims=True) * 32767).astype('<i2')


def main():
    raw, work, out = sys.argv[1:4]; os.makedirs(out, exist_ok=True); rows = -(-len(CAST) // COLS); W, H = CW * COLS, CH * rows; sheet = np.zeros((H, W, 4), np.uint8); sheet[..., 3] = 255
    with Pool(min(8, len(CAST))) as pool: made = pool.map(avatar, [(raw, work, *c) for c in CAST], chunksize=1)
    head = {'sheet': [W, H], 'people': [], 'clips': []}; vert = []; index = []; blob = []; nv = ni = 0
    for i, ((name, img, dress, notes), (_, folk, hair)) in enumerate(zip(made, CAST)):
        cx, cy = i % COLS * CW, i // COLS * CH; sheet[cy:cy + CH, cx:cx + CW] = img; z = np.load(os.path.join(work, name + '.npz')); what = np.array([HAIR if 'opacity' in str(m) else HEAD if 'head' in str(m) else BODY for m in z['mats']]); levels = []
        for l in range(3):
            P, N, U, W_, K, I = (z[k + str(l)] for k in 'pnuwki'); K = what[K]; n = len(P); rec = np.zeros(n, dtype=[('p', '<i2', 3), ('pad', '<i2'), ('n', 'i1', 3), ('k', 'i1'), ('u', '<u2', 2), ('b', 'u1', 4), ('w', 'u1', 4)])
            rec['p'] = np.round(P * 16000); rec['n'] = np.round(N * 127); rec['k'] = np.where(K == HAIR, 2, np.where(K == HEAD, 1, 0)); c = np.array([CELL[k] for k in range(3)], float)[K]; u = np.clip(U, 0, 1)
            rec['u'] = np.round(np.stack([(cx + c[:, 0] + np.clip(u[:, 0] * c[:, 2], .5, c[:, 2] - .5)) / W, 1 - (cy + c[:, 1] + np.clip((1 - u[:, 1]) * c[:, 3], .5, c[:, 3] - .5)) / H], 1) * 65535)
            o = np.argsort(-W_, 1)[:, :4]; w = np.take_along_axis(W_, o, 1); w = w / np.maximum(w.sum(1, keepdims=True), 1e-6); q = np.floor(w * 255); q[:, 0] += 255 - q.sum(1); rec['b'] = o; rec['w'] = q; vert.append(rec); index.append(I.astype('<u2').ravel()); levels.append([nv, n, ni, I.size]); nv += n; ni += I.size
        head['people'].append({'name': name, 'folk': folk, 'height': round(float(z['height']), 4), 'dress': round(dress, 4), 'cell': [cx, cy], 'levels': levels, 'at': [round(float(v), 5) for v in z['bindP'].ravel()], 'grip': [round(float(v), 5) for v in z['grip'].ravel()]}); blob.append(quats(z['bindQ']).tobytes()); print('%-19s %-8s %s' % (name, folk, ', '.join(notes)))
    c = np.load(os.path.join(work, 'clips.npz')); start = 0
    for name in sorted({k.split('.')[0] for k in c.files if '.' in k}):
        q, r, info = c[name + '.q'], c[name + '.root'], c[name + '.info']; head['clips'].append({'name': name, 'n': len(q), 'fps': float(info[0]), 'stride': round(float(info[1] / info[3]), 4), 'swing': int(info[2]), 'root': [round(float(v), 4) for v in r.ravel()], 'at': start}); blob.append(quats(q).tobytes()); start += len(q)
    head['v'] = nv; text = json.dumps(head, separators=(',', ':')).encode(); text += b' ' * (-(len(text) + 4) % 4); body = b''.join(blob); body += b'\0' * (-len(body) % 4)
    with open(os.path.join(out, 'people.bin'), 'wb') as f: f.write(np.array([len(text)], '<u4').tobytes()); f.write(text); f.write(body); f.write(np.concatenate(vert).tobytes()); f.write(np.concatenate(index).tobytes())
    im = Image.fromarray(sheet, 'RGBA'); im.save(os.path.join(out, 'people.webp'), quality=82, alpha_quality=90, method=6, exact=True); im.save(os.path.join(work, 'sheet.png'))
    with open(os.path.join(raw, 'LICENSE.md'), encoding='utf-8') as f: text = f.read()
    with open(os.path.join(out, 'people.txt'), 'w', encoding='utf-8', newline='\n') as f: f.write('people.bin and people.webp are derived from Microsoft Rocketbox\nhttps://github.com/microsoft/Microsoft-Rocketbox\n\n' + text.strip() + '\n')
    print('%d vertices, %d triangles, %.2f MB; sheet %d x %d, %.2f MB' % (nv, ni // 3, os.path.getsize(os.path.join(out, 'people.bin')) / 1e6, W, H, os.path.getsize(os.path.join(out, 'people.webp')) / 1e6))


if __name__ == '__main__': main()
