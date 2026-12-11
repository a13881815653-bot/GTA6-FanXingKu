#!/usr/bin/env python3
"""Import publisher-authorized real sighting samples or georeferenced PNG heat layers.

Export schema: {"source":"publisher/export identifier","entries":{"v-heat-id":
 {"samples":[{"x":100,"y":200,"weight":1}, ...]} OR
 {"image":"filename.png","corners":[[west,north],[east,north],[east,south],[west,south]]}}}
Corners and samples use original GTA game-map units; never infer positions from counts.
Optionally import an explicitly supplied local weighted grid export (list/slug/p/scale/spots)
with --grid-export and a documented --source. This script does not retrieve remote resources.
"""
import argparse, csv, json, math, pathlib, re, shutil
ROOT=pathlib.Path(__file__).resolve().parents[1]
def valid_num(x):return type(x) in (float,int) and math.isfinite(x)
def valid_xy(x):return isinstance(x,list) and len(x)==2 and all(valid_num(v) and -32768<=v<=32768 for v in x)
def require(condition,message):
    if not condition:raise SystemExit(message)
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('export',type=pathlib.Path)
p.add_argument('--write',action='store_true')
p.add_argument('--source',help='Publisher/export provenance; required for CSV and grid input.')
p.add_argument('--grid-export',action='store_true',help='Convert a supplied local weighted-grid JSON export (no remote retrieval).')
a=p.parse_args()
if a.grid_export:
    require(a.source and a.source.strip(),'Grid imports require --source documenting the supplied export.')
    supplied=json.loads(a.export.read_text(encoding='utf-8-sig'))
    require(isinstance(supplied,dict) and isinstance(supplied.get('list'),list) and supplied['list'] and supplied.get('total')==len(supplied['list']),'Invalid weighted-grid list or total')
    raw={'source':a.source.strip(),'entries':{}}
    for item in supplied['list']:
        require(isinstance(item,dict),'Invalid grid record')
        key,scale,flat=item.get('slug'),item.get('scale'),item.get('p')
        require(isinstance(key,str) and key and key not in raw['entries'],'Missing or duplicate grid heat ID')
        require(type(scale) is int and 1<=scale<=1024 and isinstance(flat,list) and flat and len(flat)%3==0 and all(type(v) is int for v in flat),'Invalid grid triples: '+key)
        points=[{'x':x*scale,'y':y*scale,'weight':w} for x,y,w in zip(flat[::3],flat[1::3],flat[2::3])]
        require(type(item.get('count')) is int and sum(v['weight'] for v in points)==item['count'],'Grid weights do not match supplied total: '+key)
        require(len({(v['x'],v['y']) for v in points})==len(points),'Duplicate grid cell: '+key)
        spots=item.get('spots',[])
        require(isinstance(spots,list) and len(spots)<=100,'Invalid named hotspots: '+key)
        converted=[]
        for row in spots:
            require(isinstance(row,list) and len(row)==5 and valid_xy(row[:2]) and all(isinstance(v,str) and len(v)<=250 for v in row[2:4]) and type(row[4]) is int,'Invalid named hotspot: '+key)
            converted.append({'x':row[0],'y':row[1],'nameEn':row[2],'nameZh':row[3],'flag':row[4]})
        raw['entries'][key]={'samples':points,'gridSize':scale,'spots':converted,'group':item.get('group')}
elif a.export.suffix.lower()=='.csv':
    require(a.source and a.source.strip(),'CSV imports require --source with the publisher/export provenance.')
    raw={'source':a.source.strip(),'entries':{}}
    with a.export.open(encoding='utf-8-sig',newline='') as f:
        reader=csv.DictReader(f)
        require(reader.fieldnames and {'heatId','x','y'} <= set(reader.fieldnames),'CSV requires heatId,x,y and optional weight.')
        for line,row in enumerate(reader,2):
            try:
                key=row['heatId'].strip()
                require(key,'Missing heatId on CSV line '+str(line))
                point={'x':float(row['x']),'y':float(row['y']),'weight':float(row.get('weight') or 1)}
            except (ValueError,TypeError,AttributeError):
                raise SystemExit('Invalid numeric CSV coordinate or weight on line '+str(line))
            raw['entries'].setdefault(key,{'samples':[]})['samples'].append(point)
    require(raw['entries'],'CSV contains no observations.')
else:
    raw=json.loads(a.export.read_text())
require(isinstance(raw,dict) and isinstance(raw.get('source'),str) and raw['source'].strip() and isinstance(raw.get('entries'),dict),'Invalid export format or missing provenance')
index={e['heatId']:e for e in json.loads((ROOT/'data/map/heat-index.json').read_text())['entries']}
out=ROOT/'data/map/heat-data.json'
data=json.loads(out.read_text())
files=[];samples=0;images=0
for key,record in raw['entries'].items():
    require(key in index and re.fullmatch(r'[a-zA-Z0-9_-]+',key) and isinstance(record,dict),'Unknown heat ID: '+str(key))
    source=raw['source'].strip()
    if 'samples' in record:
        require('image' not in record and isinstance(record['samples'],list) and record['samples'],'Empty or mixed sample export: '+key)
        clean=[]
        for row in record['samples']:
            require(isinstance(row,dict) and valid_xy([row.get('x'),row.get('y')]),'Invalid sample coordinate: '+key)
            weight=row.get('weight',1)
            require(valid_num(weight) and weight>0,'Invalid sample weight: '+key)
            clean.append({'x':row['x'],'y':row['y'],'weight':weight})
        count=sum(r['weight'] for r in clean)
        require(math.isclose(count,index[key]['sampleCount'],rel_tol=0,abs_tol=1e-6),'Count does not match indexed snapshot: '+key+' ('+str(count)+' / '+str(index[key]['sampleCount'])+')')
        result={'source':source,'samples':clean,'sampleCount':count}
        if 'gridSize' in record:
            scale=record['gridSize']
            require(type(scale) is int and 1<=scale<=1024,'Invalid grid size: '+key)
            require(record.get('group',index[key]['group'])==index[key]['group'],'Grid category differs from indexed snapshot: '+key)
            require(all(type(r['x']) is int and type(r['y']) is int and r['x']%scale==0 and r['y']%scale==0 and -11008<=r['x']<=10112 and -9088<=r['y']<=11008 and type(r['weight']) is int for r in clean),'Grid samples outside map extent or off-grid: '+key)
            require(len({(r['x'],r['y']) for r in clean})==len(clean),'Duplicate grid cell: '+key)
            spots=record.get('spots',[])
            require(isinstance(spots,list) and len(spots)<=100,'Invalid hotspots: '+key)
            for spot in spots:
                require(isinstance(spot,dict) and valid_xy([spot.get('x'),spot.get('y')]) and all(isinstance(spot.get(k),str) and len(spot[k])<=250 for k in ('nameEn','nameZh')) and type(spot.get('flag')) is int,'Invalid hotspot: '+key)
                require(any(math.hypot(spot['x']-r['x'],spot['y']-r['y'])<=scale for r in clean),'Hotspot not near a supplied grid cell: '+key)
            result.update({'gridSize':scale,'spots':spots})
        data['entries'][key]=result
        samples+=len(clean)
    else:
        corners=record.get('corners')
        require(isinstance(corners,list) and len(corners)==4 and all(valid_xy(c) for c in corners),'Missing or invalid raster georeferencing: '+key)
        west,north=corners[0];east,south=corners[2]
        require(west<east and south<north and corners==[[west,north],[east,north],[east,south],[west,south]],'Corners must be aligned NW, NE, SE, SW: '+key)
        filename=record.get('image')
        require(isinstance(filename,str) and pathlib.Path(filename).name==filename and filename.lower().endswith('.png'),'Expected an exported local PNG filename: '+key)
        path=a.export.parent/filename
        require(path.is_file(),'Missing exported image: '+filename)
        from PIL import Image
        with Image.open(path) as image:
            require(image.format=='PNG' and image.width<=8192 and image.height<=8192 and ('A' in image.getbands() or 'transparency' in image.info),'Heat raster must be a transparent PNG <=8192px: '+key)
            image.verify()
        dest='assets/map/heatmaps/'+key+'.png'
        data['entries'][key]={'source':source,'image':dest,'corners':corners,'sampleCount':index[key]['sampleCount']}
        files.append((path,ROOT/dest));images+=1
if a.grid_export:require(set(raw['entries'])==set(index),'Grid export does not cover the entire indexed heat catalog')
print('Validated',len(raw['entries']),'heat records,',samples,'sample positions,',images,'georeferenced images')
if a.write:
    for src,dest in files:
        dest.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(src,dest)
    tmp=out.with_suffix('.tmp');tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n');tmp.replace(out)
    print('Imported validated spatial export.')
else:print('Dry-run only; no data changed.')
