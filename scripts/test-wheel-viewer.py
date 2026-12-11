#!/usr/bin/env python3
"""Browser smoke test for real mounted GLB assets (requires Playwright/Chromium)."""
import json,os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
base=os.getenv("FANXING_URL","http://127.0.0.1:3000/").rstrip("/")+"/"
model=os.getenv("FANXING_MODEL","emerus")
manifest=json.loads((Path(__file__).resolve().parents[1]/"data/model3d/manifest.json").read_text())["remote"]
config=manifest["wheels"]["mounts"][model]
expected=len(config["mounts"])*sum(bool(config[k]) for k in ("rim","tyre"))
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox","--enable-webgl","--use-angle=swiftshader","--enable-unsafe-swiftshader"])
 p=b.new_page(viewport={"width":420,"height":880},is_mobile=True,has_touch=True)
 bad=[];requests=[]
 root=manifest["assetRoot"]
 p.on("request",lambda r:requests.append(r.url) if r.url.startswith(root) else None)
 p.on("response",lambda r:bad.append((r.url,r.status)) if r.url.startswith(root) and r.status>=400 else None)
 p.goto(base+"#/models",wait_until="domcontentloaded")
 expect(p.locator(".model3d-directory-summary")).to_contain_text("315 种",timeout=30000)
 p.locator(".model3d-search").fill(model)
 assert not requests,"premature model fetch"
 p.locator('[data-model-id="'+model+'"]').click()
 for q in ("lod","hi"):
  if q=="hi":p.locator("[data-model-quality=hi]").click()
  p.wait_for_function("q=>document.querySelector('model-viewer')?.dataset.quality===q && document.querySelector('model-viewer').loaded",arg=q,timeout=120000)
  expect(p.locator(".model3d-message")).to_be_hidden(timeout=60000)
  info=p.locator("model-viewer").evaluate("""async v=>{
   const b=await (await fetch(v.src)).arrayBuffer(),n=new DataView(b).getUint32(12,true);
   const d=JSON.parse(new TextDecoder().decode(new Uint8Array(b,20,n)));
   const nodes=d.nodes.filter(n=>n.name?.startsWith('assembled_'));
   return {count:nodes.length,mask:nodes.some(n=>d.meshes[n.mesh].primitives.some(p=>'COLOR_0' in p.attributes)),dims:v.getDimensions()};
  }""")
  assert info["count"]==expected and not info["mask"],info
  assert all(info["dims"][k]>0 for k in ("x","y","z")) and not bad,(info,bad)
  print("PASS",model,q,"mounted parts",expected,flush=True)
  if os.getenv("FANXING_SCREENSHOT_DIR"):
   path=Path(os.environ["FANXING_SCREENSHOT_DIR"]);path.mkdir(parents=True,exist_ok=True)
   p.locator(".model3d-dialog").screenshot(path=str(path/(model+"-"+q+"-corrected.png")),timeout=60000)
 p.locator(".model3d-close").click()
 expect(p.locator(".model3d-dialog")).to_have_count(0)
 b.close()
