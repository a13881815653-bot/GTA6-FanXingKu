#!/usr/bin/env python3
"""Build a lightweight map index and per-category detail bundles from the canonical catalog."""
import json,pathlib,re
root=pathlib.Path(__file__).resolve().parents[1]
data=root/'data/map'
catalog=json.loads((data/'catalog.json').read_text())
def dump(path,v):
 path.write_text(json.dumps(v,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
fields=('id','key','seq','x','y','name','en','vehicle')
index={'meta':catalog['meta'],'groups':catalog['groups'],'markers':[]}
index['aliases']=catalog.get('aliases',{})
bundles={}
for m in catalog['markers']:
 k=m['key'];assert re.fullmatch(r'[a-zA-Z0-9_-]+',k),k
 index['markers'].append({f:m[f] for f in fields if f in m})
 bundles.setdefault(k,{})[str(m['id'])]={f:v for f,v in m.items() if f not in fields}
details=data/'details';details.mkdir(exist_ok=True)
for k,rows in bundles.items():dump(details/(k+'.json'),rows)
for c in (c for g in catalog['groups'] for c in g['categories']):
 if c['key'] not in bundles:dump(details/(c['key']+'.json'),{})
dump(data/'catalog-index.json',index)
print('Map index',len(index['markers']),'points;',len(bundles),'detail bundles;',round((data/'catalog-index.json').stat().st_size/1e6,2),'MB')
