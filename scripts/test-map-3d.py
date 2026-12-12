#!/usr/bin/env python3
"""Browser acceptance checks for the standard GLB 3D map tiles."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
repo=Path(__file__).resolve().parents[1]
out=Path(os.environ.get('FANXING_3D_SCREENSHOTS','/tmp/fanxing-3d-screenshots'));out.mkdir(exist_ok=True,parents=True)
url=os.environ.get('FANXING_URL','http://127.0.0.1:3000/').rstrip('/')+'/#/map?tab=settings'
vendor=(repo/'assets/map/vendor/maplibre-gl.js').read_bytes()+b';window.__testMaps=[];(function(){let f=maplibregl.Map.prototype.addSource;maplibregl.Map.prototype.addSource=function(){if(!window.__testMaps.includes(this))window.__testMaps.push(this);return f.apply(this,arguments)}})();'
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 for width,height in [(1280,800),(420,860)]:
  page=b.new_page(viewport={'width':width,'height':height},is_mobile=width<600,has_touch=width<600)
  page.add_locator_handler(page.locator("#release-notice"), lambda: page.locator("#release-notice button").click())
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.route('**/assets/map/vendor/maplibre-gl.js',lambda r:r.fulfill(content_type='application/javascript',body=vendor))
  page.goto(url,wait_until='domcontentloaded');page.wait_for_function("()=>window.__testMaps?.at(-1)?.getLayer('region-overview')",timeout=45000)
  assert page.evaluate("()=>!window.__testMaps.at(-1)._fanxingMesh3d")
  if width>=768: page.locator('#map-close-panel').click()
  page.evaluate("""()=>{let m=window.__testMaps.at(-1),f=m.getSource('region-labels')._data.features.find(f=>f.properties.name==='傍湾区');m.jumpTo({center:f.geometry.coordinates,zoom:5.6,pitch:52,bearing:20})}""")
  page.wait_for_function("()=>{let t=window.__testMaps.at(-1)._fanxingMesh3d;return t?.visible>=2&&t.renderedTriangles>10000}",timeout=60000)
  page.wait_for_function("()=>window.__testMaps.at(-1)._fanxingMesh3d.loading===0",timeout=60000)
  info=page.evaluate("()=>{let t=window.__testMaps.at(-1)._fanxingMesh3d;return {tiles:t.visible,triangles:t.renderedTriangles,errors:t.failures,total:t.total}}")
  assert info['errors']==0 and info['total']==165 and info['tiles']<=25,info
  page.screenshot(path=str(out/f'map-3d-night-{width}.png'))
  page.locator('[data-compact-tab="settings"]').click();page.locator('[data-full-theme=day]').click()
  assert page.evaluate("()=>window.__testMaps.at(-1)._fanxingMesh3d.theme==='day'")
  page.locator('#map-close-panel').click();page.wait_for_timeout(700)
  page.screenshot(path=str(out/f'map-3d-day-{width}.png'))
  page.locator('[data-compact-tab="settings"]').click();page.locator('#mesh3d-toggle').uncheck()
  page.wait_for_function("()=>{let t=window.__testMaps.at(-1)._fanxingMesh3d;return !t.enabled&&t.renderedTriangles===0}")
  expect(page.locator('#full-map-canvas')).to_be_visible()
  assert not errors,errors
  print('PASS',width,info,'night/day and disable',flush=True);page.close()
 b.close()
