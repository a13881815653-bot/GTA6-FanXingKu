#!/usr/bin/env python3
'''Audit a user-delivered standard GLB wheel collection and reduce configuration to validated mounting data.'''
import json,zipfile,struct,re,sys,math,hashlib,io
from pathlib import Path
from collections import Counter
from PIL import Image
from model3d_common import validate_glb_bytes,require,TEXTURE_NAME
root=Path(__file__).resolve().parents[1]
manifest=json.loads((root/'data/model3d/manifest.json').read_text())['remote']
archive,output=map(Path,sys.argv[1:3])
def asset(data,member):
 return {'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'gitBlob':hashlib.sha1(f'blob {len(data)}\0'.encode()+data).hexdigest(),'member':member}
pattern=re.compile(r'\.\./textures/([a-f0-9]{16}(?:_lit)?\.webp)')
assets={};tex=dict(manifest['textures']);new_tex=set()
with zipfile.ZipFile(archive) as z:
 config=json.loads(z.read(next(n for n in z.namelist() if n.endswith('315辆.json'))))['vehicles']
 require(set(config)==set(manifest['models']),'wheel and body catalogue differ')
 for n in z.namelist():
  path=Path(n)
  if path.suffix=='.webp':
   name=path.name;require(TEXTURE_NAME.fullmatch(name),'invalid texture name')
   b=z.read(n);require(b[:4]==b'RIFF' and b[8:12]==b'WEBP' and struct.unpack_from('<I',b,4)[0]+8==len(b),'invalid WebP')
   with Image.open(io.BytesIO(b)) as im:im.load();require(im.format=='WEBP','invalid WebP')
   row=asset(b,n);require(name not in tex or tex[name]['sha256']==row['sha256'],'conflicting texture')
   tex[name]=row;new_tex.add(name);assets['shared/textures/'+name]=row
 for n in z.namelist():
  path=Path(n)
  if path.suffix!='.glb':continue
  kind=path.parent.name;require(kind in ('rims','tyres') and re.fullmatch(r'(rim|tyre)_[a-z0-9_]+',path.stem),'invalid component path')
  g=z.read(n);doc=json.loads(g[20:20+struct.unpack_from('<I',g,12)[0]])
  names={pattern.fullmatch(i['uri'])[1] for i in doc['images']}
  require(names<=tex.keys(),'missing texture '+str(names-tex.keys()))
  info=validate_glb_bytes(g,names,pattern)
  require(len(doc['meshes'])==1 and not doc.get('animations') and not doc.get('extensionsUsed'),'unsupported modular mesh')
  # Static bind-pose mesh coordinates, measured from actual POSITION bounds.
  p=[doc['accessors'][p['attributes']['POSITION']] for p in doc['meshes'][0]['primitives']]
  lo=[min(a['min'][i] for a in p) for i in range(3)];hi=[max(a['max'][i] for a in p) for i in range(3)]
  row=asset(g,n);row.update({'textures':sorted(names),'bounds':[lo,hi]})
  assets[f'shared/{kind}/{path.name}']=row
components={Path(p).stem:{'path':p,**{k:v for k,v in row.items() if k!='member'}} for p,row in assets.items() if p.endswith('.glb')}
counts=Counter();mounts={}
for mid,c in config.items():
 r,t=c['defaultRim'],c['defaultTyre']
 require(all(not x or x in components for x in (r,t)),mid+' unknown default component')
 for v in c['variants']:
  require(all(not x or x in components for x in (v['rim'],v['tyre'])),mid+' unknown variant')
 valid=[]
 for m in c['wheelMounts']:
  if not m['radius'] or not m['half_width']:continue
  require(len(m['centre'])==3 and all(math.isfinite(x) for x in m['centre']) and 0<m['radius']<10 and 0<m['half_width']<5 and m['side'] in ('L','R'),'invalid mount '+mid)
  x,y,z=m['centre']
  valid.append({'bone':m['bone'],'centre':[x,z,-y],'radius':m['radius'],'halfWidth':m['half_width'],'side':m['side']})
 ratio=c['rimRatio'];scale=c['wheelScale']
 modes='mounted' if valid and (r or t) else 'unconfigured' if valid else 'none'
 counts[modes]+=1
 mounts[mid]={'rim':r,'tyre':t,'ratio':ratio,'wheelScale':scale,'mounts':valid,'status':modes}
result={'format':'fanxing-delivered-glb-audit-v1','wheelAssets':assets,'components':components,'mounts':mounts,'newTextures':sorted(new_tex),'counts':dict(counts)}
output.write_text(json.dumps(result,ensure_ascii=False,indent=2))
print('Verified',len(components),'components',len(new_tex),'new textures; configs',len(mounts),dict(counts))
