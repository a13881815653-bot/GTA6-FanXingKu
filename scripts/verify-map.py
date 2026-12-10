#!/usr/bin/env python3
"""Check the local map catalog, coordinate and vehicle linkage, and tile coverage."""
import json,pathlib,math
ROOT=pathlib.Path(__file__).resolve().parents[1]
def load(name):return json.loads((ROOT/name).read_text())
cat=load('data/map/catalog.json'); dist=load('data/map/vehicle-distribution.json'); tiles=load('assets/map/tile-manifest.json')
rows=cat['markers'];by={m['id']:m for m in rows}
assert len(rows)==len(by)==cat['meta']['markerCount']
cats={c['key']:c for g in cat['groups'] for c in g['categories']}
assert len(cats)==cat['meta']['categoryCount']
for m in rows:
 assert m['key'] in cats and math.isfinite(m['x']) and math.isfinite(m['y'])
 if m.get('image'):assert (ROOT/m['image']).is_file()
for slug,record in dist.items():
 for id in record['fixedIds']:assert by[id]['vehicle']==slug
 for s in record.get('samples',[]):assert math.isfinite(s['x']) and math.isfinite(s['y'])
missing={tuple(a) for a in tiles['missing']}
n=0
for theme in ('day','night'):
 for z,(max_x,max_y) in tiles['bounds'].items():
  for x in range(max_x+1):
   for y in range(max_y+1):
    if (theme,int(z),x,y) in missing:continue
    f=ROOT/'assets/map/tiles'/theme/z/str(x)/(str(y)+'.jpg')
    assert f.is_file() and f.read_bytes()[:2]==b'\xff\xd8',f
    n+=1
index=load('data/map/heat-index.json')
assert len(index['entries'])==index['meta']['totalEntries']
assert len({e['heatId'] for e in index['entries']})==len(index['entries'])
for e in index['entries']:
 if e['vehicleSlug']:
  d=dist[e['vehicleSlug']]
  assert (d['heatId'],d['sampleCount'],d['reportedFixedCount'])==(e['heatId'],e['sampleCount'],e['fixedCount'])
print('PASS heat index:',index['meta'])
print('PASS map:',len(rows),'markers,',len(cats),'categories,',sum(len(x['fixedIds']) for x in dist.values()),'linked fixed locations,',n,'local raster tiles')
print('Imported actual sighting samples:',sum(len(x.get('samples') or []) for x in dist.values()))
