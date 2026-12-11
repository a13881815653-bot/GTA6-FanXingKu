#!/usr/bin/env python3
"""Regression for folded map navigation, category drilldown and local map tools."""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import os,tempfile
base=os.getenv('FANXING_URL','http://127.0.0.1:3000/').rstrip('/')+'/'
out=Path(os.getenv('FANXING_SCREENSHOTS',tempfile.mkdtemp(prefix='fanxing-map-nav-')));out.mkdir(exist_ok=True)
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 for ww,hh in ([(420,880)] if os.getenv('FANXING_NAV_QUICK') else [(1440,900),(420,880),(320,568)]):
  p=b.new_page(viewport={'width':ww,'height':hh},is_mobile=ww<600,has_touch=ww<600,device_scale_factor=1)
  errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
  p.goto(base+'#/map',wait_until='domcontentloaded')
  expect(p.locator('#full-map-loading')).to_have_count(0,timeout=45000)
  expect(p.locator('[data-map-tab]')).to_have_count(4)
  expect(p.locator('[data-category]')).to_have_count(132)
  p.screenshot(path=str(out/('final-'+str(ww)+'.png')),timeout=60000)
  p.locator('#map-close-panel').click();expect(p.locator('.map-compact-rail')).to_be_visible()
  expect(p.locator('#map-control-panel')).to_be_hidden()
  p.screenshot(path=str(out/('final-collapsed-'+str(ww)+'.png')),timeout=60000)
  p.locator('[data-compact-tab=categories]').click();expect(p.locator('#map-control-panel')).to_be_visible()
  p.locator('[data-category="gta6_category_garage"]').check();expect(p.locator('#map-selected-count')).to_have_text('1')
  p.locator('[data-category-list="gta6_category_garage"]').click();expect(p.locator('.category-list-heading')).to_contain_text('车库房产')
  expect(p.locator('[data-category-point]')).to_have_count(22)
  p.locator('[data-category-point]').first.click();expect(p.locator('.point-title')).to_be_visible(timeout=30000)
  p.locator('[data-complete]').click();expect(p.locator('[data-complete]')).to_contain_text('已完成')
  p.locator('[data-map-tab=checklist]').click();expect(p.locator('[data-check-id]')).to_have_count(1)
  p.locator('#hide-completed-points').check();expect(p.locator('#hide-completed-points')).to_be_checked()
  p.locator('[data-map-tab=settings]').click()
  expect(p.locator('#map-observation-entry')).to_be_visible()
  expect(p.locator('.map-vehicle-result-summary')).to_contain_text('294')
  expect(p.locator('[data-heat]')).to_have_count(8)
  p.locator('#map-vehicle-next').click();expect(p.locator('#map-vehicle-results .map-list-pagination')).to_contain_text('2 / 37')
  p.locator('#map-vehicle-search').fill('Emerus');expect(p.locator('[data-heat=v-progen-emerus]')).to_be_visible()
  p.locator('#map-tools-section summary').click()
  p.locator('#manual-marker-x').fill('-400');p.locator('#manual-marker-y').fill('500');p.locator('#manual-marker-name').fill('测试标记');p.locator('#manual-marker-add').click()
  expect(p.locator('.map-personal-list')).to_contain_text('测试标记')
  p.wait_for_timeout(500)
  p.locator('#route-start').click();expect(p.locator('#map-route-banner')).to_be_visible()
  cv=p.locator('#full-map-canvas canvas.maplibregl-canvas').first
  box=cv.bounding_box()
  for dx in (-15,30):p.mouse.click(box['x']+box['width']*.58+dx,box['y']+box['height']*.45)
  expect(p.locator('#map-route-banner')).to_contain_text('2 点')
  p.locator('#map-route-finish').click();expect(p.locator('#map-control-panel')).to_be_visible()
  expect(p.locator('#map-tools-section')).to_contain_text('2 个节点')
  p.locator('#route-share').click();expect(p.locator('#map-route-share-link')).to_be_visible()
  shared=p.locator('#map-route-share-link').input_value();assert 'route=' in shared
  p.locator('#route-undo').click();expect(p.locator('#map-tools-section')).to_contain_text('1 个节点')
  p.locator('#map-observation-entry').click();expect(p.locator('.sightings-block').first).to_be_visible()
  p.locator('[data-map-tab=categories]').click();expect(p.locator('.category-list-heading')).to_be_visible()
  p.locator('#category-list-back').click();expect(p.locator('#map-category-search')).to_be_visible()
  p.locator('#hide-all-categories').click();expect(p.locator('#map-selected-count')).to_have_text('0')
  if ww>=768:
   p.locator('#map-rail-menu').click();expect(p.locator('#sidebar')).to_have_class('sidebar open');p.locator('#nav-shade').click(position={'x':ww-15,'y':hh-15});expect(p.locator('#sidebar')).not_to_have_class('sidebar open')
  p.goto(shared,wait_until='domcontentloaded')
  expect(p.locator('#full-map-loading')).to_have_count(0,timeout=45000)
  p.locator('[data-map-tab=settings]').click();expect(p.locator('#map-tools-section')).to_contain_text('2 个节点')
  assert p.evaluate("JSON.parse(localStorage.getItem('fanxing-map-prefs-v1')).routeNodes.length")==1
  assert not errs,errs
  print('PASS',ww,'four tabs, compact rail, categories, completion, pagination, personal marker and route, sightings',flush=True)
  p.close()
 b.close()
