#!/usr/bin/env python3
"""Render exact category originals into a lossless map-display atlas (originals untouched).

Run while the local static site is serving on port 3000; requires Playwright and Chromium.
"""
from pathlib import Path
import json,base64,os
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
catalog=json.loads((root/'data/map/catalog.json').read_text())
cats=[c for g in catalog['groups'] for c in g['categories']]
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
 p=b.new_page()
 p.goto('http://127.0.0.1:3000/')
 result=p.evaluate("""async cats=>{let paths=[...new Set(cats.map(c=>c.icon))], cols=12, cell=64;let atlas=document.createElement('canvas');atlas.width=cols*cell;atlas.height=Math.ceil(paths.length/cols)*cell;const g=atlas.getContext('2d');const indexes=new Map(paths.map((x,i)=>[x,i]));await Promise.all(paths.map(async(path,i)=>{let im=new Image();let done=new Promise((resolve,reject)=>{im.onload=resolve;im.onerror=reject});im.src=path;await done;let scale=cell/Math.max(im.naturalWidth,im.naturalHeight),w=im.naturalWidth*scale,h=im.naturalHeight*scale;g.drawImage(im,(i%cols)*cell+(cell-w)/2,Math.floor(i/cols)*cell+(cell-h)/2,w,h)}));return {png:atlas.toDataURL('image/png').split(',')[1],manifest:{cell,width:atlas.width,height:atlas.height,icons:Object.fromEntries(cats.map(c=>{let i=indexes.get(c.icon);return [c.key,[(i%cols)*cell,Math.floor(i/cols)*cell]]}))}}}""",cats)
 b.close()
(root/'assets/map/point-sprite.png').write_bytes(base64.b64decode(result['png']))
(root/'assets/map/point-sprite.json').write_text(json.dumps(result['manifest'],separators=(',',':')))
print('Generated sprite for',len(result['manifest']['icons']),'categories,', (root/'assets/map/point-sprite.png').stat().st_size,'bytes.')
