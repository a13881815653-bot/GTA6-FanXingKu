#!/usr/bin/env python3
"""Ensure the catalog and gallery still work after navigation simplification."""
import os
from playwright.sync_api import sync_playwright,expect
base=os.environ.get('FANXING_URL','http://127.0.0.1:3000/').rstrip('/')+'/'
with sync_playwright() as w:
    b=w.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    for width in (420,1280):
        p=b.new_page(viewport={'width':width,'height':880},is_mobile=width==420,has_touch=width==420)
        p.add_locator_handler(p.locator("#release-notice"), lambda: p.locator("#release-notice button").click())
        requests=[]
        p.on('request',lambda r:requests.append(r.url))
        p.goto(base+'#/',wait_until='domcontentloaded')
        expect(p.locator('#results .card').first).to_be_visible(timeout=30000)
        expect(p.locator('a[href="#/models"]')).to_have_count(0)
        p.goto(base+'#/vehicles/progen-emerus',wait_until='domcontentloaded')
        expect(p.locator('.gallery .thumb')).to_have_count(13,timeout=30000)
        expect(p.locator('[data-model3d-panel],.model3d-open')).to_have_count(0)
        p.locator('.gallery .main-photo').click()
        expect(p.locator('#photo-dialog')).to_be_visible()
        p.locator('#photo-dialog .close-photo').click()
        expect(p.locator('[data-map-vehicle]')).to_be_visible()
        p.goto(base+'#/models',wait_until='domcontentloaded')
        expect(p.locator('#results .card').first).to_be_visible(timeout=30000)
        assert not any('/assets/model3d/' in r or '/data/model3d/' in r or '/models/lod/' in r or '/models/hi/' in r for r in requests)
        p.goto(base+'#/map',wait_until='domcontentloaded')
        expect(p.locator('#full-map-canvas')).to_be_visible(timeout=30000)
        print('PASS',width,'catalog, gallery, map, old route returns catalog, no model requests',flush=True)
        p.close()
    b.close()
