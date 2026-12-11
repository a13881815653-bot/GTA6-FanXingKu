#!/usr/bin/env python3
"""Import reviewed map-point additions from public share links, preserving existing IDs.
Input is a local JSON array collected from the public point detail UI. This tool
does not retrieve data from a network or invent coordinates/source marker IDs.
"""
import argparse
import collections
import datetime
import decimal
import hashlib
import json
import pathlib
import re
import subprocess
import sys
from urllib.parse import parse_qs, urlsplit

ROOT = pathlib.Path(__file__).resolve().parents[1]
CATALOG = ROOT / 'data/map/catalog.json'
D = decimal.Decimal

def coord(v):
    v = D(str(v))
    if not v.is_finite() or v != v.quantize(D('0.01')):
        raise ValueError('coordinate must have at most two decimal places')
    return v.quantize(D('0.01'))

def norm(v):
    return ' '.join(str(v).split())

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('export',type=pathlib.Path)
    p.add_argument('--date',required=True,help='Date the public point was observed, YYYY-MM-DD')
    p.add_argument('--write',action='store_true')
    args=p.parse_args()
    datetime.date.fromisoformat(args.date)
    records=json.loads(args.export.read_text(encoding='utf-8'))
    if not isinstance(records,list) or not records:
        raise ValueError('expected a nonempty reviewed JSON array')
    cat=json.loads(CATALOG.read_text(encoding='utf-8'))
    cats={c['key']:c for g in cat['groups'] for c in g['categories']}
    by_coord=collections.defaultdict(list)
    ids={str(m['id']) for m in cat['markers']}
    for m in cat['markers']:
        # Existing source coordinates can have greater precision than the public
        # share view. Compare at the precision of the verified view.
        xy=tuple(D(str(m[v])).quantize(D('0.01')) for v in ('x','y'))
        by_coord[(m['key'],*xy)].append(m)
    additions=[]; duplicates=[]; conflicts=[]
    for r in records:
        if r.get('confirmedAddition') is not True:
            raise ValueError('every input requires explicit reviewed addition status')
        key=r['key']; name=norm(r['name'])
        if key not in cats or cats[key]['name']!=r['category'] or not name:
            raise ValueError('invalid category or empty point name')
        source=urlsplit(r['share'])
        q=parse_qs(source.query)
        if (source.scheme,source.hostname,source.path)!=('https','www.antwen.cn','/map/gta6') or q.get('share')!=['1']:
            raise ValueError('not a public GTA6 point share link')
        x,y=coord(r['x']),coord(r['y'])
        if (x,y)!=(coord(q['x'][0]),coord(q['y'][0])):
            raise ValueError('coordinate differs from share link')
        if not D('-11008')<=x<=D('10112') or not D('-9088')<=y<=D('11008'):
            raise ValueError('outside map coordinate bounds')
        matches=by_coord[(key,x,y)]
        if matches:
            if any(norm(m['name'])==name for m in matches):
                duplicates.append((r['category'],name,str(x),str(y)))
            else:
                conflicts.append((r['category'],name,str(x),str(y),[m['name'] for m in matches]))
            continue
        i=r['listIndex']
        if type(i) is not int or i<1:
            raise ValueError('invalid public list index')
        stable='public-'+hashlib.sha256((key+'\0'+str(x)+'\0'+str(y)+'\0'+name).encode()).hexdigest()[:24]
        if stable in ids:
            raise ValueError('duplicate generated ID')
        gallery=list(dict.fromkeys(r.get('localGallery') or []))
        original_names=[]
        for item in r.get('images') or []:
            u=urlsplit(item['src'])
            filename=pathlib.PurePosixPath(u.path).name
            if u.scheme!='https' or u.hostname!='cdn-gta-maps.antwen.cn' or not u.path.startswith('/maps/gta6/markers/') or not re.fullmatch(r'[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp|gif)',filename):
                raise ValueError('unrecognized public gallery filename')
            if filename not in original_names:original_names.append(filename)
        if len(gallery)>len(original_names):
            raise ValueError('local gallery has more files than the observed source gallery')
        for f in gallery:
            if not re.fullmatch(r'assets/map/point-media/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp|gif)',f) or not (ROOT/f).is_file():
                raise ValueError('missing or invalid local gallery image: '+f)
        rec={'id':stable,'key':key,'seq':i,'x':float(x),'y':float(y),'name':name,'en':'',
             'description':str(r.get('description','')).strip(),'descriptionEn':'','phaseLabel':'','hideSeqInTitle':False,
             'hideSeqInTooltip':False,'gallery':gallery,'sourceKind':'public-share','sourceListIndex':i,'sourceObservedAt':args.date}
        if original_names:
            rec['sourceGalleryFilenames']=original_names
            rec['pendingPhotoCount']=len(original_names)-len(gallery)
        if gallery:rec['image']=gallery[0]
        ids.add(stable);by_coord[(key,x,y)].append(rec);additions.append(rec)
    print(json.dumps({'additions':[{'id':m['id'],'key':m['key'],'name':m['name'],'x':m['x'],'y':m['y'],'images':len(m['gallery'])} for m in additions],
                      'duplicates':duplicates,'coordinateConflicts':conflicts},ensure_ascii=False,indent=2))
    if conflicts:
        raise ValueError('coordinate conflicts require manual review; catalog not changed')
    if not args.write or not additions:
        return
    # Existing records, including their order, identity, completion keys and
    # vehicle links, are left unchanged. Only append confirmed new map points.
    cat['markers'].extend(additions)
    counts=collections.Counter(m['key'] for m in cat['markers'] if not m.get('supplementalFixed'))
    for k,c in cats.items():c['count']=counts[k]
    cat['meta']['markerCount']=len(cat['markers'])
    cat['meta']['catalogMarkerCount']=sum(counts.values())
    cat['meta']['lastPublicAdditionDate']=args.date
    cat['meta']['publicSharePointCount']=sum(m.get('sourceKind')=='public-share' for m in cat['markers'])
    media={c['icon'] for c in cats.values() if c.get('icon')}
    for m in cat['markers']:
        media.update(m.get('gallery') or [])
        media.update((m.get('supplement') or {}).get('gallery') or [])
    cat['meta']['mediaCount']=len(media)
    CATALOG.write_text(json.dumps(cat,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    subprocess.run([sys.executable,str(ROOT/'scripts/build-map-index.py')],check=True)
    print('Imported',len(additions),'new points; catalog total',cat['meta']['catalogMarkerCount'])

if __name__=='__main__':
    main()
