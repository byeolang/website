#!/usr/bin/env bash
#
# Generate responsive WebP variants for scene images.
# For every assets/images/scenes/*.png it writes:
#   <name>.webp      full-resolution WebP (quality 82)
#   <name>-sm.webp   small WebP for narrow viewports (<=960px wide, quality 65)
#
# Transparency is compressed lossy (cwebp keeps it lossless by default, and
# for clouds, mist or rocks it was most of the file): ALPHA_QUALITY halves
# those files with no visible change. Images whose transparency fades in wide,
# smooth gradients would show bands at that level: list them in
# SMOOTH_ALPHA_IMAGES to use SMOOTH_ALPHA_QUALITY instead.
#
# Used by `rake images:variants` locally and by the GitHub Actions deploy.
# Portable across macOS and Linux: needs `cwebp` (brew/apt: webp) and python3.
#
set -euo pipefail

SCENES_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/assets/images/scenes"
FULL_QUALITY=82
SMALL_QUALITY=65
SMALL_WIDTH=960
ALPHA_QUALITY=70
SMOOTH_ALPHA_QUALITY=75
SMOOTH_ALPHA_IMAGES=" scene4-horizon-glow scene4-landing-dust-soft scene3-target-planet-atmosphere "

if ! command -v cwebp >/dev/null 2>&1; then
  echo "cwebp not found. Install it with: brew install webp  (or: sudo apt-get install -y webp)" >&2
  exit 1
fi

# Read a PNG's pixel width straight from the IHDR chunk (offset 16, big-endian).
png_width() {
  python3 -c "import struct,sys; f=open(sys.argv[1],'rb'); f.seek(16); print(struct.unpack('>I', f.read(4))[0])" "$1"
}

count=0
shopt -s nullglob
for png in "$SCENES_DIR"/*.png; do
  base="${png%.png}"

  alpha_q="$ALPHA_QUALITY"
  case "$SMOOTH_ALPHA_IMAGES" in
    *" $(basename "$base") "*) alpha_q="$SMOOTH_ALPHA_QUALITY" ;;
  esac
  alpha=(-alpha_q "$alpha_q" -alpha_filter best)

  cwebp -quiet -q "$FULL_QUALITY" "${alpha[@]}" "$png" -o "$base.webp"

  # Only downscale when the source is wider than SMALL_WIDTH; never upscale.
  if [ "$(png_width "$png")" -gt "$SMALL_WIDTH" ]; then
    cwebp -quiet -q "$SMALL_QUALITY" "${alpha[@]}" -resize "$SMALL_WIDTH" 0 "$png" -o "$base-sm.webp"
  else
    cwebp -quiet -q "$SMALL_QUALITY" "${alpha[@]}" "$png" -o "$base-sm.webp"
  fi

  count=$((count + 1))
done

echo "Generated WebP variants for $count PNGs in $SCENES_DIR"
