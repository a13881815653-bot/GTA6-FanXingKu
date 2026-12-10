#!/usr/bin/env python3
"""Create a Pages artifact below the documented size limit without recompressing images.

All source images remain in the public project repository. If the artifact cannot
hold them all, the omitted originals are loaded from the same repository at the
exact deployed commit. No upstream image hotlinks or image conversion is used.
"""
import argparse,json,pathlib,shutil,re,os
root=pathlib.Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser()
p.add_argument('--output',type=pathlib.Path,required=True)
p.add_argument('--repository',default=os.environ.get('GITHUB_REPOSITORY','a13881815653-bot/GTA6-FanXingKu'))
p.add_argument('--commit',default=os.environ.get('GITHUB_SHA',''))
p.add_argument('--budget',type=int,default=900_000_000)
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
size=sum(f.stat().st_size for f in mandatory);assert size<args.budget
# Keep source category icons and primary point images first.
photos.sort(key=lambda f:(path(f) not in primary,f.stat().st_size,path(f)))
selected=list(mandatory);external=[]
for f in photos:
 n=f.stat().st_size
 if size+n<=args.budget:
  size+=n;selected.append(f)
 else:external.append(path(f))
for f in selected:
 dest=output/path(f);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(f,dest)
manifest={'rawBase':f'https://raw.githubusercontent.com/{args.repository}/{args.commit}/' if external else '', 'externalPaths':external}
m=output/'data/map/photo-hosting.json';m.parent.mkdir(parents=True,exist_ok=True);m.write_text(json.dumps(manifest,separators=(',',':')))
print('Pages artifact:',len(selected),'files,',round((size+m.stat().st_size)/1e6,2),'MB;',len(external),'exact source photos served from the same GitHub repository.')
