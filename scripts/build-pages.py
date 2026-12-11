#!/usr/bin/env python3
"""Create a Pages artifact below the documented size limit without recompressing images.

All source images and authorized model/heat assets remain in the public project
repository. If the artifact cannot hold them all, the omitted originals are
loaded from the same repository at the exact deployed commit. No upstream
hotlinks or conversion is used.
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
mandatory=[];photos=[];models=[];heat_rasters=[]
for f in allfiles:
 r=path(f)
 if r in exclude:continue
 if r.startswith('assets/map/point-media/') and r not in icons:photos.append(f)
 elif re.fullmatch(r'assets/model3d/models/[0-9a-f]{64}\.glb',r):models.append(f)
 elif re.fullmatch(r'assets/map/heatmaps/[a-zA-Z0-9_-]+\.png',r):heat_rasters.append(f)
 else:mandatory.append(f)
size=sum(f.stat().st_size for f in mandatory)
# Reserve space for the exact remote-photo manifest and deployment metadata.
reserve=2_000_000
assert size+reserve<args.budget, f'Mandatory assets alone exceed the artifact budget: {size} bytes'
assert len(mandatory)+2<=args.max_files, f'Mandatory file count exceeds the artifact limit: {len(mandatory)}'
# Keep the primary image pool first, then real model/heat assets and secondary
# point galleries. Any overflow uses precisely the same repository revision.
primary_photos=sorted((f for f in photos if path(f) in primary),key=lambda f:(f.stat().st_size,path(f)))
secondary_photos=sorted((f for f in photos if path(f) not in primary),key=lambda f:(f.stat().st_size,path(f)))
optional=primary_photos+sorted(models+heat_rasters,key=lambda f:(f.stat().st_size,path(f)))+secondary_photos
selected=list(mandatory);external=[];external_models=[];external_heat=[]
model_paths={path(f) for f in models};heat_paths={path(f) for f in heat_rasters}
for f in optional:
 n=f.stat().st_size
 if size+n+reserve<=args.budget and len(selected)+2<args.max_files:
  size+=n;selected.append(f)
 else:
  r=path(f)
  if r in model_paths:external_models.append(r)
  elif r in heat_paths:external_heat.append(r)
  else:external.append(r)
selected_paths={path(f) for f in selected}
overflow=set(external+external_models+external_heat)
assert len(overflow)==len(external)+len(external_models)+len(external_heat)
assert not (selected_paths & overflow)
assert selected_paths | overflow=={path(f) for f in mandatory+optional}
assert all(p.startswith('assets/map/point-media/') and p not in icons for p in external)
assert set(external_models)<=model_paths and set(external_heat)<=heat_paths
for f in selected:
 dest=output/path(f);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(f,dest)
 assert dest.stat().st_size==f.stat().st_size,path(f)
manifest={'rawBase':f'https://raw.githubusercontent.com/{args.repository}/{args.commit}/' if overflow else '', 'externalPaths':external, 'externalModelPaths':external_models, 'externalHeatPaths':external_heat}
m=output/'data/map/photo-hosting.json';m.parent.mkdir(parents=True,exist_ok=True);m.write_text(json.dumps(manifest,separators=(',',':')))
def example(rel):
 f=root/rel
 return {'path':rel,'bytes':f.stat().st_size,'sha256':hashlib.sha256(f.read_bytes()).hexdigest()}
local=next((path(f) for f in selected if path(f) in primary),None)
local_model=next((path(f) for f in selected if path(f) in model_paths),None)
local_heat=next((path(f) for f in selected if path(f) in heat_paths),None)
heat_manifest=output/'data/map/heat-data.json'
heat_entries=json.loads(heat_manifest.read_text())['entries']
metadata={'commit':args.commit,'fileCount':len(selected)+2,'payloadBytes':size+m.stat().st_size,
          'heatManifestSha256':hashlib.sha256(heat_manifest.read_bytes()).hexdigest(),'heatEntryCount':len(heat_entries),'heatSampleWeight':sum(x['sampleCount'] for x in heat_entries.values()),'heatGridCount':sum(len(x.get('samples',[])) for x in heat_entries.values()),'heatSpotCount':sum(len(x.get('spots',[])) for x in heat_entries.values()),
          'externalPhotoCount':len(external),'externalModelCount':len(external_models),'externalHeatCount':len(external_heat),
          'localPhoto':example(local) if local else None,'remotePhoto':example(external[0]) if external else None,
          'localModel':example(local_model) if local_model else None,'remoteModel':example(external_models[0]) if external_models else None,
          'localHeat':example(local_heat) if local_heat else None,'remoteHeat':example(external_heat[0]) if external_heat else None}
remote_model_manifest=output/'data/model3d/manifest.json'
remote_registry=json.loads(remote_model_manifest.read_text()).get('remote')
metadata['modelManifestSha256']=hashlib.sha256(remote_model_manifest.read_bytes()).hexdigest()
metadata['remoteModelAssetRoot']=remote_registry['assetRoot'] if remote_registry else ''
metadata['remoteModelBindingCount']=len(remote_registry['bindings']) if remote_registry else 0
metadata['remoteModelFileCount']=sum(len(v) for v in remote_registry['models'].values()) if remote_registry else 0
metadata['remoteModelTextureCount']=len(remote_registry['textures']) if remote_registry else 0
metadata['remoteWheelComponentCount']=len(remote_registry.get('wheels',{}).get('components',{})) if remote_registry else 0
metadata['remoteWheelMountedCount']=sum(v['status']=='mounted' for v in remote_registry.get('wheels',{}).get('mounts',{}).values()) if remote_registry else 0
metadata['remoteModelSamples']=[]
if remote_registry:
    # Verify representative original bytes of both tiers and a shared texture
    # without including or downloading multi-GB assets in every Pages build.
    for quality in ('lod','hi'):
        item=min((v[quality] for v in remote_registry['models'].values()),key=lambda v:v['bytes'])
        metadata['remoteModelSamples'].append({k:item[k] for k in ('path','bytes','sha256')})
    if remote_registry['textures']:
        item=next(iter(remote_registry['textures'].values()))
        metadata['remoteModelSamples'].append({k:item[k] for k in ('path','bytes','sha256')})
    # Exercise repaired assets explicitly as well as the smallest representative
    # models. The emitted metadata is still just a small set of byte hashes.
    wheel_parts=remote_registry.get('wheels',{}).get('components',{})
    for prefix in ('rim_','tyre_'):
        candidates=[v for k,v in wheel_parts.items() if k.startswith(prefix)]
        if candidates:
            item=min(candidates,key=lambda v:v['bytes'])
            metadata['remoteModelSamples'].append({k:item[k] for k in ('path','bytes','sha256')})
    repaired_model=remote_registry['models'].get('pulsebike',{}).get('hi')
    repaired_texture=remote_registry['textures'].get('d231340785108cbd_lit.webp')
    for item in (repaired_model,repaired_texture):
        if item and not any(x['path']==item['path'] for x in metadata['remoteModelSamples']):
            metadata['remoteModelSamples'].append({k:item[k] for k in ('path','bytes','sha256')})
(output/'deployment.json').write_text(json.dumps(metadata,separators=(',',':')))
actual_files=[f for f in output.rglob('*') if f.is_file()]
actual_size=sum(f.stat().st_size for f in actual_files)
assert len(actual_files)==metadata['fileCount']<=args.max_files
assert actual_size<=args.budget
print('Pages artifact:',len(actual_files),'files,',round(actual_size/1e6,2),'MB;',len(external),'photos,',len(external_models),'models,',len(external_heat),'heat rasters served as exact originals from the same GitHub repository.')
print('Deployment metadata:',json.dumps(metadata,separators=(',',':')))
