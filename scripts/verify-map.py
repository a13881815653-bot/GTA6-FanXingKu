#!/usr/bin/env python3
"""Check the map catalog, lazy detail split, vehicle linkage and exact local asset coverage."""
import argparse,json,pathlib,math,re,hashlib,collections,decimal,xml.etree.ElementTree as ET
ROOT=pathlib.Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--allow-missing-media',action='store_true',help='Development only: report outstanding downloads instead of failing.')
args=parser.parse_args()
def load(name):return json.loads((ROOT/name).read_text())
cat=load('data/map/catalog.json'); dist=load('data/map/vehicle-distribution.json'); tiles=load('assets/map/tile-manifest.json')
rows=cat['markers'];by={str(m['id']):m for m in rows}
assert len(rows)==len(by)==cat['meta']['markerCount']
cats={c['key']:c for g in cat['groups'] for c in g['categories']}
assert len(cats)==cat['meta']['categoryCount']
sprite=load('assets/map/point-sprite.json')
assert set(sprite['icons'])==set(cats)
assert all(0<=x<=sprite['width']-sprite['cell'] and 0<=y<=sprite['height']-sprite['cell'] for x,y in sprite['icons'].values())
assert (ROOT/'assets/map/point-sprite.png').read_bytes()[:8]==b'\x89PNG\r\n\x1a\n'
source=[m for m in rows if not m.get('supplementalFixed')]
assert len(source)==cat['meta']['catalogMarkerCount']
assert sum(c['count'] for c in cats.values())==len(source)
assert sum('supplement' in m for m in rows)==cat['meta']['supplementDescriptionCount']
for c in cats.values():
 assert c['count']==sum(m['key']==c['key'] and not m.get('supplementalFixed') for m in rows),c['key']
media=set(c['icon'] for c in cats.values() if c.get('icon'))
for m in rows:
 assert m['key'] in cats and math.isfinite(m['x']) and math.isfinite(m['y'])
 if m.get('image'):
  assert m['gallery'][0]==m['image'],m['id']
 media.update(m.get('gallery') or [])
 media.update((m.get('supplement') or {}).get('gallery') or [])
 if m.get('vehicleImage'):assert (ROOT/m['vehicleImage']).is_file()
for p in media:
 assert p.startswith('assets/map/point-media/') and '..' not in p,p
failing=[]
for p in sorted(media):
 f=ROOT/p
 if not f.is_file():failing.append(p);continue
 with f.open('rb') as h: sig=h.read(12)
 if f.suffix=='.svg':
  assert ET.fromstring(f.read_text()).tag.endswith('svg'),p
 else:assert sig.startswith((b'\xff\xd8',b'RIFF',b'\x89PNG',b'GIF8')),p
if failing:
 print('Outstanding image files:',len(failing))
 if not args.allow_missing_media:raise AssertionError(failing[:12])
# lossless category bundle: no field lost when extracting the fast index
idx=load('data/map/catalog-index.json')
assert idx['meta']==cat['meta'] and idx['groups']==cat['groups']
assert len(idx['markers'])==len(rows)
bundles={k:load('data/map/details/'+k+'.json') for k in cats}
for x,y in zip(rows,idx['markers']):
 assert {**y,**bundles[x['key']][str(x['id'])]}==x,x['id']
assert len(source)==len(rows)==cat['meta']['catalogMarkerCount']
assert not idx.get('retired') and not cat.get('retired')
assert set(idx.get('aliases',{}).values())<=set(by)
# Every remaining vehicle location must link to a current map marker.
for file in (ROOT/'data/vehicles').glob('*.json'):
 v=json.loads(file.read_text())['vehicle']
 for location in v.get('locations') or []:
  key=str(location.get('marker_id') or location.get('id'))
  assert key in by and by[key].get('vehicle')==v['slug'],(v['slug'],key)
for slug,record in dist.items():
 for id in record['fixedIds']:assert by[str(id)]['vehicle']==slug
 for s in record.get('samples',[]):assert math.isfinite(s['x']) and math.isfinite(s['y'])
# Reference heat is derived from fixed IDs only, not reported sighting totals.
ref_ids={str(id) for record in dist.values() for id in record['fixedIds']}
ref_xy={(by[id]['x'],by[id]['y']) for id in ref_ids}
ref_vehicles=sum(bool(record['fixedIds']) for record in dist.values())
print('PASS reference heat:',ref_vehicles,'linked vehicle models;',len(ref_ids),'fixed marker IDs;',len(ref_xy),'unique coordinates')
missing={tuple(a) for a in tiles['missing']}
n=0
for theme in ('day','night'):
 for z,(max_x,max_y) in tiles['bounds'].items():
  for x in range(max_x+1):
   for y in range(max_y+1):
    if (theme,int(z),x,y) in missing:
     assert tiles.get('uniformParentFallback') and int(z)==6
     parent=ROOT/'assets/map/tiles'/theme/'5'/str(x//2)/(str(y//2)+'.jpg')
     assert parent.is_file() and parent.read_bytes()[:2]==b'\xff\xd8',parent
     continue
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
print('PASS map:',len(source),'source markers,',len(rows)-len(source),'independent fixed points,',len(cats),'categories,',cat['meta']['supplementDescriptionCount'],'supplement descriptions')
# Public point-share imports use exact disclosed coordinates and deterministic
# site-local identifiers (not fabricated upstream IDs).
public=[m for m in rows if m.get('sourceKind')=='public-share']
assert len(public)==cat['meta'].get('publicSharePointCount',0)
def xy_key(m):
 return (m['key'],*(str(decimal.Decimal(str(m[k])).quantize(decimal.Decimal('0.01'))) for k in ('x','y')))
coords=collections.Counter(xy_key(m) for m in rows)
for m in public:
 k,x,y=xy_key(m)
 expected='public-'+hashlib.sha256((k+'\0'+x+'\0'+y+'\0'+' '.join(m['name'].split())).encode()).hexdigest()[:24]
 assert m['id']==expected and coords[(k,x,y)]==1,m['id']
 assert not m.get('supplementalFixed') and type(m['sourceListIndex']) is int and m['sourceListIndex']>0,m['id']
 assert re.fullmatch(r'\d{4}-\d{2}-\d{2}',m['sourceObservedAt']),m['id']
 assert -11008<=m['x']<=10112 and -9088<=m['y']<=11008,m['id']
 if 'sourceGalleryFilenames' in m:
  assert len(set(m['sourceGalleryFilenames']))==len(m['sourceGalleryFilenames'])
  assert all(re.fullmatch(r'[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp|gif)',f) for f in m['sourceGalleryFilenames'])
  assert m['pendingPhotoCount']>=0 and len(m['gallery'])+m['pendingPhotoCount']==len(m['sourceGalleryFilenames']),m['id']
print('PASS public-share additions:',len(public))

print('Point artwork files:',len(media)-len(failing),'of',len(media),'present; local raster tiles',n)
print('Legacy distribution-array samples:',sum(len(x.get('samples') or []) for x in dist.values()))

heat=load('data/map/heat-data.json')
heat_by_id={e['heatId']:e for e in index['entries']}
assert heat['format']=='fanxing-heat-data-v1'
for key,record in heat['entries'].items():
 assert key in heat_by_id and record['source'].strip(),key
 assert math.isclose(record['sampleCount'],heat_by_id[key]['sampleCount']),key
 if 'samples' in record:
  assert 'image' not in record and record['samples'],key
  assert all(math.isfinite(s['x']) and math.isfinite(s['y']) and math.isfinite(s['weight']) and s['weight']>0 for s in record['samples']),key
  assert math.isclose(sum(s['weight'] for s in record['samples']),record['sampleCount']),key
  if 'gridSize' in record:
   scale=record['gridSize'];cells=record['samples'];spots=record.get('spots',[])
   assert type(scale) is int and 1<=scale<=1024,key
   assert all(type(s['x']) is int and type(s['y']) is int and s['x']%scale==0 and s['y']%scale==0 and -11008<=s['x']<=10112 and -9088<=s['y']<=11008 and type(s['weight']) is int for s in cells),key
   assert len({(s['x'],s['y']) for s in cells})==len(cells),key
   assert isinstance(spots,list) and len(spots)<=100,key
   for spot in spots:
    assert all(isinstance(spot.get(v),str) and len(spot[v])<=250 for v in ('nameEn','nameZh')) and type(spot.get('flag')) is int,key
    assert all(math.isfinite(spot[v]) for v in ('x','y')) and any(math.hypot(spot['x']-s['x'],spot['y']-s['y'])<=scale for s in cells),key
 else:
  assert record['image']=='assets/map/heatmaps/'+key+'.png',key
  assert (ROOT/record['image']).read_bytes()[:8]==b'\x89PNG\r\n\x1a\n',key
  assert len(record['corners'])==4 and all(len(c)==2 and all(math.isfinite(v) for v in c) for c in record['corners']),key
print('Imported heat spatial records:',len(heat['entries']),'grid cells:',sum(len(x.get('samples',[])) for x in heat['entries'].values()),'weighted observations:',sum(x['sampleCount'] for x in heat['entries'].values()),'named hotspots:',sum(len(x.get('spots',[])) for x in heat['entries'].values()))

# Source-published geography is separate from the original map/heat point catalog.
regions=load('data/map/regions.json');streets=load('data/map/streets.json')
assert len(regions['counties'])==5 and len(regions['places'])==132 and len(regions['regionRings'])==88
assert all(p['nameZh'] and 0<p['minZoom']<p['maxZoom'] for p in regions['counties']+regions['places'])
assert sum(p['minZoom']==.01 for p in regions['counties']+regions['places'])==9
for rings in [c['rings'] for c in regions['counties']]+list(regions['regionRings'].values()):
 for ring in rings:
  assert len(ring)>=3 and all(len(p)==2 and all(math.isfinite(v) for v in p) for p in ring)
assert len(streets['streets'])==391 and len(streets['segs'])==165276
for i in range(0,len(streets['segs']),6):
 x,y,a,b,k,w=streets['segs'][i:i+6]
 assert all(math.isfinite(v) for v in (x,y,a,b,w)) and type(k) is int and 0<=k<len(streets['streets'])
assert tiles['maxLocalZoom']==6 and tiles['maxNativeZoom']==8
assert tiles['remote']['bounds']=={'7':[59,77],'8':[118,154]}
print('PASS geography: 5 county outlines, 132 place labels, 88 region datasets, 391 streets and 27,546 segments; local z6 / online z8')

# Standard local GLB exports are retained byte for byte, with no protected containers.
mesh=load('data/map/mesh3d.json')
assert mesh['version']==10 and mesh['cellSize']==1024 and mesh['count']==165==len(mesh['cells'])
assert mesh['worldMatrix']==[1/32768,0,0,0,0,0,1/32768,0,0,1/32768,0,0,10712/32768,10656/32768,0,1]
assert all(len(theme['materials'])==19 for theme in mesh['themes'].values())
expected=set();total=tris=0
for row in mesh['cells']:
 gx,gy=row['gx'],row['gy'];name=f'{gx}_{gy}.glb'
 assert row['file']==name and name not in expected
 expected.add(name)
 assert row['world_x']==[gx*1024,(gx+1)*1024] and row['world_z']==[-(gy+1)*1024,-gy*1024]
 assert all(abs(a-(b+10712)/32768)<1e-7 for a,b in zip(row['mercator_x'],row['world_x']))
 assert all(abs(a-(b+10656)/32768)<1e-7 for a,b in zip(row['mercator_y'],row['world_z']))
 b=(ROOT/'assets/map/mesh3d'/name).read_bytes()
 assert len(b)==row['bytes']==int.from_bytes(b[8:12],'little')
 assert b[:8]==b'glTF\x02\x00\x00\x00' and b[16:20]==b'JSON'
 assert hashlib.sha256(b).hexdigest()==row['sha256']
 meta=json.loads(b[20:20+int.from_bytes(b[12:16],'little')])
 assert {'EXT_meshopt_compression','KHR_mesh_quantization'}<=set(meta['extensionsUsed'])
 tris+=sum(meta['accessors'][p['indices']]['count']//3 for m in meta['meshes'] for p in m['primitives'])
 total+=len(b)
assert expected=={p.name for p in (ROOT/'assets/map/mesh3d').glob('*.glb')}
assert total==mesh['bytes']==40651480 and tris==mesh['triangles']==3951459
print('PASS 3D map:',len(expected),'original GLB tiles,',tris,'triangles,',total,'bytes, exact grid coordinates and SHA-256')
