# The admin on your own computer

The public page keeps everything in one browser. Run this folder on a computer in the shop and the vehicles and pictures added in the admin are shown to everyone who opens the page there. Where the 3D tools are installed, a film also becomes a 3D scan of the vehicle with the scratches it has that day.

## Start

On Windows, open `Start admin.cmd` in the folder above. The first time it installs four Python packages. Then the admin opens in the browser, signed in. Python 3.12 or newer has to be installed.

On other systems:

```
cd scan
python -m pip install -r requirements.txt
python serve.py
```

Keep the window open while you use the page. Press Enter in it to open the admin again.

## Put a vehicle on the page

1. Under Vehicles, choose one or press "Add a vehicle".
2. Add a picture of each side and of the inside. Up to 20 are kept for one vehicle.
3. Record or upload a film as well if you want a walk round it or a 3D scan.
4. Press "Put them on the site".

The pictures are on the page within seconds. Changing the pictures later leaves the film in its place. A 3D model takes about an hour and appears by itself.

To use a phone, press "Show the code" on the vehicle's page and point the phone's camera at it. The phone has to be on the same Wi-Fi. Windows may ask whether Python may accept connections; allow it for private networks only.

## 3D models

These are optional. They need Windows with an NVIDIA graphics card (tested with an RTX 2060 laptop card, 6 GB), 16 GB of memory with most of it free, and 12 GB of free disk space. Run this once:

```
python make.py setup
```

It downloads COLMAP 4.2.1, Brush 0.3.0 and the cut-out model BiRefNet from GitHub releases, compares each with the checksum written in `make.py`, and puts them into `scan/tools`. Together they take a little over 1 GB. On Linux, install COLMAP and Brush yourself and point `SCAN_COLMAP` and `SCAN_BRUSH` at the programs. That has not been tested.

A model is made from a film or from 20 pictures or more; 60 to 200 give a better one.

## Taking the film

1. Park with about two metres of free ground on every side.
2. Start at the front and walk once round the vehicle, slowly, for about a minute. Hold the phone sideways.
3. Keep the whole vehicle and some ground in the picture. Even daylight works best. Hard sun, rain and a freshly washed car with strong reflections all make the scan worse.

Pictures can take the place of a film. Step to the side between them, so that each shows about half of what the last one showed.

Look for anything personal left on the seats first. Films, and models made through the page, show the number plate as it is. To blank it on a model, use `--hide` as described below.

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

On the laptop it was written on, a film of 246 MB took 57 minutes from sending to finished scan: 15 for the positions, 18 for the cutting and 24 for the training. The page shows how far it is, and the film can be seen meanwhile.

Glass, chrome and black paint are the weak spots, because they show reflections that move as you walk. Parts nobody filmed, such as the underside and the roof of a tall van, stay empty or blurred.

## Safety

- Only this computer can reach the page until a phone is invited. From then on anyone on the same network can look at the page until the window is closed.
- Changes need a sign-in. The sign-in link in the code ends after ten minutes and three uses, and a sign-in lasts twelve hours or until the window is closed. Eight wrong links from one address, or sixty in all, close it for ten minutes. Only this computer can invite a phone.
- Pictures are drawn afresh before they are used, so the place and the camera data stored in them are dropped. The film itself is deleted when the work is finished. The pictures taken from it, the close-ups and the model stay in `scan/data` until you remove them.
- The page runs over plain HTTP. On a Wi-Fi you share with strangers, others could read the sign-in and act as you. Invite phones on a network you trust, and do not forward the port to the internet.
- Films are read by FFmpeg, which is limited to MP4, MOV, WebM, MKV and AVI, and their pictures by COLMAP. Invite only people you would let send you files.
- A public service would need HTTPS, accounts, limits in front of the server and a rented graphics card. This folder does not provide those.

## Tests

`python -m unittest test_scan` checks the server and the file format without a graphics card.
