"""Stage verified, user-delivered GLBs into an independent asset branch.
Uses bounded Git packs, not the API's per-file content creation endpoints.
Data comes only from local archives.
"""
import argparse,hashlib,json,os,pathlib,subprocess,tempfile,zipfile
REMOTE='https://github.com/a13881815653-bot/GTA6-FanXingKu.git'
BRANCH='refs/heads/model-assets'
def cmd(repo,*args,data=None,check=True):
    env=dict(os.environ,GIT_TERMINAL_PROMPT='0',GIT_AUTHOR_NAME='FanXingKu',GIT_AUTHOR_EMAIL='fanxingku@users.noreply.github.com',
             GIT_COMMITTER_NAME='FanXingKu',GIT_COMMITTER_EMAIL='fanxingku@users.noreply.github.com')
    r=subprocess.run(['git','-C',str(repo),'-c','credential.helper=!gh auth git-credential',*args],input=data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env)
    if check and r.returncode:raise RuntimeError('git '+args[0]+': '+r.stderr.decode(errors='replace')[-1000:])
    return r
def parse_tree(data):
    result={}
    for part in data.split(b'\0'):
        if part:
            meta,path=part.split(b'\t',1);mode,typ,sha=meta.decode().split()
            if typ=='blob':result[path.decode()]=sha
    return result
def main():
    p=argparse.ArgumentParser()
    p.add_argument('--audit',type=pathlib.Path,required=True)
    p.add_argument('--archive',type=pathlib.Path)
    p.add_argument('--quality',choices=['lod','hi','textures','wheels'],required=True)
    p.add_argument('--texture-dir',type=pathlib.Path)
    p.add_argument('--batch-mb',type=int,default=160)
    p.add_argument('--apply',action='store_true',help='write this verified asset batch to the model-assets branch')
    args=p.parse_args()
    audit=json.loads(args.audit.read_text())
    if audit.get('format')!='fanxing-delivered-glb-audit-v1':raise ValueError('invalid audited delivery')
    if not args.apply:raise SystemExit('No remote assets changed. Pass --apply after reviewing the audit.')
    if args.quality=='wheels':
        assert args.archive
        entries=[(path,row,row['member']) for path,row in audit['wheelAssets'].items()]
    elif args.quality=='textures':
        assert args.texture_dir
        entries=[(f'shared/textures/{name}',row,name) for name,row in audit['textures'].items()]
    else:
        assert args.archive
        entries=[(f'models/{args.quality}/{name}.glb',rows[args.quality],rows[args.quality]['member']) for name,rows in audit['models'].items() if args.quality in rows]
    archive=zipfile.ZipFile(args.archive) if args.archive else None
    progress=0
    try:
        while True:
            with tempfile.TemporaryDirectory(prefix='fanxing-model-git-',dir=str(args.audit.resolve().parent)) as d:
                repo=pathlib.Path(d)
                cmd(repo,'init','--bare','--quiet')
                cmd(repo,'remote','add','origin',REMOTE)
                head=cmd(repo,'ls-remote','--heads','origin',BRANCH).stdout.decode().strip()
                parent=None;existing={}
                if head:
                    parent=head.split()[0]
                    cmd(repo,'config','remote.origin.promisor','true')
                    cmd(repo,'config','remote.origin.partialclonefilter','blob:none')
                    fetched=cmd(repo,'-c','protocol.version=2','fetch','--quiet','--depth=1','--filter=blob:none','origin',BRANCH)
                    if b'filtering not recognized' in fetched.stderr or b'does not support filter' in fetched.stderr:
                        raise RuntimeError('remote did not support bounded partial fetch')
                    actual=cmd(repo,'rev-parse','FETCH_HEAD').stdout.decode().strip()
                    if actual!=parent:raise RuntimeError('model asset branch advanced during fetch')
                    existing=parse_tree(cmd(repo,'ls-tree','-r','-z',parent).stdout)
                    cmd(repo,'read-tree',parent)
                todo=[]
                for path,row,member in entries:
                    if path in existing:
                        if existing[path]!=row['gitBlob']:raise RuntimeError('existing asset differs; refusing overwrite '+path)
                    else:todo.append((path,row,member))
                if not todo:
                    print('ASSET BRANCH',parent,'quality',args.quality,'complete',len(entries),flush=True)
                    break
                batch=[];size=0
                for item in todo:
                    if batch and size+item[1]['bytes']>args.batch_mb*1024*1024:break
                    batch.append(item);size+=item[1]['bytes']
                print('Batch',args.quality,'existing',len(entries)-len(todo),'adding',len(batch),'raw MB',round(size/1e6,1),flush=True)
                for path,row,member in batch:
                    raw=archive.read(member) if archive else (args.texture_dir/member).read_bytes()
                    assert len(raw)==row['bytes'] and hashlib.sha256(raw).hexdigest()==row['sha256'],path
                    blob=cmd(repo,'hash-object','-w','--stdin',data=raw).stdout.decode().strip()
                    assert blob==row['gitBlob'],path
                    cmd(repo,'update-index','--add','--cacheinfo','100644',blob,path)
                if not parent:
                    readme='# 繁星库 · 3D 模型资源\n\n此分支仅保存用户提供、经其确认授权用于本站非商业展示的原始模型及共享贴图。不属于 Pages 应用发布包。原版权归相应权利人所有。\n'
                    blob=cmd(repo,'hash-object','-w','--stdin',data=readme.encode()).stdout.decode().strip()
                    cmd(repo,'update-index','--add','--cacheinfo','100644',blob,'README.md')
                tree=cmd(repo,'write-tree','--missing-ok').stdout.decode().strip()
                commit_args=['commit-tree',tree,'-m',f'Model assets: add {len(batch)} verified {args.quality} files']
                if parent:commit_args+=['-p',parent]
                commit=cmd(repo,*commit_args).stdout.decode().strip()
                pushed=cmd(repo,'-c','pack.window=0','-c','pack.depth=0','push','origin',commit+':'+BRANCH)
                print(pushed.stderr.decode(errors='replace').strip()[-400:],flush=True)
                remote=cmd(repo,'ls-remote','--heads','origin',BRANCH).stdout.decode().split()[0]
                assert remote==commit
                progress+=len(batch)
                print('Verified remote commit',commit,'added this run',progress,flush=True)
    finally:
        if archive:archive.close()
if __name__=='__main__':
    main()
