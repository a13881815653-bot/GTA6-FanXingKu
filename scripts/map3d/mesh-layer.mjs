import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';

const LIMIT=44,VISIBLE=25,CONCURRENT=6,MIN_ZOOM=4.1;
const utcRoot=()=>new URL('./',document.baseURI);
const key=c=>c.gx+'_'+c.gy;
const meshName=o=>o.name.replace(/_\d+$/,''); // Exact name is checked first, preserving building height groups.
function coords(lng,lat){return [(lng+180)/360*32768-10712,32768*(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2-10656]}
function disposeModel(scene){const gs=new Set();scene.traverse(o=>{if(o.isMesh&&o.geometry)gs.add(o.geometry)});for(const g of gs)g.dispose()}
let manifestPromise;
async function manifest(){return manifestPromise ||= fetch(new URL('data/map/mesh3d.json?v=10',utcRoot())).then(r=>{if(!r.ok)throw Error('3D索引加载失败');return r.json()})}
export function attachMeshMap(map,opts={}){
 let active=true,enabled=opts.enabled!==false,theme=opts.theme==='day'?'day':'night',data=null,renderer=null,requested=false,ready=false,loadedFrames=0;
 let viewportKeys=new Set(),pending=new Map(),cache=new Map(),failures=new Set(),wanted=[],queueTimer=0,clock=0,renderedTriangles=0,renderedCalls=0;
 const scene=new THREE.Scene(),camera=new THREE.Camera();camera.matrixAutoUpdate=false;
 const hemi=new THREE.HemisphereLight(0xffffff,0x777777,1),sun=new THREE.DirectionalLight(0xffffff,1);
 sun.position.set(-3000,6500,-2000);scene.add(hemi,sun);
 const world=new THREE.Matrix4(),loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),materials=new Map();
 const state={get enabled(){return enabled},get active(){return enabled&&ready&&map.getZoom()>=MIN_ZOOM},get loaded(){return cache.size},get visible(){return [...viewportKeys].filter(k=>cache.has(k)).length},get loading(){return pending.size},get failures(){return failures.size},get renderedFrames(){return loadedFrames},get renderedTriangles(){return renderedTriangles},get renderedCalls(){return renderedCalls},get total(){return data?.count||0},get theme(){return theme},setEnabled, setTheme,refresh,dispose};
 map._fanxingMesh3d=state;
 function material(name,hasColors){
   const cfg=data.themes[theme].materials,nameKey=cfg[name]?name:cfg[name.replace(/_\d+$/,'')]?name.replace(/_\d+$/,''):'terrain',p=cfg[nameKey];
   const id=nameKey+'|'+!!hasColors;if(materials.has(id))return materials.get(id);
   const opts={color:p.color,opacity:p.opacity??1,transparent:(p.opacity??1)<1,side:THREE.DoubleSide,vertexColors:!!p.vertexColors&&hasColors,polygonOffset:true,polygonOffsetFactor:nameKey.startsWith('terrain')||nameKey.startsWith('water')?2:4,polygonOffsetUnits:nameKey.startsWith('terrain')||nameKey.startsWith('water')?2:4};
   const mat=p.unlit?new THREE.MeshBasicMaterial(opts):new THREE.MeshStandardMaterial({...opts,roughness:1,metalness:0});
   materials.set(id,mat);return mat;
 }
 function applyMaterials(model){
   const originals=new Set();model.traverse(o=>{
    if(!o.isMesh)return;
    const name=o.userData.mapMeshName||(o.userData.mapMeshName=o.name);
    const previous=o.material; o.material=material(name,!!o.geometry.attributes.color);
    if(previous&&!Array.from(materials.values()).includes(previous))for(const m of Array.isArray(previous)?previous:[previous])originals.add(m);
   });for(const mat of originals)mat.dispose();
 }
 function setTheme(next){theme=next==='day'?'day':'night';if(!data)return;
  const old=[...materials.values()];materials.clear();const t=data.themes[theme];
  hemi.color.setHex(t.sky);hemi.groundColor.setHex(t.ground);hemi.intensity=t.hemiIntensity;sun.color.setHex(t.sun);sun.intensity=t.sunIntensity;
  for(const r of cache.values())applyMaterials(r.model);for(const m of old)m.dispose();map.triggerRepaint();
 }
 function removeCell(k){const r=cache.get(k);if(!r)return;scene.remove(r.model);disposeModel(r.model);cache.delete(k)}
 function trim(){const unused=[...cache.entries()].filter(([k])=>!viewportKeys.has(k)).sort((a,b)=>a[1].last-b[1].last);while(cache.size>LIMIT&&unused.length)removeCell(unused.shift()[0]);}
 function choose(){
  if(!active||!enabled||!data||map.getZoom()<MIN_ZOOM||!map.getContainer().isConnected)return [];
  const bounds=map.getBounds(), sw=coords(bounds.getWest(),bounds.getSouth()),ne=coords(bounds.getEast(),bounds.getNorth()),center=map.getCenter(),p=coords(center.lng,center.lat);
  const xl=Math.min(sw[0],ne[0])-60,xh=Math.max(sw[0],ne[0])+60,zl=Math.min(sw[1],ne[1])-60,zh=Math.max(sw[1],ne[1])+60;
  return data.cells.filter(c=>c.world_x[1]>=xl&&c.world_x[0]<=xh&&c.world_z[1]>=zl&&c.world_z[0]<=zh).sort((a,b)=>{const dist=r=>((r.world_x[0]+512)-p[0])**2+((r.world_z[0]+512)-p[1])**2;return dist(a)-dist(b)}).slice(0,VISIBLE);
 }
 function refresh(){
  clearTimeout(queueTimer);queueTimer=0;if(!active)return;
  if(enabled&&map.getZoom()>=MIN_ZOOM&&!requested){requested=true;manifest().then(m=>{if(!active)return;data=m;world.fromArray(m.worldMatrix);setTheme(theme);refresh()}).catch(e=>{if(active)console.warn('3D地图：',e.message)});}
  const next=choose();viewportKeys=new Set(next.map(key));
  for(const [k,r] of cache){r.model.visible=viewportKeys.has(k);if(r.model.visible)r.last=++clock}
  for(const [k,c] of pending)if(!viewportKeys.has(k)){c.abort();pending.delete(k)}
  wanted=next.filter(c=>!cache.has(key(c))&&!pending.has(key(c))&&!failures.has(key(c)));trim();pump();map.triggerRepaint();
 }
 function schedule(){if(!queueTimer)queueTimer=setTimeout(refresh,80)}
 function pump(){
  if(!active||!data||!enabled)return;
  while(pending.size<CONCURRENT&&wanted.length){
   const c=wanted.shift(),k=key(c);if(!viewportKeys.has(k)||pending.has(k)||cache.has(k))continue;
   if(!/^-?\d+_-?\d+\.glb$/.test(c.file))continue;
   const controller=new AbortController();pending.set(k,controller);
   const url=new URL('assets/map/mesh3d/'+c.file,utcRoot());
   (async()=>{
    let model;
    try{
     const r=await fetch(url,{signal:controller.signal});if(!r.ok)throw Error('GLB '+r.status);const buffer=await r.arrayBuffer();
     if(buffer.byteLength!==c.bytes)throw Error('GLB尺寸校验失败');
     const gltf=await loader.parseAsync(buffer,url.href);model=gltf.scene;
     if(!active||controller.signal.aborted||!viewportKeys.has(k)){disposeModel(model);return}
     applyMaterials(model);model.visible=true;scene.add(model);cache.set(k,{model,last:++clock});trim();map.triggerRepaint();
    }catch(e){if(!controller.signal.aborted&&active){if(model)disposeModel(model);failures.add(k);console.warn('3D地图瓦片 '+k,e.message)}}
    finally{if(pending.get(k)===controller)pending.delete(k);if(active)pump()}
   })();
  }
 }
 function setEnabled(on){enabled=!!on;if(enabled)failures.clear();refresh()}
 function dispose(){if(!active)return;active=false;clearTimeout(queueTimer);map.off('move',schedule);map.off('moveend',refresh);map.off('resize',refresh);for(const c of pending.values())c.abort();pending.clear();for(const k of [...cache.keys()])removeCell(k);for(const m of materials.values())m.dispose();materials.clear();renderer?.dispose();delete map._fanxingMesh3d;}
 map.addLayer({id:'fanxing-ground-and-buildings',type:'custom',renderingMode:'3d',
  onAdd(m,gl){renderer=new THREE.WebGLRenderer({canvas:m.getCanvas(),context:gl,antialias:true});renderer.autoClear=false;renderer.outputColorSpace=THREE.SRGBColorSpace;ready=true;refresh()},
  render(gl,args){if(!active||!data||!enabled||map.getZoom()<MIN_ZOOM||!cache.size){renderedTriangles=0;renderedCalls=0;return}
   camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix).multiply(world);renderer.resetState();renderer.render(scene,camera);loadedFrames++;renderedTriangles=renderer.info.render.triangles;renderedCalls=renderer.info.render.calls;
  },onRemove(){dispose()}
 },'region-overview');
 map.on('move',schedule);map.on('moveend',refresh);map.on('resize',refresh);return state;
}
