#!/usr/bin/env python3
"""Create a Pages artifact below the documented size limit without recompressing images.

All source images remain in the public project repository. If the artifact cannot
hold them all, the omitted originals are loaded from the same repository at the
exact deployed commit. No upstream image hotlinks or image conversion is used.
"""
import argparse,json,pathlib,shutil,re,os,hashlib
root=pathlib.Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser()
p.add_argument('--output',type=pathlib.Path,required=True)
p.add_argument('--repository',default=os.environ.get('GITHUB_REPOSITORY','a13881815653-bot/GTA6-FanXingKu'))
p.add_argument('--commit',default=os.environ.get('GITHUB_SHA',''))
p.add_argument('--budget',type=int,default=350_000_000,help='Maximum uncompressed artifact bytes, including manifests.')
p.add_argument('--max-files',type=int,default=7500,help='Maximum number of files in the Pages artifact.')
args=p.parse_args()
assert re.fullmatch(r'[^/]+/[^/]+',args.repository)
assert re.fullmatch(r'[0-9a-f]{40}',args.commit),'Provide the exact commit SHA.'
output=args.output.resolve()
assert output!=root and (not output.exists() or not any(output.iterdir())), 'Use an empty output directory.'
output.mkdir(parents=True,exist_ok=True)
catalog=json.loads((root/'data/map/catalog.json').read_text())
icons={c['icon'] for g in catalog['groups'] for c in g['categories'] if c.get('icon')}
primary={m['gallery'][0] for m in catalog['markers'] if m.get('gallery')}
# Exclude only duplicate build inputs, not anything needed by runtime.
exclude={'data/map/catalog.json','data/source-catalog.json','data/media-errors.json','data/map/photo-hosting.json'}
allfiles=[f for area in ('assets','data') for f in (root/area).rglob('*') if f.is_file()]
allfiles += [root/'index.html',root/'.nojekyll']
path=lambda f:f.relative_to(root).as_posix()
mandatory=[];photos=[]
for f in allfiles:
 r=path(f)
 if r in exclude:continue
 if r.startswith('assets/map/point-media/') and r not in icons:photos.append(f)
 else:mandatory.append(f)
size=sum(f.stat().st_size for f in mandatory)
# Reserve space for the exact remote-photo manifest and deployment metadata.
reserve=2_000_000
assert size+reserve<args.budget, f'Mandatory assets alone exceed the artifact budget: {size} bytes'
assert len(mandatory)+2<=args.max_files, f'Mandatory file count exceeds the artifact limit: {len(mandatory)}'
# Keep source category icons and primary point images first.
photos.sort(key=lambda f:(path(f) not in primary,f.stat().st_size,path(f)))
selected=list(mandatory);external=[]
for f in photos:
 n=f.stat().st_size
 if size+n+reserve<=args.budget and len(selected)+2<args.max_files:
  size+=n;selected.append(f)
 else:external.append(path(f))
selected_paths={path(f) for f in selected}
assert not (selected_paths & set(external))
assert selected_paths | set(external)=={path(f) for f in mandatory+photos}
assert all(p.startswith('assets/map/point-media/') and p not in icons for p in external)
for f in selected:
 dest=output/path(f);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(f,dest)
 assert dest.stat().st_size==f.stat().st_size,path(f)
manifest={'rawBase':f'https://raw.githubusercontent.com/{args.repository}/{args.commit}/' if external else '', 'externalPaths':external}
m=output/'data/map/photo-hosting.json';m.parent.mkdir(parents=True,exist_ok=True);m.write_text(json.dumps(manifest,separators=(',',':')))
def example(rel):
 f=root/rel
 return {'path':rel,'bytes':f.stat().st_size,'sha256':hashlib.sha256(f.read_bytes()).hexdigest()}
local=next((path(f) for f in selected if path(f) in primary),None)
metadata={'commit':args.commit,'fileCount':len(selected)+2,'payloadBytes':size+m.stat().st_size,'externalPhotoCount':len(external),'localPhoto':example(local) if local else None,'remotePhoto':example(external[0]) if external else None}
(output/'deployment.json').write_text(json.dumps(metadata,separators=(',',':')))
actual_files=[f for f in output.rglob('*') if f.is_file()]
actual_size=sum(f.stat().st_size for f in actual_files)
assert len(actual_files)==metadata['fileCount']<=args.max_files
assert actual_size<=args.budget
print('Pages artifact:',len(actual_files),'files,',round(actual_size/1e6,2),'MB;',len(external),'exact source photos served from the same GitHub repository.')
print('Deployment metadata:',json.dumps(metadata,separators=(',',':')))
