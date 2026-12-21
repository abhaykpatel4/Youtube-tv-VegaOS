"""Draws the app icon (512x512) and splash screen (1920x1080) for the YouTube TV app.

Original design: dark background, red-to-magenta gradient ring, white rounded play button.
Usage: python make_icons.py <output_dir>
"""
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else "out"
os.makedirs(OUT, exist_ok=True)
SS = 4  # supersampling for smooth edges


def gradient(size, c1, c2):
    """Diagonal gradient image from c1 (top-left) to c2 (bottom-right)."""
    w, h = size
    g = Image.new("RGB", size)
    px = g.load()
    for y in range(h):
        for x in range(w):
            t = (x + y) / (w + h - 2)
            px[x, y] = tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3))
    return g


def emblem(d):
    """The ring + play mark on a transparent square of side d."""
    big = d * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))

    # Gradient ring.
    ring_mask = Image.new("L", (big, big), 0)
    m = ImageDraw.Draw(ring_mask)
    pad, width = int(big * 0.06), int(big * 0.085)
    m.ellipse([pad, pad, big - pad, big - pad], fill=255)
    m.ellipse([pad + width, pad + width, big - pad - width, big - pad - width], fill=0)
    grad = gradient((big // 8, big // 8), (255, 48, 64), (214, 36, 255)).resize((big, big))
    img.paste(grad, (0, 0), ring_mask)

    # Soft inner disc.
    disc = Image.new("L", (big, big), 0)
    ImageDraw.Draw(disc).ellipse(
        [pad + width * 1.6, pad + width * 1.6, big - pad - width * 1.6, big - pad - width * 1.6], fill=255)
    img.paste((28, 28, 34, 255), (0, 0), disc)

    # Rounded white play triangle (slightly right of centre, like a real play glyph).
    tri = Image.new("L", (big, big), 0)
    cx, cy, r = big * 0.535, big * 0.5, big * 0.2
    pts = [(cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))) for a in (0, 120, 240)]
    ImageDraw.Draw(tri).polygon(pts, fill=255)
    tri = tri.filter(ImageFilter.GaussianBlur(big * 0.018)).point(lambda v: 255 if v > 110 else 0)
    img.paste((255, 255, 255, 255), (0, 0), tri)
    return img.resize((d, d), Image.LANCZOS)


def background(size, radius=0):
    w, h = size
    bg = Image.new("RGBA", size, (12, 12, 15, 255))
    glow = Image.new("RGBA", size, (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([w * 0.15, h * 0.1, w * 0.85, h * 0.9], fill=(120, 20, 60, 70))
    bg = Image.alpha_composite(bg, glow.filter(ImageFilter.GaussianBlur(min(w, h) * 0.18)))
    if radius:
        mask = Image.new("L", (w * SS, h * SS), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, w * SS - 1, h * SS - 1], radius * SS, fill=255)
        bg.putalpha(mask.resize(size, Image.LANCZOS))
    return bg


def font(size, bold=True):
    for name in (("segoeuib.ttf" if bold else "segoeui.ttf"), "arialbd.ttf", "arial.ttf"):
        try:
            return ImageFont.truetype(os.path.join("C:/Windows/Fonts", name), size)
        except OSError:
            continue
    return ImageFont.load_default()


# App icon: 512x512 PNG.
icon = background((512, 512), radius=96)
e = emblem(400)
icon.alpha_composite(e, (56, 56))
icon.save(os.path.join(OUT, "app_icon.png"), optimize=True)

# Splash: 1920x1080, emblem + name.
splash = background((1920, 1080)).convert("RGBA")
e = emblem(380)
splash.alpha_composite(e, ((1920 - 380) // 2, 250))
d = ImageDraw.Draw(splash)
title, sub = "YouTube TV", "ad-skip  \u00b7  SponsorBlock"
f1, f2 = font(78), font(36, bold=False)
w1 = d.textlength(title, font=f1)
w2 = d.textlength(sub, font=f2)
d.text(((1920 - w1) / 2, 680), title, font=f1, fill=(245, 245, 245))
d.text(((1920 - w2) / 2, 790), sub, font=f2, fill=(170, 170, 180))
splash.convert("RGB").save(os.path.join(OUT, "loop00000.png"), optimize=True)
print("wrote", os.path.join(OUT, "app_icon.png"), "and", os.path.join(OUT, "loop00000.png"))
