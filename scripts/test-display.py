#!/usr/bin/env python3
"""Optional desktop/mobile browser regression. Serve repo with python -m http.server.
Requires Playwright and Chromium; set FANXING_URL and CHROMIUM_PATH as needed.
"""
from playwright.sync_api import sync_playwright,expect
from pathlib import Path
import tempfile
import os,json,math
base=os.environ.get('FANXING_URL','http://127.0.0.1:8000/').rstrip('/')+'/'
out=Path(os.environ.get('FANXING_SCREENSHOTS',tempfile.mkdtemp(prefix='fanxing-display-')));out.mkdir(parents=True,exist_ok=True)
root=Path(__file__).resolve().parents[1]
entries=json.loads((root/'data/map/heat-data.json').read_text())['entries']
def hook(r):
 js=(root/'assets/map/vendor/maplibre-gl.js').read_bytes()+b'\n;window.__testMaps=[];(function(){let orig=maplibregl.Map.prototype.addSource;maplibregl.Map.prototype.addSource=function(){if(!window.__testMaps.includes(this))window.__testMaps.push(this);return orig.apply(this,arguments)}})();'
 r.fulfill(body=js,content_type='application/javascript')
def waitmap(p,selector):
 kind='full' if selector=='#full-map-loading' else 'preview'
 expect(p.locator('#full-map-canvas' if kind=='full' else '.heat-map-canvas')).to_be_visible(timeout=45000)
 expect(p.locator(selector)).to_have_count(0,timeout=45000)
 p.wait_for_function("""kind=>{try{const m=window.__testMaps?.at(-1);return m?.getContainer().isConnected&&!!m.getSource('samples')&&(kind==='full'?m.getContainer().id==='full-map-canvas':m.getContainer().classList.contains('heat-map-canvas'))}catch{return false}}""",arg=kind,timeout=45000)
 p.wait_for_timeout(800)
def inspect(p):return p.evaluate("""()=>{let m=window.__testMaps.at(-1),s=m.getSource('samples')._data.features,xy=s.map(f=>m.project(f.geometry.coordinates));return{zoom:m.getZoom(),width:m.getContainer().clientWidth,height:m.getContainer().clientHeight,count:s.length,total:s.reduce((a,f)=>a+f.properties.weight,0),xy,visible:m.getLayoutProperty('sightings-heat','visibility'),regionCount:m.getSource('region-labels')?._data?.features?.length||0,labels:m.getLayer('region-county')?m.getLayoutProperty('region-county','visibility'):null}}""")
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox','--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 for width,height in [(1280,900),(420,880)]:
  p=b.new_page(viewport={'width':width,'height':height},device_scale_factor=1,is_mobile=width<600,has_touch=width<600)
  p.add_locator_handler(p.locator("#release-notice"), lambda: p.locator("#release-notice button").click())
  errs=[];p.on('pageerror',lambda e:errs.append(str(e)));p.on('console',lambda e:print('CONSOLE',e.type,e.text[:180],flush=True) if e.type=='error' else None);p.route('**/assets/map/vendor/maplibre-gl.js',hook)
  p.goto(base+'#/');expect(p.locator('.card')).to_have_count(24);expect(p.locator('#summary')).to_contain_text('560')
  p.locator('.card img').first.wait_for(state='visible');p.wait_for_function("[...document.querySelectorAll('.card .cover img')].slice(0,1).every(i=>i.complete&&i.naturalWidth>0)");p.screenshot(path=str(out/f'list-{width}.png'))
  p.locator('#toggle-filter').click()
  assert p.locator('.filter-panel').evaluate("e=>getComputedStyle(e).gridTemplateColumns.split(' ').length")== (1 if width<768 else 4)
  p.screenshot(path=str(out/f'filter-{width}.png'))
  p.locator('[data-facet-group=manufacturer_zh] summary').click()
  p.locator('[data-facet-search=manufacturer_zh]').fill('培罗')
  p.locator('[data-facet=manufacturer_zh]:visible').first.check()
  expect(p.locator('#reset')).to_be_visible()
  p.locator('#reset').click()
  expect(p.locator('#summary')).to_contain_text('560')
  p.locator('#toggle-filter').click()
  p.locator('#search').fill('Emerus')
  expect(p.locator('.card').first).to_be_visible()
  p.locator(".card[href='#/vehicles/progen-emerus']").click()
  expect(p.locator('.detail-heading-row')).to_contain_text('艾梅鲁斯');expect(p.locator('.variant-grid .mini-card')).to_have_count(5)
  p.screenshot(path=str(out/f'detail-{width}.png'))
  panel=p.locator('.vehicle-map-panel');panel.scroll_into_view_if_needed();waitmap(p,'.map-loading')
  expect(panel.locator('h2')).to_contain_text('刷新热力分布')
  expect(panel.locator('.heat-preview [data-heat-spot]')).to_have_count(3)
  st=inspect(p);assert st['count']==7 and st['total']==8,st;assert st['height']==(420 if width>=768 else 300),st
  assert all(0<=v['x']<=st['width'] and 0<=v['y']<=st['height'] for v in st['xy']),st
  panel.screenshot(path=str(out/f'heat-{width}.png'))
  p.locator('[data-fixed-density]').click();assert inspect(p)['visible']=='none'
  p.locator('[data-fixed-density]').click();assert inspect(p)['visible']=='visible'
  p.locator('[data-theme=day]').click();p.locator('[data-theme=night]').click()
  p.locator('[data-heat-spot]').first.click();p.wait_for_timeout(500)
  p.locator('.heat-open').click();waitmap(p,'#full-map-loading')
  if p.locator('#map-open-panel').is_visible(): p.locator('#map-open-panel').click()
  expect(p.locator('.map-vehicle-result-summary')).to_contain_text('294');expect(p.locator('[data-heat]')).to_have_count(8);assert inspect(p)['regionCount']==137;expect(p.locator('#map-scale')).to_contain_text('游戏单位')
  p.locator('#region-label-toggle').uncheck();assert inspect(p)['labels']=='none'
  p.locator('#region-label-toggle').check();assert inspect(p)['labels']=='visible'
  p.locator('.map-region-list summary').click();expect(p.locator('[data-region-id]')).to_have_count(137);p.locator('[data-region-id]').filter(has_text='凯莉郡').first.click();assert p.evaluate("()=>window.__testMaps.at(-1).getSource('region-outline')._data.features.length>0")
  p.locator('[data-map-tab=categories]').click();expect(p.locator('[data-category]')).to_have_count(130)
  p.locator('#show-all-categories').click();expect(p.locator('#map-selected-count')).to_have_text('130')
  p.locator('#hide-all-categories').click();expect(p.locator('#map-selected-count')).to_have_text('0')
  p.locator('#map-category-search').fill('vehicle-spawn-149');p.locator('[data-find-point=vehicle-spawn-149]').click();expect(p.locator('.point-title')).to_contain_text('艾梅鲁斯')
  p.locator('[data-complete=vehicle-spawn-149]').click();expect(p.locator('[data-complete=vehicle-spawn-149]')).to_contain_text('已完成')
  p.locator('[data-map-tab=checklist]').click();expect(p.locator('[data-check-id=vehicle-spawn-149]')).to_be_visible()
  p.goto(base+'?view=standalone#/map?heat=v-progen-emerus');waitmap(p,'#full-map-loading');expect(p.locator('[data-map-tab=categories]')).to_have_class('active');p.wait_for_timeout(600);p.screenshot(path=str(out/f'map-{width}.png'))
  p.locator('#map-home').click();p.wait_for_timeout(700);assert inspect(p)['total']==8
  p.goto(base+'?view=wide#/vehicles/rugger-hemming');panel=p.locator('.vehicle-map-panel');panel.scroll_into_view_if_needed();waitmap(p,'.map-loading');st=inspect(p);assert st['count']==36 and st['total']==entries['v-rugger-hemming']['sampleCount'];assert all(0<=v['x']<=st['width'] and 0<=v['y']<=st['height'] for v in st['xy']),st
  assert not errs,errs
  print('PASS',width,'560 vehicles, 24/page, search/filter, 5 variants, exact 7/8 weighted grid, 3 overlay spots, compact preview, 137 region labels, 294 heat entries, 130 categories, point completion and map view',flush=True)
  p.close()
 # The status card can wrap on smaller phones; don't cover the zoom controls.
 for width,height in [(420,880),(360,640),(320,568)]:
  p=b.new_page(viewport={'width':width,'height':height},is_mobile=True,has_touch=True,device_scale_factor=1)
  p.add_locator_handler(p.locator("#release-notice"), lambda: p.locator("#release-notice button").click())
  p.route('**/assets/map/vendor/maplibre-gl.js',hook);p.goto(base+'#/map?heat=v-progen-emerus');waitmap(p,'#full-map-loading')
  p.locator('#map-open-panel').click()
  card=p.locator('#map-selection-box').bounding_box();nav=p.locator('.map-navigation').bounding_box();panel=p.locator('#map-control-panel').bounding_box();scale=p.locator('#map-scale').bounding_box()
  assert nav['y']>=card['y']+card['height'] and scale['y']>=card['y']+card['height'] and nav['y']+nav['height']<=panel['y'],(width,height,card,nav,panel,scale)
  p.close()
 b.close()
