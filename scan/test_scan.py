"""python -m unittest test_scan      (no graphics card needed)"""
import gzip, http.client, io, json, struct, tempfile, threading, time, unittest
from pathlib import Path
from unittest import mock

import numpy as np
from PIL import Image

import make, serve


def jpeg(w=80, h=60, exif=None):
    b = io.BytesIO(); Image.new('RGB', (w, h), (180, 40, 40)).save(b, 'JPEG', **({'exif': exif} if exif else {})); return b.getvalue()


class Spz(unittest.TestCase):
    def test_what_is_written_can_be_read(self):
        rng = np.random.default_rng(1); n = 500; q = rng.normal(size=(n, 4)); q /= np.linalg.norm(q, axis=1, keepdims=True)
        s = {'xyz': rng.uniform(-2, 2, (n, 3)), 'scale': rng.uniform(.002, .2, (n, 3)), 'rot': q, 'alpha': rng.uniform(0, 1, n), 'rgb': rng.uniform(.05, .95, (n, 3))}
        with tempfile.TemporaryDirectory() as d:
            make.write_spz(s, Path(d) / 'a.spz'); raw = gzip.decompress((Path(d) / 'a.spz').read_bytes())
        self.assertEqual(struct.unpack('<III', raw[:12]), (0x5053474E, 3, n)); self.assertEqual(len(raw), 16 + n * 20)
        p = np.frombuffer(raw, np.uint8, n * 9, 16).reshape(n, 3, 3).astype(int); v = p[..., 0] | p[..., 1] << 8 | p[..., 2] << 16; v = np.where(v >> 23, v - (1 << 24), v) / 4096
        far = np.linalg.norm(v[:, None] - s['xyz'][None], axis=2); self.assertLess(far.min(1).max(), 3e-4); self.assertEqual(len(set(far.argmin(1))), n)


class Ground(unittest.TestCase):
    def test_finds_the_street_under_a_box(self):
        rng = np.random.default_rng(2); street = np.c_[rng.uniform(-6, 6, 3000), rng.normal(0, .004, 3000), rng.uniform(-6, 6, 3000)]; box = rng.uniform([-1, 0, -2], [1, 1.4, 2], (2000, 3)); a = np.linspace(0, 6.28, 60); eyes = np.c_[4 * np.cos(a), np.full(60, 1.5), 4 * np.sin(a)]
        up, base = make.ground(np.r_[street, box], np.array([0, 1.0, 0]), eyes, rng); self.assertGreater(up[1], .9999); self.assertLess(abs(base @ up), .01)

    def test_a_turn_by_quaternion_matches_the_matrix(self):
        for axis in (0, 1, 2):
            R = np.eye(3); i, j = [k for k in range(3) if k != axis]; R[i, i] = R[j, j] = np.cos(3.1); R[i, j], R[j, i] = -np.sin(3.1), np.sin(3.1); w, x, y, z = make.quat_of(R); v = np.array([.3, -.5, .8]); u = np.array([x, y, z])
            np.testing.assert_allclose(v + 2 * np.cross(u, np.cross(u, v) + w * v), R @ v, atol=1e-6)


class Filmed(unittest.TestCase):
    def test_a_side_nobody_filmed_is_noticed(self):
        ring = lambda a: np.c_[3 * np.sin(np.radians(a)), np.ones(len(a)), 3 * np.cos(np.radians(a))]; self.assertIsNone(make.filmed(ring(np.arange(0, 360, 5)))); a, b = make.filmed(ring(np.arange(-200, 41, 4))); self.assertAlmostEqual(a, -192, delta=.2); self.assertAlmostEqual(b, 32, delta=.2)


class Film(unittest.TestCase):
    def test_a_film_is_read_but_a_playlist_is_not(self):
        import imageio_ffmpeg, subprocess
        with tempfile.TemporaryDirectory() as d:
            d = Path(d); out = d / 'out'; out.mkdir(); subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10:duration=3', '-pix_fmt', 'yuv420p', '-f', 'mp4', str(d / '0.in')], check=True); self.assertGreater(make.frames(d / '0.in', out), 20)
            subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-i', str(d / '0.in'), '-c', 'copy', str(d / 'part.ts')], check=True)
            (d / 'list.m3u8').write_text('#EXTM3U\n#EXT-X-TARGETDURATION:3\n#EXTINF:3,\npart.ts\n#EXT-X-ENDLIST\n'); (d / 'text.in').write_text('no film')
            for name in ('list.m3u8', 'text.in'):
                with self.assertRaises(make.ScanError): make.frames(d / name, out)


class Plate(unittest.TestCase):
    def test_nothing_of_the_number_is_left(self):
        rng = np.random.default_rng(3); n = 4000; xyz = np.c_[rng.uniform(-.8, .8, n), rng.uniform(.2, 1, n), 2.2 + rng.normal(0, .004, n)]; s = {'xyz': xyz, 'scale': np.full((n, 3), .01), 'rot': np.tile([1.0, 0, 0, 0], (n, 1)), 'alpha': np.full(n, .9), 'rgb': rng.uniform(0, 1, (n, 3))}
        out = make.cover(s, [[0, .5, 2.2, .52, .12, .2]]); old = (np.abs(xyz - [0, .5, 2.2]) < [.26, .06, .1]).all(1); new = out['xyz'][(~old).sum():]; self.assertGreater(old.sum(), 50); np.testing.assert_array_equal(out['xyz'][:(~old).sum()], xyz[~old])
        self.assertEqual(len(np.unique(out['rgb'][(~old).sum():], axis=0)), 1); self.assertLess(np.abs(new[:, 2] - 2.204).max(), .006); self.assertEqual({len(v) for v in out.values()}, {len(out['xyz'])})
        with self.assertRaises(make.ScanError): make.cover(s, [[0, 3, 2.2, .5, .1, .2]])


class Lookalikes(unittest.TestCase):
    def test_two_rounds_of_one_walk_are_compared_with_each_other(self):
        """A film that goes round twice: a picture of the first round is paired with its match in the second, never with its neighbours."""
        n = 40; body = struct.pack('<Q', 2 * n)
        for i in range(2 * n):
            a = 2 * np.pi * i / n; eye = 3.5 * np.array([np.sin(a), 0, np.cos(a)]); f = -eye / 3.5; R = np.stack([np.cross([0, -1.0, 0], f), [0, -1, 0], f]); t = -R @ eye
            body += struct.pack('<idddddddi', i + 1, *make.quat_of(R), *t, 1) + f'{i:04d}.jpg'.encode() + b'\0' + struct.pack('<Q', 0)
        with tempfile.TemporaryDirectory() as d: (Path(d) / 'images.bin').write_bytes(body); pairs = make.lookalikes(Path(d), each=3)
        found = {(int(a[:4]), int(b[:4])) for a, b in pairs}; self.assertTrue(all((i, i + n) in found for i in range(n))); self.assertTrue(all(b - a >= 15 for a, b in found))


class Desk(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory(); serve.DATA = Path(cls.dir.name); cls.trouble = None

        def fake(source, out, length, work, wide=None, height=None, turn=0, tell=print):
            if cls.trouble: raise cls.trouble
            tell('Building the 3D scan'); Path(out).write_bytes(b'scan'); return {'length': length, 'wide': 1.7, 'height': 1.4}
        cls.patch = mock.patch.object(make, 'run', fake); cls.patch.start(); cls.server = serve.Server(('127.0.0.1', 0)); cls.port = cls.server.server_address[1]; threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls): cls.server.shutdown(); cls.server.server_close(); cls.patch.stop(); cls.dir.cleanup()

    def setUp(self): self.server.desk.wrong.clear(); type(self).trouble = None

    def ask(self, method, path, body=None, code=True, **head):
        c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10); h = {'X-Desk-Code': self.server.desk.code} if code is True else {'X-Desk-Code': code} if code else {}
        c.request(method, path, json.dumps(body) if isinstance(body, (dict, list)) else body, {**h, **{k.replace('_', '-'): v for k, v in head.items()}}); r = c.getresponse(); data = r.read(); c.close()
        return r.status, (json.loads(data) if 'json' in (r.getheader('Content-Type') or '') else data), r

    def order(self, pics=2, **more):
        self.raw = jpeg(); files = [{'kind': 'outside', 'size': len(self.raw)}] * pics + [{'kind': 'close', 'size': len(self.raw), 'label': '<b>Seat</b>\n'}]; return {'vehicle': 'C001', 'length': 4.6, 'files': files, **more}

    def finish(self, job):
        for _ in range(200):
            j = self.ask('GET', f'/api/jobs/{job}')[1]
            if j['state'] in ('done', 'failed'): return j
            time.sleep(.02)
        raise AssertionError('the job never ended')

    def test_pictures_become_a_scan_and_leave_nothing_behind(self):
        status, r, _ = self.ask('POST', '/api/jobs', self.order()); self.assertEqual(status, 201); job = r['job']; self.assertEqual(self.ask('POST', f'/api/jobs/{job}/start')[0], 400)
        for i in range(3): self.assertEqual(self.ask('PUT', f'/api/jobs/{job}/{i}', self.raw)[0], 200)
        self.assertEqual(self.ask('POST', f'/api/jobs/{job}/start')[0], 202); self.assertEqual(self.finish(job)['state'], 'done'); scan = next(s for s in self.ask('GET', '/api/scans')[1] if s['vehicle'] == 'C001')
        self.assertEqual(self.ask('GET', '/' + scan['file'])[1], b'scan'); self.assertNotIn('<', scan['shots'][0]['t']); self.assertEqual(self.ask('GET', '/' + scan['shots'][0]['file'])[0], 200); time.sleep(.1); self.assertFalse((serve.DATA / 'jobs' / job).exists())
        self.assertEqual(self.ask('DELETE', '/api/scans/C001', code='WRONG')[0], 401); self.assertEqual(self.ask('DELETE', '/api/scans/C001')[0], 200); self.assertEqual(self.ask('GET', '/api/scans')[1], [])

    def test_camera_data_is_dropped(self):
        exif = Image.Exif(); exif[0x010F] = 'SECRETMAKER'; raw = jpeg(exif=exif); self.assertIn(b'SECRETMAKER', raw); o = self.order(); o['files'] = [{'kind': 'outside', 'size': len(raw)}, {'kind': 'close', 'size': len(raw)}]; o['vehicle'] = 'M001'; job = self.ask('POST', '/api/jobs', o)[1]['job']
        for i in range(2): self.ask('PUT', f'/api/jobs/{job}/{i}', raw)
        self.ask('POST', f'/api/jobs/{job}/start'); self.finish(job); shot = next((serve.DATA / 'scans').glob('M001*.jpg')).read_bytes(); self.assertNotIn(b'SECRETMAKER', shot); self.ask('DELETE', '/api/scans/M001')

    def test_a_file_that_is_no_picture_fails_politely(self):
        o = self.order(); o['files'] = [{'kind': 'outside', 'size': 9}]; job = self.ask('POST', '/api/jobs', o)[1]['job']; self.ask('PUT', f'/api/jobs/{job}/0', b'<script/>'); self.ask('POST', f'/api/jobs/{job}/start'); j = self.finish(job); self.assertEqual(j['state'], 'failed'); self.assertIn('could not be read', j['step'])

    def test_the_reason_for_a_failed_scan_is_told(self):
        type(self).trouble = make.ScanError('Walk more slowly.'); o = self.order(1); job = self.ask('POST', '/api/jobs', o)[1]['job']
        for i in range(2): self.ask('PUT', f'/api/jobs/{job}/{i}', self.raw)
        self.ask('POST', f'/api/jobs/{job}/start'); self.assertEqual(self.finish(job)['step'], 'Walk more slowly.')

    def test_the_code_is_needed_and_guessing_is_stopped(self):
        for method, path in (('POST', '/api/jobs'), ('PUT', '/api/jobs/' + 'a' * 22 + '/0'), ('DELETE', '/api/scans/C001')): self.assertEqual(self.ask(method, path, code=None)[0], 401)
        for _ in range(5): self.assertEqual(self.ask('POST', '/api/jobs', {}, code='AAAAAAAA')[0], 401)
        self.assertEqual(self.ask('POST', '/api/jobs', self.order())[0], 429)

    def test_other_web_pages_are_kept_out(self):
        self.assertEqual(self.ask('POST', '/api/jobs', self.order(), Origin='https://example.com')[0], 403); self.assertEqual(self.ask('POST', '/api/jobs', self.order(), Origin='null')[0], 403); self.assertEqual(self.ask('GET', '/', Host='example.com')[0], 421); self.assertEqual(self.ask('DELETE', '/api/scans/C001', Host='example.com')[0], 403)

    def test_only_the_site_itself_is_served(self):
        for path in ('/scan/serve.py', '/.git/config', '/assets/../README.md', '/assets/..%2f..%2fREADME.md', '/assets/..\\README.md', '//etc/passwd', '/C:/Windows/win.ini', '/assets', '/api/scan/../../serve.py', '/api/scan/C001.json', '/web/package.json'): self.assertEqual(self.ask('GET', path)[0], 404, path)
        status, page, r = self.ask('GET', '/'); self.assertEqual(status, 200); self.assertIn(b'name="scan-helper"', page); self.assertEqual(r.getheader('X-Content-Type-Options'), 'nosniff')

    def test_bad_orders_are_refused(self):
        one = {'kind': 'video', 'size': 10}
        for bad in ([], {}, self.order(vehicle='../x'), self.order(length=0), self.order(length=True), self.order(length='4'), self.order(height=90), self.order(files=[]), self.order(files=[one, one]), self.order(files=[one, {'kind': 'outside', 'size': 5}]), self.order(files=[{'kind': 'exe', 'size': 5}]), self.order(files=[{'kind': 'video', 'size': 10 ** 12}]), self.order(files=[{'kind': 'close', 'size': 5}]), self.order(files=[one] + [{'kind': 'close', 'size': 5}] * 13), self.order(files=[{'kind': 'outside', 'size': -1}])): self.assertEqual(self.ask('POST', '/api/jobs', bad)[0], 400, bad)
        self.assertEqual(self.ask('POST', '/api/jobs', b'{oops')[0], 400); self.assertEqual(self.ask('POST', '/api/jobs', b'x' * 100_001)[0], 413); self.assertEqual(self.ask('POST', '/api/jobs', b'NaN')[0], 400)

    def test_a_file_must_be_the_size_that_was_announced(self):
        job = self.ask('POST', '/api/jobs', self.order())[1]['job']; self.assertEqual(self.ask('PUT', f'/api/jobs/{job}/0', b'short')[0], 400); self.assertEqual(self.ask('PUT', f'/api/jobs/{job}/99', self.raw)[0], 404); self.server.desk.jobs.pop(job)


if __name__ == '__main__': unittest.main()
