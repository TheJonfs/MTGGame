#!/usr/bin/env python3
"""S78: trial rows on a pool of workers, one pairing a job (a pairing's seed is its place in the field, so the split changes nothing).
  python3 analysis/s78/run.py <rows.txt> <seed[,seed]> [--decks <dir>] [--out <results.txt>] [--n 160]
Rows: <format> <list> <tag> <swap>. With --decks, the arm is <dir>/<format>-<list>-<tag>.json (and .side.json) from gates/mk.mts.
Base arms are shared. A job whose file exists is not played again. Never edit source or run tests while this runs."""
import sys, subprocess, json, os, time
from concurrent.futures import ThreadPoolExecutor
a = sys.argv[1:]; opt = lambda k, d: a[a.index(k) + 1] if k in a else d
rows = [l.split() for l in open(a[0]) if l.strip() and not l.startswith('#')]; seeds = a[1].split(',')
decks, n, W = opt('--decks', ''), opt('--n', '160'), int(opt('--workers', '9'))
R = opt('--out', a[0].replace('.txt', '-results.txt')); T = opt('--dir', 'analysis/s78/trials2'); F = json.load(open('analysis/s80/record/fields.json'))
def job(cmd, out):
    if os.path.exists(out): return 0
    with open(out + '.log', 'w') as f: r = subprocess.run(['pnpm', '-s', 'open:rr', *cmd, '--out', out + '.tmp'], stdout=f, stderr=f).returncode
    if r == 0: os.replace(out + '.tmp', out); os.remove(out + '.log')
    return r
P = {}; seen = set(); order = []
for s in seeds:
    for f, k, tag, sw in rows:
        d = f'{T}/{f}-{k}'; os.makedirs(d, exist_ok=True); arms = [('base', [])]
        if decks:
            p = f'{decks}/{f}-{k}-{tag}'; arms.append((tag, ['--deck', f'{k}:{p}.json'] + (['--deck-side', f'{p}.side.json'] if os.path.exists(p + '.side.json') else [])))
        else: arms.append((tag, ['--swap', f'{k}:{sw}']))
        order.append((s, f, k, tag, sw, [f'{d}/{t}-s{s}' for t, _ in arms]))
        for t, extra in arms:
            for o in F[f]:
                out = f'{d}/{t}-s{s}_{o}.json'
                if o != k and out not in seen: seen.add(out); P.setdefault((s, f, k, tag), []).append((['--format', f, '--only', k, '--vs', o, *extra, '--matches', n, '--seed', s], out))
with ThreadPoolExecutor(W) as ex:
    futs = {key: [ex.submit(job, *j) for j in js] for key, js in P.items()}; ok = {}
    for s, f, k, tag, sw, (b, m) in order:
        for x in futs.get((s, f, k, tag), []): ok[(s, f, k)] = ok.get((s, f, k), True) and x.result() == 0
        r = subprocess.run(['python3', 'analysis/s78/swap-read.py', k, f'{f}:{k} {tag} ({sw}) seed {s}', b, m], capture_output=True, text=True)
        with open(R, 'a') as g: g.write((r.stdout if r.returncode == 0 else f'## FAILED {f}:{k} {tag} seed {s}\n{r.stderr[-400:]}') + '\n')
        print(time.strftime('%T'), f, k, tag, s, 'ok' if r.returncode == 0 else 'FAILED', flush=True)
print('RUN DONE', a[0])
