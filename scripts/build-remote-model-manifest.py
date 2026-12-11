#!/usr/bin/env python3
"""Bind fully audited user-provided LOD/HI assets to a verified Git commit.
An incomplete archive or missing shared texture never enables a vehicle model.
"""
import argparse,json,os,re,urllib.request
from pathlib import Path
from model3d_common import read_manifest,verify_remote_manifest,verify_manifest,require

ROOT=Path(__file__).resolve().parents[1]
REPO='a13881815653-bot/GTA6-FanXingKu'
def api(path):
    headers={'Accept':'application/vnd.github+json','User-Agent':'FanXingKu model delivery verifier'}
    if os.environ.get('GH_TOKEN'):headers['Authorization']='Bearer '+os.environ['GH_TOKEN']
    req=urllib.request.Request('https://api.github.com/repos/'+REPO+'/'+path,headers=headers)
    with urllib.request.urlopen(req,timeout=45) as response:
        return json.load(response)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('audit',type=Path)
    parser.add_argument('--commit',required=True)
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    require(re.fullmatch(r'[a-f0-9]{40}',args.commit),'pin an exact asset commit')
    audit=json.loads(args.audit.read_text())
    require(audit.get('format')=='fanxing-delivered-glb-audit-v1','invalid audit')
    require(not audit['missingTextures'],'shared textures are incomplete')
    require(all(set(q)=={'lod','hi'} for q in audit['models'].values()),'both quality archives are required')
    commit=api('git/commits/'+args.commit)
    require(commit.get('sha')==args.commit,'unexpected remote commit')
    tree=api('git/trees/'+commit['tree']['sha']+'?recursive=1')
    require(not tree.get('truncated'),'remote tree listing is incomplete')
    paths={e['path']:e for e in tree['tree'] if e['type']=='blob'}
    def asset(entry,path):
        actual=paths.get(path)
        require(actual is not None and actual['sha']==entry['gitBlob'] and actual.get('size')==entry['bytes'],
                'remote blob does not match audit: '+path)
        return {'path':path,**{k:entry[k] for k in ('bytes','sha256','gitBlob')}}
    textures={name:asset(row,'shared/textures/'+name) for name,row in audit['textures'].items()}
    models={mid:{q:{**asset(row,f'models/{q}/{mid}.glb'),'textures':row['textures']} for q,row in qualities.items()}
            for mid,qualities in audit['models'].items()}
    remote={'assetRoot':'https://raw.githubusercontent.com/'+REPO+'/'+args.commit+'/',
            'source':'用户提供的标准双档GLB模型及原始共享纹理，2026-12-11 交付',
            'license':'用户确认权利方允许在本站公开托管及非商业展示，原版权归相应权利人所有',
            'models':models,'textures':textures,'bindings':audit['vehicleBindings']}
    bindings,files=verify_remote_manifest(ROOT,remote)
    manifest_path,manifest=read_manifest(ROOT)
    require(not manifest['entries'],'local/remote model manifests must be reviewed before migration')
    print(f'Verified immutable commit {args.commit}: {bindings} vehicle bindings, {files} original GLB assets, {len(textures)} shared textures.')
    if args.apply:
        manifest['remote']=remote
        manifest_path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
        verify_manifest(ROOT)
        print('Wrote verified model manifest')
    else:print('Dry run only; main website not changed.')
if __name__=='__main__':
    main()
