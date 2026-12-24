"""Measure the colour of a recorded exhaust and turn it into a short filter for the modelled layer of js/engine-worklet.js.

The average third-octave spectrum of the recording is divided by the one of the unfiltered model over the same engine speeds.
usage: python3 -I colour.py <out.json> <type>=<recording.wav>@<a>-<b>[,<a>-<b>...]:<model.wav> ...
"""
import json, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly, stft

RATE, N, TAPS = 32000, 1024, 176


def spectrum(path, spans=None):
    fs, x = wavfile.read(path); x = x / 32768.; spans = spans or [(0, len(x) / fs)]; acc = 0
    for a, b in spans:
        f, _, Z = stft(x[int(a * fs):int(b * fs)], fs, nperseg=4096, noverlap=3072); P = np.abs(Z) ** 2; acc = acc + (P / P.sum(0, keepdims=True)).mean(1)
    c = np.geomspace(45, 12000, 40); L = np.array([10 * np.log10(acc[(f > q / 1.13) & (f < q * 1.13)].mean() + 1e-14) if ((f > q / 1.13) & (f < q * 1.13)).any() else np.nan for q in c]); return c, np.interp(c, c[~np.isnan(L)], L[~np.isnan(L)])


def minimum_phase(gain_db, freqs):
    f = np.fft.rfftfreq(N * 8, 1 / RATE); g = np.interp(np.log(np.maximum(f, 20)), np.log(freqs), gain_db); lg = g / 20 * np.log(10); full = np.concatenate([lg, lg[-2:0:-1]]); c = np.fft.ifft(full).real; n = len(c); w = np.zeros(n); w[0] = 1; w[1:n // 2] = 2; w[n // 2] = 1
    h = np.fft.ifft(np.exp(np.fft.fft(c * w))).real[:TAPS]; h[-48:] *= np.cos(np.linspace(0, np.pi / 2, 48)) ** 2; return h


out = {}
for a in sys.argv[2:]:
    name, r = a.split('='); rec, model = r.rsplit(':', 1); path, sp = rec.split('@'); spans = [tuple(map(float, s.split('-'))) for s in sp.split(',')]
    c, R = spectrum(path, spans); _, M = spectrum(model); D = R - M; D = np.convolve(np.pad(D, 1, 'edge'), [.25, .5, .25], 'valid'); mid = (c > 90) & (c < 3000); D = np.clip(D - D[mid].mean(), -16, 14); D[c > 9000] = np.minimum(D[c > 9000], 0)
    out[name] = dict(rate=RATE, h=[round(float(v), 5) for v in minimum_phase(D, c)]); print(name, ' '.join(f'{q:.0f}:{d:+.0f}' for q, d in zip(c[::3], D[::3])))
json.dump(out, open(sys.argv[1], 'w'), separators=(',', ':'))
