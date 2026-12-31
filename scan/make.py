"""Turn pictures or a video of a parked vehicle into a 3D scan for the car park.

    python make.py setup                                   fetch COLMAP and Brush into scan/tools
    python make.py run walk.mp4 out.spz --length 4.59      one video, or a folder of pictures

Walk once round the vehicle, starting at the front. The steps are: pick the sharpest frames, work out
where each was taken (COLMAP), train the scan (Brush), then stand it on the ground, cut the street
away and scale it to the vehicle's true length.
"""
import argparse, gzip, hashlib, json, math, os, re, shutil, struct, subprocess, sys, time, urllib.request, zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
TOOLS = HERE / 'tools'
RELEASES = {
    'colmap': ('https://github.com/colmap/colmap/releases/download/4.2.1/colmap-x64-windows-cuda.zip', 'e9c5cbd84c2ea986d2e970a2473fc2d2e6b34a2cdcf5d3df2765c319a63af881'),
    'brush': ('https://github.com/ArthurBrussee/brush/releases/download/v0.3.0/brush-app-x86_64-pc-windows-msvc.zip', 'b68e3e9cf052d51bf3ee30776fa5a364de7f2ba13b58443128ff797bb7bcfcd6'),
}
CUTTER = ('https://github.com/danielgatis/rembg/releases/download/v0.0.0/BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx', '5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333')
PICTURES = {'.jpg', '.jpeg', '.png', '.webp'}
SH0 = 0.28209479177387814
SOLID = 0.1  # surfaces are built from many faint layers, so even these count as part of something


class ScanError(Exception):
    """A problem the person taking the pictures can do something about."""


def fetch(name, url, digest, to):
    part = to.with_name(to.name + '.part'); print('fetching', name)
    with urllib.request.urlopen(url, timeout=60) as r, open(part, 'wb') as f: shutil.copyfileobj(r, f)
    h = hashlib.sha256()
    with open(part, 'rb') as f:
        while b := f.read(1 << 20): h.update(b)
    if h.hexdigest() != digest: part.unlink(); raise SystemExit(f'{name}: the download does not match its checksum')
    part.replace(to)


def setup():
    TOOLS.mkdir(exist_ok=True)
    for name, (url, digest) in RELEASES.items():
        if (TOOLS / name).exists(): print(name, 'is here already'); continue
        pack = TOOLS / f'{name}.zip'; fetch(name, url, digest, pack)
        with zipfile.ZipFile(pack) as z: z.extractall(TOOLS / name)
        pack.unlink()
    if not (TOOLS / 'cutter.onnx').exists(): fetch('cutter', *CUTTER, TOOLS / 'cutter.onnx')
    print('ready')


def tool(name):
    found = os.environ.get(f'SCAN_{name.upper()}') or shutil.which(name)
    here = {'colmap': TOOLS / 'colmap/bin/colmap.exe', 'brush': TOOLS / 'brush/brush_app.exe'}[name]
    path = Path(found) if found else here
    if not path.exists(): raise SystemExit(f'{name} is missing. Run: python make.py setup')
    return path


# ---------- pictures ----------
def sharpness(a):
    g = a[::2, ::2, 1].astype(np.float32); return float(np.abs(4 * g[1:-1, 1:-1] - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]).var())


FILMS = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi']  # a playlist passed off as a film could name other files on this computer


def seconds(video):
    """How long the film runs. Films recorded in a browser do not say, so the end is looked up."""
    import imageio_ffmpeg
    r = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', *FILMS, '-i', str(video), '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'], capture_output=True, stdin=subprocess.DEVNULL, timeout=300)
    t = re.findall(rb'time=(\d+):(\d+):([\d.]+)', r.stderr); return sum(float(x) * k for x, k in zip(t[-1], (3600, 60, 1))) if t else 0


def frames(video, out, count=280, side=1920):
    """The sharpest frame of each short stretch of the video, so blurred steps are left out."""
    import imageio_ffmpeg
    from PIL import Image
    try: probe = imageio_ffmpeg.read_frames(str(video), input_params=FILMS); meta = next(probe); probe.close()
    except (OSError, RuntimeError, StopIteration, KeyError, IndexError, ValueError): raise ScanError('The film could not be read. Use MP4, MOV or WebM.')
    long = seconds(video)
    if not 1 <= long <= 600: raise ScanError('The film must run for between one second and ten minutes.')
    w, h = meta['size']; k = min(1, side / max(w, h)); w, h = int(w * k) // 2 * 2, int(h * k) // 2 * 2
    every = max(1, int(30 * long / count)); size = w * h * 3
    p = subprocess.Popen([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', *FILMS, '-i', str(video), '-vf', f'fps=30,scale={w}:{h}:flags=area', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], stdout=subprocess.PIPE, bufsize=size)
    best, score, n, kept = None, -1.0, 0, 0
    while len(b := p.stdout.read(size)) == size:
        a = np.frombuffer(b, np.uint8).reshape(h, w, 3); s = sharpness(a)
        if s > score: best, score = a.copy(), s
        n += 1
        if n % every == 0: kept += 1; Image.fromarray(best).save(out / f'{kept:04d}.jpg', quality=95); score = -1.0
    p.stdout.close(); p.wait(); return kept


def pictures(source, out, side=1920):
    """Copies of the pictures, turned upright, at a workable size and without their camera data or location."""
    from PIL import Image, ImageOps
    n = 0
    for f in sorted(p for p in Path(source).iterdir() if p.suffix.lower() in PICTURES):
        with Image.open(f) as im: im = ImageOps.exif_transpose(im).convert('RGB'); im.thumbnail((side, side), Image.LANCZOS); n += 1; im.save(out / f'{n:04d}.jpg', quality=95)
    return n


# ---------- camera positions ----------
def colmap(*args, log):
    exe = tool('colmap'); env = {**os.environ, 'PATH': f'{exe.parent}{os.pathsep}{os.environ["PATH"]}', 'QT_PLUGIN_PATH': str(exe.parent.parent / 'plugins')}
    with open(log, 'ab') as f:
        if subprocess.run([str(exe), *map(str, args)], stdout=f, stderr=subprocess.STDOUT, env=env).returncode: raise ScanError('The pictures could not be placed. See the log next to them.')


def positions(images, work, video, tell=print):
    db, sparse, log = work / 'pictures.db', work / 'sparse', work / 'colmap.log'; sparse.mkdir(exist_ok=True)
    colmap('feature_extractor', '--database_path', db, '--image_path', images, '--ImageReader.camera_model', 'OPENCV', '--ImageReader.single_camera', int(video), '--SiftExtraction.max_num_features', 6000, log=log)
    if video: colmap('sequential_matcher', '--database_path', db, '--SequentialMatching.overlap', 14, '--SequentialMatching.quadratic_overlap', 1, log=log)
    else: colmap('exhaustive_matcher', '--database_path', db, log=log)
    colmap('view_graph_calibrator', '--database_path', db, log=log)  # phones do not say how wide their lens is
    model = solve(db, images, sparse / 'first', log)
    if not video: return model
    # In a film each picture was compared with its neighbours only. Where the walk passes the same side twice the two passes can
    # end up centimetres apart, which blurs the scan, so pictures that look at the same place are compared too and all is solved again.
    tell('Comparing the pictures that show the same side'); pairs = work / 'pairs.txt'; pairs.write_text('\n'.join(f'{a} {b}' for a, b in lookalikes(model)))
    colmap('matches_importer', '--database_path', db, '--match_list_path', pairs, '--match_type', 'pairs', log=log); return solve(db, images, sparse / 'second', log)


def solve(db, images, out, log):
    out.mkdir(parents=True); colmap('global_mapper', '--database_path', db, '--image_path', images, '--output_path', out, log=log)
    models = [d for d in out.iterdir() if (d / 'images.bin').exists()]
    if not models: raise ScanError('The pictures do not overlap enough. Take more of them, each showing half of what the last one showed.')
    return max(models, key=lambda d: (d / 'images.bin').stat().st_size)


def lookalikes(model, each=14, apart=15):
    """Pairs of pictures, not close in time, that look at the same place from much the same side."""
    views = poses(model); eye, fwd, _ = cameras(model); far = np.median(np.linalg.norm(eye - eye.mean(0), axis=1)); spot = eye + fwd * far * 0.6; pairs = set()
    for i in range(len(views)):
        d = np.linalg.norm(spot - spot[i], axis=1) + 0.6 * np.linalg.norm(eye - eye[i], axis=1); d[(fwd @ fwd[i] < 0.6) | (np.abs(np.arange(len(d)) - i) < apart)] = np.inf
        pairs |= {(min(i, j), max(i, j)) for j in np.argsort(d)[:each].tolist() if d[j] < far}
    return [(views[i][3], views[j][3]) for i, j in sorted(pairs)]


def poses(model):
    """Record, rotation, shift and file name of every picture that was placed, in order of file name."""
    out = []
    with open(model / 'images.bin', 'rb') as f:
        for _ in range(struct.unpack('<Q', f.read(8))[0]):
            v = struct.unpack('<idddddddi', f.read(64)); name = b''
            while (c := f.read(1)) != b'\0': name += c
            f.seek(24 * struct.unpack('<Q', f.read(8))[0], 1)
            w, x, y, z = v[1:5]; R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]])
            out.append((v, R, np.array(v[5:8]), name.decode()))
    return sorted(out, key=lambda c: c[3])


def cameras(model):
    """Centre, forward and up of every picture that was placed."""
    return [np.array(v) for v in zip(*((-R.T @ t, R[2], -R[1]) for _, R, t, _ in poses(model)))]


def points(model):
    with open(model / 'points3D.bin', 'rb') as f:
        n = struct.unpack('<Q', f.read(8))[0]; out = np.empty((n, 3))
        for i in range(n): v = struct.unpack('<QdddBBBdQ', f.read(51)); out[i] = v[1:4]; f.seek(8 * v[8], 1)
    return out


# ---------- the scan ----------
def lens(path):
    """Focal lengths and centre of every camera. The undistorted ones are plain pinholes."""
    out = {}
    with open(path, 'rb') as f:
        for _ in range(struct.unpack('<Q', f.read(8))[0]): key, _, w, h = struct.unpack('<IiQQ', f.read(24)); out[key] = (w, h, *struct.unpack('<4d', f.read(32)))
    return out


def cut(flat, at, tell=print, every=1, wheels=()):
    """Leaves only the vehicle in each picture. What is outside becomes see-through, so the scan learns a clean outline."""
    import onnxruntime as ort
    from PIL import Image, ImageDraw
    o = ort.SessionOptions(); o.log_severity_level = 3; o.enable_cpu_mem_arena = False; net = ort.InferenceSession(os.environ.get('SCAN_CUTTER') or str(TOOLS / 'cutter.onnx'), o, providers=['CPUExecutionProvider']); name = net.get_inputs()[0].name
    views, eyes = lens(flat / 'sparse/cameras.bin'), poses(flat / 'sparse')[::every]; keep = []; said = 0
    inside = lambda p, m: (np.abs(p[:, 0]) < at['wide'] / 2 + m) & (np.abs(p[:, 2]) < at['length'] / 2 + m) & (p[:, 1] > -m) & (p[:, 1] < at['high'] + m)
    with open(flat / 'sparse/points3D.bin', 'rb') as f: raw = f.read()
    pts, spots, k = [], [], 8
    while k < len(raw): v = struct.unpack_from('<QdddBBBdQ', raw, k); pts.append(v[1:4]); spots.append(raw[k:k + 43]); k += 51 + 8 * v[8]
    pts = np.array(pts); home = to_bay(pts, at); mine = inside(home, 0.05) & (home[:, 1] > 0.02); body = even(pts, home, inside(home, -0.03) & (home[:, 1] > 0.2))
    g = np.linspace(-1, 1, 9); shell = np.array([(x * (at['wide'] / 2 + 0.12), y, z * (at['length'] / 2 + 0.12)) for x in g for y in np.linspace(-0.03, at['high'] + 0.1, 6) for z in g]); shell = from_bay(shell, at)
    turns = np.linspace(0, 2 * np.pi, 24, endpoint=False); wheels = [from_bay(np.array([(x + side * w / 2, y + r * np.sin(a), z + r * np.cos(a)) for side in (-1, 1) for a in turns]), at) for x, y, z, r, w in wheels]
    for i, (head, R, t, file) in enumerate(eyes):
        w, h, fx, fy, cx, cy = views[head[8]]
        def see(p): q = p @ R.T + t; q = q[q[:, 2] > 0.05]; return np.stack([q[:, 0] / q[:, 2] * fx + cx, q[:, 1] / q[:, 2] * fy + cy], 1)
        im = Image.open(flat / 'images' / file).convert('RGB'); a = np.asarray(im.resize((1024, 1024), Image.BILINEAR)).astype(np.float32) / 255; a = ((a - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]).transpose(2, 0, 1)[None].astype(np.float32)
        m = 1 / (1 + np.exp(-np.clip(net.run(None, {name: a})[0][0, 0], -30, 30))); m = Image.fromarray((np.clip((m - 0.3) / 0.4, 0, 1) * 255).astype(np.uint8)).resize(im.size, Image.BILINEAR)
        # Nothing beyond the box round the vehicle can belong to it, such as the car parked next to it.
        frame = Image.new('L', im.size); edge = hull(np.clip(see(shell), -20000, 20000))
        if len(edge) > 2: ImageDraw.Draw(frame).polygon([tuple(p) for p in edge], fill=255)
        m = np.minimum(np.asarray(closed(m)), np.asarray(frame))
        # Every point known to be on the vehicle must fall on the cut-out. If many do not, the cut went wrong and the picture is left out.
        fine = agrees(m, see(body))
        # A tyre in deep shade is easily taken for shadow and cut away, so the places given for the wheels are kept.
        if wheels:
            kept = Image.new('L', im.size); d = ImageDraw.Draw(kept)
            for wheel in wheels:
                if len(q := see(wheel)) == 48: d.polygon([tuple(p) for p in hull(np.clip(q, -20000, 20000))], fill=255)
            m = np.maximum(m, np.asarray(kept))
        if fine: Image.fromarray(np.dstack([np.asarray(im), m])).save(flat / 'images' / f'{Path(file).stem}.png', compress_level=1); keep.append((head, file))
        (flat / 'images' / file).unlink(); done = int((i + 1) / len(eyes) * 10)
        if done > said: said = done; tell(f'Cutting the vehicle out of its surroundings, {done * 10} percent')
    if len(keep) < 20: raise ScanError('The vehicle could not be told apart from what is behind it. Leave more room round it.')
    with open(flat / 'sparse/images.bin', 'wb') as f:
        f.write(struct.pack('<Q', len(keep)))
        for head, file in keep: f.write(struct.pack('<idddddddi', *head) + f'{Path(file).stem}.png'.encode() + b'\0' + struct.pack('<Q', 0))
    with open(flat / 'sparse/points3D.bin', 'wb') as f:
        f.write(struct.pack('<Q', int(mine.sum())))
        for ok, spot in zip(mine, spots): ok and f.write(spot + struct.pack('<Q', 0))
    return len(keep)


def even(pts, home, use, cell=0.12):
    """One point from every small cube, so that the badge and the plate do not outvote the roof."""
    i = np.flatnonzero(use); return pts[i[np.unique(np.floor(home[i] / cell).astype(int), axis=0, return_index=True)[1]]]


def agrees(m, p):
    """Whether the known points fall on the cut-out, with a margin for points that sit a little off the surface."""
    from PIL import Image, ImageFilter
    wide = np.asarray(Image.fromarray(m).resize((m.shape[1] // 8, m.shape[0] // 8), Image.BOX).filter(ImageFilter.MaxFilter(9))) > 100
    p = (p / 8).astype(int); p = p[(p[:, 0] >= 0) & (p[:, 0] < wide.shape[1]) & (p[:, 1] >= 0) & (p[:, 1] < wide.shape[0])]; return len(p) > 40 and wide[p[:, 1], p[:, 0]].mean() > 0.95


def closed(m):
    """Fills holes, so that a window is part of the vehicle in every picture."""
    from PIL import Image, ImageDraw
    small = Image.new('L', (m.width // 4 + 2, m.height // 4 + 2)); small.paste(m.resize((m.width // 4, m.height // 4)).point(lambda v: 255 if v > 60 else 0), (1, 1)); ImageDraw.floodfill(small, (0, 0), 128)
    holes = small.point(lambda v: 255 if v == 0 else 0).crop((1, 1, small.width - 1, small.height - 1)).resize(m.size); return Image.fromarray(np.maximum(np.asarray(m), np.asarray(holes)))


def hull(p):
    """The outline round a set of points on the picture."""
    p = sorted(map(tuple, p)); out = []
    for way in (p, p[::-1]):
        side = []
        for q in way:
            while len(side) > 1 and (side[-1][0] - side[-2][0]) * (q[1] - side[-2][1]) - (side[-1][1] - side[-2][1]) * (q[0] - side[-2][0]) <= 0: side.pop()
            side.append(q)
        out += side[:-1]
    return out


def train(flat, work, steps, splats, side, tell=print):
    with open(work / 'brush.log', 'wb') as f:
        p = subprocess.Popen([str(tool('brush')), str(flat), '--total-steps', str(steps), '--growth-stop-iter', str(steps * 2 // 3), '--growth-grad-threshold', '0.00002', '--growth-select-fraction', '0.2', '--max-splats', str(splats), '--max-resolution', str(side), '--sh-degree', '0', '--match-alpha-weight', '0.5', '--export-every', str(steps), '--export-path', str(work.resolve()), '--export-name', 'scan.ply'], stdout=f, stderr=subprocess.STDOUT); began, said = time.time(), 0
        try:
            while p.poll() is None:
                time.sleep(1); m = int((time.time() - began) / 60)
                if m > said: said = m; tell(f'Building the 3D scan, {m} minute{"s" if m > 1 else ""} so far')
        finally: p.poll() is None and p.kill()
    if p.returncode or not (work / 'scan.ply').exists(): raise ScanError('Training stopped early. See brush.log next to the pictures.')
    return work / 'scan.ply'


def read_ply(path):
    raw = open(path, 'rb').read(); end = raw.index(b'end_header\n') + 11; lines = raw[:end].decode().split('\n')
    n = next(int(l.split()[-1]) for l in lines if l.startswith('element vertex')); names = [l.split()[-1] for l in lines if l.startswith('property float')]
    return n, {k: v for k, v in zip(names, np.frombuffer(raw, '<f4', n * len(names), end).reshape(n, -1).T)}


def unit(v): return v / np.linalg.norm(v)


def ground(pts, up, eyes, rng):
    """The plane most of the street lies in: tried from random points, facing roughly the way the cameras were held."""
    reach = np.median(np.linalg.norm(eyes - eyes.mean(0), axis=1)); near = pts[np.linalg.norm(pts - eyes.mean(0), axis=1) < reach * 2]; tol = reach * 0.008; best = (0, None, None)
    for _ in range(4000):
        a, b, c = near[rng.choice(len(near), 3, replace=False)]; n = np.cross(b - a, c - a); m = np.linalg.norm(n)
        if m < 1e-9: continue
        n = n / m * np.sign(n @ up)
        if n @ up < 0.85 or np.mean((eyes - a) @ n > 0) < 0.95: continue
        hit = np.abs((near - a) @ n) < tol
        if hit.sum() > best[0]: best = (hit.sum(), n, near[hit])
    if best[1] is None: raise ScanError('The ground was not found. Keep some of the ground round the vehicle in every picture.')
    mid = best[2].mean(0); n = np.linalg.svd(best[2] - mid, full_matrices=False)[2][2]; return n * np.sign(n @ up), mid


def quat_mul(a, b):
    w, x, y, z = a; W, X, Y, Z = b; return np.stack([w * W - x * X - y * Y - z * Z, w * X + x * W + y * Z - z * Y, w * Y - x * Z + y * W + z * X, w * Z + x * Y - y * X + z * W])


def quat_of(R):
    w = math.sqrt(max(0, 1 + np.trace(R))) / 2
    if w > 1e-3: return np.array([w, (R[2, 1] - R[1, 2]) / (4 * w), (R[0, 2] - R[2, 0]) / (4 * w), (R[1, 0] - R[0, 1]) / (4 * w)])
    v = np.linalg.eigh(R + R.T)[1][:, -1]; return np.array([0, *v])


def to_bay(p, at): return ((p - at['base']) @ at['R'].T - at['mid']) @ at['T'].T * at['size']
def from_bay(p, at): return (p / at['size'] @ at['T'] + at['mid']) @ at['R'] + at['base']


def place(xyz, solid, model, length, wide=None, height=None, turn=0, seed=7):
    """Where the vehicle is among the points: upright, nose towards +z, wheels at height 0, in metres."""
    eye, fwd, tops = cameras(model); up, base = ground(points(model), unit(tops.mean(0)), eye, np.random.default_rng(seed))
    side = unit(np.cross(up, [1, 0, 0] if abs(up[0]) < 0.8 else [0, 0, 1])); R = np.stack([side, up, np.cross(side, up)]); P = (xyz - base) @ R.T; E = (eye - base) @ R.T; F = fwd @ R.T
    # What the pictures look at: the point nearest to every line of sight, seen from above.
    f = F[:, [0, 2]]; f /= np.linalg.norm(f, axis=1, keepdims=True); M = np.eye(2)[None] - f[:, :, None] * f[:, None]; mid = np.linalg.solve(M.sum(0), np.einsum('nij,nj->i', M, E[:, [0, 2]]))
    # The walk makes a ring; everything well inside it is the vehicle.
    rel = E[:, [0, 2]] - mid; ang = np.arctan2(rel[:, 1], rel[:, 0]); rad = np.linalg.norm(rel, axis=1); BINS = 48; ring = np.full(BINS, np.nan)
    for b in range(BINS):
        near = np.abs(np.angle(np.exp(1j * (ang - (b + 0.5) / BINS * 2 * np.pi)))) < 0.2
        if near.any(): ring[b] = rad[near].min()
    if np.isnan(ring).mean() > 0.5: raise ScanError('The walk covers less than half of the way round the vehicle.')
    ok = ~np.isnan(ring); ring = np.interp(np.arange(BINS), np.arange(BINS)[ok], ring[ok], period=BINS)
    q = P[:, [0, 2]] - mid; r = np.linalg.norm(q, axis=1); lim = ring[(np.mod(np.arctan2(q[:, 1], q[:, 0]), 2 * np.pi) / (2 * np.pi) * BINS).astype(int) % BINS]; eyeline = np.median(E[:, 1])
    body = solid & (r < lim * 0.95) & (P[:, 1] > eyeline * 0.2) & (P[:, 1] < (height or 1.6) * 1.1 * eyeline / 1.5)  # phones are held about 1.5 m up
    if body.sum() < 1500: raise ScanError('Too little of the vehicle came out. Use more pictures in even light.')
    ax, across, at_mid, half = outline(q[body], length * eyeline / 1.5, (wide or length * 0.39) / length); u, v = (q - at_mid) @ ax, (q - at_mid) @ across
    near = body & (np.abs(u) < half[0] * 1.04) & (np.abs(v) < half[1] * 1.1); ends, sides = np.percentile(u[near], [0.3, 99.7]) + at_mid @ ax, np.percentile(v[near], [0.3, 99.7]) + at_mid @ across
    centre = mid + ax * ends.mean() + across * sides.mean(); size = length / (ends[1] - ends[0])
    if (E[: max(3, len(E) // 25)][:, [0, 2]].mean(0) - centre) @ ax < 0: ax = -ax  # the walk starts at the front
    if turn: ax = -ax
    z = np.array([ax[0], 0, ax[1]]); y = np.array([0.0, 1, 0]); at = {'base': base, 'R': R, 'mid': np.array([centre[0], 0, centre[1]]), 'T': np.stack([np.cross(y, z), y, z]), 'size': size, 'length': length, 'wide': (sides[1] - sides[0]) * size}
    at['high'] = float(np.percentile(P[near][:, 1], 99.7) * size); at['eyes'] = to_bay(eye, at); return at


def stand(ply, model, length, wide=None, height=None, limit=420000, turn=0):
    """The vehicle alone, standing in the bay."""
    n, d = read_ply(ply); xyz = np.stack([d['x'], d['y'], d['z']], 1).astype(float); alpha = 1 / (1 + np.exp(-d['opacity'].astype(float))); scale = np.exp(np.stack([d[f'scale_{i}'] for i in range(3)], 1).astype(float)); rot = np.stack([d[f'rot_{i}'] for i in range(4)]).astype(float); rot /= np.linalg.norm(rot, axis=0)
    at = place(xyz, (alpha > SOLID) & (scale.max(1) < 0.3), model, length, wide, height, turn); P = to_bay(xyz, at); G = at['T'] @ at['R']; scale = scale * at['size']; broad, high = at['wide'], at['high']
    box = (np.abs(P[:, 0]) < broad / 2 + 0.07) & (np.abs(P[:, 2]) < length / 2 + 0.07) & (P[:, 1] > 0.012) & (P[:, 1] < high + 0.12) & (alpha > 0.015) & (scale.max(1) < 0.45)
    street = (P[:, 1] < 0.05) & (np.abs(quat_up(quat_mul(quat_of(G), rot), scale)) > 0.7); box &= ~street
    idx = np.flatnonzero(box)
    if len(idx) > limit: idx = np.sort(idx[np.argsort(-(alpha[idx] * np.sort(scale[idx], 1)[:, 1:].prod(1)))[:limit]])
    col = np.clip(0.5 + SH0 * np.stack([d[f'f_dc_{i}'] for i in range(3)], 1).astype(float), 0, 1)
    out = {'xyz': P[idx], 'scale': scale[idx], 'rot': quat_mul(quat_of(G), rot)[:, idx].T, 'alpha': alpha[idx], 'rgb': col[idx]}
    return out, {'splats': int(len(idx)), 'length': round(length, 3), 'wide': round(float(broad), 3), 'height': round(float(high), 3), 'pictures': int(len(at['eyes'])), 'seen': filmed(at['eyes'])}


def filmed(E):
    """The stretch of the walk that has pictures, in degrees from the nose towards the left side, or None for a full circle."""
    a = np.sort(np.degrees(np.arctan2(E[:, 0], E[:, 2]))); gaps = np.diff(np.r_[a, a[0] + 360]); k = int(gaps.argmax())
    if gaps[k] < 40: return None
    start, end = a[(k + 1) % len(a)], a[k]; end += 360 * (end < start); shift = 360 * round((start + end) / 720); return [round(float(start - shift + 8), 1), round(float(end - shift - 8), 1)]  # the last few steps show the next side only at a slant


def quat_up(q, scale):
    """How far the thinnest side of each splat faces up."""
    w, x, y, z = q; t = scale.argmin(1); return np.choose(t, [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)])


def outline(p, about, ratio):
    """Slides a rectangle of the vehicle's proportions over the points seen from above. Points along its edge count for it, points just outside against it, so a wall or a bin close by does not stretch the box."""
    N = 256; cell = about * 2.6 / N; g = np.floor(p / cell).astype(int) + N // 2; ok = ((g >= 0) & (g < N)).all(1); seen = np.zeros((N, N)); np.add.at(seen, (g[ok, 0], g[ok, 1]), 1); field = np.fft.rfft2(np.minimum(seen, 3)); c = (np.arange(N) - N // 2) * cell; X, Y = np.meshgrid(c, c, indexing='ij')
    def tries(turns, sizes):
        best = None
        for a in turns:
            u, v = np.abs(X * math.cos(a) + Y * math.sin(a)), np.abs(Y * math.cos(a) - X * math.sin(a))
            for size in sizes:
                gap = np.maximum(u - size / 2, v - size * ratio / 2); edge, out = (gap <= 0.25 * cell) & (gap > -0.025 * about), (gap > 0.012 * about) & (gap < 0.09 * about)
                fit = np.fft.irfft2(field * np.conj(np.fft.rfft2(np.fft.ifftshift(edge / edge.sum() - out / out.sum()))), (N, N)); k = np.unravel_index(fit.argmax(), fit.shape)
                if best is None or fit[k] > best[0]: best = (fit[k], a, size, [(i - N // 2) * cell for i in k])
        return best
    _, a, size, _ = tries(np.radians(np.arange(0, 180, 4)), about * np.linspace(0.76, 1.3, 13)); _, a, size, mid = tries(a + np.radians(np.arange(-3, 3.1, 1)), size * np.linspace(0.96, 1.04, 5))
    return np.array([math.cos(a), math.sin(a)]), np.array([-math.sin(a), math.cos(a)]), np.array(mid), (size / 2, size * ratio / 2)


def cover(s, boxes, step=0.008):
    """Puts a blank plate in place of the number plate inside each box [x, y, z, width, height, depth]. The old patches are taken out: painted over, the number could still be read from their shapes."""
    for b in boxes:
        c, h = np.array(b[:3], float), np.array(b[3:], float) / 2; m = (np.abs(s['xyz'] - c) < h).all(1); solid = m & (s['alpha'] > 0.3)
        if solid.sum() < 30: raise ScanError('No number plate was found at the place given.')
        p, X = s['xyz'][solid], lambda q: np.c_[q[:, :2] - c[:2], np.ones(len(q))]; fit = np.array([0, 0, np.median(p[:, 2])])
        for _ in range(6): near = np.abs(p[:, 2] - X(p) @ fit) < 0.03; fit = np.linalg.lstsq(X(p[near]), p[near, 2], rcond=None)[0]
        rgb = s['rgb'][solid][near]; light = rgb[rgb.sum(1) >= np.percentile(rgb.sum(1), 60)].mean(0)
        x, y = (g.ravel() for g in np.meshgrid(np.arange(-h[0] + step, h[0], step), np.arange(-h[1] + step, h[1], step))); n = len(x); at = np.c_[c[0] + x, c[1] + y, np.zeros(n)]; at[:, 2] = X(at) @ fit + np.sign(c[2]) * 0.004
        turn = unit(np.array([1, fit[1] / 2, -fit[0] / 2, 0.0])) * [1, -1, -1, 1]; new = {'xyz': at, 'scale': np.tile([step * 0.75, step * 0.75, 0.001], (n, 1)), 'rot': np.tile(turn, (n, 1)), 'alpha': np.full(n, 0.98), 'rgb': np.tile(light, (n, 1))}
        s = {k: np.concatenate([v[~m], new[k]]) for k, v in s.items()}
    return s


def write_spz(s, path, bits=12):
    n = len(s['xyz']); order = np.argsort(np.round(s['xyz'][:, 0] * 8) * 1e4 + np.round(s['xyz'][:, 2] * 8)); s = {k: v[order] for k, v in s.items()}
    fix = np.clip(np.round(s['xyz'] * (1 << bits)), -8388608, 8388607).astype('<i4'); q = s['rot'][:, [1, 2, 3, 0]]; q = q / np.linalg.norm(q, axis=1, keepdims=True); big = np.abs(q).argmax(1); q = q * np.where(q[np.arange(n), big] < 0, -1, 1)[:, None]; packed = big.astype(np.uint32)
    for i in range(4):
        v = q[:, i]; bitsv = ((v < 0).astype(np.uint32) << 9) | np.minimum(511, (511 * np.abs(v) / math.sqrt(0.5) + 0.5)).astype(np.uint32); packed = np.where(big == i, packed, (packed << np.uint32(10)) | bitsv)
    b8 = lambda v: np.clip(np.round(v), 0, 255).astype(np.uint8).tobytes()
    body = struct.pack('<IIIBBBB', 0x5053474E, 3, n, 0, bits, 0, 0) + fix.view(np.uint8).reshape(n, 3, 4)[:, :, :3].tobytes() + b8(s['alpha'] * 255) + b8(((s['rgb'] - 0.5) / SH0 * 0.15 + 0.5) * 255) + b8((np.log(np.maximum(s['scale'], 1e-9)) + 10) * 16) + packed.astype('<u4').tobytes()
    Path(path).write_bytes(gzip.compress(body, 9, mtime=0))


def run(source, out, length, work, wide=None, height=None, steps=15000, splats=500000, side=1600, turn=0, hide=(), wheels=(), tell=print):
    source, work = Path(source), Path(work); images = work / 'images'; shutil.rmtree(work, ignore_errors=True); images.mkdir(parents=True)
    tell('Picking the sharpest pictures'); video = source.is_file(); n = frames(source, images) if video else pictures(source, images)
    if n < 20: raise ScanError('At least 20 pictures are needed, better 60 or a video of a minute.')
    tell(f'Working out where {n} pictures were taken'); model = positions(images, work, video, tell)
    if len(cameras(model)[0]) < 0.6 * n: raise ScanError(f'Only {len(cameras(model)[0])} of {n} pictures could be placed. Walk more slowly and keep the whole vehicle in view.')
    flat = work / 'flat'; colmap('image_undistorter', '--image_path', images, '--input_path', model, '--output_path', flat, log=work / 'colmap.log'); spots = points(model); at = place(spots, np.ones(len(spots), bool), model, length, wide, height, turn)
    tell('Cutting the vehicle out of its surroundings'); cut(flat, at, tell, every=max(1, round(n / 150)), wheels=wheels); tell('Building the 3D scan'); ply = train(flat, work, steps, splats, side, tell)
    tell('Standing it in the bay'); s, info = stand(ply, model, length, wide, height, turn=turn); write_spz(cover(s, hide), out); return info


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); sub = p.add_subparsers(dest='cmd', required=True); sub.add_parser('setup'); r = sub.add_parser('run')
    r.add_argument('source'); r.add_argument('out'); r.add_argument('--length', type=float, required=True, help='true length in metres'); r.add_argument('--wide', type=float, help='true width in metres'); r.add_argument('--height', type=float, help='true height in metres; both help when a wall is near'); r.add_argument('--work', default=str(HERE / 'data/work')); r.add_argument('--steps', type=int, default=15000); r.add_argument('--turn', action='store_true', help='the walk started at the back'); r.add_argument('--hide', action='append', default=[], help='x,y,z,width,height,depth of a number plate to cover'); r.add_argument('--wheel', action='append', default=[], help='x,y,z,radius,width of a wheel that stood in deep shade')
    a = p.parse_args()
    if a.cmd == 'setup': setup()
    else:
        try: print(json.dumps(run(a.source, a.out, a.length, a.work, a.wide, a.height, a.steps, turn=a.turn, hide=[[float(v) for v in h.split(',')] for h in a.hide], wheels=[[float(v) for v in w.split(',')] for w in a.wheel])))
        except ScanError as e: raise SystemExit(str(e))
