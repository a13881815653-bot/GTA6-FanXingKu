#!/usr/bin/env python3
"""Verify full-map labels, centered folded mobile navigation and high-zoom title."""
from playwright.sync_api import sync_playwright, expect
import os
base=os.getenv('FANXING_URL','http://127.0.0.1:3000/').rstrip('/')+'/'
def hook(route):
    response=route.fetch()
    route.fulfill(response=response,body=response.body()+b'\n;window.__testMaps=[];(function(){let f=maplibregl.Map.prototype.addSource;maplibregl.Map.prototype.addSource=function(){if(!window.__testMaps.includes(this))window.__testMaps.push(this);return f.apply(this,arguments)}})();')
with sync_playwright() as w:
    browser=w.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    for width,height in [(1440,900),(420,880),(320,568)]:
        page=browser.new_page(viewport={'width':width,'height':height},is_mobile=width<600,has_touch=width<600)
        native=[]; errors=[]
        page.on('response',lambda r:native.append(r.url) if '/tiles/' in r.url and '/6/' in r.url and r.status==200 else None)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/assets/map/vendor/maplibre-gl.js',hook)
        page.goto(base+'#/map',wait_until='domcontentloaded')
        page.wait_for_function("()=>window.__testMaps?.at(-1)?.getLayer('region-overview')",timeout=45000)
        expect(page.locator('#full-map-loading')).to_have_count(0,timeout=45000)
        page.locator('#map-close-panel').click()
        page.evaluate("()=>{let m=window.__testMaps.at(-1);m.jumpTo({zoom:m.getMinZoom(),bearing:0,pitch:0})}")
        page.wait_for_function("()=>{let m=window.__testMaps.at(-1);return new Set(m.queryRenderedFeatures({layers:['region-overview']}).map(f=>f.properties.key)).size===9}",timeout=20000)
        assert page.evaluate("""()=>{let m=window.__testMaps.at(-1),c=m.getContainer();return m.getSource('overview-labels')._data.features.every(f=>{let p=m.project(f.geometry.coordinates);return p.x>=0&&p.x<=c.clientWidth&&p.y>=0&&p.y<=c.clientHeight})}""")
        expect(page.locator('#map-location-name')).to_be_hidden()
        if width<768:
            box=page.locator('.map-compact-rail').bounding_box()
            assert abs(box['x']+box['width']/2-width/2)<2,box
        page.evaluate("""()=>{let m=window.__testMaps.at(-1),f=m.getSource('region-labels')._data.features.find(f=>f.properties.level==='district');m.jumpTo({center:f.geometry.coordinates,zoom:6.2})}""")
        expect(page.locator('#map-location-name')).to_be_visible(timeout=15000)
        expect(page.locator('#map-native-notice')).to_be_hidden()
        page.wait_for_timeout(2000)
        assert native,native
        assert not errors,errors
        print('PASS',width,'nine overview labels, centered mobile rail, high-zoom region and native z6 tile',flush=True)
        page.close()
    browser.close()
