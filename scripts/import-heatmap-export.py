#!/usr/bin/env python3
"""Import an authorized, plain JSON export of actual per-vehicle sighting points.

Input: {"<vehicle-slug>": [{"x": 100, "y": -200, "weight": 1}, ...]}
Coordinates and weight must come from the supplied export. This program never
estimates missing sightings or manufactures points to match published counts.
"""
import argparse, json, math, pathlib
ROOT=pathlib.Path(__file__).resolve().parents[1]
def finite(v):
    return isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v)
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('export',type=pathlib.Path)
p.add_argument('--write',action='store_true',help='Save validated real data, otherwise dry-run.')
args=p.parse_args()
path=ROOT/'data/map/vehicle-distribution.json'
distribution=json.loads(path.read_text())
vehicles={v['slug'] for v in json.loads((ROOT/'data/catalog.json').read_text())['vehicles']}
raw=json.loads(args.export.read_text())
if not isinstance(raw,dict):
    raise SystemExit('Export must be a vehicle-slug → sample list object.')
count=0; discrepancies=[]
for slug,samples in raw.items():
    if slug not in vehicles or not isinstance(samples,list):
        raise SystemExit('Unknown vehicle or invalid sample list: '+str(slug))
    actual=[]
    for row in samples:
        if not isinstance(row,dict) or not finite(row.get('x')) or not finite(row.get('y')) or not (-16384<=row['x']<=16384 and -16384<=row['y']<=16384):
            raise SystemExit('Invalid sample coordinate for '+slug)
        weight=row.get('weight',1)
        if not finite(weight) or weight<=0:
            raise SystemExit('Invalid sample weight for '+slug)
        actual.append({'x':row['x'],'y':row['y'],'weight':weight})
    record=distribution.setdefault(slug,{'sampleCount':None,'reportedFixedCount':None,'fixedIds':[]})
    record['samples']=actual
    count+=len(actual)
    if record.get('sampleCount') is not None and sum(s['weight'] for s in actual)!=record['sampleCount']:
        discrepancies.append((slug,record['sampleCount'],sum(s['weight'] for s in actual)))
print('Validated',len(raw),'vehicles and',count,'real sample records.')
if discrepancies:
    print('Sample count differences require review:',len(discrepancies))
    for row in discrepancies[:20]:print(*row)
if args.write:
    path.write_text(json.dumps(distribution,ensure_ascii=False,separators=(',',':')))
    print('Updated',path.relative_to(ROOT))
else:print('Dry run; no changes made.')
