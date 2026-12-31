# Scan a vehicle for the bay

This folder turns a phone film of a parked vehicle into a 3D scan that visitors can walk round on the rental page, with the scratches and dents it has that day. The work is done on your own computer and costs nothing.

## What you need

- Windows with an NVIDIA graphics card (tested with an RTX 2060 laptop card, 6 GB)
- 16 GB of memory, with most of it free
- Python 3.12 or newer
- 12 GB of free disk space while a scan is being made

On Linux, install COLMAP and Brush yourself and point `SCAN_COLMAP` and `SCAN_BRUSH` at the programs. That has not been tested.

## Set up once

```
cd scan
python -m pip install -r requirements.txt
python make.py setup
```

`setup` downloads COLMAP 4.2.1, Brush 0.3.0 and the cut-out model BiRefNet from GitHub releases, compares each with the checksum written in `make.py`, and puts them into `scan/tools`. Together they take a little over 1 GB.

## Open the desk

```
python serve.py
```

Open the address it prints. The page is the same rental page, and under Desk each vehicle now has a working "Scan it" button. The desk code printed in the window is asked for when you send pictures or remove a scan.

To film with a phone, start it with `python serve.py --lan`. The window then also prints an address for phones on the same Wi-Fi. Windows may ask whether Python may accept connections; allow it for private networks only.

## Taking the film

1. Park with about two metres of free ground on every side.
2. Start at the front and walk once round the vehicle, slowly, for about a minute. If you started at the back, tick the box for it.
3. Keep the whole vehicle and some ground in the picture. Even daylight works best. Hard sun, rain and a freshly washed car with strong reflections all make the scan worse.
4. Take close-ups of the seats, the dashboard, the boot and any damage. These appear under Photographs with the date of the scan.

Separate pictures work too: 60 to 200, each showing about half of what the last one showed.

Before you publish a scan, look at anything personal left on the seats. A scan made through the page shows the number plate as it is; to blank it, use `--hide` as described below.

## Without the page

```
python make.py run walk.mp4 out.spz --length 4.59
```

`--length` is the true length of the vehicle in metres. It sets the scale. Two more options take places in metres, measured from the ground under the middle of the vehicle, with x to its left, y up and z out of its nose:

- `--hide x,y,z,width,height,depth` puts a blank plate in place of the number plate there.
- `--wheel x,y,z,radius,width` keeps a wheel that stood in deep shade and would otherwise be cut away as shadow. Give it once for each wheel.

The Opel on the public page was made with both.

To show a scan on the public page, copy the `.spz` file into `assets/scans` and add it to `assets/scans/scans.json`.

## How it works

1. The sharpest frame of each short stretch of the film is kept.
2. COLMAP finds the same points in many frames and works out where each was taken. Frames of the same side taken at different moments are then compared as well, and the positions are worked out again.
3. `make.py` finds the ground and the outline of the vehicle among those points, and works out which sides were filmed.
4. BiRefNet cuts the vehicle out of about 150 frames. A frame is left out when its cut disagrees with the points.
5. Brush trains a cloud of small coloured patches (Gaussian splats) until it looks like the cut-out frames.
6. The vehicle is stood on the ground with its nose forward, at its true length.

A side that was not filmed is not made up. The page stops the walk there and says so.

On the laptop it was written on, a film of 246 MB took 57 minutes from sending to finished scan: 15 for the positions, 18 for the cutting and 24 for the training. The page shows how far it is.

Glass, chrome and black paint are the weak spots, because they show reflections that move as you walk. Parts nobody filmed, such as the underside and the roof of a tall van, stay empty or blurred.

## Safety

- Looking at scans needs no code. Sending pictures and removing scans needs the desk code. Eight wrong codes from one address, or sixty in all, close it for ten minutes.
- Pictures are drawn afresh before they are used, so the place and the camera data stored in them are dropped. Films and pictures are deleted when the scan is finished. The scan and the close-ups stay in `scan/data` until you remove them.
- The page runs over plain HTTP. On a Wi-Fi you share with strangers, others could read the desk code. Use `--lan` on a network you trust, and do not forward its port to the internet.
- Films are read by FFmpeg, which is limited to MP4, MOV, WebM, MKV and AVI, and their pictures by COLMAP. Give the desk code only to people you would let send you files.
- A public service would need HTTPS, accounts, limits in front of the server and a rented graphics card. This folder does not provide those.

## Tests

`python -m unittest test_scan` checks the server and the file format without a graphics card.
