"""Reproduce the internal Argens outlook. Requires pandas 2.x and Node.
Use the same normalized hourly weather and station CSVs as build_rain_cases.py.
python3 research/build_outlook.py weather.csv.gz levels.csv > river-outlook-data.mjs
2025-26 is a retrospective check used in design, not an independent trial.
Only aggregate coefficients and descriptive errors are exported.
"""
import json
from pathlib import Path
import subprocess
import sys
import numpy as np
import pandas as pd
from build_rain_cases import STATIONS, START, H

ROOT = Path(__file__).resolve().parents[1]
CUT = pd.Timestamp('2025-01-01', tz='UTC')
MINUTE = pd.Timedelta(minutes=1)


def js(code, payload=None):
    cmd = "import {estimate,rateBounds,horizons} from './river-outlook-model.mjs';\n"+code
    result = subprocess.run(['node', '--input-type=module', '-e', cmd], cwd=ROOT, check=True,
                            text=True, capture_output=True, input=json.dumps(payload, allow_nan=False))
    return json.loads(result.stdout)


def inputs(weather, levels):
    r = pd.read_csv(weather, dtype={'station_id': str, 'timestamp_utc': str})
    r = r[r.station_id.isin(STATIONS) & (r.qrr1 == 1) & r.rain_1h_mm.between(0, 400)].copy()
    r['t'] = pd.to_datetime(r.timestamp_utc, format='%Y%m%d%H', utc=True)
    rain = r.pivot(index='t', columns='station_id', values='rain_1h_mm').asfreq('h')[STATIONS]
    sums = rain.rolling(24, min_periods=24).sum().round(1)
    median = sums.median(axis=1).where(sums.count(axis=1) >= 8).round(2)
    raw = pd.read_csv(levels)
    raw['t'] = pd.to_datetime(raw.timestamp_utc, utc=True)
    g = raw[(raw.qualification == 20) & (raw.t >= START)].set_index('t').water_level_m.dropna().sort_index()
    if not g.index.is_unique or len(set(STATIONS)) != 11:
        raise ValueError('Check station inputs')
    g = (1000*g).round().astype(int)
    # Pandas nearest resolves ties toward the later observation, as in production.
    prev = g.index.get_indexer(g.index-H, method='nearest', tolerance=10*MINUTE)
    s = pd.DataFrame({'mm': g, 'day': g.index.floor('D')})
    elapsed = (g.index-g.index[prev])/H
    s['prior'] = g.iloc[prev].to_numpy()
    s['rate'] = np.floor((g.to_numpy()-g.iloc[prev].to_numpy())/elapsed + .5)
    # Simulate the :31 hourly sync of the preceding full hour. No future rain.
    s['rain'] = median.reindex((g.index-91*MINUTE).floor('h')).values
    return g, s[prev >= 0].copy()


def build(weather, levels):
    bounds, horizons = js("console.log(JSON.stringify([rateBounds,horizons]))")
    g, s = inputs(weather, levels)
    s['speed'] = np.searchsorted(bounds, s.rate)
    s['band'] = np.where(s.rain.between(0,170), (s.rain>=5)*1 + (s.rain>=30)*1, -1)
    profiles = {}
    for h in horizons:
        target = g.reindex(s.index+h*H, method='nearest', tolerance=5*MINUTE)
        s[h] = target.values
        train = s[(s.index+h*H+5*MINUTE < CUT) & s[h].notna()].copy()
        train['change'] = (train[h]-train.mm)/train.rate.where(train.rate.abs()>30, 1)
        cells = []
        for k in range(len(bounds)+1):
            bucket = train[train.speed == k]
            cell = {}
            for band in ['all',0,1,2]:
                rows = bucket if band == 'all' else bucket[bucket.band == band]
                days = int(rows.day.nunique())
                if days >= 5 and len(rows) >= 20:
                    cell[str(band)] = dict(days=days, n=len(rows), value=round(float(rows.change.median()), 6))
            cells.append(cell)
        profiles[h] = cells
    # Assess every eligible origin, including quiet times and failed forecasts.
    check = s.loc[CUT:].copy()
    check = check[check.prior.between(850,5100)]
    rows = json.loads(check[['mm','rate','rain']].to_json(orient='values'))
    predictions = js("""
        import {readFileSync} from 'node:fs';
        const [p,rows]=JSON.parse(readFileSync(0,'utf8'));
        console.log(JSON.stringify(rows.map(r=>estimate(p,...r).map(x=>x.level))));
        """, [profiles,rows])
    results = {}
    for j,h in enumerate(horizons):
        check['pred'] = [x[j] if j<len(x) else None for x in predictions]
        one = check.dropna(subset=[h,'pred'])
        def stats(t):
            error = (t.pred-t[h]).abs()/10
            return dict(n=len(t), days=int(t.day.nunique()), mae=round(error.mean(),2),
                        p90=round(error.quantile(.9),2), worst=round(error.max(),2),
                        persistence=round((t.mm-t[h]).abs().mean()/10,2))
        results[h] = dict(all=stats(one), rapid=stats(one[one.rate>=50]),
                          wet=stats(one[one.rain>=5]), eligible=int(check[h].count()))
    def emit(name, data):
        print('export const '+name+'='+json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',',':'))+';')
    print('// Rebuild with research/build_outlook.py. Training 2015–24, retrospective replay 2025–Oct 2026.')
    emit('profiles',profiles)
    emit('outlookCheck',results)


if __name__ == '__main__':
    build(*sys.argv[1:])
