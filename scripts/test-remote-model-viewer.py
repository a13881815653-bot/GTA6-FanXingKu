#!/usr/bin/env python3
"""Synthetic, local browser regression for two-tier standard GLB + shared WebP.
This fixture only tests the viewer controls/relative URL handling, not real car geometry.
"""
import hashlib,io,json,os,struct
from PIL import Image
from playwright.sync_api import sync_playwright,expect
root='https://raw.githubusercontent.com/a13881815653-bot/GTA6-FanXingKu/'+'1'*40+'/'
base=os.environ.get('FANXING_URL','http://127.0.0.1:3000/').rstrip('/')+'/'
filename='0123456789abcdef.webp'
image=Image.new('RGB',(8,8),'#3ba8dd');buf=io.BytesIO();image.save(buf,format='WEBP',lossless=True);texture=buf.getvalue()
def make_glb(scale):
    pos=struct.pack('<9f',-scale,0,0,scale,0,0,0,scale,0)
    uv=struct.pack('<6f',0,0,1,0,.5,1);binary=pos+uv
    d={'asset':{'version':'2.0'},'buffers':[{'byteLength':len(binary)}],
       'bufferViews':[{'buffer':0,'byteOffset':0,'byteLength':len(pos)},{'buffer':0,'byteOffset':len(pos),'byteLength':len(uv)}],
       'accessors':[{'bufferView':0,'componentType':5126,'count':3,'type':'VEC3','min':[-scale,0,0],'max':[scale,scale,0]},
                    {'bufferView':1,'componentType':5126,'count':3,'type':'VEC2'}],
       'images':[{'uri':'../../shared/textures/'+filename}],'textures':[{'source':0}],
       'materials':[{'doubleSided':True,'pbrMetallicRoughness':{'baseColorTexture':{'index':0},'metallicFactor':0,'roughnessFactor':1}}],
       'meshes':[{'primitives':[{'attributes':{'POSITION':0,'TEXCOORD_0':1},'material':0}]}],
       'nodes':[{'mesh':0}],'scenes':[{'nodes':[0]}],'scene':0}
    raw=json.dumps(d,separators=(',',':')).encode();raw+=b' '*((-len(raw))%4)
    binary+=b'\0'*((-len(binary))%4)
    return struct.pack('<4sII',b'glTF',2,12+8+len(raw)+8+len(binary))+struct.pack('<I4s',len(raw),b'JSON')+raw+struct.pack('<I4s',len(binary),b'BIN\0')+binary
def meta(path,data,textures=None):
    x={'path':path,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}
    if textures is not None:x['textures']=textures
    return x
models={'lod':make_glb(1),'hi':make_glb(1.2)}
remote={'assetRoot':root,'models':{'emerus':{q:meta('models/'+q+'/emerus.glb',data,[filename]) for q,data in models.items()}},
        'bindings':{'progen-emerus':'emerus'},'textures':{filename:meta('shared/textures/'+filename,texture)}}
manifest={'format':'fanxing-model3d-v1','entries':{},'remote':remote}
with sync_playwright() as w:
    browser=w.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    for width,height in [(1280,900),(420,880)]:
        page=browser.new_page(viewport={'width':width,'height':height},device_scale_factor=1,is_mobile=width<600,has_touch=width<600)
        requests=[];errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/data/model3d/manifest.json*',lambda r:r.fulfill(json=manifest))
        def fake_asset(r):
            suffix=r.request.url[len(root):];requests.append(suffix)
            if suffix=='shared/textures/'+filename:
                return r.fulfill(body=texture,content_type='image/webp',headers={'Access-Control-Allow-Origin':'*'})
            for q,data in models.items():
                if suffix=='models/'+q+'/emerus.glb':
                    return r.fulfill(body=data,content_type='model/gltf-binary',headers={'Access-Control-Allow-Origin':'*'})
            r.abort()
        page.route(root+'**',fake_asset)
        page.goto(base+'#/vehicles/progen-emerus',wait_until='domcontentloaded')
        button=page.locator('.model3d-open');expect(button).to_be_visible(timeout=20000)
        assert not requests,'models should not load on the vehicle detail page'
        button.click()
        expect(page.locator('[data-model-quality=lod]')).to_have_attribute('aria-pressed','true')
        page.wait_for_function("document.querySelector('model-viewer')?.loaded===true",timeout=45000)
        assert 'models/lod/emerus.glb' in requests and 'shared/textures/'+filename in requests and 'models/hi/emerus.glb' not in requests,requests
        page.locator('[data-model-quality=hi]').click()
        page.wait_for_function("document.querySelector('model-viewer')?.src.includes('/models/hi/')&&document.querySelector('model-viewer')?.loaded===true",timeout=45000)
        assert 'models/hi/emerus.glb' in requests,requests
        page.locator('[data-model-quality=lod]').click()
        page.wait_for_function("document.querySelector('model-viewer')?.src.includes('/models/lod/')&&document.querySelector('model-viewer')?.loaded===true",timeout=45000)
        page.locator('.model3d-close').click();expect(page.locator('.model3d-dialog')).to_have_count(0)
        assert not errors,errors
        print('PASS',width,height,'lazy low/high switching, same-commit shared WebP, close',flush=True)
        page.close()
    browser.close()
