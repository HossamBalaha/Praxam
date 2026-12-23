#!/usr/bin/env python3
"""Generate favicon PNGs, web favicon.ico, desktop icon.ico, and a
transparent splash logo from logo.svg using cairosvg + Pillow.

Usage:
    python3 scripts/gen-favicons.py

Resolves `public/` relative to this script's location, so it runs
from any clone / checkout / sandbox.

The OS/desktop icons (android-chrome-*, icon.ico, mstile-*) are kept
OPAQUE on purpose — Windows/macOS require solid-square app icons. The
splash screen instead uses `splash-logo.png`, a transparent-background
variant generated here so the logo "floats" with no gray box or black
letterbox gutters.
"""
import cairosvg
import io
import os
from PIL import Image

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
PUBLIC = os.path.join(PROJECT_ROOT, "public")
SVG = os.path.join(PUBLIC, "logo.svg")

if not os.path.isfile(SVG):
  raise SystemExit(f"logo.svg not found at {SVG}")


def make_background_transparent(img, tolerance=40):
  """Strip a uniform opaque background to alpha, sampled from the corner.

  If the corner pixel is already transparent (the SVG has no background
  rect), the image is returned untouched. Otherwise every pixel within
  `tolerance` of the corner color is made fully transparent, leaving the
  logo glyph floating on alpha.
  """
  img = img.convert("RGBA")
  px = img.load()
  width, height = img.size
  bg = px[0, 0]
  # Already transparent at the corner -> nothing to strip.
  if bg[3] != 255:
    return img
  for y in range(height):
    for x in range(width):
      r, g, b, a = px[x, y]
      if abs(r - bg[0]) <= tolerance and abs(g - bg[1]) <= tolerance and abs(b - bg[2]) <= tolerance:
        px[x, y] = (r, g, b, 0)
  return img


SIZES = {
  "favicon-16x16.png"         : 16,
  "favicon-32x32.png"         : 32,
  "favicon-96x96.png"         : 96,
  "apple-touch-icon.png"      : 180,
  "android-chrome-192x192.png": 192,
  "android-chrome-512x512.png": 512,
  "mstile-150x150.png"        : 150,
}

# Capture the 512px RGBA render so the transparent splash reuses it.
logo_512_rgba = None

def BuildMultiSizeIco(sizes):
  """Build a multi-size .ico binary directly (ICONDIR + one ICONDIRENTRY
  per size, each frame stored as a compressed PNG blob).

  Pillow's ICO writer collapses the frame set to the FIRST size on the
  current line (a silent single-frame drop: the shipped icon.ico ended up
  16x16-only, and a Windows executable embedded from it shows a blurry
  upscaled 16-px tile at every Explorer size — and the browser's finished-
  download icon likewise renders the tiny frame). Writing the container
  by hand keeps EVERY size frame present: 16..256 for the desktop icon,
  16..48 for the web favicon. PNG-compressed frames are supported by
  Windows Vista+ and every Electron/app-builder toolchain.
  """
  frames = []
  for s in sizes:
    png_bytes = cairosvg.svg2png(url=SVG, output_width=s, output_height=s)
    frames.append((s, png_bytes))
  import struct
  header = struct.pack("<HHH", 0, 1, len(frames))
  offset = 6 + 16 * len(frames)
  entries = []
  blobs = []
  for s, blob in frames:
    width_byte = 0 if s >= 256 else s
    entries.append(struct.pack("<BBBBHHII", width_byte, width_byte, 0, 0, 1, 32, len(blob), offset))
    blobs.append(blob)
    offset += len(blob)
  return header + b"".join(entries) + b"".join(blobs)

for name, size in SIZES.items():
  png_bytes = cairosvg.svg2png(url=SVG, output_width=size, output_height=size)
  img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
  # Keep a copy of the largest render for the transparent splash variant.
  if size == 512:
    logo_512_rgba = img
  img.save(os.path.join(PUBLIC, name))
  print(f"  {name} ({size}x{size})")

# favicon.ico — lightweight multi-size web ICO (16/32/48).
with open(os.path.join(PUBLIC, "favicon.ico"), "wb") as fh:
  fh.write(BuildMultiSizeIco([16, 32, 48]))
print("  favicon.ico (web multi-size: 16/32/48)")

# icon.ico — high-DPI desktop ICO (16/32/48/64/128/256) for Windows executables.
with open(os.path.join(PUBLIC, "icon.ico"), "wb") as fh:
  fh.write(BuildMultiSizeIco([16, 32, 48, 64, 128, 256]))
print("  icon.ico (desktop multi-size: 16/32/48/64/128/256)")

# splash-logo.png — transparent-background variant for the Electron splash.
# The OS icons above stay opaque; only this file is alpha-stripped.
if logo_512_rgba is not None:
  splash_img = make_background_transparent(logo_512_rgba)
  splash_img.save(os.path.join(PUBLIC, "splash-logo.png"))
  print("  splash-logo.png (512x512, transparent background)")

print("Done.")
