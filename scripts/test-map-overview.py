#!/usr/bin/env python3
"""Verify full-map labels, centered folded mobile navigation and high-zoom title."""
from playwright.sync_api import sync_playwright, expect
import os
from io import BytesIO
from PIL import Image
from pathlib import Path
base=os.getenv('FANXING_URL','http://127.0.0.1:3000/').rstrip('/')+'/'
def hook(route):
    route.fulfill(content_type="application/javascript",body=(Path(__file__).resolve().parents[1]/"assets/map/vendor/maplibre-gl.js").read_bytes()+b'\n;window.__testMaps=[];(function(){let f=maplibregl.Map.prototype.addSource;maplibregl.Map.prototype.addSource=function(){if(!window.__testMaps.includes(this))window.__testMaps.push(this);return f.apply(this,arguments)}})();')
with sync_playwright() as w:
    browser=w.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    for width,height in [(1440,900),(420,880),(390,592),(320,568)]:
        page=browser.new_page(viewport={'width':width,'height':height},is_mobile=width<600,has_touch=width<600)
        page.add_locator_handler(page.locator("#release-notice"), lambda: page.locator("#release-notice button").click())
        native=[]; remote=[]; errors=[]
        page.on('response',lambda r:native.append(r.url) if '/tiles/' in r.url and '/6/' in r.url and r.status==200 else None)
        page.on('response',lambda r:remote.append(r.url) if 'cdn-gta-maps.antwen.cn' in r.url and '/8/' in r.url and r.status==200 else None)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/assets/map/vendor/maplibre-gl.js',hook)
        page.goto(base+'#/map',wait_until='domcontentloaded')
        page.wait_for_function("()=>window.__testMaps?.at(-1)?.getLayer('region-overview')",timeout=45000)
        expect(page.locator('#full-map-loading')).to_have_count(0,timeout=45000)
        assert page.evaluate("""() => {
            const m=window.__testMaps.at(-1);
            return !m.isMoving() && m.areTilesLoaded() && !m._fanxingMesh3d?.loading;
        }"""), 'Progress closed before map settled'
        if width>=768: page.locator('#map-close-panel').click()
        page.evaluate("()=>{let m=window.__testMaps.at(-1);m.jumpTo({zoom:m.getMinZoom(),bearing:0,pitch:0})}")
        page.wait_for_function("()=>{let m=window.__testMaps.at(-1);return new Set(m.queryRenderedFeatures({layers:['region-overview']}).map(f=>f.properties.key)).size===9}",timeout=20000)
        if width==390:
            # Labels can be visible even when the raster source has no tiles.
            page.evaluate("""()=>new Promise(resolve=>{
                const m=window.__testMaps.at(-1);
                m.once('idle',()=>resolve(true));
                m.triggerRepaint();
            })""")
            shot=Image.open(BytesIO(page.screenshot())).convert('RGB')
            center=shot.crop((100,210,290,410))
            ocean=shot.getpixel((10,210))
            assert sum(pixel!=ocean for pixel in center.getdata()) > 19000, 'Missing overview land'
        assert page.evaluate("""()=>{let m=window.__testMaps.at(-1),c=m.getContainer();return m.getSource('overview-labels')._data.features.every(f=>{let p=m.project(f.geometry.coordinates);return p.x>=0&&p.x<=c.clientWidth&&p.y>=0&&p.y<=c.clientHeight})}""")
        expect(page.locator('#map-location-name')).to_be_hidden()
        if width<768:
            box=page.locator('.map-compact-rail').bounding_box()
            assert abs(box['x']+box['width']/2-width/2)<2,box
        page.evaluate("""()=>{let m=window.__testMaps.at(-1),f=m.getSource('region-labels')._data.features.find(f=>f.properties.name==='傍湾区');m.jumpTo({center:f.geometry.coordinates,zoom:5.2})}""")
        expect(page.locator('#map-location-name')).to_contain_text('傍湾区',timeout=15000)
        if width<768:
            assert page.evaluate('''() => {
                const rect = selector => document.querySelector(selector).getBoundingClientRect();
                const name = rect('#map-location-name'), scale = rect('#map-scale');
                const controls = rect('.map-navigation');
                return name.bottom < scale.top && Math.max(name.right, scale.right) < controls.left;
            }'''), 'Map readout overlaps the scale or controls'
        expect(page.locator('#map-native-notice')).to_be_hidden()
        page.wait_for_timeout(2000)
        assert native,native
        assert page.evaluate("()=>window.__testMaps.at(-1).getSource('region-labels')._data.features.length===137")
        page.evaluate("()=>{window.__testMaps.at(-1).jumpTo({zoom:7.2});return true}")
        page.wait_for_timeout(7500)
        assert remote,remote
        # Verify the original road coordinate lookup and precise boundary selection.
        page.evaluate("()=>{let m=window.__testMaps.at(-1),x=-4628,y=-7342,u=(x+10712)/32768,v=(10656-y)/32768;m.jumpTo({center:[u*360-180,Math.atan(Math.sinh(Math.PI*(1-2*v)))*180/Math.PI],zoom:5.4});return true}")
        expect(page.locator('#map-location-name')).to_contain_text('太阳带公路',timeout=15000)
        assert not errors,errors
        print('PASS',width,'nine overview labels, centered mobile rail, exact region, native z6 cache and public z8 tile',flush=True)
        page.close()
    browser.close()
