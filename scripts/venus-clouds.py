"""Build the Venus shader's original cloud data atlas. Run with NumPy, SciPy and Pillow."""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates

OUT = Path(__file__).resolve().parents[1] / "src/venus/clouds.jpg"


def generate():
    rng = np.random.default_rng(230523)
    # Sample the sphere at texel centers. Every displacement is a function of
    # direction, keeping the longitude seam periodic and both poles continuous.
    lat = (0.5 - (np.arange(1024, dtype=np.float32) + 0.5) / 1024)[:, None] * np.pi
    lon = (np.arange(2048, dtype=np.float32) + 0.5) / 2048 * (2 * np.pi)
    lon = lon + 0.35 * np.sin(4 * lat) + 0.06 * np.sin(11 * lat)
    x, z = np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon)
    y = np.broadcast_to(np.sin(lat), x.shape).copy()

    def noise(freq, stretch=1.0):
        grid = rng.standard_normal((47, 47, 47), dtype=np.float32)
        return map_coordinates(grid, (freq * x, freq * stretch * y, freq * z),
                               order=1, mode="grid-wrap")

    def normalize(a):
        return (a - a.mean()) / a.std()

    # Trace successive, finer distortions back through a differentially
    # rotating atmosphere. Nearby streamlines fold the layers into streaks.
    for freq, strength in [(79, 0.005), (36, 0.013), (16, 0.032), (7, 0.082)]:
        angle = noise(freq) * strength
        dy = noise(freq) * (strength * 0.74)
        dx = noise(freq) * (strength * 0.42)
        x, z = x * np.cos(angle) - z * np.sin(angle) + dx, z * np.cos(angle) + x * np.sin(angle)
        y += dy
        inv = 1 / np.sqrt(x * x + y * y + z * z)
        x *= inv
        y *= inv
        z *= inv

    # Large vortices rotate the tangent plane around their local surface normal.
    for _ in range(42):
        theta, h = rng.uniform(-np.pi, np.pi), rng.uniform(-0.98, 0.98)
        r = np.sqrt(1 - h * h)
        u, v, w = map(np.float32, (np.cos(theta) * r, h, np.sin(theta) * r))
        d = x * u + y * v + z * w
        keep = d > 0.8
        k = d[keep]
        radius = rng.uniform(0.07, 0.18)
        a = rng.uniform(-5.8, 5.8) * np.exp((k - 1) / (radius * radius))
        c, s = np.cos(a), np.sin(a)
        t = (1 - c) * k
        p, q, b = x[keep], y[keep], z[keep]
        x[keep] = p * c + (v * b - w * q) * s + u * t
        y[keep] = q * c + (w * p - u * b) * s + v * t
        z[keep] = b * c + (u * q - v * p) * s + w * t

    broad = normalize(noise(3, 1.7) + 0.64 * noise(7, 1.8) + 0.33 * noise(14, 2.1))
    billow = normalize(noise(12, 2.1) + 0.66 * noise(23, 2.4) + 0.36 * noise(41, 2.8))
    fine = normalize(noise(33, 2.8) + 0.52 * noise(67, 2.4))
    ridges = normalize(np.cos(3 * billow + 0.9 * fine) + 0.61 * fine)
    channels = (normalize(broad + 0.19 * billow), billow, ridges)
    data = np.stack([128 + a * gain for a, gain in zip(channels, (53, 43, 31))], axis=-1)
    return np.clip(data, 0, 255).astype(np.uint8)


if __name__ == "__main__":
    OUT.parent.mkdir(exist_ok=True)
    Image.fromarray(generate()).save(OUT, quality=73, subsampling=0, optimize=True)
    pixels = np.asarray(Image.open(OUT), dtype=np.float32) / 255
    print(OUT.stat().st_size, np.percentile(pixels, [10, 50, 90], axis=(0, 1)))
    print("Seam vs interior", np.abs(pixels[:, 0] - pixels[:, -1]).mean(), np.abs(np.diff(pixels, axis=1)).mean())
