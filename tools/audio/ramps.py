"""Turn recorded engine runs into phase-marked samples for js/engine-worklet.js.

For each run the script follows the bank firing frequency (Viterbi search over a harmonic comb), locks its phase
(heterodyne on the first harmonics) and writes the position of every firing period. The worklet can then play the
recording at any engine speed while staying in phase with the simulated crankshaft.

usage: python3 -I ramps.py <recordings dir> <output dir>
Sources and licences: docs/CONDUITE.md. Needs numpy and scipy.
"""
import json, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, resample_poly, sosfiltfilt, stft

RATE = 32000
# id: file, spans to keep (s), range of the firing frequency (Hz), periods per crank cycle, grain step (periods)
RUNS = {
    # full-load climb of a five-cylinders-per-bank engine: the comb keeps bank harmonics only, common to both layouts
    'v12_load': dict(src='457560', spans=[(.86, 3.62), (3.95, 5.66)], lo=60, hi=340, step=1, comb=5),
    'v12_free': dict(src='112075', spans=[(5.0, 7.7), (32.8, 36.2), (46.0, 50.5), (53.2, 55.6)], lo=50, hi=240, step=2, half=.12),
}


def track(fs, x, lo, hi, hop=.012, stiff=60., harm=8, slope=.06, half=.45):
    n, h = int(fs * .11), int(fs * hop)
    f, t, Z = stft(x, fs, nperseg=n, noverlap=n - h, nfft=1 << 16)
    m = f < 6000; f = f[m]; L = np.log(np.abs(Z[m]) + 1e-7); df = f[1]
    w = int(140 / df) | 1; k = np.ones(w) / w
    W = np.clip(L - np.apply_along_axis(lambda a: np.convolve(np.pad(a, w // 2, 'edge'), k, 'valid'), 0, L), -1, 4)
    B = np.exp(np.arange(np.log(lo), np.log(hi), .004)); S = np.zeros((len(B), W.shape[1]))
    for i, b in enumerate(B):
        for j in range(1, harm + 1):
            q = j * b / df
            if q + 1 >= len(f): break
            S[i] += W[int(round(q))] / j ** .35; S[i] -= half * W[int(round((j - .5) * b / df))] / j ** .35
    S /= S.std(); D = np.full_like(S, -1e9); P = np.zeros(S.shape, int); D[:, 0] = S[:, 0]; R = max(2, int(slope / .004))
    for a in range(1, S.shape[1]):
        best = np.full(len(B), -1e9); arg = np.zeros(len(B), int)
        for o in range(-R, R + 1):
            v = np.roll(D[:, a - 1], o) - stiff * (o * .004) ** 2 * 10
            if o > 0: v[:o] = -1e9
            if o < 0: v[o:] = -1e9
            g = v > best; best[g] = v[g]; arg[g] = (np.arange(len(B)) - o)[g]
        D[:, a] = best + S[:, a]; P[:, a] = arg
    i = int(np.argmax(D[:, -1])); path = [i]
    for a in range(S.shape[1] - 1, 0, -1): i = P[i, a]; path.append(i)
    return t, B[np.array(path[::-1])]


def lock(fs, x, t, b, orders=(1, 2, 3)):
    """Refine the coarse track until every harmonic stays in phase, then return the phase in periods."""
    bb = np.interp(np.arange(len(x)) / fs, t, b)
    lp = lambda z, fc: (lambda s: sosfiltfilt(s, z.real) + 1j * sosfiltfilt(s, z.imag))(butter(2, fc / (fs / 2), output='sos'))
    for it in range(4):
        ph = 2 * np.pi * np.cumsum(bb) / fs; num = den = 0
        for o in orders:
            z = lp(x * np.exp(-1j * o * ph), max(3., (.10 if it == 0 else .05) * np.median(bb))); d = z[1:] * np.conj(z[:-1])
            num = num + np.angle(d) * np.abs(d) / o; den = den + np.abs(d)
        dv = np.append(num / (den + 1e-12), 0) * fs / (2 * np.pi)
        bb = bb + sosfiltfilt(butter(2, 9 / (fs / 2), output='sos'), np.clip(dv, -.06 * bb, .06 * bb))
    ph = 2 * np.pi * np.cumsum(bb) / fs; amp = [np.abs(lp(x * np.exp(-1j * o * ph), .05 * np.median(bb))) for o in orders]
    best = int(np.argmax([a.mean() for a in amp])); o = orders[best]; z = lp(x * np.exp(-1j * o * ph), .05 * np.median(bb))
    return bb, (ph + np.unwrap(np.angle(z)) / o) / (2 * np.pi)


def comb(y, pos, n):
    """Average n neighbouring periods at equal phase: cancels every order that is not a multiple of the bank frequency."""
    k = np.interp(np.arange(len(y)), pos, np.arange(len(pos))); idx = np.arange(len(pos)); out = np.zeros_like(y); half = n // 2; x = np.arange(len(y))
    for j in range(-half, half + 1): out += np.interp(np.interp(np.clip(k + j, 0, len(pos) - 1), idx, pos), x, y) / n
    return out


def build(root, out):
    meta = {}
    for name, R in RUNS.items():
        fs, x = wavfile.read(f"{root}/{R['src']}/a.wav"); x = x / 32768.; pcm = []; marks = []; base = 0; info = []
        for a, b in R['spans']:
            y = resample_poly(x[int(a * fs):int(b * fs)], 320, 441) if fs == 44100 else x[int(a * fs):int(b * fs)]
            y = y - np.mean(y); y = sosfiltfilt(butter(2, 28 / (RATE / 2), 'high', output='sos'), y); t, f = track(RATE, y, R['lo'], R['hi'], half=R.get('half', .45)); bb, ph = lock(RATE, y, t, f)
            k = np.arange(np.ceil(ph[0]) + 1, np.floor(ph[-1]) - 1); pos = np.interp(k, ph, np.arange(len(y)))
            if R.get('comb'): y = comb(y, pos, R['comb'])
            # level of each period, smoothed, so that the worklet can play every period equally loud
            e = np.sqrt(np.convolve(y * y, np.ones(1600) / 1600, 'same')) + 1e-4; g = np.interp(pos, np.arange(len(y)), e)
            marks.append([(base + pos).round(2).tolist(), (RATE / np.gradient(pos)).round(2).tolist(), g.round(5).tolist()]); pcm.append(y); base += len(y); info.append(f"{bb.min():.0f}-{bb.max():.0f} Hz, {len(k)} periods")
        y = np.concatenate(pcm); peak = np.abs(y).max(); y = y / peak * .92
        wavfile.write(f'{out}/{name}.wav', RATE, (y * 32767).astype(np.int16))
        meta[name] = dict(rate=RATE, step=R['step'], spans=[dict(p=p, f=f, g=[v / peak * .92 for v in g]) for p, f, g in marks])
        print(name, f'{len(y) / RATE:.1f} s', info)
    for m in meta.values():
        for s in m['spans']: s['g'] = [round(v, 4) for v in s['g']]; s['p'] = [round(v, 1) for v in s['p']]; s['f'] = [round(v, 1) for v in s['f']]
    # one-shots: starter motors and a manual gearbox engaging a gear
    for name, src, a, b in (('start_v12', '564373', .31, .97), ('start_v8', '756000', .22, .98), ('clunk1', '697836', .95, 1.5), ('clunk2', '697836', 2.4, 3.1), ('clunk3', '697836', 7.8, 8.6)):
        fs, x = wavfile.read(f'{root}/{src}/a.wav'); y = x[int(a * fs):int(b * fs)] / 32768.; y = sosfiltfilt(butter(2, 35 / (fs / 2), 'high', output='sos'), y)
        if name[0] == 'c': # cut on the hardest knock, then let it die away
            i = int(np.argmax(np.convolve(y * y, np.ones(200), 'same'))); i = max(0, i - int(.014 * fs)); y = y[i:i + int(.20 * fs)] * np.exp(-np.arange(min(len(y) - i, int(.20 * fs))) / (.05 * fs))
        n = int((.012 if name[0] == 's' else .002) * fs); y[:n] *= np.linspace(0, 1, n); m = int(.05 * fs); y[-m:] *= np.linspace(1, 0, m) ** 2
        y = resample_poly(y, 320, 441); wavfile.write(f'{out}/{name}.wav', RATE, (y / np.abs(y).max() * .9 * 32767).astype(np.int16))
    json.dump(meta, open(f'{out}/engines.json', 'w'), separators=(',', ':'))


if __name__ == '__main__': build(sys.argv[1], sys.argv[2])
