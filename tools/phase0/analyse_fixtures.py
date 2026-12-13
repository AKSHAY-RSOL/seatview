"""Phase 0 evidence: can seats, status, seat numbers and row letters be read from the
BookMyShow seat-map canvas pixels? Throwaway analysis (Python), not product code.
The product parser is written in TypeScript in Phase 1 and must reproduce these results.

Superseded by the TypeScript parser and tests/bms-parse.test.ts; kept as the Phase 0 record.
Needs numpy, scipy and pillow. Run from the repo root:
    python3 tools/phase0/analyse_fixtures.py
"""
import base64, collections, glob, io, json, os
import numpy as np
from PIL import Image
from scipy import ndimage

FIX = 'fixtures/bms'
SEAT_MIN, SEAT_MAX = 20, 50          # seat box side in backing px (observed 30-32)
ROW_TOL = 6                          # px, same-row tolerance
GLYPH_H, GLYPH_W = 14, 12            # normalised glyph raster


def expand(r):
    out = []
    for part in filter(None, r.split(',')):
        a, _, b = part.partition('-')
        out += list(range(int(a), int(b or a) + 1))
    return out


def load(name):
    s = json.load(open(f'{FIX}/{name}.json'))
    stack = max((k for k in s['canvasStacks'] if k['pixels'] and k['pixels']['status'] == 'ok'),
                key=lambda k: k['box']['w'] * k['box']['h'])
    png = base64.b64decode(stack['pixels']['pngDataUrl'].split(',', 1)[1])
    im = np.asarray(Image.open(io.BytesIO(png)).convert('RGBA')).astype(int)
    a = im[..., 3:4]
    rgb = (im[..., :3] * a + 255 * (255 - a)) // 255       # composite on white
    return s, stack, rgb


def legend_colours(s):
    out = {}
    for l in s['legend']:
        sw = l['swatch']
        if not sw:
            continue
        st = sw['style']
        if st['borderStyle'] != 'none' and st['backgroundColor'] == 'rgb(255, 255, 255)':
            out[l['text']] = ('ring', st['borderColor'])
        elif st['backgroundColor'].startswith('rgb('):
            out[l['text']] = ('fill', st['backgroundColor'])
    return out


def rgb_of(css):
    return np.array([int(v) for v in css[css.index('(') + 1:-1].split(',')[:3]])


def blend_of(rgb, colour, min_alpha=0.3, max_residual=24):
    """Pixels that are an antialiased mix of white and `colour` (ring edges blend with white)."""
    white = np.array([255, 255, 255]); d = colour - white
    a = ((rgb - white) @ d) / (d @ d)
    resid = np.abs(rgb - (white + a[..., None] * d)).sum(axis=2)
    return (a >= min_alpha) & (resid <= max_residual)


def find_seats(rgb, legend):
    ring = rgb_of(legend['Available'][1]); sold = rgb_of(legend['Sold'][1]); sel = rgb_of(legend['Selected'][1])
    near = lambda c, tol: (np.abs(rgb - c).sum(axis=2) <= tol)
    green = blend_of(rgb, ring) | blend_of(rgb, sel)
    grey = near(sold, 6)
    lab, _ = ndimage.label(green | grey)
    seats = []
    for i, sl in enumerate(ndimage.find_objects(lab)):
        h = sl[0].stop - sl[0].start; w = sl[1].stop - sl[1].start
        if not (SEAT_MIN <= w <= SEAT_MAX and SEAT_MIN <= h <= SEAT_MAX and 0.8 < w / h < 1.25):
            continue
        m = lab[sl] == i + 1
        fill = rgb[sl][h // 2 - 2:h // 2 + 3, 3:6].reshape(-1, 3).mean(0)   # interior, left of the number
        def d(c): return np.abs(fill - c).sum()
        status = min([('available', d(np.array([255, 255, 255]))), ('sold', d(sold)), ('selected', d(sel))], key=lambda t: t[1])
        seats.append(dict(x=sl[1].start, y=sl[0].start, w=w, h=h, fill=fill,
                          status=status[0] if status[1] < 30 else 'unknown', ring=bool(m.mean() < 0.6)))
    rows = []
    for st in sorted(seats, key=lambda s: s['y']):
        if rows and st['y'] - rows[-1][-1]['y'] <= ROW_TOL: rows[-1].append(st)
        else: rows.append([st])
    return [sorted(r, key=lambda s: s['x']) for r in rows]


def glyph_vectors(patch, bg):
    d = np.abs(patch.astype(float) - bg).sum(axis=2) / 3
    if d.max() < 6:
        return []
    m = d > max(6, 0.35 * d.max())
    lab, _ = ndimage.label(m)
    comps = sorted((sl for sl in ndimage.find_objects(lab) if sl[0].stop - sl[0].start >= 6), key=lambda sl: sl[1].start)
    out = []
    for sl in comps:
        g = d[sl] / max(d[sl].max(), 1)
        gh, gw = g.shape; w = min(GLYPH_W, max(1, round(gw * GLYPH_H / gh)))
        im = np.asarray(Image.fromarray((g * 255).astype(np.uint8)).resize((w, GLYPH_H), Image.BILINEAR), float)
        c = np.zeros((GLYPH_H, GLYPH_W)); off = (GLYPH_W - w) // 2; c[:, off:off + w] = im
        v = c.ravel() - c.mean(); out.append(v / (np.linalg.norm(v) + 1e-9))
    return out


def main():
    names = sorted(os.path.basename(p)[:-11] for p in glob.glob(f'{FIX}/truth/*.truth.json'))
    digits, letters = [], []
    for n in names:
        truth = json.load(open(f'{FIX}/truth/{n}.truth.json'))
        if any(r.get('bestseller') for r in truth['rows']):
            print(f'== {n}: skipped (Bestseller rings; this Phase 0 script predates them; see tests/bms-parse.test.ts)')
            continue
        s, stack, rgb = load(n)
        legend = legend_colours(s)
        rows = find_seats(rgb, legend)
        px = stack['pixels']
        print(f'== {n}: canvas {px["width"]}x{px["height"]} scale {px["scaleX"]:.3f}; legend {legend}')
        assert [len(r) for r in rows] == [len(expand(t['seats'])) for t in truth['rows']], 'row seat counts differ from truth'
        bad = 0
        for r, t in zip(rows, truth['rows']):
            nums = expand(t['seats']); av = set(expand(t['available'])) | set(expand(t.get('bestseller', ''))); se = set(expand(t['selected']))
            for st, num in zip(r, nums):
                want = 'selected' if num in se else 'available' if num in av else 'sold'
                bad += st['status'] != want
                x, y, w, h = st['x'], st['y'], st['w'], st['h']
                for v, ch in zip(glyph_vectors(rgb[y + 4:y + h - 4, x + 4:x + w - 4], st['fill']), str(num).zfill(truth.get('pad', 1))):
                    digits.append((n.split('-')[0], ch, v))
            # Row letter: strip at the far left, same vertical band as the row.
            yc = int(np.mean([st['y'] + st['h'] / 2 for st in r]))
            strip = rgb[yc - 14:yc + 14, 0:34]
            bg = np.median(strip.reshape(-1, 3), axis=0)
            g = glyph_vectors(strip, bg)
            if len(g) == 1:
                letters.append((n.split('-')[0], t['label'], g[0]))
        ys = [int(np.mean([st['y'] for st in r])) for r in rows]
        xs = sorted({st['x'] for r in rows for st in r})
        print(f'   rows {len(rows)} seats {sum(map(len, rows))} status errors {bad}; row pitch steps {np.diff(ys).tolist()}')
        print(f'   seat sizes {collections.Counter((st["w"], st["h"]) for r in rows for st in r).most_common(3)}')
    for kind, data in (('digits', digits), ('row letters', letters)):
        for test in ('art', 'prasads'):
            T = collections.defaultdict(list)
            for venue, ch, v in data:
                if venue != test: T[ch].append(v)
            T = {ch: np.mean(vs, axis=0) / np.linalg.norm(np.mean(vs, axis=0)) for ch, vs in T.items()}
            tested = [(ch, max(T, key=lambda c: T[c] @ v)) for venue, ch, v in data if venue == test and ch in T]
            unseen = sorted({ch for venue, ch, v in data if venue == test and ch not in T})
            ok = sum(a == b for a, b in tested)
            print(f'{kind}: templates from the other venue, tested on {test}: {ok}/{len(tested)} correct; no template for {unseen}')


if __name__ == '__main__':
    main()
