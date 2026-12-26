import json
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Colors: Obsidian #101114, Signature Mint #B7FFEB, Soft White #F5F5F0, Graphite #35363A
BG = (16, 17, 20, 255)
MINT = (183, 255, 235, 255)
WHITE = (245, 245, 240, 255)
GRAPHITE = (53, 54, 58, 255)
TRANSPARENT = (0, 0, 0, 0)


def write_png(path: str, size: int, is_round: bool = False) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    raw = bytearray()
    cx = size / 2.0
    cy = size / 2.0
    r = size * 0.48
    corner_r = size * 0.22

    # Page polygon bounds (centered folded editorial sheet)
    left = size * 0.28
    right = size * 0.72
    top = size * 0.20
    bottom = size * 0.80
    fold = size * 0.16

    for y in range(size):
        raw.append(0)
        for x in range(size):
            px, py = x + 0.5, y + 0.5
            inside_bg = True
            if is_round:
                if (px - cx) ** 2 + (py - cy) ** 2 > r ** 2:
                    inside_bg = False
            else:
                # Rounded square mask
                dx = max(0.0, abs(px - cx) - (size / 2.0 - corner_r))
                dy = max(0.0, abs(py - cy) - (size / 2.0 - corner_r))
                if dx * dx + dy * dy > corner_r * corner_r:
                    inside_bg = False

            if not inside_bg:
                raw.extend(TRANSPARENT)
                continue

            color = BG
            # Folded sheet geometry
            if left <= px <= right and top <= py <= bottom:
                # Top-right folded corner triangle
                in_cut = (px > right - fold) and (py < top + fold) and ((px - (right - fold)) > (py - top))
                in_flap = (px > right - fold) and (py < top + fold) and ((px - (right - fold)) <= (py - top))
                if in_cut:
                    color = BG
                elif in_flap:
                    color = MINT
                else:
                    # Subtle editorial lines inside document
                    in_line1 = (left + size * 0.08 <= px <= right - fold - size * 0.03) and (
                        top + size * 0.16 <= py <= top + size * 0.20
                    )
                    in_line2 = (left + size * 0.08 <= px <= right - size * 0.08) and (
                        top + size * 0.28 <= py <= top + size * 0.32
                    )
                    in_line3 = (left + size * 0.08 <= px <= right - size * 0.14) and (
                        top + size * 0.40 <= py <= top + size * 0.44
                    )
                    if in_line1:
                        color = MINT
                    elif in_line2 or in_line3:
                        color = GRAPHITE
                    else:
                        color = WHITE
            raw.extend(color)

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack("!I", len(data))
            + tag
            + data
            + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack("!IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 9)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


android_densities = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

for folder, px in android_densities.items():
    res_dir = os.path.join(ROOT, "android", "app", "src", "main", "res", folder)
    write_png(os.path.join(res_dir, "ic_launcher.png"), px, is_round=False)
    write_png(os.path.join(res_dir, "ic_launcher_round.png"), px, is_round=True)

ios_dir = os.path.join(ROOT, "ios", "Unfold", "Images.xcassets", "AppIcon.appiconset")
ios_specs = [
    ("iphone", "2x", "20x20", 40, "icon_40.png"),
    ("iphone", "3x", "20x20", 60, "icon_60.png"),
    ("iphone", "2x", "29x29", 58, "icon_58.png"),
    ("iphone", "3x", "29x29", 87, "icon_87.png"),
    ("iphone", "2x", "40x40", 80, "icon_80.png"),
    ("iphone", "3x", "40x40", 120, "icon_120.png"),
    ("iphone", "2x", "60x60", 120, "icon_120_60.png"),
    ("iphone", "3x", "60x60", 180, "icon_180.png"),
    ("ios-marketing", "1x", "1024x1024", 1024, "icon_1024.png"),
]

images_json = []
for idiom, scale, pt_size, px, filename in ios_specs:
    write_png(os.path.join(ios_dir, filename), px, is_round=False)
    images_json.append(
        {"idiom": idiom, "scale": scale, "size": pt_size, "filename": filename}
    )

with open(os.path.join(ios_dir, "Contents.json"), "w", encoding="utf-8") as f:
    json.dump({"images": images_json, "info": {"author": "xcode", "version": 1}}, f, indent=2)

print("Generated Android and iOS app icons successfully.")
