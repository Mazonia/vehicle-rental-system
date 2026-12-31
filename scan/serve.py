"""The rental desk with scanning switched on.

    python serve.py            open http://127.0.0.1:8750 on this computer
    python serve.py --lan      also let phones on the same network open it, to take the pictures

Pictures sent from the desk become a 3D scan on this computer and stay in scan/data. The desk code
printed at the start is needed to send pictures or remove a scan; looking at scans needs no code.
"""
import argparse, base64, collections, hmac, ipaddress, json, os, queue, re, secrets, shutil, socket, threading, time, traceback
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import make

ROOT = make.HERE.parent
DATA = make.HERE / 'data'
KINDS = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.spz': 'application/octet-stream', '.json': 'application/json'}
VEHICLE, JOB = re.compile(r'[CTM]\d{3}'), re.compile(r'[A-Za-z0-9_-]{22}')
MB = 1 << 20
LIMIT = {'video': 1500 * MB, 'outside': 40 * MB, 'close': 40 * MB}
FILES, CLOSE, TOTAL, WAITING = 400, 12, 2500 * MB, 4


class Desk:
    def __init__(self):
        self.code = base64.b32encode(secrets.token_bytes(5)).decode(); self.jobs, self.lock, self.todo, self.wrong = {}, threading.Lock(), queue.Queue(), collections.defaultdict(collections.deque)
        (DATA / 'scans').mkdir(parents=True, exist_ok=True); shutil.rmtree(DATA / 'jobs', ignore_errors=True); threading.Thread(target=self.work, daemon=True).start()

    # Wrong codes are counted per address and for everyone together; right ones are never slowed down until then.
    def allowed(self, code, who):
        now = time.time()
        with self.lock:
            for k in (who, '*'):
                while self.wrong[k] and self.wrong[k][0] < now - 600: self.wrong[k].popleft()
            if len(self.wrong[who]) >= 8 or len(self.wrong['*']) >= 60: return 429
            if hmac.compare_digest(str(code or '').upper().encode(), self.code.encode()): return 200
            self.wrong[who].append(now); self.wrong['*'].append(now)
        print(f'{time.strftime("%H:%M:%S")} wrong desk code from {who}'); return 401

    def scans(self):
        out = []
        for f in sorted((DATA / 'scans').glob('*.json')):
            try: out.append(json.loads(f.read_text('utf-8')))
            except ValueError: pass
        return out

    def open(self, want):
        if not isinstance(want, dict) or not VEHICLE.fullmatch(str(want.get('vehicle'))): raise ValueError('Unknown vehicle.')
        length, files = want.get('length'), want.get('files')
        if isinstance(length, bool) or not isinstance(length, (int, float)) or not 1 <= length <= 15: raise ValueError('The length must be between 1 and 15 metres.')
        wide, height = want.get('wide'), want.get('height')
        if any(x is not None and (isinstance(x, bool) or not isinstance(x, (int, float)) or not 0.3 <= x <= 5) for x in (wide, height)): raise ValueError('The width and height must be between 0.3 and 5 metres.')
        if not isinstance(files, list) or not 1 <= len(files) <= FILES: raise ValueError(f'Send between 1 and {FILES} files.')
        plan = []
        for f in files:
            kind, size = (f.get('kind'), f.get('size')) if isinstance(f, dict) else (None, None)
            if kind not in LIMIT or isinstance(size, bool) or not isinstance(size, int) or not 0 < size <= LIMIT[kind]: raise ValueError('One of the files is of the wrong kind or too large.')
            plan.append({'kind': kind, 'size': size, 'label': re.sub(r'[\x00-\x1f<>]', ' ', str(f.get('label') or ''))[:60].strip(), 'here': False})
        if sum(f['size'] for f in plan) > TOTAL: raise ValueError('That is too much at once.')
        videos, outside = [sum(f['kind'] == k for f in plan) for k in ('video', 'outside')]
        if videos > 1 or (videos and outside) or not (videos or outside) or sum(f['kind'] == 'close' for f in plan) > CLOSE: raise ValueError('Send one video or a set of pictures, and up to 12 close-ups.')
        with self.lock:
            now = time.time()
            for k in [k for k, j in self.jobs.items() if j['state'] == 'sending' and j['at'] < now - 3600]: shutil.rmtree(DATA / 'jobs' / k, ignore_errors=True); del self.jobs[k]
            if sum(j['state'] in ('sending', 'waiting', 'working') for j in self.jobs.values()) >= WAITING: raise ValueError('Other scans are waiting. Try again when one is done.')
            if shutil.disk_usage(DATA).free < 12 * 1024 * MB: raise ValueError('This computer needs at least 12 GB of free space.')
            key = secrets.token_urlsafe(16); self.jobs[key] = {'state': 'sending', 'step': '', 'vehicle': want['vehicle'], 'length': float(length), 'wide': wide, 'height': height, 'turn': want.get('turn') is True, 'files': plan, 'at': now}
        (DATA / 'jobs' / key).mkdir(parents=True); return key

    def start(self, key):
        j = self.jobs[key]
        with self.lock:
            if j['state'] != 'sending' or not all(f['here'] for f in j['files']): raise ValueError('Some files have not arrived.')
            j['state'] = 'waiting'
        self.todo.put(key)

    def work(self):
        while True:
            key = self.todo.get(); j = self.jobs[key]; here = DATA / 'jobs' / key; j['state'] = 'working'
            try: self.build(j, here); j['state'] = 'done'
            except make.ScanError as e: j.update(state='failed', step=str(e))
            except BaseException: traceback.print_exc(); j.update(state='failed', step='Something went wrong on this computer. The reason is in its window.')
            finally: shutil.rmtree(here, ignore_errors=True)

    def build(self, j, here):
        from PIL import Image, ImageOps
        Image.MAX_IMAGE_PIXELS = 120_000_000; v = j['vehicle']; walk = here / 'walk'; walk.mkdir(); shots = []; source = walk
        for i, f in enumerate(j['files']):
            raw = here / f'{i}.in'
            if f['kind'] == 'video': source = raw; continue
            try:
                with Image.open(raw, formats=['JPEG', 'PNG', 'WEBP']) as im: im = ImageOps.exif_transpose(im).convert('RGB')
            except Exception: raise make.ScanError('One of the pictures could not be read. Use JPEG, PNG or WebP.')
            im.thumbnail((1920, 1920), Image.LANCZOS)  # drawn afresh, so no location or camera data is kept
            if f['kind'] == 'close': shots.append((im, f['label'] or 'Close-up'))
            else: im.save(walk / f'{i:04d}.jpg', quality=95)
            raw.unlink()
        out = here / f'{v}.spz'; info = make.run(source, out, j['length'], here / 'work', j['wide'], j['height'], turn=j['turn'], tell=lambda t: j.update(step=t)); stamp = secrets.token_hex(6); home = DATA / 'scans'; self.remove(v)
        names = []
        for n, (im, label) in enumerate(shots): name = f'{v}-{stamp}-{n}.jpg'; im.save(home / name, quality=86); names.append({'file': f'api/scan/{name}', 'w': im.width, 'h': im.height, 't': label})
        shutil.move(out, home / f'{v}-{stamp}.spz'); (home / f'{v}.json').write_text(json.dumps({'vehicle': v, 'file': f'api/scan/{v}-{stamp}.spz', 'date': date.today().isoformat(), 'length': info['length'], 'wide': info['wide'], 'height': info['height'], 'seen': info.get('seen'), 'shots': names}), 'utf-8')

    def remove(self, v):
        for f in (DATA / 'scans').glob(f'{v}[-.]*'): f.unlink()


class Page(BaseHTTPRequestHandler):
    server_version, sys_version, timeout = 'desk', '', 60

    def log_message(self, *a): pass

    def send(self, status, body=b'', kind='application/json', more=None):
        if not isinstance(body, bytes): body = json.dumps(body).encode()
        self.send_response(status)
        for k, v in {'Content-Type': kind, 'Content-Length': str(len(body)), 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'", 'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-cache', **(more or {})}.items(): self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD': self.wfile.write(body)

    # A web page elsewhere must not reach this server through a name that points here.
    def local(self):
        host = re.sub(r':\d+$', '', self.headers.get('Host') or '').strip('[]')
        try: return host == 'localhost' or bool(ipaddress.ip_address(host))
        except ValueError: return False

    def refuse(self, status, text): self.close_connection = True; self.send(status, {'error': text})

    def do_GET(self):
        if not self.local(): return self.refuse(421, 'Unknown address.')
        path = self.path.split('?')[0]; desk = self.server.desk
        if path == '/api/scans': return self.send(200, desk.scans())
        if m := re.fullmatch(r'/api/jobs/([A-Za-z0-9_-]{22})', path):
            j = desk.jobs.get(m[1]); return self.send(200, {'state': j['state'], 'step': j['step']}) if j else self.refuse(404, 'Not found.')
        if m := re.fullmatch(r'/api/scan/([CTM]\d{3}-[0-9a-f]{12}(?:-\d{1,2}\.jpg|\.spz))', path): return self.file(DATA / 'scans' / m[1], {'Cache-Control': 'max-age=31536000, immutable'})
        if path in ('/', '/index.html'):
            html = (ROOT / 'index.html').read_text('utf-8').replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n<meta name="scan-helper" content="on">', 1); return self.send(200, html.encode(), KINDS['.html'])
        f = (ROOT / path.lstrip('/')).resolve()
        if f == ROOT / 'og.jpg' or f.is_relative_to(ROOT / 'assets'): return self.file(f)
        self.refuse(404, 'Not found.')

    do_HEAD = do_GET

    def file(self, f, more=None):
        if f.suffix not in KINDS or not f.is_file(): return self.refuse(404, 'Not found.')
        self.send(200, f.read_bytes(), KINDS[f.suffix], more)

    def entry(self):
        """The checks every change has to pass. Returns True when the request may go on."""
        origin = self.headers.get('Origin')
        if not self.local() or (origin and origin != f'http://{self.headers.get("Host")}'): self.refuse(403, 'Not from here.'); return False
        ok = self.server.desk.allowed(self.headers.get('X-Desk-Code'), self.client_address[0])
        if ok != 200: self.refuse(ok, 'That is not the desk code.' if ok == 401 else 'Too many wrong codes. Wait ten minutes.'); return False
        return True

    def size(self):
        n = self.headers.get('Content-Length', ''); return int(n) if re.fullmatch(r'\d{1,11}', n) else -1

    def do_POST(self):
        if not self.entry(): return
        desk = self.server.desk
        try:
            if self.path == '/api/jobs':
                n = self.size()
                if not 0 < n <= 100_000: return self.refuse(413, 'Too large.')
                return self.send(201, {'job': desk.open(json.loads(self.rfile.read(n)))})
            if (m := re.fullmatch(r'/api/jobs/([A-Za-z0-9_-]{22})/start', self.path)) and m[1] in desk.jobs: desk.start(m[1]); return self.send(202, {})
        except (ValueError, UnicodeDecodeError) as e: return self.refuse(400, str(e) if type(e) is ValueError else 'That could not be read.')
        self.refuse(404, 'Not found.')

    def do_PUT(self):
        if not self.entry(): return
        m = re.fullmatch(r'/api/jobs/([A-Za-z0-9_-]{22})/(\d{1,3})', self.path); j = self.server.desk.jobs.get(m[1]) if m else None; i = int(m[2]) if m else 0
        if not j or j['state'] != 'sending' or i >= len(j['files']): return self.refuse(404, 'Not found.')
        f = j['files'][i]; left = self.size()
        if left != f['size']: return self.refuse(400, 'The size does not match.')
        with open(DATA / 'jobs' / m[1] / f'{i}.in', 'wb') as out:
            while left:
                b = self.rfile.read(min(left, MB))
                if not b: return self.refuse(400, 'The file was cut short.')
                out.write(b); left -= len(b)
        f['here'] = True; self.send(200, {})

    def do_DELETE(self):
        if not self.entry(): return
        if not (m := re.fullmatch(r'/api/scans/([CTM]\d{3})', self.path)): return self.refuse(404, 'Not found.')
        self.server.desk.remove(m[1]); self.send(200, {})


class Server(ThreadingHTTPServer):
    daemon_threads, allow_reuse_address = True, os.name != 'nt'

    def __init__(self, at): super().__init__(at, Page); self.desk = Desk(); self.room = threading.BoundedSemaphore(48)

    def process_request(self, request, address):
        if not self.room.acquire(blocking=False): return self.shutdown_request(request)
        super().process_request(request, address)

    def process_request_thread(self, request, address):
        try: super().process_request_thread(request, address)
        finally: self.room.release()

    def handle_error(self, request, address): pass  # a visitor who leaves mid-download is not an error


def lan_address():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try: s.connect(('192.0.2.1', 9)); return s.getsockname()[0]  # nothing is sent
        except OSError: return None


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); p.add_argument('--lan', action='store_true'); p.add_argument('--port', type=int, default=8750); a = p.parse_args()
    make.tool('colmap'); make.tool('brush'); s = Server(('0.0.0.0' if a.lan else '127.0.0.1', a.port)); print(f'Rental desk: http://127.0.0.1:{a.port}')
    if a.lan and (ip := lan_address()): print(f'On a phone:  http://{ip}:{a.port}')
    print(f'Desk code:   {s.desk.code}', flush=True)
    try: s.serve_forever()
    except KeyboardInterrupt: pass
