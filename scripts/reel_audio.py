"""Original soundtrack for the Reels: a 120 BPM beat plus sound effects at the cue times.

  reel_audio.py cues.json out.wav     cues.json = {"seconds": 26, "sfx": [{"type","t","gain"}]}

Everything is synthesised here with numpy, so there is no sampled or licensed audio in it.
"""
import json
import sys
import wave

import numpy as np

SR = 48000
rng = np.random.default_rng(7)
cues = json.load(open(sys.argv[1]))
DUR = float(cues["seconds"])
N = int(DUR * SR)
music = np.zeros((N, 2))
fx = np.zeros((N, 2))


def tt(d):
    return np.arange(int(d * SR)) / SR


def band(x, lo, hi):
    """Soft band-pass in the frequency domain."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    g = 1 / (1 + (lo / np.maximum(f, 1)) ** 4) / (1 + (f / hi) ** 4)
    return np.fft.irfft(np.fft.rfft(x) * g, len(x))


def add(bus, x, t, gain=1.0, pan=0.0):
    i = int(max(0, t) * SR)
    x = x[: max(0, N - i)]
    bus[i : i + len(x), 0] += x * gain * np.sqrt((1 - pan) / 2) * 1.41
    bus[i : i + len(x), 1] += x * gain * np.sqrt((1 + pan) / 2) * 1.41


def noise(d):
    return rng.standard_normal(int(d * SR))


def sweep(f0, f1, d, curve=3.0):
    t = tt(d) / d
    f = f0 + (f1 - f0) * (1 - np.exp(-curve * t)) / (1 - np.exp(-curve))
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def bell(f, d=1.2, decay=5):
    t = tt(d)
    return (np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-9 * t) + 0.25 * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-16 * t)) * np.exp(-decay * t)


def whoosh(d=0.8):
    t = tt(d) / d
    n = noise(d)
    out = sum(band(n, c * 0.6, c * 1.6) * np.exp(-(((t - p) / 0.2) ** 2)) for c, p in ((350, 0.25), (900, 0.42), (2200, 0.55), (4800, 0.66)))
    return out * np.sin(np.pi * t) ** 1.2


def impact():
    t = tt(1.1)
    return sweep(130, 34, 1.1, 7) * np.exp(-4.2 * t) * 1.2 + band(noise(1.1), 80, 2600) * np.exp(-15 * t) * 0.5


def fx_sound(kind):
    if kind == "pop":
        return sweep(320, 880, 0.09, 2) * np.exp(-26 * tt(0.09)) * 0.8
    if kind == "send":
        a = np.concatenate([sweep(520, 780, 0.07) * np.exp(-14 * tt(0.07)), sweep(780, 1240, 0.16) * np.exp(-15 * tt(0.16))])
        return a * 0.75
    if kind == "click":
        return band(noise(0.05), 1200, 7000) * np.exp(-110 * tt(0.05)) * 1.6 + sweep(1500, 600, 0.05) * np.exp(-70 * tt(0.05)) * 0.5
    if kind == "type":
        out = np.zeros(int(0.9 * SR))
        for i in range(8):
            c = band(noise(0.03), 1800, 6500) * np.exp(-170 * tt(0.03)) * (0.7 + 0.3 * (i % 2))
            j = int((i * 0.105 + 0.012 * (i % 3)) * SR)
            out[j : j + len(c)] += c
        return out
    if kind == "swipe":
        t = tt(0.28)
        return band(noise(0.28), 1500, 9000) * np.sin(np.pi * t / 0.28) ** 2 * 0.8
    if kind == "error":
        b = np.sign(np.sin(2 * np.pi * 175 * tt(0.11))) * np.exp(-9 * tt(0.11))
        return band(np.concatenate([b, np.zeros(int(0.05 * SR)), b * 0.9]), 90, 1500) * 0.45
    if kind == "ding":
        return np.concatenate([bell(1046.5, 0.12, 5), bell(1568, 1.2, 4.5)]) * 0.4
    if kind == "shimmer":
        out = np.zeros(int(2.2 * SR))
        for i, f in enumerate((880, 1174.7, 1318.5, 1760, 2349.3, 2637)):
            b = bell(f, 1.5, 3.6)
            j = int(i * 0.065 * SR)
            out[j : j + len(b)] += b * 0.16
        return out
    if kind == "riser":
        d = 1.95
        t = tt(d) / d
        return (band(noise(d), 700, 9000) * 0.32 + sweep(220, 1500, d, -2.2) * 0.14) * t**2.6
    if kind == "whoosh":
        return whoosh() * 1.5
    if kind == "fly":
        return whoosh(0.95) * 1.2 + sweep(260, 950, 0.95) * np.sin(np.pi * tt(0.95) / 0.95) ** 2 * 0.09
    if kind == "impact":
        return impact()
    if kind == "thud":
        return sweep(150, 60, 0.16, 6) * np.exp(-20 * tt(0.16)) + band(noise(0.16), 300, 3000) * np.exp(-60 * tt(0.16)) * 0.4
    if kind == "crack":
        out = np.zeros(int(0.8 * SR))
        for i in range(14):
            c = band(noise(0.04), 2200, 12000) * np.exp(-130 * tt(0.04)) * rng.uniform(0.4, 1.3)
            j = int(0.75 * (i / 14) ** 1.3 * SR)
            out[j : j + len(c)] += c[: len(out) - j]
        return out
    if kind == "shatter":
        out = band(noise(1.3), 2500, 15000) * np.exp(-9 * tt(1.3)) * 1.1
        for i in range(34):
            b = bell(rng.uniform(1900, 7200), 0.5, rng.uniform(9, 22)) * rng.uniform(0.05, 0.2)
            j = int(rng.exponential(0.2) * SR)
            if j < len(out):
                b = b[: len(out) - j]
                out[j : j + len(b)] += b
        return out
    if kind == "scan":
        return sweep(900, 2600, 0.2) * np.sin(np.pi * tt(0.2) / 0.2) * 0.3
    if kind == "chomp":
        a = band(noise(0.07), 250, 2400) * np.exp(-45 * tt(0.07)) * 1.5
        return np.concatenate([a, np.zeros(int(0.05 * SR)), a * 0.8 + sweep(420, 180, 0.07) * np.exp(-30 * tt(0.07)) * 0.5])
    if kind == "glitch":
        out = np.zeros(int(0.8 * SR))
        for i in range(13):
            d = rng.uniform(0.02, 0.06)
            c = np.sign(np.sin(2 * np.pi * rng.uniform(140, 1900) * tt(d))) * 0.32 + noise(d) * 0.12
            j = int(rng.uniform(0, 0.72) * SR)
            out[j : j + len(c)] += c[: len(out) - j]
        return out
    raise SystemExit(f"unknown sound effect {kind}")


for i, c in enumerate(cues["sfx"]):
    add(fx, fx_sound(c["type"]), c["t"], 0.42 * c["gain"], 0 if c["type"] in ("impact", "riser", "fly") else 0.35 * np.sin(i * 2.4))

# ---- music: Am9, Fmaj9, C, G; one chord per two seconds, cuts of the video fall on bar lines
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
CHORDS = [(45, (57, 60, 64, 67, 71)), (41, (57, 60, 64, 67)), (48, (55, 60, 64, 67)), (43, (55, 59, 62, 69))]
if cues.get("music") == "automation-myths":  # its own chords: Dm9, Bbmaj7, F, C
    CHORDS = [(50, (57, 60, 62, 65, 69)), (46, (57, 58, 62, 65)), (41, (57, 60, 65, 69)), (48, (55, 60, 64, 67))]
beat = 0.5
duck = np.ones(N)
times = np.arange(N) / SR
drums = [b * beat for b in range(8, 44)] + [b * beat for b in range(46, 51)]
for t in drums:
    i = int(t * SR)
    k = np.minimum(1, 0.25 + (np.arange(int(0.32 * SR)) / SR) / 0.32)[: N - i]
    duck[i : i + len(k)] = np.minimum(duck[i : i + len(k)], k)
for bar in range(int(np.ceil(DUR / 2))):
    root, notes = CHORDS[bar % 4]
    t0 = bar * 2.0
    d = min(2.25, DUR - t0)
    t = tt(d)
    env = np.minimum(1, t / 0.05) * np.minimum(1, (d - t) / 0.22)
    bright = 9 if 4 <= t0 < 22 else 5
    for n in notes:
        for det, pan in ((-0.08, -0.7), (0.08, 0.7)):
            f = hz(n + det)
            p = sum(np.sin(2 * np.pi * f * h * t + h) / h**1.5 for h in range(1, bright))
            add(music, p * env, t0, 0.032, pan)
    if t0 >= 4:
        for e in range(4) if t0 < 22 else range(2):
            for off, up in ((0, 0), (0.25, 12)):
                tb = tt(0.23)
                f = hz(root - 12 + (up if e % 2 else 0))
                b = np.tanh(1.7 * (np.sin(2 * np.pi * f * tb) + 0.4 * np.sin(4 * np.pi * f * tb))) * np.minimum(1, tb / 0.006) * np.exp(-5 * tb)
                add(music, b, t0 + e * beat + off, 0.2)
    for s in range(16):
        ts = t0 + s * 0.125
        if s % 16 in (1, 4, 9, 12, 15) or ts >= DUR - 0.8:
            continue
        n = notes[(s * (5 if cues.get("music") == "automation-myths" else 3)) % len(notes)] + (24 if s % 5 == 0 else 12)
        tp = tt(0.42)
        pl = (np.sin(2 * np.pi * hz(n) * tp) + 0.35 * np.sin(4 * np.pi * hz(n) * tp) * np.exp(-14 * tp)) * np.exp(-11 * tp)
        for rep in range(3):
            add(music, pl, ts + rep * 0.375, (0.05 if t0 < 4 else 0.075) * 0.42**rep, (0.6 if (s + rep) % 2 else -0.6))
music *= duck[:, None]
kt = tt(0.34)
kick = np.tanh(1.8 * sweep(165, 46, 0.34, 9) * np.exp(-10 * kt)) + band(noise(0.34), 2000, 9000) * np.exp(-260 * kt) * 0.25
clap = sum(np.concatenate([np.zeros(int(o * SR)), band(noise(0.3), 900, 5200) * np.exp(-(24 if o > 0.015 else 90) * tt(0.3))])[: int(0.3 * SR)] for o in (0, 0.011, 0.022))
hat = band(noise(0.07), 7000, 15000) * np.exp(-62 * tt(0.07))
ohat = band(noise(0.2), 6500, 14000) * np.exp(-17 * tt(0.2))
for t in drums:
    b = round(t / beat)
    add(music, kick, t, 0.5)
    if b % 2 == 1:
        add(music, clap, t, 0.2)
    add(music, ohat, t + 0.25, 0.09, 0.2)
    for q in (0.125, 0.375):
        add(music, hat, t + q, 0.07, -0.3)

mix = music * 0.85 + fx
fade = np.minimum(1, (DUR - times) / 0.7)
mix = np.tanh(mix * fade[:, None] * 1.25)
mix = mix / np.max(np.abs(mix)) * 0.89
with wave.open(sys.argv[2], "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype("<i2").tobytes())
print(f"soundtrack: {DUR:g} s, {len(cues['sfx'])} effects")
