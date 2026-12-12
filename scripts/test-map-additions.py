#!/usr/bin/env python3
"""Browser regression for December 12 map additions (serve the repo first)."""
import json, os, pathlib, re
from playwright.sync_api import sync_playwright, expect

ROOT=pathlib.Path(__file__).resolve().parents[1]
BASE=os.environ.get('FANXING_URL','http://127.0.0.1:3013/').rstrip('/')+'/'
catalog=json.loads((ROOT/'data/map/catalog.json').read_text())
by_id={m['id']:m for m in catalog['markers']}
points=[by_id[k] for k in ('mykx-932973','mykx-932963','yellow-loot-box-808','meteorite-328','vehicle-spawn-420')]
with sync_playwright() as w:
    browser=w.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    for width,height in [(1280,900),(420,880)]:
        page=browser.new_page(viewport={'width':width,'height':height},device_scale_factor=1,is_mobile=width<600,has_touch=width<600)
        page.add_locator_handler(page.locator("#release-notice"), lambda: page.locator("#release-notice button").click())
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(BASE+'#/map',wait_until='domcontentloaded')
        expect(page.locator('#full-map-canvas canvas')).to_be_visible(timeout=45000)
        expect(page.locator('#full-map-loading')).to_have_count(0,timeout=45000)
        if width<768: page.locator('#map-open-panel').click()
        for i,m in enumerate(points):
            page.locator('[data-map-tab=categories]').click()
            page.locator('#map-category-search').fill(m['id'])
            result=page.locator('[data-find-point="'+m['id']+'"]')
            expect(result).to_be_visible(timeout=15000)
            result.click()
            expect(page.locator('.point-title')).to_have_text(m['name'],timeout=20000)
            coords=page.locator('.point-coordinates').filter(has_text='点位坐标').last
            coords.locator('summary').click()
            match=re.search(r'X:\s*(-?\d+(?:\.\d+)?)\s*·\s*Y:\s*(-?\d+(?:\.\d+)?)',coords.inner_text())
            assert match and tuple(map(float,match.groups()))==(m['x'],m['y']),(m['id'],coords.inner_text())
            gallery=page.locator('.point-gallery img')
            expect(gallery).to_have_count(len(m.get('gallery',[])),timeout=15000)
            for j in range(gallery.count()):
                gallery.nth(j).scroll_into_view_if_needed()
                expect(gallery.nth(j)).to_be_visible()
                page.wait_for_function("img=>img.complete&&img.naturalWidth>0",arg=gallery.nth(j).element_handle(),timeout=20000)
            if m.get('gallery') and i==2:
                page.locator('.point-image-thumb').first.click()
                expect(page.locator('#map-image-dialog')).to_be_visible()
                page.wait_for_function("()=>document.querySelector('#map-image-dialog img')?.naturalWidth>0",timeout=20000)
                page.locator('.map-image-close').click()
            if i==0:
                button=page.locator('[data-complete="'+m['id']+'"]')
                button.click()
                expect(button).to_contain_text('已完成')
                button.click()
                expect(button).to_contain_text('标记完成')
        assert not errors,errors
        print('PASS',width,height,len(points),'new point IDs, details and exact coordinates via full map',flush=True)
        page.close()
    browser.close()
