#!/usr/bin/env python3
"""Build the offline filter index from the unmodified source snapshot."""
import json, pathlib
root=pathlib.Path(__file__).resolve().parents[1]; data=root/'data'
def read(path):return json.loads(path.read_text(encoding='utf-8'))
def write(path,value):path.write_text(json.dumps(value,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
catalog=read(data/'source-catalog.json')
for v in catalog['vehicles']:
 detail=read(data/'vehicles'/(v['slug']+'.json'))['vehicle']
 assert v['slug']==detail['slug']
 spec=detail.get('specs') or {}
 v['facets']={k:spec.get(k) for k in ('body_style','specialist','can_register','security_type')}
 v['facets']['stat_acceleration']=(detail.get('stats') or {}).get('acceleration')
 v['facets']['stat_top_speed']=(detail.get('stats') or {}).get('top_speed_kmh')
 v['model_name']=detail.get('model_name')
write(data/'catalog.json',catalog)
