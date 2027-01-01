"""ApexDrive on your own computer, with the admin switched on.

    python serve.py            opens the admin in the browser of this computer

The admin adds vehicles and puts films or pictures of them on the page. Where the 3D tools are set up,
a film also becomes a 3D model. Everything stays in scan/data. A phone on the same Wi-Fi joins through
the code shown under "Use your phone".
"""
import argparse, collections, hashlib, ipaddress, json, os, queue, re, secrets, shutil, socket, threading, time, traceback, webbrowser
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import make

ROOT = make.HERE.parent
DATA = make.HERE / 'data'
KINDS = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.spz': 'application/octet-stream', '.json': 'application/json'}
VEHICLE = re.compile(r'[CTM]\d{3}')
MB = 1 << 20
LIMIT = {'video': 1500 * MB, 'turn': 10 * MB, 'outside': 40 * MB, 'close': 40 * MB}
FILES, CLOSE, TURN, LEAST, FOR_3D, TOTAL, WAITING, ADDED = 500, 20, 72, 8, 20, 2500 * MB, 4, 60
LINK, SESSION = 600, 12 * 3600  # seconds a sign-in link and a sign-in last
GEARBOX, FUEL = ('Manual', 'Automatic'), ('Petrol', 'Diesel', 'Hybrid', 'Electric')
SHAPE = {'Car': (.39, .32), 'Truck': (.38, .42), 'Motorcycle': (.37, .54)}  # width and height against the length
hashed = lambda key: hashlib.sha256(key.encode()).hexdigest()
number = lambda x, lo, hi: not isinstance(x, bool) and isinstance(x, (int, float)) and lo <= x <= hi
plain = lambda x, n: re.sub(r'\s+', ' ', re.sub(r'[\x00-\x1f<>]', ' ', x)).strip()[:n] if isinstance(x, str) else ''


def check(x):
    """A vehicle from the add form, field by field. The same rules as web/src/fleet.js."""
    if not isinstance(x, dict): raise ValueError('That could not be read.')
    kind, name = x.get('type'), plain(x.get('name'), 40)
    if len(name) < 2: raise ValueError('Give the vehicle a name, such as Toyota Corolla.')
    if kind not in SHAPE: raise ValueError('Choose what kind of vehicle it is.')
    if not number(x.get('rate'), 1, 5000): raise ValueError('The day rate must be from 1 to 5,000.')
    if not number(x.get('year'), 1900, 2100) or x['year'] % 1: raise ValueError('Enter the year with four digits.')
    if not number(x.get('seats'), 1, 60) or x['seats'] % 1: raise ValueError('Seats must be from 1 to 60.')
    if x.get('gearbox') not in GEARBOX or x.get('fuel') not in FUEL: raise ValueError('Choose the gearbox and what it runs on.')
    if not number(x.get('length'), 1, 15): raise ValueError('The length must be from 1 to 15 metres.')
    long = round(x['length'], 2); wide, high = SHAPE[kind]
    return {'type': kind, 'name': name, 'year': int(x['year']), 'rate': round(x['rate'], 2), 'seats': int(x['seats']), 'gearbox': x['gearbox'], 'fuel': x['fuel'], 'carry': plain(x.get('carry'), 40), 'length': long, 'wide': round(long * wide, 2), 'height': round(long * high, 2)}


def ready():
    """Whether this computer can make 3D models."""
    try: make.tool('colmap'); make.tool('brush')
    except SystemExit: return False
    return (make.TOOLS / 'cutter.onnx').exists()


class Desk:
    def __init__(self):
        self.jobs, self.lock, self.todo, self.wrong = {}, threading.RLock(), queue.Queue(), collections.defaultdict(collections.deque)
        self.links, self.sessions, self.phone = {}, {}, None  # links and sessions are kept as hashes
        (DATA / 'scans').mkdir(parents=True, exist_ok=True); shutil.rmtree(DATA / 'jobs', ignore_errors=True); threading.Thread(target=self.work, daemon=True).start()

    # ---- signing in ----
    def link(self):
        key, now = secrets.token_urlsafe(24), time.time()
        with self.lock: self.links = {k: v for k, v in self.links.items() if v[0] > now}; self.links[hashed(key)] = [now + LINK, 3]
        return key

    def enter(self, key, who):
        """A session for a good link, or the status to refuse with. A link works three times, because phones open links to preview them."""
        now, h = time.time(), hashed(key)
        with self.lock:
            for k in (who, '*'):
                while self.wrong[k] and self.wrong[k][0] < now - 600: self.wrong[k].popleft()
            if len(self.wrong[who]) >= 8 or len(self.wrong['*']) >= 60: return 429
            it = self.links.get(h)
            if not it or it[0] < now or it[1] < 1: self.wrong[who].append(now); self.wrong['*'].append(now); print(f'{time.strftime("%H:%M:%S")} a sign-in link from {who} was refused', flush=True); return 401
            it[1] -= 1; self.sessions = dict([(k, t) for k, t in self.sessions.items() if t > now][-19:]); session = secrets.token_urlsafe(32); self.sessions[hashed(session)] = now + SESSION
        print(f'{time.strftime("%H:%M:%S")} signed in: {who}', flush=True); return session

    def known(self, session): return bool(session) and self.sessions.get(hashed(session), 0) > time.time()

    # ---- vehicles ----
    def vehicles(self):
        with self.lock:
            try: raw = json.loads((DATA / 'fleet.json').read_text('utf-8'))
            except (OSError, ValueError): return []
        out = []
        for x in raw if isinstance(raw, list) else []:
            try:
                if VEHICLE.fullmatch(str(x.get('id'))): out.append({'id': x['id'], **check(x)})
            except (ValueError, AttributeError): pass
        return out

    def save(self, name, data): t = DATA / f'{name}.new'; t.write_text(json.dumps(data), 'utf-8'); os.replace(t, DATA / name)

    def add(self, want):
        v = check(want)
        with self.lock:
            now = self.vehicles(); taken = {x['id'] for x in now}
            if len(now) >= ADDED: raise ValueError('The fleet is full.')
            v = {'id': next(i for n in range(101, 1000) if (i := f'{v["type"][0]}{n}') not in taken), **v}; self.save('fleet.json', [*now, v]); return v

    def drop(self, v):
        with self.lock: self.save('fleet.json', [x for x in self.vehicles() if x['id'] != v]); self.remove(v)

    # ---- films ----
    def scans(self):
        out = []
        for f in sorted((DATA / 'scans').glob('*.json')):
            try: out.append(json.loads(f.read_text('utf-8')))
            except (ValueError, OSError): pass
        return out

    def open(self, want):
        if not isinstance(want, dict) or not VEHICLE.fullmatch(str(want.get('vehicle'))): raise ValueError('Unknown vehicle.')
        length, wide, height, files = (want.get(k) for k in ('length', 'wide', 'height', 'files'))
        if not number(length, 1, 15): raise ValueError('The length must be between 1 and 15 metres.')
        if any(x is not None and not number(x, .3, 8) for x in (wide, height)): raise ValueError('The width and height must be between 0.3 and 8 metres.')
        if not isinstance(files, list) or not 1 <= len(files) <= FILES: raise ValueError(f'Send between 1 and {FILES} files.')
        plan = []
        for f in files:
            kind, size = (f.get('kind'), f.get('size')) if isinstance(f, dict) else (None, None)
            if kind not in LIMIT or isinstance(size, bool) or not isinstance(size, int) or not 0 < size <= LIMIT[kind]: raise ValueError('One of the files is of the wrong kind or too large.')
            plan.append({'kind': kind, 'size': size, 'label': plain(f.get('label'), 60), 'here': False})
        if sum(f['size'] for f in plan) > TOTAL: raise ValueError('That is too much at once.')
        n = collections.Counter(f['kind'] for f in plan)
        if n['video'] > 1 or (n['video'] and n['outside']) or (n['turn'] and not n['video']) or n['turn'] > TURN or n['close'] > CLOSE or 0 < n['outside'] < LEAST: raise ValueError(f'Send up to {CLOSE} photographs, and one film or at least {LEAST} pictures taken step by step round the vehicle.')
        model = bool(n['video'] or n['outside'] >= FOR_3D) and ready()
        with self.lock:
            now = time.time()
            for k in [k for k, j in self.jobs.items() if j['state'] == 'sending' and j['at'] < now - 1200]: shutil.rmtree(DATA / 'jobs' / k, ignore_errors=True); del self.jobs[k]
            for k in [k for k, j in self.jobs.items() if j['state'] in ('done', 'failed')][:-20]: del self.jobs[k]
            if any(j['vehicle'] == want['vehicle'] and j['state'] in ('waiting', 'working') for j in self.jobs.values()): raise ValueError('This vehicle\u2019s last film is still being worked on.')
            if sum(j['state'] in ('sending', 'waiting', 'working') for j in self.jobs.values()) >= WAITING: raise ValueError('Other films are waiting. Try again when one is done.')
            if shutil.disk_usage(DATA).free < 4 * 1024 * MB: raise ValueError('This computer needs at least 4 GB of free space.')
            if model and shutil.disk_usage(DATA).free < 12 * 1024 * MB: model = False
            key = secrets.token_urlsafe(16); self.jobs[key] = {'state': 'sending', 'step': '', 'film': False, 'model': model, 'vehicle': want['vehicle'], 'length': float(length), 'wide': wide, 'height': height, 'closed': want.get('closed') is True, 'files': plan, 'at': now}
        (DATA / 'jobs' / key).mkdir(parents=True); return key

    def list(self): return [{'job': k, **{n: j[n] for n in ('vehicle', 'state', 'step', 'film', 'model')}} for k, j in reversed(list(self.jobs.items()))]

    def start(self, key):
        j = self.jobs[key]
        with self.lock:
            if j['state'] != 'sending' or not all(f['here'] for f in j['files']): raise ValueError('Some files have not arrived.')
            j['state'] = 'waiting'
        threading.Thread(target=self.run, args=(key, self.publish, True), daemon=True).start()

    def run(self, key, part, more=False):
        """One part of a job. The film goes on the page at once; the 3D models are made one after another."""
        j = self.jobs[key]; here = DATA / 'jobs' / key; last = True
        try:
            part(j, here); last = not (more and j['model'])
            if last: j['state'] = 'done'
        except make.ScanError as e: j.update(state='failed', step=str(e))
        except BaseException: traceback.print_exc(); j.update(state='failed', step='Something went wrong on this computer. The reason is in its window.')
        if last: shutil.rmtree(here, ignore_errors=True)
        else: self.todo.put(key)

    def work(self):
        while True: key = self.todo.get(); self.jobs[key]['state'] = 'working'; self.run(key, self.build)

    def publish(self, j, here):
        from PIL import Image, ImageOps
        Image.MAX_IMAGE_PIXELS = 120_000_000; v, walk = j['vehicle'], here / 'walk'; walk.mkdir(); turn, shots, film = [], [], None
        for i, f in enumerate(j['files']):
            raw = here / f'{i}.in'
            if f['kind'] == 'video': film = raw; continue
            try:
                with Image.open(raw, formats=['JPEG', 'PNG', 'WEBP']) as im: im = ImageOps.exif_transpose(im).convert('RGB')
            except Exception: raise make.ScanError('One of the pictures could not be read. Use JPEG, PNG or WebP.')
            im.thumbnail((1920, 1920), Image.LANCZOS)  # drawn afresh, so no location or camera data is kept
            if f['kind'] == 'close': shots.append((im, f['label'] or 'Close-up'))
            else: to = walk / f'{i:04d}.jpg'; im.save(to, quality=95 if f['kind'] == 'outside' else 84); turn.append(to)
            raw.unlink()
        home, stamp, names, files = DATA / 'scans', secrets.token_hex(6), [], []
        for n, (im, label) in enumerate(shots): name = f'{v}-{stamp}-{n}.jpg'; files.append(name); im.save(here / name, quality=86); names.append({'file': f'api/scan/{name}', 'w': im.width, 'h': im.height, 't': label})
        if film or turn:
            if not turn: few = here / 'few'; few.mkdir(); make.frames(film, few, count=60, side=1280); turn = sorted(few.iterdir()); j['closed'] = closes(turn)
            if len(turn) < LEAST: raise make.ScanError('The film is too short. Walk all the way round before you stop.')
            turn = [turn[round(i * (len(turn) - 1) / (min(len(turn), TURN) - 1))] for i in range(min(len(turn), TURN))]
            for n, f in enumerate(turn):
                with Image.open(f) as im: im.thumbnail((1280, 1280), Image.LANCZOS); im.save(here / f'{v}-{stamp}-t{n:02d}.jpg', quality=82)
        walked = [f'{v}-{stamp}-t{n:02d}.jpg' for n in range(len(turn))]; info = {'vehicle': v, 'date': date.today().isoformat(), 'closed': j['closed'], 'turn': [f'api/scan/{n}' for n in walked], 'shots': names}
        with self.lock:
            old = next((x for x in self.scans() if x.get('vehicle') == v), None) if not turn else None
            if old and old.get('turn'):  # photographs alone leave the film and its 3D model in their place
                for f in home.glob(f'{v}-*.jpg'):
                    if f'api/scan/{f.name}' not in old['turn']: f.unlink(missing_ok=True)
                info = {**old, 'shots': names, 'taken': info['date']}
            else: self.remove(v)
            for name in files + walked: shutil.move(here / name, home / name)
            j.update(source=film or walk, info=info, stamp=stamp); self.save(f'scans/{v}.json', info)
        j['film'] = True

    def build(self, j, here):
        v, home = j['vehicle'], DATA / 'scans'; out = here / f'{v}.spz'; info = make.run(j['source'], out, j['length'], here / 'work', j['wide'], j['height'], tell=lambda t: j.update(step=t)); name = f'{v}-{j["stamp"]}.spz'
        with self.lock:
            if not (home / f'{v}-{j["stamp"]}-t00.jpg').exists(): raise make.ScanError('The film was removed before its 3D model was ready.')
            shutil.move(out, home / name); self.save(f'scans/{v}.json', {**j['info'], 'file': f'api/scan/{name}', 'length': info['length'], 'wide': info['wide'], 'height': info['height'], 'seen': info.get('seen')})

    def remove(self, v):
        with self.lock:
            for f in (DATA / 'scans').glob(f'{v}[-.]*'):
                try: f.unlink()
                except OSError: pass  # still being read by a visitor; nothing points to it any more


def closes(files):
    """Whether the walk came back to where it began: the first and last pictures are then more alike than two sides are."""
    import numpy as np
    from PIL import Image
    if len(files) < 8: return False
    a = [np.asarray(Image.open(f).convert('L').resize((16, 16)), float) for f in files]; q = len(a) // 4; return bool(np.abs(a[0] - a[-1]).mean() < .75 * np.median([np.abs(a[i] - a[i + q]).mean() for i in range(len(a) - q)]))


class Page(BaseHTTPRequestHandler):
    server_version, sys_version, timeout = 'desk', '', 60

    def log_message(self, *a): pass

    def send(self, status, body=b'', kind='application/json', more=None):
        if not isinstance(body, bytes): body = json.dumps(body).encode()
        self.send_response(status)
        for k, v in {'Content-Type': kind, 'Content-Length': str(len(body)), 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'", 'Cross-Origin-Resource-Policy': 'same-origin', 'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()', 'Cache-Control': 'no-cache', **(more or {})}.items(): self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD': self.wfile.write(body)

    # A web page elsewhere must not reach this server through a name that points here.
    def local(self):
        host = re.sub(r':\d+$', '', self.headers.get('Host') or '').strip('[]')
        try: return host == 'localhost' or bool(ipaddress.ip_address(host))
        except ValueError: return False

    def refuse(self, status, text): self.close_connection = True; self.send(status, {'error': text})

    def signed(self):
        m = re.search(r'(?:^|;\s*)apexdrive=([\w-]{43})(?:;|$)', self.headers.get('Cookie') or ''); return self.server.desk.known(m[1]) if m else False

    def here(self): return ipaddress.ip_address(self.client_address[0]).is_loopback

    def do_GET(self):
        if not self.local(): return self.refuse(421, 'Unknown address.')
        path, _, query = self.path.partition('?'); desk = self.server.desk
        if path == '/enter':
            m = re.fullmatch(r'key=([\w-]{32})(?:&to=([CTM]\d{3}))?', query); got = desk.enter(m[1] if m else '', self.client_address[0]) if self.command == 'GET' else 401
            if isinstance(got, int): return self.send(got, ENDED.encode(), KINDS['.html'], {'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"})
            return self.send(303, b'', KINDS['.html'], {'Location': f'/#admin/film/{m[2]}' if m[2] else '/#admin/vehicles', 'Cache-Control': 'no-store', 'Set-Cookie': f'apexdrive={got}; Path=/; HttpOnly; SameSite=Strict; Max-Age={SESSION}'})
        if path == '/api/me': return self.send(200, {'in': self.signed(), 'here': self.here(), 'models': ready()})
        if path == '/api/vehicles': return self.send(200, desk.vehicles())
        if path == '/api/scans': return self.send(200, desk.scans())
        if path == '/api/jobs': return self.send(200, desk.list()) if self.signed() else self.refuse(401, 'Sign in first.')
        if m := re.fullmatch(r'/api/scan/([CTM]\d{3}-[0-9a-f]{12}(?:-t?\d{1,2}\.jpg|\.spz))', path): return self.file(DATA / 'scans' / m[1], {'Cache-Control': 'max-age=31536000, immutable'})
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
        if not self.signed(): self.refuse(401, 'Sign in from the rental computer first.'); return False
        return True

    def size(self):
        n = self.headers.get('Content-Length', ''); return int(n) if re.fullmatch(r'\d{1,11}', n) else -1

    def do_POST(self):
        if not self.entry(): return
        desk = self.server.desk
        try:
            if self.path in ('/api/jobs', '/api/vehicles', '/api/phone'):
                n = self.size()
                if not 0 < n <= 100_000: return self.refuse(413, 'Too large.')
                want = json.loads(self.rfile.read(n))
                if self.path == '/api/jobs': return self.send(201, {'job': desk.open(want)})
                if self.path == '/api/vehicles': return self.send(201, desk.add(want))
                if not self.here(): return self.refuse(403, 'Only the rental computer can invite a phone.')
                to = want.get('vehicle') if isinstance(want, dict) else None; return self.send(200, {'url': f'{self.server.for_phones()}/enter?key={desk.link()}' + (f'&to={to}' if VEHICLE.fullmatch(str(to)) else '')})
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
        f['here'] = True; j['at'] = time.time(); self.send(200, {})

    def do_DELETE(self):
        if not self.entry(): return
        if not (m := re.fullmatch(r'/api/(scans|vehicles)/([CTM]\d{3})', self.path)): return self.refuse(404, 'Not found.')
        (self.server.desk.remove if m[1] == 'scans' else self.server.desk.drop)(m[2]); self.send(200, {})


class Server(ThreadingHTTPServer):
    daemon_threads, allow_reuse_address, request_queue_size = True, os.name != 'nt', 64  # a page asks for many files at once

    def __init__(self, at, desk=None): super().__init__(at, Page); self.desk = desk or Desk(); self.room = threading.BoundedSemaphore(48)

    def for_phones(self):
        """Opens the page to the network the first time a phone is asked for. Until then only this computer can reach it."""
        ip, port = lan_address(), self.server_address[1]
        if not ip: raise ValueError('This computer is not on a network a phone could join.')
        with self.desk.lock:
            if not self.desk.phone or self.desk.phone.server_address[0] != ip:
                if self.desk.phone: self.desk.phone.shutdown(); self.desk.phone.server_close(); self.desk.phone = None
                try: self.desk.phone = Server((ip, port), self.desk)
                except OSError: raise ValueError('The network address is in use by another program. Close this window and start again.')
                threading.Thread(target=self.desk.phone.serve_forever, daemon=True).start(); print(f'Open to phones on this network: http://{ip}:{port}', flush=True)
        return f'http://{ip}:{port}'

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


ENDED = '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>ApexDrive</title><h1>This link has ended</h1><p>Links work for ten minutes. Show a new code on the rental computer, or press Enter in its window.</p></html>'


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); p.add_argument('--port', type=int, default=8750); p.add_argument('--quiet', action='store_true', help='print the sign-in link and open no browser'); a = p.parse_args()
    for port in range(a.port, a.port + 10):
        try: s = Server(('127.0.0.1', port)); break
        except OSError: continue
    else: raise SystemExit('No free port was found. Is the admin open already?')
    threading.Thread(target=s.serve_forever, daemon=True).start()
    print('ApexDrive is running. Keep this window open while you use it, and close it to stop.\n' + ('Films become 3D models here.' if ready() else 'Films and pictures work. For 3D models as well, run once: python make.py setup') + '\nPress Enter to open the admin again.', flush=True)
    while True:
        link = f'http://127.0.0.1:{port}/enter?key={s.desk.link()}'
        if a.quiet or not webbrowser.open(link): print(link, flush=True)
        try: input()
        except EOFError: threading.Event().wait()
        except KeyboardInterrupt: break
