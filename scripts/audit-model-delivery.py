#!/usr/bin/env python3
"""Audit standard GLB ZIP deliveries and identify required shared texture files.
Does not download, decode proprietary containers, or publish any assets.
"""
import argparse,csv,hashlib,json,re,struct,io
from pathlib import Path
from zipfile import ZipFile
from model3d_common import validate_glb_bytes,SHARED_IMAGE,TEXTURE_NAME,require,image_signature

ROOT=Path(__file__).resolve().parents[1]
SAFE_MODEL=re.compile(r'[a-z0-9_][a-z0-9_-]*')
def sha(data):return hashlib.sha256(data).hexdigest()
def git_blob(data):return hashlib.sha1(f'blob {len(data)}\0'.encode()+data).hexdigest()
def scan_zip(path,quality,repair=False):
    records={};invalid={};seen=set();all_dependencies=set()
    with ZipFile(path) as z:
        for member in z.infolist():
            if member.is_dir():continue
            model_path=Path(member.filename)
            # A supplemental delivery may include shared textures alongside
            # the repaired models. These are checked separately as WebP.
            if repair and model_path.parts[:-1]==('shared','textures') and TEXTURE_NAME.fullmatch(model_path.name):
                continue
            model=model_path.stem
            require(model_path.suffix=='.glb' and SAFE_MODEL.fullmatch(model) and
                    (model_path.parts[:-1] in ((quality,),('GTA6_3D模型_全量',quality)) or
                     repair and model_path.parts[:-1] in ((),('shared','models'))),
                    'unexpected archive member: '+member.filename)
            require(model not in seen,'duplicate model '+model)
            seen.add(model)
            data=z.read(member)
            require(len(data)>=20,'truncated GLB')
            json_length=struct.unpack_from('<I',data,12)[0]
            require(json_length<=len(data)-20,'truncated JSON')
            doc=json.loads(data[20:20+json_length])
            names=set()
            for img in doc.get('images',[]):
                match=SHARED_IMAGE.fullmatch(img.get('uri',''))
                if match:names.add(match[1])
            all_dependencies.update(names)
            try:
                validated=validate_glb_bytes(data,names)
                require(set(validated['sharedTextures'])==names,'unexpected shared texture reference')
            except (ValueError,struct.error) as error:
                invalid[model]={'member':member.filename,'actualBytes':len(data),'declaredBytes':struct.unpack_from('<I',data,8)[0],
                                'reason':str(error),'textures':sorted(names)}
                continue
            records[model]={'member':member.filename,'bytes':validated['bytes'],'sha256':validated['sha256'],
                            'gitBlob':git_blob(data),'textures':sorted(names),'meshCount':validated['meshCount']}
    return records,invalid,seen,all_dependencies

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--lod',type=Path)
    p.add_argument('--hi',type=Path)
    p.add_argument('--csv',type=Path)
    p.add_argument('--resume-audit',type=Path,help='reuse already verified original model metadata')
    p.add_argument('--hi-repair',action='append',type=Path,default=[])
    p.add_argument('--textures',type=Path,help='directory containing supplied standard WebP files')
    p.add_argument('--textures-zip',type=Path,help='supplied shared WebP archive')
    p.add_argument('--output',required=True,type=Path)
    a=p.parse_args()
    actual={}
    if a.resume_audit:
        previous=json.loads(a.resume_audit.read_text())
        require(previous.get('format')=='fanxing-delivered-glb-audit-v1','invalid resumed audit')
        models=previous['models'];lod_invalid=previous['invalidModelFiles']['lod'];hi_invalid=previous['invalidModelFiles']['hi']
        actual=previous['textures']
        require(not lod_invalid and all('lod' in q for q in models.values()),'incomplete LOD audit')
    else:
        require(a.lod and a.csv,'provide original LOD and CSV or --resume-audit')
        with a.csv.open(encoding='utf-8-sig',newline='') as f:csv_rows=list(csv.DictReader(f))
        identifiers=[r['model'] for r in csv_rows]
        require(len(identifiers)==len(set(identifiers)) and all(SAFE_MODEL.fullmatch(x) for x in identifiers),'invalid CSV model IDs')
        lod,lod_invalid,lod_seen,lod_refs=scan_zip(a.lod,'lod')
        require(lod_seen==set(identifiers),'LOD archive and CSV differ')
        require(not lod_invalid,'LOD archive has invalid model files')
        hi,hi_invalid,hi_seen,hi_refs=scan_zip(a.hi,'hi') if a.hi else ({},{},set(),set())
        if a.hi:require(hi_seen==set(lod),'HI and LOD model IDs differ')
        models={m:{'lod':lod[m],**({'hi':hi[m]} if m in hi else {})} for m in identifiers}
    for repair_zip in a.hi_repair:
        repaired,invalid,seen,_=scan_zip(repair_zip,'hi',repair=True)
        require(seen<=set(models),'repair contains unknown model IDs')
        for mid,row in repaired.items():
            existing=models[mid].get('hi')
            require(existing is None or existing['sha256']==row['sha256'],'repair must not overwrite existing complete HI: '+mid)
            if not existing:models[mid]['hi']=row
            hi_invalid.pop(mid,None)
        for mid,row in invalid.items():
            if 'hi' not in models[mid]:hi_invalid[mid]=row
    wanted={t for q in models.values() for record in q.values() for t in record['textures']}
    wanted.update(t for r in hi_invalid.values() for t in r['textures'])
    def validate_texture(data,filename):
        require(12<=len(data)<=32*1024*1024 and image_signature(data,'image/webp'),'invalid WebP: '+filename)
        require(struct.unpack_from('<I',data,4)[0]+8==len(data),'incomplete WebP: '+filename)
        from PIL import Image
        with Image.open(io.BytesIO(data)) as im:
            require(im.format=='WEBP' and im.width>0 and im.height>0,'not a standard WebP: '+filename)
            im.verify()
        return {'bytes':len(data),'sha256':sha(data),'gitBlob':git_blob(data)}
    if a.textures_zip:
        require(a.textures is not None,'--textures-zip requires an explicit texture directory')
        a.textures.mkdir(parents=True,exist_ok=True)
        with ZipFile(a.textures_zip) as archive:
            for member in archive.infolist():
                if member.is_dir():continue
                name=Path(member.filename).name
                if name not in wanted or not TEXTURE_NAME.fullmatch(name):continue
                require(member.file_size<=32*1024*1024,'oversized texture')
                data=archive.read(member)
                record=validate_texture(data,name)
                target=a.textures/name
                require(not target.exists() or target.read_bytes()==data,'conflicting supplied texture: '+name)
                if not target.exists():target.write_bytes(data)
                actual[name]=record
    if a.textures:
        for filename in sorted(wanted):
            path=a.textures/filename
            if not path.is_file():continue
            data=path.read_bytes();actual[filename]=validate_texture(data,filename)
    actual={name:row for name,row in actual.items() if name in wanted}
    binds={}
    for fp in sorted((ROOT/'data/vehicles').glob('*.json')):
        d=json.loads(fp.read_text());m=(d.get('model3d') or {}).get('model')
        if m:
            require(m in models,f'vehicle model not in delivery: {fp.stem}: {m}')
            binds[fp.stem]=m
    result={'format':'fanxing-delivered-glb-audit-v1','models':models,'vehicleBindings':binds,
            'unlinkedModelIds':sorted(set(models)-set(binds.values())),
            'textures':actual,'requiredTextures':sorted(wanted),'missingTextures':sorted(wanted-set(actual)),
            'invalidModelFiles':{'lod':lod_invalid,'hi':hi_invalid}}
    a.output.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
    lod_count=sum('lod' in q for q in models.values());hi_count=sum('hi' in q for q in models.values())
    print(f'Validated {lod_count} LOD, {hi_count} HI ({len(hi_invalid)} invalid); {len(binds)} vehicle bindings across {len(set(binds.values()))} model IDs; {len(result["unlinkedModelIds"])} unlinked; {len(wanted)} shared textures, {len(result["missingTextures"])} missing.')

if __name__=='__main__':
    main()
