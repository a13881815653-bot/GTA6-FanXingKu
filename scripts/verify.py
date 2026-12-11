#!/usr/bin/env python3
"""Validate completeness of the authorized source snapshot and local media."""
import json,pathlib,re
from collections import Counter
root=pathlib.Path(__file__).resolve().parents[1]; data=root/'data'
def read(path):return json.loads(path.read_text(encoding='utf-8'))
catalog=read(data/'catalog.json'); source=read(data/'source-catalog.json'); m=read(data/'media-map.json')
rows=catalog['vehicles']; source_rows=source['vehicles']; slugs={v['slug'] for v in rows}
assert len(rows)==len(slugs)==source['stats']['totalVehicles']==len(source_rows)
assert len(list((data/'vehicles').glob('*.json')))==len(slugs)
assert sum(bool(v['is_standout']) for v in rows)==source['stats']['standoutCount']
assert sum(not v['is_standout'] for v in rows)==source['stats']['baseCount']
assert sum(not v['is_standout'] and not v['is_returning'] and not v['is_from_gta5'] for v in rows)==source['stats']['newCount']
assert sum(not v['is_standout'] and bool(v['is_from_gta5']) for v in rows)==source['stats']['gta5Count']
def assert_asset(url):
 assert url in m, url
 p=root/m[url]
 assert p.is_file() and p.stat().st_size>12, (url,p)
 with p.open('rb') as f:
  sig=f.read(16)
 assert sig.startswith((b'RIFF',b'\xff\xd8',b'\x89PNG',b'GIF8')), (url,p,sig)
locale_source=(root/'assets/vehicle-zh.js').read_text(encoding='utf-8')
locale=json.JSONDecoder().raw_decode(locale_source[locale_source.index('values:')+7:])[0]
for stats_key,field in [('bodyStyles','body_style'),('specialists','specialist'),('eras','era'),('canRegister','can_register'),('securityTypes','security_type')]:
 assert all(x['value'] in locale[field] for x in source['stats'][stats_key]),field
gallery=locations=variants=0
for original,row in zip(source_rows,rows):
 assert all(row.get(k)==v for k,v in original.items()), row['slug']
 assert_asset(row['cover_url'])
 detail=read(data/'vehicles'/(row['slug']+'.json')); v=detail['vehicle']
 assert v['slug']==row['slug']
 assert row['facets']['stat_top_speed']==(v.get('stats') or {}).get('top_speed_kmh')
 assert len(v['images'])==row['image_count']
 gallery+=len(v['images'])
 for i in v['images']:
  for k in ('url','originalUrl','thumbUrl'):
   if i.get(k):assert_asset(i[k])
 locations+=len(v.get('locations') or [])
 refs=detail.get('relatedVehicles',[])+(v.get('standout_variants') or [])+([v['parent_vehicle']] if v.get('parent_vehicle') else [])
 variants+=len(v.get('standout_variants') or [])
 for r in refs:
  assert r['slug'] in slugs, (row['slug'],r['slug'])
  if r.get('cover_url'):assert_asset(r['cover_url'])
assert gallery==sum(v['image_count'] for v in rows)
print('PASS: complete localized filter vocabulary and verified measured top-speed index')
print(f'PASS: {len(rows)} vehicle records, {gallery} gallery records, {locations} map locations, {variants} variant references, {len(set(m.values()))} local image files')
