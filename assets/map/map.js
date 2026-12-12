'use strict';
/* A local geographic reference map. Coordinates are GTA VI game-map units;
   raster tiles are an open published map layer, not fabricated 3D geometry. */
window.FanxingMap=(()=>{
 const H=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const MAP_ROOT=()=>new URL('./',document.baseURI);
 const MAP_BOUNDS=[[-179.9,-58],[65,85]];
 const xyz=(x,y)=>{const u=(Number(x)+10712)/32768,v=(10656-Number(y))/32768;return [u*360-180,Math.atan(Math.sinh(Math.PI*(1-2*v)))*180/Math.PI]};
 const inverse=(lng,lat)=>({x:Math.round((lng+180)/360*32768-10712),y:Math.round(10656-(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*32768)});
 const storeKey='fanxing-map-prefs-v1';let prefs={theme:'night',pitch:false,autoTilt:false,mesh3d:true,pointLabels:true,hideCompleted:false,personalPoints:[],routeNodes:[],routeDistance:true,routeNumbers:true,labels:true,sightingHeat:true,referenceDensity:true,referenceMarkers:true,referenceOverviewMarkers:false,selected:[],completed:[],checklist:[],observationLayer:'publisher',observationVehicle:''};
 try{prefs={...prefs,...JSON.parse(localStorage.getItem(storeKey)||'{}')}}catch{}
 prefs.completed=(Array.isArray(prefs.completed)?prefs.completed:[]).map(String);prefs.checklist=(Array.isArray(prefs.checklist)?prefs.checklist:[]).map(String);
 const save=()=>{try{localStorage.setItem(storeKey,JSON.stringify(prefs))}catch{}};
 const observations=window.FanxingObservations;
 if(!['publisher','local','published'].includes(prefs.observationLayer))prefs.observationLayer='publisher';
 const localFor=vehicle=>observations?.forVehicle(vehicle)||[];
 const publishedFor=(data,vehicle)=>vehicle?(data.publishedObservations.get(vehicle)||[]):[];
 const observationMode=vehicle=>vehicle&&observations&&prefs.observationVehicle===vehicle?prefs.observationLayer:'publisher';
 function observationFit(data,vehicle){return observationMode(vehicle)==='local'?localFor(vehicle):observationMode(vehicle)==='published'?publishedFor(data,vehicle):[]}
 let photoHosting={rawBase:"",external:new Set(),externalHeat:new Set()};let libPromise,dataPromise,instances=new Set(),generation=0,routeMap=null,selectPreview=null;
 // Catalog/index/detail versions change together, preventing a cached index from
 // referring to a previous deployment's split detail files.
 const CATALOG_REV='20261212-catalog-004-008';
 const loadJSON=p=>fetch((p==='assets/map/tile-manifest.json'||p==='data/map/regions.json'||p==='data/map/catalog-index.json'||p==='data/map/vehicle-distribution.json'||p.endsWith('-point-links.json')||p==='assets/map/point-sprite.json'||p==='data/map/photo-hosting.json'||p.startsWith('data/map/details/'))?p+'?v='+CATALOG_REV:p).then(r=>{if(!r.ok)throw Error('地图资源加载失败 '+r.status);return r.json()});
 function normalizePointIds(ids,aliases){
  return [...new Set(ids.map(id=>Object.hasOwn(aliases,id)?aliases[id]:String(id)))];
 }
 function categoryKey(key){
  return key==='gta6_category_mykx-side-mission'?'gta6_category_side-mission':key;
 }
 let mapRequests;
 async function loadData(){
  if(!dataPromise){
   mapRequests=[
    ['地图点位', loadJSON('data/map/catalog-index.json')],
    ['载具分布', loadJSON('data/map/vehicle-distribution.json')],
    ['底图索引', loadJSON('assets/map/tile-manifest.json')],
    ['载具资料', loadJSON('data/catalog.json')],
    ['图片索引', loadJSON('data/map/photo-hosting.json').catch(()=>({rawBase:'',externalPaths:[],externalHeatPaths:[]}))],
    ['热力图索引', loadJSON('data/map/heat-index.json')],
    ['热力分布', loadJSON('data/map/heat-data.json').catch(()=>({entries:{}}))],
    ['目击记录', loadJSON('data/map/observations-published.json').catch(()=>null)],
    ['地区边界', loadJSON('data/map/regions.json')],
    ['武器点位', loadJSON('data/map/weapon-point-links.json').catch(()=>({}))],
    ['资产点位', loadJSON('data/map/property-point-links.json').catch(()=>({}))],
    ['攻略点位', loadJSON('data/map/guide-point-links.json').catch(()=>({}))]
   ];
   dataPromise=Promise.all(mapRequests.map(([,request])=>request)).then(([catalog,dist,tiles,vehicles,hosting,heatIndex,heatData,published,geoRegions,weaponLinks,propertyLinks,guideLinks])=>{const raw=String(hosting.rawBase||'');photoHosting={rawBase:/^https:\/\/raw\.githubusercontent\.com\/a13881815653-bot\/GTA6-FanXingKu\/[0-9a-f]{40}\/$/.test(raw)?raw:'',external:new Set(Array.isArray(hosting.externalPaths)?hosting.externalPaths:[]),externalHeat:new Set(Array.isArray(hosting.externalHeatPaths)?hosting.externalHeatPaths:[])};const markerById=new Map(catalog.markers.map(x=>[String(x.id),x])),vehicleBySlug=new Map(vehicles.vehicles.map(x=>[x.slug,x])),categoryByKey=new Map(catalog.groups.flatMap(g=>g.categories.map(c=>[c.key,c])));const publishedObservations=new Map();let publishedObservationError=false;try{for(let r of observations?.recordPublished(published,vehicleBySlug)||[]){let rows=publishedObservations.get(r.vehicle);if(!rows)publishedObservations.set(r.vehicle,rows=[]);rows.push(r)}}catch(e){publishedObservationError=true;console.warn('Independent published observations:',e.message)}return {catalog,dist,tiles,vehicles,geoRegions,weaponLinks,propertyLinks,guideLinks,markerById,vehicleBySlug,categoryByKey,heatIndex,heatById:new Map(heatIndex.entries.map(x=>[x.heatId,x])),heatData:heatData.entries||{},publishedObservations,publishedObservationError}}).catch(e=>{dataPromise=null;throw e});
  }
  return dataPromise;
 }
 // Keep the low-zoom world tiles available when the user immediately zooms out.
 // The map worker takes ownership of buffers, so send it a copy on each use.
 const overviewTiles=new Map();
 function overviewTile(theme,z,x,y){
  const path='assets/map/tiles/'+theme+'/'+z+'/'+x+'/'+y+'.jpg';
  if(!overviewTiles.has(path)){
   const request=fetch(new URL(path,MAP_ROOT())).then(response=>{
    if(!response.ok)throw Error('全图底图加载失败 '+response.status);
    return response.arrayBuffer();
   }).catch(error=>{
    overviewTiles.delete(path);
    throw error;
   });
   overviewTiles.set(path,request);
  }
  return overviewTiles.get(path);
 }
 // Below the first native zoom MapLibre otherwise renders only the ocean.
 // Stitch native tiles without downsampling, including for small phone views.
 async function composeOverview(tiles,theme,z,x,y){
  const factor=2**(tiles.minZoom-z);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256*factor;
  const ctx=canvas.getContext('2d');
  const jobs=[];
  async function draw(i,j){
   const bytes=await overviewTile(theme,tiles.minZoom,x*factor+i,y*factor+j);
   const image=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
   try{ctx.drawImage(image,i*256,j*256)}finally{image.close()}
  }
  for(let i=0;i<factor;i++)for(let j=0;j<factor;j++)jobs.push(draw(i,j));
  await Promise.all(jobs);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  return blob.arrayBuffer();
 }
 function preloadOverview(tiles,theme){
  const z=tiles.minZoom;
  const requests=[];
  for(let x=0;x<2**z;x++){
   for(let y=0;y<2**z;y++){
    requests.push(overviewTile(theme,z,x,y));
   }
  }
  return Promise.all(requests);
 }
 async function loadLib(){if(!libPromise)libPromise=new Promise((resolve,reject)=>{if(window.maplibregl){resolve(window.maplibregl);return}let css=document.createElement('link');css.rel='stylesheet';css.href='assets/map/vendor/maplibre-gl.css';document.head.append(css);let js=document.createElement('script');js.src='assets/map/vendor/maplibre-gl.js';js.onload=()=>resolve(window.maplibregl);js.onerror=reject;document.head.append(js)}).then(lib=>{
  const empty=new Map();
  async function ocean(theme){if(!empty.has(theme)){const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');g.fillStyle=theme==='day'?'#2f90b0':'#272962';g.fillRect(0,0,256,256);const b=await new Promise(r=>c.toBlob(r,'image/png'));empty.set(theme,await b.arrayBuffer())}return empty.get(theme).slice(0)}
  async function localTile(tiles,theme,z,x,y,signal){const bounds=tiles.bounds[z];if(!bounds||x<0||y<0||x>bounds[0]||y>bounds[1])return null;const missing=tiles.missing.some(i=>i[0]===theme&&i[1]===z&&i[2]===x&&i[3]===y);if(missing&&z===6&&tiles.uniformParentFallback)return localTile(tiles,theme,5,x>>1,y>>1,signal);if(missing)return null;const r=await fetch(new URL('assets/map/tiles/'+theme+'/'+z+'/'+x+'/'+y+'.jpg',MAP_ROOT()),{signal});return r.ok?await r.arrayBuffer():null}
  async function cropParent(buffer,z,x,y,parentZ){const image=await createImageBitmap(new Blob([buffer]));try{const divisor=2**(z-parentZ),size=256/divisor,c=document.createElement('canvas');c.width=c.height=256;c.getContext('2d').drawImage(image,(x%divisor)*size,(y%divisor)*size,size,size,0,0,256,256);return await (await new Promise(r=>c.toBlob(r,'image/png'))).arrayBuffer()}finally{image.close()}}
  lib.addProtocol('fanxing',async(params,controller)=>{
   const match=params.url.match(/^fanxing:\/\/tiles\/(day|night)\/(\d+)\/(\d+)\/(\d+)\.jpg/);if(!match)throw Error('未知地图瓦片');
   const [,theme,zs,xs,ys]=match,z=+zs,x=+xs,y=+ys,signal=controller.signal,{tiles}=await loadData(),localMax=tiles.maxLocalZoom||tiles.maxNativeZoom;
   if(z<tiles.minZoom)return {data:await composeOverview(tiles,theme,z,x,y)};
   if(z===tiles.minZoom)return {data:(await overviewTile(theme,z,x,y)).slice(0)};
   if(z<=localMax){return {data:await localTile(tiles,theme,z,x,y,signal)||await ocean(theme)}}
   const remote=tiles.remote,bounds=remote?.bounds?.[z];
   if(bounds&&x<=bounds[0]&&y<=bounds[1]){
    // Public native raster, read through the browser's normal CORS support; no bulk prefetch.
    const ctl=new AbortController(),cancel=()=>ctl.abort();signal.addEventListener('abort',cancel,{once:true});const timer=setTimeout(cancel,6500);
    try{if(signal.aborted)cancel();const r=await fetch(remote.base+'/radar_'+theme+'/'+z+'/'+x+'/'+y+'.jpg',{signal:ctl.signal});if(r.ok){const bytes=await r.arrayBuffer(),sig=new Uint8Array(bytes,0,Math.min(2,bytes.byteLength));if(sig[0]===255&&sig[1]===216)return {data:bytes}}}catch(error){if(signal.aborted)throw error}finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
   }
   // Preserve location and imagery if a public tile is unavailable, instead of displaying a blank map.
   const scale=2**(z-localMax),parent=await localTile(tiles,theme,localMax,Math.floor(x/scale),Math.floor(y/scale),signal);
   return {data:parent?await cropParent(parent,z,x,y,localMax):await ocean(theme)};
  });return lib
 }).catch(error=>{libPromise=null;throw error});return libPromise}

 const detailBundleCache=new Map();
 async function loadPointDetail(m){if(!m)return null;let key=m.key;if(!detailBundleCache.has(key)){const promise=loadJSON('data/map/details/'+encodeURIComponent(key)+'.json').catch(e=>{detailBundleCache.delete(key);throw e});detailBundleCache.set(key,promise)}let rows=await detailBundleCache.get(key);return {...m,...rows[String(m.id)],detailLoaded:true}}
 const point=(m,category,doneSet)=>({type:'Feature',id:m.id,geometry:{type:'Point',coordinates:xyz(m.x,m.y)},properties:{id:String(m.id),name:m.name,color:category?.color||'#f0a45a',key:m.key,iconKey:category?.key||'fallback-marker',completed:doneSet.has(String(m.id))}});
 const fc=features=>({type:'FeatureCollection',features});
 const validGamePoint=p=>!!p&&typeof p.x==='number'&&typeof p.y==='number'&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=-11008&&p.x<=10112&&p.y>=-9088&&p.y<=11008;
 const cleanRoute=rows=>Array.isArray(rows)?rows.filter(validGamePoint).slice(0,100).map(({x,y})=>({x:Math.round(x),y:Math.round(y)})):[];
 prefs.personalPoints=(Array.isArray(prefs.personalPoints)?prefs.personalPoints:[]).filter(validGamePoint).slice(0,20).map((p,i)=>({id:String(p.id||i),x:p.x,y:p.y,name:String(p.name||'自定义标记').slice(0,60)}));
 prefs.routeNodes=cleanRoute(prefs.routeNodes);

 function getFixed(data,slug){return (data.dist[slug]?.fixedIds||[]).map(id=>data.markerById.get(String(id))).filter(Boolean)}
 // Reference density is built only from the already-verified local fixed locations.
 // Reported sightings, source counts and related vehicle variants never supply coordinates or weights.
 function referenceFixed(data,slug,all=false){if(!all)return getFixed(data,slug);if(!data.allReferenceFixed){let ids=new Set(Object.values(data.dist).flatMap(d=>d.fixedIds||[]).map(String));data.allReferenceFixed=[...ids].map(id=>data.markerById.get(id)).filter(Boolean)}return data.allReferenceFixed}
 function uniqueReference(points){let seen=new Set();return points.filter(m=>Number.isFinite(m.x)&&Number.isFinite(m.y)&&!seen.has(m.x+','+m.y)&&seen.add(m.x+','+m.y))}
 function referenceAvailable(data,vehicle,heatId,all=false,force=false){return (force||!hasHeat(data,vehicle,heatId))&&(observationMode(vehicle)==='publisher')&&referenceFixed(data,vehicle,all).length>0}
 const referenceLegend=()=>'<span class="reference-gradient"><span>较疏</span><i class="heat-gradient"></i><span>较密</span></span>';

 const heatGroupZh={'motorcycles':'摩托车','cycles':'自行车','boats':'船只','emergency':'紧急救援','service':'服务车','vans':'厢型车','muscle':'肌肉车','sedans':'轿车','coupes':'轿跑车','sports':'跑车','super':'超级跑车','suvs':'SUV','off-road':'越野车','pickups':'皮卡','drones':'无人机','helicopters':'直升机','planes':'飞机','utility':'特种/公用','industrial':'工业用车','military':'军用载具','trailers':'挂车/拖车','commercial':'商用车'};
 function fullVehicleName(v){return v?[v.manufacturer_zh,v.name_display||v.name_zh||v.name_en].filter(Boolean).join(' '):''}
 function heatName(data,h){return fullVehicleName(data.vehicleBySlug.get(h.vehicleSlug))||h.nameZh||h.nameEn}
 function markerName(m,data){return m.supplementalFixed?(fullVehicleName(data.vehicleBySlug.get(m.vehicle))||m.name):m.name}
 function heatRecord(data,slug,id){return data.heatData[id||data.dist[slug]?.heatId]||{}}
 function getSamples(data,slug,id){return (heatRecord(data,slug,id).samples||data.dist[slug]?.samples||[]).filter(s=>Number.isFinite(s.x)&&Number.isFinite(s.y))}
 function heatSpots(data,slug,id){return (heatRecord(data,slug,id).spots||[]).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&(p.nameZh||p.nameEn))}
 function spotMarkup(spots,overlay=false){return spots.length?'<div class="heat-spots'+(overlay?' overlay':'')+'"><span>热点区域 · 点击定位</span><div>'+spots.map((p,i)=>'<button type="button" data-heat-spot="'+i+'" title="'+H(p.nameEn||p.nameZh)+'">'+H(p.nameZh||p.nameEn)+'</button>').join('')+'</div></div>':''}
 function bindSpots(container,map,spots){container.querySelectorAll('[data-heat-spot]').forEach(b=>b.onclick=()=>{let spot=spots[+b.dataset.heatSpot];if(spot)fit(map,[],[spot],48)})}
 function heatLabel(data,slug,id){return heatRecord(data,slug,id).gridSize?'目击网格热力':'真实热力'}

 function getRaster(data,slug,id){let h=heatRecord(data,slug,id);return /^assets\/map\/heatmaps\/[a-zA-Z0-9_-]+\.png$/.test(h.image||'')&&Array.isArray(h.corners)&&h.corners.length===4?h:null}
 function getHeatFit(data,slug,id){let raster=getRaster(data,slug,id);return raster?raster.corners.map(([x,y])=>({x,y})):getSamples(data,slug,id)}
 function hasHeat(data,slug,id){return !!getRaster(data,slug,id)||getSamples(data,slug,id).length>0}
 function wideHeat(data,slug,id,limit=11000){let pts=getHeatFit(data,slug,id);if(pts.length<2)return false;return Math.max(Math.max(...pts.map(p=>p.x))-Math.min(...pts.map(p=>p.x)),Math.max(...pts.map(p=>p.y))-Math.min(...pts.map(p=>p.y)))>=limit}
 function heatRasterURL(path){return photoHosting.rawBase&&photoHosting.externalHeat.has(path)?photoHosting.rawBase+path:path}
 function updateHeatRaster(map,data,slug,id){let raster=getRaster(data,slug,id),key=raster?.image||'';if(map._heatRasterKey===key)return;map._heatRasterKey=key;if(map.getLayer('sightings-raster'))map.removeLayer('sightings-raster');if(map.getSource('sightings-raster'))map.removeSource('sightings-raster');if(raster){map.addSource('sightings-raster',{type:'image',url:heatRasterURL(raster.image),coordinates:raster.corners.map(([x,y])=>xyz(x,y))});map.addLayer({id:'sightings-raster',source:'sightings-raster',type:'raster',paint:{'raster-opacity':.9,'raster-fade-duration':0}},'sightings-heat')}}
 function sampleFC(samples){return fc(samples.map(x=>({type:'Feature',geometry:{type:'Point',coordinates:xyz(x.x,x.y)},properties:{weight:Number(x.weight)||1}})))}
 function addObservationLayers(map){
  for(let [name,low,high,pointColor] of [['local-observations','#6734e1','#ee7cf2','#cf73ff'],['published-observations','#006e87','#61e9c4','#6de6d8']]){
   map.addSource(name,{type:'geojson',data:fc([])});
   map.addLayer({id:name+'-heat',source:name,type:'heatmap',layout:{visibility:'none'},paint:{'heatmap-weight':1,'heatmap-intensity':['interpolate',['linear'],['zoom'],1,.8,8,2.3],'heatmap-radius':['interpolate',['linear'],['zoom'],1,8,5,24,9,35],'heatmap-opacity':.87,'heatmap-color':['interpolate',['linear'],['heatmap-density'],0,'rgba(0,0,0,0)',.1,low,1,high]}});
   map.addLayer({id:name+'-points',source:name,type:'circle',layout:{visibility:'none'},paint:{'circle-radius':4,'circle-color':pointColor,'circle-stroke-color':'#fff','circle-stroke-width':1}});
  }
 }
 function syncObservationLayers(map,data,vehicle,heatId,all=false){
  const mode=map.getSource('local-observations')?observationMode(vehicle):'publisher';
  for(let [name,active,rows] of [['local-observations',mode==='local',localFor(vehicle)],['published-observations',mode==='published',publishedFor(data,vehicle)]]){
   if(!map.getSource(name))continue;map.getSource(name).setData(sampleFC(active?rows:[]));for(let suffix of ['-heat','-points'])map.setLayoutProperty(name+suffix,'visibility',active?'visible':'none');
  }
  const forceReference=!!map._referenceOnly,actual=mode==='publisher'&&!forceReference&&prefs.sightingHeat!==false&&hasHeat(data,vehicle,heatId);
  map.setLayoutProperty('sightings-heat','visibility',actual?'visible':'none');
  if(map.getLayer('sightings-raster'))map.setLayoutProperty('sightings-raster','visibility',actual?'visible':'none');
  const fixed=referenceFixed(data,vehicle,all),reference=mode==='publisher'&&(forceReference||!hasHeat(data,vehicle,heatId))&&fixed.length>0,markersShown=all?prefs.referenceOverviewMarkers:prefs.referenceMarkers;
  // Scale display intensity only in the all-vehicle overview; input weights stay 1.
  map.setPaintProperty('fixed-density','heatmap-intensity',heatIntensity(all ? .92 : 2.05));
  map.setLayoutProperty('fixed-density','visibility',reference&&prefs.referenceDensity?'visible':'none');
  // Point markers remain independently switchable, even when real heat has been imported.
  for(let id of ['fixed-glow','fixed-points'])if(map.getLayer(id))map.setLayoutProperty(id,'visibility',markersShown&&fixed.length?'visible':'none');
  if(map.getLayer('fixed-glow'))map.setLayoutProperty('fixed-glow','visibility',markersShown&&fixed.length&&!(reference&&prefs.referenceDensity)?'visible':'none');
 }
 function fit(map,ms,examples=[],padding=60){let pts=ms.map(m=>xyz(m.x,m.y)).concat(examples.map(s=>xyz(s.x,s.y)));if(!pts.length)return;const full=map.getContainer().id==='full-map-canvas';if(!full&&pts.length>1){const w=map.getContainer().clientWidth,h=map.getContainer().clientHeight;const side=Math.max(28,Math.min(155, w*.17));padding={left:side,right:side,top:Math.min(42,h*.14),bottom:Math.min(52,h*.18)}}if(full){const collapsed=document.querySelector('#map-control-panel')?.classList.contains('collapsed');padding=collapsed?{left:32,right:50,top:100,bottom:65}:innerWidth>=768?{left:Math.min(420,map.getContainer().clientWidth*.42),right:65,top:65,bottom:75}:{left:30,right:45,top:100,bottom:Math.min(350,innerHeight*.42)}};if(pts.length===1){map.easeTo({center:pts[0],zoom:4.6,duration:400,offset:full?(innerWidth>=768?[160,0]:[0,-125]):[0,0]});return}let lo=[Math.min(...pts.map(p=>p[0])),Math.min(...pts.map(p=>p[1]))],hi=[Math.max(...pts.map(p=>p[0])),Math.max(...pts.map(p=>p[1]))];map.fitBounds([lo,hi],{padding,maxZoom:4.8,duration:450})}
 function disposables(map,container){const rec={map,container,dispose:()=>{try{map.remove()}catch{}instances.delete(rec)}};instances.add(rec);return rec}
 function mapStyle(tiles,theme){return {version:8,sources:{day:{type:'raster',tiles:['fanxing://tiles/day/{z}/{x}/{y}.jpg'],tileSize:256,minzoom:0,maxzoom:tiles.maxNativeZoom,attribution:'地图底图 © GTAWeb.eu'},night:{type:'raster',tiles:['fanxing://tiles/night/{z}/{x}/{y}.jpg'],tileSize:256,minzoom:0,maxzoom:tiles.maxNativeZoom,attribution:'地图底图 © GTAWeb.eu'}},layers:[{id:'ocean',type:'background',paint:{'background-color':theme==='day'?'#2f90b0':'#272962'}},...['day','night'].map(t=>({id:t,type:'raster',source:t,layout:{visibility:t===theme?'visible':'none'},paint:{'raster-fade-duration':120}}))]}}
 function themeMap(map,t){if(!map.getLayer('ocean'))return;map._fanxingMesh3d?.setTheme(t);for(let x of ['day','night'])map.setLayoutProperty(x,'visibility',x===t?'visible':'none');map.setPaintProperty('ocean','background-color',t==='day'?'#2f90b0':'#272962')}

 const iconRasterCache=new Map();
 function rasterImage(path){if(iconRasterCache.has(path))return iconRasterCache.get(path);
  let p=new Promise((resolve,reject)=>{let img=new Image();img.onload=()=>{let c=document.createElement('canvas');c.width=c.height=64;let ctx=c.getContext('2d'),scale=64/Math.max(img.naturalWidth,img.naturalHeight);let w=img.naturalWidth*scale,h=img.naturalHeight*scale;ctx.drawImage(img,(64-w)/2,(64-h)/2,w,h);resolve(ctx.getImageData(0,0,64,64))};img.onerror=reject;img.src=path});iconRasterCache.set(path,p);return p;
 }
 function drawSymbol(kind){let c=document.createElement('canvas');c.width=c.height=64;let g=c.getContext('2d');if(kind==='check'){g.fillStyle='#159d53';g.beginPath();g.arc(32,32,27,0,Math.PI*2);g.fill();g.strokeStyle='white';g.lineWidth=5;g.stroke();g.lineWidth=7;g.lineCap='round';g.lineJoin='round';g.beginPath();g.moveTo(18,32);g.lineTo(28,42);g.lineTo(46,23);g.stroke()}else{g.fillStyle='#c66a9a';g.beginPath();g.arc(32,31,23,0,Math.PI*2);g.fill();g.strokeStyle='#fff';g.lineWidth=4;g.stroke();g.fillStyle='white';g.beginPath();g.arc(32,31,7,0,Math.PI*2);g.fill()}return g.getImageData(0,0,64,64)}

 let spriteCache;
 function loadSprite(){if(!spriteCache)spriteCache=Promise.all([loadJSON('assets/map/point-sprite.json'),new Promise((resolve,reject)=>{let im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src='assets/map/point-sprite.png?v='+CATALOG_REV})]).catch(e=>{spriteCache=null;throw e});return spriteCache}
 async function installIcons(map,data){
  map.addImage('fallback-marker',drawSymbol('fallback'),{pixelRatio:2});map.addImage('completed-check',drawSymbol('check'),{pixelRatio:2});
  let cats=[...data.categoryByKey.values()];
  try{const [manifest,atlas]=await loadSprite(),cell=manifest.cell,canvas=document.createElement('canvas');canvas.width=canvas.height=cell;const ctx=canvas.getContext('2d');
   for(let c of cats){let xy=manifest.icons[c.key];if(!xy)continue;ctx.clearRect(0,0,cell,cell);ctx.drawImage(atlas,xy[0],xy[1],cell,cell,0,0,cell,cell);map.addImage(c.key,ctx.getImageData(0,0,cell,cell),{pixelRatio:2})}
  }catch(e){for(let c of cats){try{if(c.icon&&!map.hasImage(c.key))map.addImage(c.key,await rasterImage(c.icon),{pixelRatio:2})}catch(e){console.warn('Map category icon unavailable:',c.key)}}}
 }
 function iconHTML(c,cls='map-category-icon'){return c?.icon?'<img class="'+cls+'" src="'+H(c.icon)+'" alt="" loading="lazy" decoding="async">':'<span class="'+cls+' map-category-dot" style="background:'+H(c?.color||'#c66a9a')+'"></span>'}
 const regionTier={county:'county',state:'state',city:'city',town:'city',subcounty:'city',subregion:'district',neighborhood:'district',landmark:'district',ocean:'district',water:'district'};
 const regionFont={county:[42,'#fafcff',5],state:[58,'#fff',6.5],city:[36,'#fff',4.5],town:[28,'#f8fafc',3.8],subcounty:[32,'#f4f8fc',4.2],subregion:[25,'#f0f5fa',3.5],neighborhood:[22,'#eef3f9',3.2],landmark:[19,'#e4ecf4',3],ocean:[32,'#d6f2ff',4],water:[21,'#caecff',3]};
 function regionAnchors(data){
  if(data.regions)return data.regions;
  const {counties,places,regionRings}=data.geoRegions;
  const rows=[...counties.map(c=>({...c,x:c.center.x,y:c.center.y,type:'county'})),...places.map(c=>({...c,rings:regionRings[c.name]||[]}))];
  data.regions=rows.map((p,i)=>({...p,nameEn:p.name,name:p.nameZh,id:'region-'+i,level:regionTier[p.type]||'district',overview:p.minZoom===.01,group:[p.type,p.minZoom,p.maxZoom].join(':')}));return data.regions
 }
 function labelImage(map,id,name,size,color,stroke){
  const c=document.createElement('canvas'),g=c.getContext('2d'),font='700 '+size+'px "Noto Sans CJK SC",sans-serif';
  g.font=font;c.width=Math.ceil(g.measureText(name).width)+24;c.height=size+24;g.font=font;g.textAlign='center';g.textBaseline='middle';g.lineJoin='round';g.strokeStyle='#101923ed';g.lineWidth=stroke;g.strokeText(name,c.width/2,c.height/2);g.fillStyle=color;g.fillText(name,c.width/2,c.height/2);map.addImage(id,g.getImageData(0,0,c.width,c.height),{pixelRatio:2});
 }
 function labelVisibility(z,lo,hi,persist){
  const v=.01*2**(.85*Math.max(-.5,z-2));let opacity=1;
  if(lo>.015)opacity=Math.min(opacity,Math.max(0,(v-.65*lo)/(.35*lo)));
  if(!persist)opacity=Math.min(opacity,Math.max(0,(1.28*hi-v)/(.46*hi)));
  return opacity;
 }
 function labelScale(z,lo,hi,persist){const v=.01*2**(.85*Math.max(-.5,z-2));return .96+.36*Math.max(0,Math.min(1,(Math.log2(Math.max(.008,v))-Math.log2(lo))/Math.max(.35,Math.log2(persist?Math.max(hi,.45):hi)-Math.log2(lo))))}
 function zoomExpression(fn){const a=['interpolate',['linear'],['zoom']];for(let z=0;z<=9.5;z+=.25)a.push(z,fn(z));return a}
 function installRegionLabels(map,data){
  const rows=regionAnchors(data),overview=rows.filter(p=>p.overview);
  for(const row of rows){const [size,color,stroke]=regionFont[row.type]||regionFont.landmark;labelImage(map,row.id,row.name,size*2,row.nature?'#78cc7a':color,stroke*2)}
  const features=rows.map(p=>({type:'Feature',geometry:{type:'Point',coordinates:xyz(p.x,p.y)},properties:{key:p.id,name:p.name,level:p.level,kind:p.type,group:p.group}}));
  map.addSource('region-labels',{type:'geojson',data:fc(features)});
  map.addSource('overview-labels',{type:'geojson',data:fc(features.filter((_,i)=>rows[i].overview))});
  // At the true fit-to-island minimum, the nine original overview labels stay visible.
  const lowSize=zoomExpression(z=>z<2?.27+.26*Math.max(0,z):labelScale(z,.01,.045,false));
  map.addLayer({id:'region-overview',source:'overview-labels',type:'symbol',maxzoom:2.5,layout:{visibility:prefs.labels?'visible':'none','icon-image':['get','key'],'icon-size':lowSize,'icon-anchor':map.getContainer().clientWidth<600?['match',['get','name'],'雷奥奈达海湾','left','center']:'center','icon-allow-overlap':true,'icon-ignore-placement':true,'icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport'}});
  const groups=new Map();for(const p of rows)if(!groups.has(p.group))groups.set(p.group,p);
  let i=0;map._regionLayers=['region-overview'];
  for(const [group,p] of groups){const persist=['neighborhood','landmark','water'].includes(p.type),id=p.type==='county'?'region-county':'region-detail-'+i++;map._regionLayers.push(id);
   map.addLayer({id,source:'region-labels',type:'symbol',minzoom:p.overview?2.5:0,filter:['==',['get','group'],group],layout:{visibility:prefs.labels?'visible':'none','icon-image':['get','key'],'icon-size':zoomExpression(z=>labelScale(z,p.minZoom,p.maxZoom,persist)),'icon-allow-overlap':true,'icon-ignore-placement':true,'icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport'},paint:{'icon-opacity':zoomExpression(z=>labelVisibility(z,p.minZoom,p.maxZoom,persist))}});
  }
  // Exact source polygons are kept as an interactive outline, never approximated from heat spots.
  map.addSource('region-outline',{type:'geojson',data:fc([])});
  map.addLayer({id:'region-outline',type:'line',source:'region-outline',paint:{'line-color':'#8dd6f5','line-width':2,'line-opacity':.85,'line-dasharray':[2,2]}});
 }
 function toggleRegionLabels(map,on){for(const id of map._regionLayers||[])map.setLayoutProperty(id,'visibility',on?'visible':'none');if(!on)map.getSource('region-outline')?.setData(fc([]))}
 function insideRing(x,y,ring){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [a,b]=ring[i],[c,d]=ring[j];if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside}return inside}
 function exactRegion(data,x,y,z){const rows=regionAnchors(data),inside=r=>r.rings?.some(ring=>insideRing(x,y,ring));if(z>=4.75){const p=rows.find(r=>['neighborhood','landmark'].includes(r.type)&&inside(r));if(p)return p}if(z>=3.65){const p=rows.find(r=>['city','town','subregion','subcounty'].includes(r.type)&&inside(r));if(p)return p}return rows.find(r=>r.type==='county'&&inside(r))}
 let streetPromise;
 function loadStreets(){if(!streetPromise)streetPromise=loadJSON('data/map/streets.json').then(d=>{const grid=new Map(),s=d.segs;for(let i=0;i<s.length;i+=6){const [x,y,a,b,,w]=s.slice(i,i+6),r=Math.max(36,w||14);for(let u=Math.floor((Math.min(x,a)-r)/128);u<=Math.floor((Math.max(x,a)+r)/128);u++)for(let v=Math.floor((Math.min(y,b)-r)/128);v<=Math.floor((Math.max(y,b)+r)/128);v++){const key=u+','+v;if(!grid.has(key))grid.set(key,[]);grid.get(key).push(i)}}return {...d,grid}}).catch(()=>null);return streetPromise}
 function nearestStreet(data,x,y,z){if(!data||z<3.6)return null;const list=data.grid.get(Math.floor(x/128)+','+Math.floor(y/128))||[],extra=z>=6.2?0:Math.min(20,(6.2-z)*7.5);let best=Infinity,name=null;for(const i of list){const [a,b,c,d,n,w]=data.segs.slice(i,i+6),dx=c-a,dy=d-b,len=dx*dx+dy*dy,t=len?Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/len)):0,dist=(x-a-t*dx)**2+(y-b-t*dy)**2;if(dist<best&&dist<=((w||14)+extra)**2){best=dist;name=data.streets[n]?.[0]}}return name}
 function regionMarkup(data){const rows=regionAnchors(data);return '<details class="map-region-list"><summary>州 › 郡 › 区域 · '+rows.length+' 个地名</summary><div class="map-region-options">'+['state','county','city','district'].map(level=>'<div><h4>'+({state:'州',county:'郡',city:'主要区域',district:'区与地标'}[level])+'</h4>'+rows.filter(r=>r.level===level).map(r=>'<button data-region-id="'+H(r.id)+'"><span>'+H(r.name)+'</span><small>'+H(r.nameEn)+'</small></button>').join('')+'</div>').join('')+'</div></details><p class="map-muted">地名与区域轮廓采用源站公开原始坐标；没有轮廓的地名仅显示原始位置。</p>'}
 // Broaden the screen-space kernel as zoom increases so hotspots scale with the map.
 function heatRadius(preview){
  return ['interpolate',['exponential',1.55],['zoom'],1.2,preview?14:18,5,preview?30:38,9.2,preview?105:144];
 }
 function heatIntensity(base){
  return ['interpolate',['linear'],['zoom'],1.2,base,5,base*.9,9.2,base*.76];
 }
 function addLayers(map,preview=false){map.addSource('points',{type:'geojson',data:fc([])});map.addSource('fixed',{type:'geojson',data:fc([])});map.addSource('reference',{type:'geojson',data:fc([])});map.addSource('samples',{type:'geojson',data:fc([])});map.addLayer({id:'sightings-heat',source:'samples',type:'heatmap',paint:{'heatmap-weight':['get','weight'],'heatmap-intensity':2.05,'heatmap-radius':heatRadius(preview),'heatmap-opacity':.94,'heatmap-color':['interpolate',['linear'],['heatmap-density'],0,'rgba(0,0,0,0)',.07,'rgba(30,105,218,.60)',.19,'#2573cd',.34,'#18bdbd',.48,'#62dd52',.67,'#ffdc36',.84,'#ff8c16',1,'#f73529']}});
  // A compact, soft-edged density kernel over equal-weight recorded locations.
  map.addLayer({id:'fixed-density',source:'reference',type:'heatmap',layout:{visibility:'none'},paint:{'heatmap-weight':['get','weight'],'heatmap-intensity':2.05,'heatmap-radius':heatRadius(preview),'heatmap-opacity':.94,'heatmap-color':['interpolate',['linear'],['heatmap-density'],0,'rgba(0,0,0,0)',.075,'rgba(32,99,218,.75)',.18,'#2564df',.33,'#11c9e8',.50,'#2ee091',.66,'#ffe04a',.84,'#ff8a1b',1,'#f73529']}});
  if(!preview)addObservationLayers(map);
  if(preview)map.addLayer({id:'points',source:'points',type:'circle',paint:{'circle-radius':['interpolate',['linear'],['zoom'],1,3,5,6,9,9],'circle-color':['get','color'],'circle-stroke-width':1.4,'circle-stroke-color':'#f8effa','circle-opacity':.88}});
  else{map.addLayer({id:'points',source:'points',type:'symbol',layout:{'icon-image':['coalesce',['image',['get','iconKey']],['image','fallback-marker']],'icon-size':['interpolate',['linear'],['zoom'],1.2,.5,3,.76,5,1.02,8.5,1.15],'icon-anchor':'bottom','icon-allow-overlap':true,'icon-ignore-placement':true,'icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport'}});
  map.addLayer({id:'completed-points',source:'points',type:'symbol',filter:['==',['get','completed'],true],layout:{'icon-image':'completed-check','icon-size':.43,'icon-offset':[10,-24],'icon-allow-overlap':true,'icon-ignore-placement':true,'icon-pitch-alignment':'viewport','icon-rotation-alignment':'viewport'}});}

  map.addLayer({id:'fixed-glow',source:'fixed',type:'circle',paint:{'circle-radius':['interpolate',['linear'],['zoom'],1,8,5,13,9,22],'circle-color':'#ffb128','circle-opacity':.28,'circle-blur':.75}});
  map.addLayer({id:'fixed-points',source:'fixed',type:'circle',paint:{'circle-radius':['interpolate',['linear'],['zoom'],1,5,5,7,9,9],'circle-color':'#ffa61c','circle-stroke-color':'#fff','circle-stroke-width':2}});
 }
 function updateMap(map,data,selected,vehicle,heatId='',all=false){if(!map.getSource('points'))return;const cset=new Set(selected),doneSet=new Set(prefs.completed),fixed=referenceFixed(data,vehicle,all),fixedIds=new Set(fixed.map(m=>String(m.id)));const hide=map.getContainer().id==='full-map-canvas'&&prefs.hideCompleted;const regular=data.catalog.markers.filter(m=>(!hide||!doneSet.has(String(m.id)))&&cset.has(m.key)&&!m.supplementalFixed&&(!vehicle||m.vehicle!==vehicle)&&!fixedIds.has(String(m.id)));map.getSource('points').setData(fc(regular.map(m=>point(m,data.categoryByKey.get(m.key),doneSet))));map.getSource('fixed').setData(fc(fixed.filter(m=>!hide||!doneSet.has(String(m.id))).map(m=>point(m,data.categoryByKey.get(m.key),doneSet))));map.getSource('reference').setData(sampleFC(uniqueReference(fixed).map(m=>({x:m.x,y:m.y,weight:1}))));const gridSamples=getSamples(data,vehicle,heatId);map.getSource('samples').setData(sampleFC(gridSamples));const maxWeight=Math.max(1,...gridSamples.map(p=>Number(p.weight)||1));map.setPaintProperty('sightings-heat','heatmap-intensity',heatIntensity(Math.max(.46,3.15/Math.sqrt(maxWeight))));updateHeatRaster(map,data,vehicle,heatId);syncObservationLayers(map,data,vehicle,heatId,all);}
 async function createMap(container,data,options){let lib=await loadLib();if(!container.isConnected)throw Error('地图容器已关闭');let map=new lib.Map({container,style:mapStyle(data.tiles,options.theme),center:options.center||xyz(-260,715),zoom:options.zoom??3.3,minZoom:options.preview||options.wideHeat?-1.2:1.2,maxZoom:9.2,maxPitch:62,pitch:options.pitch?45:0,bearing:0,attributionControl:false,dragRotate:!options.preview,pitchWithRotate:!options.preview,renderWorldCopies:!options.preview,localIdeographFontFamily:'sans-serif',maxBounds:null,antialias:true});let rec=disposables(map,container);map.addControl(new lib.AttributionControl({compact:true}),'bottom-left');return new Promise((resolve,reject)=>{let timer=setTimeout(()=>{rec.dispose();reject(Error('地图初始化超时'))},16000);map.once('load',async()=>{clearTimeout(timer);options.onBaseReady?.();try{if(!options.preview){await installIcons(map,data);installRegionLabels(map,data)}addLayers(map,!!options.preview);resolve(rec)}catch(e){rec.dispose();reject(e)}});map.once('error',e=>{if(!map.isStyleLoaded()&&!container.isConnected){clearTimeout(timer);rec.dispose();reject(e.error||e)}})})}
 function infoMarkup(data,slug,id,forceReference=false){const i=data.heatById.get(id)||data.dist[slug]||{},n=getFixed(data,slug).length;return (i.sampleCount!=null?H(i.sampleCount)+' 次目击采样统计 · ':'')+H(n)+' 处已核对固定点'+(!forceReference&&hasHeat(data,slug,id)?' · '+heatLabel(data,slug,id)+'已导入':n?' · 参考热力（固定点）':' · 暂无固定点位')}

 function pointPhotoURL(path){return photoHosting.rawBase&&photoHosting.external.has(path)?photoHosting.rawBase+path:path}
 function pointGallery(paths,kind='main'){if(!paths?.length)return '';return '<div class="point-gallery" data-gallery="'+kind+'">'+paths.map((url,i)=>'<button class="point-image-thumb" data-point-image="'+i+'" data-gallery-kind="'+kind+'" aria-label="查看点位图片 '+(i+1)+'"><img src="'+H(pointPhotoURL(url))+'" alt="点位图片 '+(i+1)+'" loading="lazy" decoding="async"></button>').join('')+'</div>'}
 function detailCard(m,data){let c=data.categoryByKey.get(m.key),done=prefs.completed.includes(String(m.id)),saved=prefs.checklist.includes(String(m.id));let completeCount=data.catalog.markers.filter(x=>x.key===m.key&&!x.supplementalFixed&&prefs.completed.includes(String(x.id))).length;let total=c?.count||0,progress=total?Math.min(100,completeCount/total*100):0;let main=m.gallery||[],supp=m.supplement;
  return '<div class="map-marker-card source-point-card"><h3 class="point-title">'+H(markerName(m,data))+'</h3><div class="point-category">'+iconHTML(c,'point-category-icon')+'<span>'+H(c?.name||'地图点位')+'</span></div><div class="point-progress"><div><span>◷ 该类型进度</span><span>'+completeCount+'/'+total+'</span></div><div class="point-progress-track"><i style="width:'+progress+'%"></i></div></div><div class="point-actions-grid"><button data-complete="'+H(m.id)+'" class="'+(done?'checked':'')+'">'+(done?'✓ 已完成':'○ 标记完成')+'</button><button data-checklist-toggle="'+H(m.id)+'" class="'+(saved?'checked':'')+'">'+(saved?'✓ 已加入清单':'☷ 加入清单')+'</button><button data-locate-point="'+H(m.id)+'">⊕ 定位点位</button><button data-share-point="'+H(m.id)+'">⋮ 分享点位</button></div>'+
  (m.description||main.length?'<section class="point-section"><h4>点位说明</h4>'+(m.description?'<p class="point-description">'+H(m.description)+'</p>':'')+pointGallery(main)+'</section>':'')+
  (m.pendingPhotoCount>0?'<p class="map-muted">另有 '+H(m.pendingPhotoCount)+' 张原始配图待同步</p>':'')+
  (supp?'<section class="point-section point-supplement">'+(supp.names?.length?'<h4 class="point-supplement-name">'+H(supp.names.join('、'))+'</h4>':'')+pointGallery(supp.gallery,'supplement')+(supp.description?'<p class="point-description">'+H(supp.description)+'</p>':'')+'</section>':'')+
  (c?.description?'<details class="point-section point-coordinates"><summary>类别说明</summary><p class="point-description">'+H(c.description)+'</p></details>':'')+(data.guideLinks?.[String(m.id)]||[]).map(g=>'<a class="map-action" href="#/'+H(g.route)+'">图鉴详情 · '+H(g.name)+'</a>').join('')+(data.propertyLinks?.[String(m.id)]?'<a class="map-action" href="#/properties/'+encodeURIComponent(data.propertyLinks[String(m.id)].slug)+'">资产详情 · '+H(data.propertyLinks[String(m.id)].name)+'</a>':'')+(data.weaponLinks?.[String(m.id)]||[]).map(w=>'<a class="map-action" href="#/weapons/'+encodeURIComponent(w.slug)+'">武器详情 · '+H(w.name)+'</a>').join('')+(m.vehicle?'<a class="map-action full-vehicle-link" href="#/vehicles/'+encodeURIComponent(m.vehicle)+'">查看载具详情 →</a>':'')+
  '<details class="point-section point-coordinates"><summary>点位坐标</summary><p>X: '+H(m.x)+' · Y: '+H(m.y)+'</p></details></div>'
 }
 function bindMarkerClicks(map,data,callback){for(let layer of ['points','fixed-points']){map.on('click',layer,e=>{let id=e.features?.[0]?.properties?.id,m=data.markerById.get(id);if(m)callback(m,e.lngLat)});map.on('mouseenter',layer,()=>map.getCanvas().style.cursor='pointer');map.on('mouseleave',layer,()=>map.getCanvas().style.cursor='')}}
 function previewHTML(slug){return '<section class="panel vehicle-map-panel" data-map-vehicle="'+H(slug)+'"><div class="heat-header"><div><h2><span class="heat-flame">♨</span> 参考热力分布</h2><span class="heat-meta">正在读取分布数据…</span></div><a class="heat-open" href="#/map?vehicle='+encodeURIComponent(slug)+'">⌖ 在全屏互动地图查看 →</a></div><div class="heat-preview"><div class="heat-map-canvas"></div><div class="heat-map-tools"><button data-theme="day">白天</button><button data-theme="night">黑夜</button><button data-fixed-density aria-label="切换热力显示" aria-pressed="false">热力</button><button data-fixed-markers aria-label="切换固定点位" aria-pressed="true">点位</button><button data-map-fit title="适配点位" aria-label="适配点位">◎</button></div><div class="heat-legend"><span class="fixed-dot"></span><span class="reference-legend-label">固定点位</span>'+referenceLegend()+'<span class="map-muted reference-legend-state"></span></div><div class="heat-spot-area"></div><div class="map-loading">正在加载地图…</div></div><div class="heat-footer"><p class="map-disclaimer">参考热力仅由本站已核对的固定点位计算，不代表随机刷新概率或实际目击分布。</p><a class="heat-observations-link" href="#/map?vehicle='+encodeURIComponent(slug)+'&collect=1">独立目击记录</a></div></section>'}
 // MapLibre will not render duplicate copies of this fictional world. At very
 // wide desktop viewports that imposes a minimum camera scale. Give unusually
 // tall north-to-south distributions extra height rather than cropping samples.
 function previewHeight(panel,fixed,samples){const frame=panel.querySelector('.heat-preview'),w=frame.clientWidth,base=innerWidth<768?300:420,pts=[...fixed,...samples];const span=pts.length?Math.max(...pts.map(p=>p.y))-Math.min(...pts.map(p=>p.y)):0;const height=Math.max(base,Math.ceil(span*w/32768+105));frame.style.height=height+'px';return w}
 function mountPreview(panel,slug){let serial=generation,started=false;let start=async()=>{if(started)return;started=true;try{const data=await loadData();if(serial!==generation||!panel.isConnected)return;if(!data.dist[slug]){panel.remove();return}const fixed=getFixed(data,slug),s=getHeatFit(data,slug),ready=hasHeat(data,slug),available=fixed.length>0;panel.querySelector('.heat-meta').textContent='('+(data.dist[slug]?.sampleCount!=null?data.dist[slug].sampleCount+' 次目击采样 · ':'')+fixed.length+' 处固定点)';const title=panel.querySelector('.heat-header h2'),disclaimer=panel.querySelector('.map-disclaimer');if(ready){title.innerHTML='<span class="heat-flame">♨</span> 刷新热力分布';disclaimer.textContent=heatRecord(data,slug).gridSize?'使用已导入的目击分布网格，权重保留原统计；网格位置不是每次目击的精确坐标。橙色点为地图固定点位。':'热力使用真实采样或已授权的透明分布图；橙色标记为已知固定点位。'}else if(!available){disclaimer.textContent='暂无此车型的已核对固定点位，不生成参考热斑；目击次数仅为非空间统计。'}else if(data.dist[slug]?.sampleCount==null){title.innerHTML='<span class="heat-flame">⌖</span> 固定刷新点位 · 参考热力'}const wide=ready&&wideHeat(data,slug,'',innerWidth<768?5500:8000);panel.classList.toggle('heat-wide-coverage',wide);let frameWidth=previewHeight(panel,fixed,s);let rec=await createMap(panel.querySelector('.heat-map-canvas'),data,{theme:prefs.theme,preview:true,zoom:3.2,wideHeat:wide});if(serial!==generation||!panel.isConnected){rec.dispose();return}let map=rec.map;panel.querySelector('.map-loading').remove();updateMap(map,data,[],slug);fit(map,fixed,s,48);if('ResizeObserver'in window){const ro=new ResizeObserver(()=>{const frame=panel.querySelector('.heat-preview');if(!frame||Math.abs(frame.clientWidth-frameWidth)<2)return;frameWidth=previewHeight(panel,fixed,s);map.resize();fit(map,fixed,s,48)});ro.observe(panel.querySelector('.heat-preview'));panel._mapResizeObserver=ro}const controls=[...panel.querySelectorAll('[data-theme]')];controls.forEach(b=>{b.classList.toggle('active',b.dataset.theme===prefs.theme);b.onclick=()=>{prefs.theme=b.dataset.theme;save();themeMap(map,prefs.theme);controls.forEach(x=>x.classList.toggle('active',x===b))}});const densityBtn=panel.querySelector('[data-fixed-density]'),markerBtn=panel.querySelector('[data-fixed-markers]');densityBtn.disabled=!ready&&!available;markerBtn.disabled=!available;if(ready)densityBtn.title='显示或隐藏导入的目击热力';else if(!available)densityBtn.title='暂无固定点位';function setDensity(){syncObservationLayers(map,data,slug,'');const active=ready?prefs.sightingHeat!==false:prefs.referenceDensity&&available,markers=prefs.referenceMarkers&&available;densityBtn.classList.toggle('active',active);densityBtn.setAttribute('aria-pressed',String(active));markerBtn.classList.toggle('active',markers);markerBtn.setAttribute('aria-pressed',String(markers));panel.querySelector('.reference-gradient').hidden=!active;panel.querySelector('.fixed-dot').hidden=!markers;panel.querySelector('.reference-legend-label').hidden=!markers;panel.querySelector('.reference-legend-state').textContent=active?(ready?heatLabel(data,slug):'参考热力'):!available&&!ready?'暂无固定点位':'热力已隐藏'}densityBtn.onclick=()=>{if(ready)prefs.sightingHeat=prefs.sightingHeat===false;else prefs.referenceDensity=!prefs.referenceDensity;save();setDensity()};markerBtn.onclick=()=>{prefs.referenceMarkers=!prefs.referenceMarkers;save();setDensity()};setDensity();const spots=heatSpots(data,slug);panel.querySelector('.heat-spot-area').innerHTML=spotMarkup(spots,true);bindSpots(panel,map,spots);panel.querySelector('[data-map-fit]').onclick=()=>fit(map,fixed,s,48);bindMarkerClicks(map,data,async(m,coord)=>{let detail=await loadPointDetail(m).catch(()=>m);if(!panel.isConnected||serial!==generation)return;new maplibregl.Popup({closeButton:true,offset:12,maxWidth:'250px'}).setLngLat(coord).setHTML('<strong>'+H(detail.name)+'</strong><p>'+H(detail.description||'固定点位')+'</p><a href="#/map?vehicle='+encodeURIComponent(slug)+'&point='+encodeURIComponent(detail.id)+'">在地图查看 →</a>').addTo(map)});const syncView=()=>{selectPreview={slug,center:map.getCenter().toArray(),zoom:map.getZoom()}};syncView();map.on('moveend',syncView)}catch(e){if(panel.isConnected){let l=panel.querySelector('.map-loading');if(l)l.textContent='地图加载失败，请刷新重试。';console.warn('Map preview:',e.message)}}};if('IntersectionObserver'in window){let io=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){io.disconnect();start()}},{rootMargin:'300px'});io.observe(panel);panel._mapObserver=io}else start()}
 const mapIcons={
  "code": "<path d=\"m18 16 4-4-4-4\"/><path d=\"m6 8-4 4 4 4\"/><path d=\"m14.5 4-5 16\"/>",
  "menu": "<path d=\"M4 6h16M4 12h16M4 18h16\"/>",
  "search": "<path d=\"m21 21-4.34-4.34\"/><circle cx=\"11\" cy=\"11\" r=\"8\"/>",
  "home": "<path d=\"m3 11 9-8 9 8M5 10v11h5v-7h4v7h5V10\"/>",
  "map": "<path d=\"M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z\"/><path d=\"M15 5.764v15\"/><path d=\"M9 3.236v15\"/>",
  "categories": "<path d=\"M3 5h.01\"/><path d=\"M3 12h.01\"/><path d=\"M3 19h.01\"/><path d=\"M8 5h13\"/><path d=\"M8 12h13\"/><path d=\"M8 19h13\"/>",
  "details": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4\"/><path d=\"M12 8h.01\"/>",
  "checklist": "<path d=\"M13 5h8\"/><path d=\"M13 12h8\"/><path d=\"M13 19h8\"/><path d=\"m3 17 2 2 4-4\"/><path d=\"m3 7 2 2 4-4\"/>",
  "sightings": "<circle cx=\"12\" cy=\"12\" r=\"8\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/><path d=\"M12 2v4M12 18v4M2 12h4m12 0h4\"/>",
  "left": "<path d=\"m15 18-6-6 6-6\"/>",
  "right": "<path d=\"m9 18 6-6-6-6\"/>",
  "down": "<path d=\"m6 9 6 6 6-6\"/>",
  "up": "<path d=\"m6 15 6-6 6 6\"/>",
  "settings": "<path d=\"M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>",
  "exit": "<path d=\"M10 4H4v16h6m4-12 4 4-4 4m-6-4h10\"/>",
  "pin": "<path d=\"M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z\"/><circle cx=\"12\" cy=\"10\" r=\"2.5\"/>",
  "layers": "<path d=\"m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5\"/>",
  "group0": "<path d=\"M10 12h4\"/><path d=\"M10 8h4\"/><path d=\"M14 21v-3a2 2 0 0 0-4 0v3\"/><path d=\"M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2\"/><path d=\"M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16\"/>",
  "group1": "<rect width=\"20\" height=\"12\" x=\"2\" y=\"6\" rx=\"2\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/><path d=\"M6 12h.01M18 12h.01\"/>",
  "group2": "<line x1=\"6\" x2=\"10\" y1=\"11\" y2=\"11\"/><line x1=\"8\" x2=\"8\" y1=\"9\" y2=\"13\"/><line x1=\"15\" x2=\"15.01\" y1=\"12\" y2=\"12\"/><line x1=\"18\" x2=\"18.01\" y1=\"10\" y2=\"10\"/><path d=\"M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z\"/>",
  "group3": "<path d=\"M10.5 3 8 9l4 13 4-13-2.5-6\"/><path d=\"M17 3a2 2 0 0 1 1.6.8l3 4a2 2 0 0 1 .013 2.382l-7.99 10.986a2 2 0 0 1-3.247 0l-7.99-10.986A2 2 0 0 1 2.4 7.8l2.998-3.997A2 2 0 0 1 7 3z\"/><path d=\"M2 9h20\"/>",
  "group4": "<rect width=\"20\" height=\"14\" x=\"2\" y=\"5\" rx=\"2\"/><line x1=\"2\" x2=\"22\" y1=\"10\" y2=\"10\"/><path d=\"M6 14h2\"/>",
  "group5": "<path d=\"M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2\"/><circle cx=\"7\" cy=\"17\" r=\"2\"/><path d=\"M9 17h6\"/><circle cx=\"17\" cy=\"17\" r=\"2\"/>",
  "group6": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><line x1=\"22\" x2=\"18\" y1=\"12\" y2=\"12\"/><line x1=\"6\" x2=\"2\" y1=\"12\" y2=\"12\"/><line x1=\"12\" x2=\"12\" y1=\"6\" y2=\"2\"/><line x1=\"12\" x2=\"12\" y1=\"22\" y2=\"18\"/>",
  "group7": "<path d=\"M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z\"/>",
  "group8": "<path d=\"M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2\"/><path d=\"M7 2v20\"/><path d=\"M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7\"/>",
  "group9": "<path d=\"M10 18v-7\"/><path d=\"M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z\"/><path d=\"M14 18v-7\"/><path d=\"M18 18v-7\"/><path d=\"M3 22h18\"/><path d=\"M6 18v-7\"/>",
  "group10": "<path d=\"M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0\"/><circle cx=\"12\" cy=\"10\" r=\"3\"/>",
  "all": "<path d=\"M18 6 7 17l-5-5\"/><path d=\"m22 10-7.5 7.5L13 16\"/>",
  "clear": "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m15 9-6 6\"/><path d=\"m9 9 6 6\"/>",
  "tools": "<path d=\"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z\"/>",
  "people": "<path d=\"M18 21a8 8 0 0 0-16 0\"/><circle cx=\"10\" cy=\"8\" r=\"5\"/><path d=\"M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3\"/>",
  "more": "<circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/><circle cx=\"5\" cy=\"12\" r=\"1\"/>"
};
 const mi=name=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(mapIcons[name]||'')+'</svg>';
 const mapTabs=[['settings','map','地图选择'],['categories','categories','类别'],['details','details','详情'],['checklist','checklist','清单']];
 const railHTML=()=>'<nav class="map-site-rail" id="map-site-rail" aria-label="地图快捷导航"><button class="map-rail-brand" id="map-rail-menu" aria-label="展开网站导航" title="展开网站导航">✦</button><div class="map-rail-main"><button id="map-rail-search" title="搜索点位" aria-label="搜索点位">'+mi('search')+'</button><a href="#/" title="返回载具数据库" aria-label="返回载具数据库">'+mi('home')+'</a><button data-rail-tab="categories" class="active" title="互动地图" aria-label="互动地图"><img src="assets/map/vi.webp" width="24" height="24" alt=""></button><button data-rail-tab="details"  title="点位详情" aria-label="点位详情">'+mi('details')+'</button><button id="map-rail-tools" title="地图工具" aria-label="地图工具">'+mi('tools')+'</button><a href="#/characters" aria-label="角色图鉴" title="角色图鉴">'+mi('people')+'</a><button data-rail-tab="checklist" title="清单和 JSON 存档" aria-label="清单和 JSON 存档">'+mi('code')+'</button><button id="map-rail-more" aria-label="更多" title="更多">'+mi('more')+'</button></div><div class="map-rail-bottom"><button data-rail-tab="settings" title="地图设置" aria-label="地图设置">'+mi('settings')+'</button><a href="#/" title="返回载具图鉴" aria-label="返回载具图鉴">'+mi('exit')+'</a></div></nav>';
 const loadingCard=`
  <div class="map-progress">
   <div class="map-progress-heading">
    ${mi('map')}<strong>3D 互动地图</strong>
    <span class="map-progress-percent" aria-hidden="true">0%</span>
   </div>
   <progress aria-label="地图加载进度" value="0"></progress>
   <div class="map-progress-status" role="status">正在准备地图…</div>
  </div>`;
 const fullHTML=()=>'<main id="main" class="full-map"><div id="full-map-canvas"></div><div class="map-loading" id="full-map-loading">'+loadingCard+'</div><aside class="map-control-panel" id="map-control-panel"><div class="map-tabstrip"><div class="map-tab-buttons">'+mapTabs.map(([t,icon,label])=>'<button data-map-tab="'+t+'" title="'+label+'">'+mi(icon)+'<span>'+label+'</span></button>').join('')+'</div><button id="map-close-panel" title="收起侧边栏" aria-label="收起侧边栏">'+mi('left')+'</button></div><div class="map-panel-content" id="map-panel-content"></div></aside><nav class="map-compact-rail" aria-label="收缩地图导航"><button id="map-open-panel" hidden aria-label="展开地图侧栏" title="展开地图侧栏">'+mi('right')+'</button>'+mapTabs.map(([t,icon,label])=>'<button data-compact-tab="'+t+'" title="'+label+'" aria-label="'+label+'">'+mi(icon)+'</button>').join('')+'</nav><div class="map-top-controls"><div class="map-navigation"><button id="map-zoom-in" aria-label="放大">+</button><button id="map-zoom-out" aria-label="缩小">−</button><button id="map-north" aria-label="回正方向">⇧</button><button id="map-home" aria-label="回到全图">◎</button><button id="map-pitch" aria-label="切换底图倾斜视角" title="倾斜视角 · 放大后显示3D地形与建筑">倾斜</button></div><div class="map-readout"><div id="map-location-name" class="map-location-name" hidden aria-label="当前地图区域"></div><div class="map-scale" id="map-scale" aria-label="游戏坐标比例尺"><span></span><i></i></div></div></div><div id="map-selection-box" class="map-selection-box" hidden></div><div id="sighting-pick-banner" class="sighting-pick-banner" hidden>点击实际目击位置（不自动保存） <button id="cancel-sighting-pick">取消</button></div><div class="map-tool-banner" id="map-route-banner" hidden><span>点击地图添加路线节点</span><button id="map-route-finish">完成</button><button id="map-route-undo-float">撤销</button></div><div class="map-coords" id="map-coords"></div><div class="map-native-notice" id="map-native-notice" hidden>底图已超过原生清晰度</div><dialog id="map-image-dialog" class="map-image-dialog"><button class="map-image-close" aria-label="关闭图片">×</button><button class="map-image-prev" aria-label="上一张">‹</button><img alt="点位大图"><button class="map-image-next" aria-label="下一张">›</button><div class="map-image-count"></div></dialog></main>';
 function prepareFullMap(params){
  const loading=document.querySelector('#full-map-loading');
  const bar=loading.querySelector('progress');
  const label=loading.querySelector('.map-progress-status');
  const percent=loading.querySelector('.map-progress-percent');
  if(matchMedia('(max-width:767px)').matches && !params.has('tab') && params.get('collect')!=='1'){
   document.querySelector('#map-control-panel').classList.add('collapsed');
   document.querySelector('#map-open-panel').hidden=false;
  }

  const data=loadData();
  const engine=loadLib();
  // Start the sprite early. installIcons handles the individual-image fallback.
  loadSprite().catch(()=>{});
  const overview=mapRequests.find(([name])=>name==='底图索引')[1].then(tiles=>preloadOverview(tiles,prefs.theme));
  const tasks=[...mapRequests,['地图引擎',engine],['全图底图',overview]];
  const pending=new Set(tasks.map(([name])=>name));
  bar.max=tasks.length+3;
  function renderProgress(){
   percent.textContent=Math.round(bar.value/bar.max*100)+'%';
   if(pending.size){
    const names=Array.from(pending).slice(0,2).join('、');
    label.textContent='正在加载'+names+'…';
   }else if(bar.value===tasks.length){
    label.textContent='正在加载当前视野的底图…';
   }else{
    if(bar.value===bar.max) label.textContent='地图已就绪';
    else if(bar.value===bar.max-1) label.textContent='正在绘制当前视野…';
    else label.textContent='正在绘制图标和地名…';
   }
  }
  function advance(){
   bar.value+=1;
   renderProgress();
  }
  renderProgress();
  const tracked=tasks.map(([name,request])=>request.then(()=>{
   pending.delete(name);
   advance();
  }));
  const ready=Promise.all([data,...tracked]);
  return {ready,advance,loading,label};
 }
 async function open(params,app){
  try{
   const latest=JSON.parse(localStorage.getItem(storeKey)||'{}');
   if(Array.isArray(latest.completed))prefs.completed=latest.completed.map(String);
   if(Array.isArray(latest.checklist))prefs.checklist=latest.checklist.map(String);
  }catch{}
  let serial=generation;document.body.classList.add('map-mode');app.innerHTML=fullHTML();document.body.insertAdjacentHTML('beforeend',railHTML());document.title='GTA 6 互动地图 · GTA6繁星库';let header=document.querySelector('#header-crumb');if(header)header.textContent='GTA 6 互动地图';try{
  const progress=prepareFullMap(params);
  const [data]=await progress.ready;
  if(serial!==generation||!document.querySelector('#full-map-canvas'))return;
  const aliases=data.catalog.aliases;
  // Reconcile browser progress only after the full current catalog has loaded.
  const activeIds=ids=>normalizePointIds(ids,aliases).filter(id=>data.markerById.has(id));
  prefs.completed=activeIds(prefs.completed);
  prefs.checklist=activeIds(prefs.checklist);
  prefs.selected=prefs.selected.map(categoryKey).filter(key=>data.categoryByKey.has(key));
  save();
  const requestedPoint=params.get('point')||'';
  let heatId=params.get('heat')||'',vehicle=params.get('vehicle')||data.heatById.get(heatId)?.vehicleSlug||'',target=Object.hasOwn(aliases,requestedPoint)?aliases[requestedPoint]:requestedPoint,selected=new Set(prefs.selected.filter(k=>data.categoryByKey.has(k))),tab=params.get('collect')==='1'?'sightings':params.get('tab')==='categories'?'categories':params.get('tab')==='settings'||params.get('vehicle')||params.get('reference')?'settings':'categories',query='',heatGroup='',heatMode=params.get('reference')?'reference':heatId||hasHeat(data,vehicle)||(!vehicle&&Object.keys(data.heatData).length)?'heat':'reference',referenceGroup='',referenceAll=params.get('reference')==='all'&&!vehicle&&!heatId,referenceOnly=params.get('reference')==='vehicle'&&!!vehicle,showOnly=false,current=null,collapsedGroups=new Set(),categoryQuery='',categoryListKey='',categoryListQuery='',categoryListPage=1,categoryOnlyPending=false;const d=tab!=='categories'&&params.get('vehicle')&&selectPreview?.slug===vehicle?selectPreview:null;for(const guideType of (params.get('type')||'').split(',').map(categoryKey))if(data.categoryByKey.has(guideType))selected.add(guideType);const directHeat=!!heatId&&tab==='categories'&&!referenceAll&&!target&&!wideHeat(data,vehicle,heatId);let rec=await createMap(document.querySelector('#full-map-canvas'),data,{theme:prefs.theme,pitch:prefs.pitch,center:d?.center,zoom:d?.zoom,onBaseReady:progress.advance});if(serial!==generation){rec.dispose();return}const map=rec.map;routeMap=map;
 let guideReady;
 const animalSlug=params.get('animal');
 if(animalSlug&&/^[a-z0-9-]+$/.test(animalSlug)){
  guideReady=loadJSON('data/map/guide-animals.json').then(records=>{
   if(serial!==generation||!records[animalSlug])return;
   const animal=records[animalSlug];
   const fixed=animal.markers.map(id=>data.markerById.get(id)).filter(Boolean);
   const hints=animal.hints||[];
   addGuideSpots(map,fixed,hints,'guide-animal');
   document.querySelector('#header-crumb').innerHTML='<a href="#/animals/'+encodeURIComponent(animalSlug)+'">'+H(animal.name)+'</a> · 已知出没地点';
   fit(map,fixed,hints,55);
  }).catch(()=>{});
 }

 let importingMesh=false,meshLoadFailed=false;
 function syncMesh3d(){
  if(map._fanxingMesh3d){if(map._fanxingMesh3d.enabled!==(prefs.mesh3d!==false))map._fanxingMesh3d.setEnabled(prefs.mesh3d!==false);return}
  if(!prefs.mesh3d||map.getZoom()<4.1||importingMesh||meshLoadFailed)return;
  importingMesh=true;
  import(new URL('assets/map/vendor/mesh-layer.mjs?v=1',MAP_ROOT()).href).then(m=>{
   if(serial!==generation||!map.getContainer().isConnected)return;
   m.attachMeshMap(map,{theme:prefs.theme,enabled:prefs.mesh3d!==false});
  }).catch(e=>{meshLoadFailed=true;console.warn('3D地形与建筑未加载，保留平面底图：',e.message)}).finally(()=>{
   importingMesh=false;
   if(serial===generation)map.triggerRepaint();
  });
 }
 map.on('zoomend',syncMesh3d);syncMesh3d();

 // At the zoom-out limit fit the geographic raster, rather than letting
 // maxBounds crop the north/south or force an excessive mobile scale.
 const overviewBounds=[xyz(-10712,-10848),xyz(5672,10656)];
 const setOverviewCamera=()=>{
  const cam=map.cameraForBounds(overviewBounds,{padding:{left:18,right:18,top:20,bottom:48},bearing:0,pitch:0});
  if(cam&&Number.isFinite(cam.zoom)){map._overviewCamera={center:cam.center,zoom:Math.max(-1.2,cam.zoom,Math.log2(map.getContainer().clientHeight/512)),pitch:0,bearing:0};if(!map._referenceOverview){map.setRenderWorldCopies(true);map.setMinZoom(map._overviewCamera.zoom)}}
 };
 setOverviewCamera();map.on('resize',setOverviewCamera);
 map.on('zoomend',()=>{const c=map._overviewCamera;if(c&&!map._referenceOverview&&map.getZoom()<=c.zoom+.015){const here=map.getCenter();if(Math.abs(here.lng-c.center.lng)>.001||map.getPitch()>.1||Math.abs(map.getBearing())>.1)map.jumpTo(c)}});
 // When the viewport is taller than the fitted image, center the island rather than the world rectangle.
 const centerOverviewDisplay=()=>{const c=map._overviewCamera,h=map.getContainer().clientHeight,w=map.getContainer().clientWidth;
  const top=!map._referenceOverview&&c&&map.getZoom()<=c.zoom+.015&&w<h*.82?Math.round(h*.29):0;
  if(Math.abs(map.getPadding().top-top)>1)map.setPadding({top,bottom:0,left:0,right:0});
 };
 map.on('zoomend',centerOverviewDisplay);map.on('resize',centerOverviewDisplay);
 const locationName=document.querySelector('#map-location-name');
 let streetData=null,streetRequested=false;
 function updateLocationName(){
  if(!prefs.labels||map.getZoom()<2.55){locationName.hidden=true;return}
  const here=map.getCenter(),g=inverse(here.lng,here.lat),z=map.getZoom(),picked=exactRegion(data,g.x,g.y,z),street=nearestStreet(streetData,g.x,g.y,z);
  const name=picked?.name||street;
  locationName.hidden=!name;if(name){locationName.replaceChildren(document.createTextNode(name));if(street&&picked){const road=document.createElement('small');road.textContent=street;locationName.append(road)}locationName.title='源站公开区域与街道坐标'}
  if(z>=3.6&&!streetRequested){streetRequested=true;loadStreets().then(d=>{if(!d||!locationName.isConnected)return;streetData=d;updateLocationName()})}
 }
 map.on('moveend',updateLocationName);updateLocationName();
const content=document.querySelector('#map-panel-content');const box=document.querySelector('#map-selection-box');const updateSelectionOffset=()=>{if(!box.hidden)box.closest('.full-map')?.style.setProperty('--selection-bottom',(box.offsetHeight+18)+'px')};map.on('resize',updateSelectionOffset);let initialVehicle=vehicle,heatSort='count-desc',heatPage=1,referenceAutoCollapsed=false;
 let sightQuery='',sightX='',sightY='',sightNote='',sightMethod='coordinate',sightConfirm=false,sightTime=localTimeInput(),sightStatus=observations?.issue||'',sightLimit=60,pickingSight=false,draftMarker=null,lastRemoved=null,pickPanelWasCollapsed=false;
 const banner=document.querySelector('#sighting-pick-banner'),controlPanel=document.querySelector('#map-control-panel'),openPanelButton=document.querySelector('#map-open-panel');
 let routeDrawing=false,toolsOpen=false,sharedRoute=false,routeStatus='',routeLabels=[];
 let routeNodes=cleanRoute(prefs.routeNodes),manualPoints=prefs.personalPoints.slice();
 const linkRoute=params.get('route');
 if(linkRoute&&linkRoute.length<4000){const tokens=linkRoute.split(';').slice(0,100).map(t=>{const [x,y]=t.split(',');return {x:Number(x),y:Number(y)}});if(tokens.length&&tokens.every(validGamePoint)){routeNodes=cleanRoute(tokens);sharedRoute=true}}
 const routeBanner=document.querySelector('#map-route-banner');
 function routeLength(){return routeNodes.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-routeNodes[i].x,p.y-routeNodes[i].y),0)}
 function routeLengthText(){return Math.round(routeLength()).toLocaleString('zh-CN')+' 游戏单位'}
 function renderPersonalLayers(){
  const coords=routeNodes.map(p=>xyz(p.x,p.y));
  map.getSource('personal-route')?.setData(fc(coords.length>1?[{type:'Feature',geometry:{type:'LineString',coordinates:coords},properties:{}}]:[]));
  map.getSource('personal-path-points')?.setData(fc(routeNodes.map((p,i)=>({type:'Feature',geometry:{type:'Point',coordinates:xyz(p.x,p.y)},properties:{index:i+1}}))));
  map.getSource('personal-markers')?.setData(fc((prefs.hidePersonal?[]:manualPoints).map(p=>({type:'Feature',geometry:{type:'Point',coordinates:xyz(p.x,p.y)},properties:{id:p.id,name:p.name}}))));
  routeLabels.forEach(m=>m.remove());routeLabels=[];
  if(prefs.routeNumbers)routeNodes.forEach((p,i)=>{const el=document.createElement('span');el.className='map-route-number';el.textContent=String(i+1);routeLabels.push(new maplibregl.Marker({element:el,anchor:'center'}).setLngLat(xyz(p.x,p.y)).addTo(map))});
  routeBanner.querySelector('span').textContent='绘制路线 · '+routeNodes.length+' 点'+(prefs.routeDistance?' · '+routeLengthText():'');
 }
 map.addSource('personal-route',{type:'geojson',data:fc([])});
 map.addLayer({id:'personal-route-outline',source:'personal-route',type:'line',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#1b2d36','line-width':7,'line-opacity':.9}});
 map.addLayer({id:'personal-route',source:'personal-route',type:'line',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#55e2c5','line-width':4}});
 map.addSource('personal-path-points',{type:'geojson',data:fc([])});
 map.addLayer({id:'personal-path-points',source:'personal-path-points',type:'circle',paint:{'circle-radius':5,'circle-color':'#39c5a7','circle-stroke-color':'white','circle-stroke-width':1.4}});
 map.addSource('personal-markers',{type:'geojson',data:fc([])});
 map.addLayer({id:'personal-markers',source:'personal-markers',type:'circle',paint:{'circle-radius':8,'circle-color':'#eb92ff','circle-stroke-color':'white','circle-stroke-width':2}});
 renderPersonalLayers();
 function savePersonal(){prefs.personalPoints=manualPoints.slice();if(!sharedRoute)prefs.routeNodes=cleanRoute(routeNodes);save();renderPersonalLayers()}
 function finishRoute(){if(!routeDrawing)return;routeDrawing=false;routeBanner.hidden=true;map.getCanvas().style.cursor='';expandMapPanel();toolsOpen=true;routeStatus='路线已保存在本机。';chooseTab('settings');requestAnimationFrame(()=>content.querySelector('#map-tools-section')?.scrollIntoView({block:'nearest'}))}
 function undoRoute(){if(routeNodes.length){routeNodes.pop();sharedRoute=false;savePersonal();if(!routeDrawing){setRoute();render()}}}
 function startRoute(){if(pickingSight)stopSightPick();routeDrawing=true;routeBanner.hidden=false;controlPanel.classList.add('collapsed');openPanelButton.hidden=false;map.getCanvas().style.cursor='crosshair';renderPersonalLayers()}
 document.querySelector('#map-route-finish').onclick=finishRoute;document.querySelector('#map-route-undo-float').onclick=undoRoute;
 map.on('click',e=>{
  if(!routeDrawing||pickingSight)return;const p=inverse(e.lngLat.lng,e.lngLat.lat);if(!validGamePoint(p))return;
  if(routeNodes.length>=100){routeBanner.querySelector('span').textContent='已达到 100 个节点';return}
  routeNodes.push(p);sharedRoute=false;savePersonal();
 });
 function mapToolsMarkup(){
  return '<details class="map-tools-section" id="map-tools-section" '+(toolsOpen?'open':'')+'><summary>'+mi('pin')+' 地图工具 <small>自定义标记 / 路线</small></summary><div class="map-tools-inner"><h3>手动创建标记点 <small>'+manualPoints.length+'/20</small></h3><p class="map-muted">仅保存在本机，不计入原始地图点位。</p><div class="map-tool-coords"><label>X 坐标<input id="manual-marker-x" type="number" min="-11008" max="10112" placeholder="X"></label><label>Y 坐标<input id="manual-marker-y" type="number" min="-9088" max="11008" placeholder="Y"></label></div><input id="manual-marker-name" type="text" maxlength="60" placeholder="标记名称（可选）"><button id="manual-marker-add" class="map-action" '+(manualPoints.length>=20?'disabled':'')+'>创建并定位</button><div class="map-personal-list">'+manualPoints.map(p=>'<div><button data-personal-locate="'+H(p.id)+'">'+H(p.name)+'<small>'+p.x+', '+p.y+'</small></button><button data-personal-remove="'+H(p.id)+'" aria-label="移除自定义点位">×</button></div>').join('')+'</div><h3>自定义路线</h3><p class="map-muted">'+routeNodes.length+' 个节点'+(prefs.routeDistance?' · '+routeLengthText():'')+'</p><div class="map-route-actions"><button id="route-start" class="map-action">开始绘制</button><button id="route-undo" '+(!routeNodes.length?'disabled':'')+'>撤销</button><button id="route-clear" '+(!routeNodes.length?'disabled':'')+'>清空</button><button id="route-share" '+(!routeNodes.length?'disabled':'')+'>分享路线</button></div><label class="map-switch">显示距离<input id="route-show-distance" type="checkbox" '+(prefs.routeDistance?'checked':'')+'></label><label class="map-switch">显示序号<input id="route-show-numbers" type="checkbox" '+(prefs.routeNumbers?'checked':'')+'></label><p class="map-muted" id="map-tool-status" role="status">'+H(routeStatus)+'</p><input id="map-route-share-link" type="text" readonly hidden aria-label="路线分享链接"></div></details>'
 }
 function bindMapTools(){
  const sec=content.querySelector('#map-tools-section');if(!sec)return;
  sec.ontoggle=()=>{toolsOpen=sec.open};
  const status=()=>content.querySelector('#map-tool-status');
  content.querySelector('#manual-marker-add').onclick=()=>{
   const x=content.querySelector('#manual-marker-x').value,y=content.querySelector('#manual-marker-y').value,p={x:Number(x),y:Number(y)};
   if(x===''||y===''||!validGamePoint(p)||manualPoints.length>=20){status().textContent='请输入有效游戏坐标（最多20个）。';return}
   const name=content.querySelector('#manual-marker-name').value.trim().slice(0,60)||'标记 '+(manualPoints.length+1);
   prefs.hidePersonal=false;manualPoints.push({...p,id:Date.now()+'-'+Math.random().toString(36).slice(2,7),name});routeStatus='已创建 '+name;savePersonal();toolsOpen=true;render();map.easeTo({center:xyz(p.x,p.y),zoom:Math.max(4.5,map.getZoom()),duration:300,offset:innerWidth>=768?[160,0]:[0,-125]});
  };
  content.querySelectorAll('[data-personal-locate]').forEach(b=>b.onclick=()=>{const p=manualPoints.find(p=>p.id===b.dataset.personalLocate);if(p)map.easeTo({center:xyz(p.x,p.y),zoom:Math.max(4.5,map.getZoom()),duration:300})});
  content.querySelectorAll('[data-personal-remove]').forEach(b=>b.onclick=()=>{manualPoints=manualPoints.filter(p=>p.id!==b.dataset.personalRemove);savePersonal();toolsOpen=true;render()});
  content.querySelector('#route-start').onclick=startRoute;content.querySelector('#route-undo').onclick=undoRoute;
  content.querySelector('#route-clear').onclick=()=>{if(!routeNodes.length||!window.confirm('清空当前自定义路线？'))return;routeNodes=[];sharedRoute=false;savePersonal();routeStatus='路线已清空';toolsOpen=true;setRoute();render()};
  content.querySelector('#route-share').onclick=async()=>{let url=new URL(location.href),hash=url.hash.split('?'),p=new URLSearchParams(hash[1]||'');p.set('route',routeNodes.map(({x,y})=>x+','+y).join(';'));url.hash='#/map?'+p;const input=content.querySelector('#map-route-share-link');input.hidden=false;input.value=url.href;try{await navigator.clipboard.writeText(url.href);status().textContent='路线链接已复制'}catch{input.select();status().textContent='请复制下方路线链接'}};
  content.querySelector('#route-show-distance').onchange=e=>{prefs.routeDistance=e.target.checked;save();renderPersonalLayers();toolsOpen=true;render()};
  content.querySelector('#route-show-numbers').onchange=e=>{prefs.routeNumbers=e.target.checked;save();renderPersonalLayers()};
 }
 function localTimeInput(){const t=new Date();return new Date(t.getTime()-t.getTimezoneOffset()*60000).toISOString().slice(0,16)}
 function validDraft(){const x=String(sightX).trim()===''?NaN:Number(sightX),y=String(sightY).trim()===''?NaN:Number(sightY);return observations?.validPoint(x,y)?{x,y}:null}
 function updateDraftMarker(){if(draftMarker){draftMarker.remove();draftMarker=null}const d=validDraft();if(!d||tab!=='sightings')return;const el=document.createElement('span');el.className='sighting-draft-marker';el.textContent='＋';el.title='尚未保存';draftMarker=new maplibregl.Marker({element:el}).setLngLat(xyz(d.x,d.y)).addTo(map)}
 function clearDraft(){sightX='';sightY='';sightNote='';sightConfirm=false;sightMethod='coordinate';sightTime=localTimeInput();updateDraftMarker()}
 function stopSightPick(){if(!pickingSight)return;pickingSight=false;banner.hidden=true;map.getCanvas().style.cursor='';if(!pickPanelWasCollapsed){controlPanel.classList.remove('collapsed');openPanelButton.hidden=true}}
 function startSightPick(){if(!vehicle||!data.vehicleBySlug.has(vehicle)||pickingSight)return;pickingSight=true;pickPanelWasCollapsed=controlPanel.classList.contains('collapsed');controlPanel.classList.add('collapsed');openPanelButton.hidden=false;banner.hidden=false;map.getCanvas().style.cursor='crosshair'}
 function fitCurrentLayer(){const mode=observationMode(vehicle);if(mode==='publisher'){if(!referenceOnly&&wideHeat(data,vehicle,heatId)&&!controlPanel.classList.contains('collapsed')){referenceAutoCollapsed=true;controlPanel.classList.add('collapsed');openPanelButton.hidden=false}fit(map,referenceFixed(data,vehicle,referenceAll),referenceOnly?[]:getHeatFit(data,vehicle,heatId),70)}else fit(map,[],observationFit(data,vehicle),70)}
 function selectSightVehicle(slug){referenceAll=false;referenceOnly=false;vehicle=data.vehicleBySlug.has(slug)?slug:'';heatId='';current=null;syncVisibleLabels();clearDraft();sightStatus='';sightLimit=60;refresh();setRoute();renderSightings()}
 function sightOptions(){const q=sightQuery.trim().toLocaleLowerCase();let opts=data.vehicles.vehicles.filter(v=>v.slug===vehicle||!q||[v.slug,v.name_display,v.name_zh,v.name_en,v.manufacturer_en,v.manufacturer_zh].some(x=>String(x||'').toLowerCase().includes(q)));return '<option value="">选择具体车型（含变体）</option>'+opts.map(v=>'<option value="'+H(v.slug)+'" '+(v.slug===vehicle?'selected':'')+'>'+H(fullVehicleName(v))+' · '+H(v.name_en||v.slug)+'</option>').join('')}
 function renderSightings(){
  if(tab!=='sightings')return;
  if(!observations){content.innerHTML='<p class="map-muted">独立记录模块暂未加载，可继续使用原始目击统计。</p>';return}
  const v=data.vehicleBySlug.get(vehicle),localRows=localFor(vehicle),publishedRows=publishedFor(data,vehicle),mode=observationMode(vehicle);
  const rows=localRows.slice().reverse().slice(0,sightLimit);
  content.innerHTML='<div class="map-panel-block sightings-block"><h3>独立目击记录（可选）</h3><p class="map-muted">原始目击次数不含可验证的位置坐标；不会根据次数虚构分布。若有实际游戏目击资料，可单独记录。固定点位也不是目击样本。</p><input id="sight-query" type="search" placeholder="搜索具体车型或变体" value="'+H(sightQuery)+'"><select id="sight-vehicle" aria-label="目击车型">'+sightOptions()+'</select><div class="sight-layer-choice"><label><input type="radio" name="sight-layer" value="publisher" '+(mode==='publisher'?'checked':'')+'> 原始统计 / 分布</label><label><input type="radio" name="sight-layer" value="published" '+(mode==='published'?'checked':'')+' '+(!v?'disabled':'')+'> 独立公开记录（青色）'+publishedRows.length+' 条</label><label><input type="radio" name="sight-layer" value="local" '+(mode==='local'?'checked':'')+' '+(!v?'disabled':'')+'> 本机自报未审核（紫色）'+localRows.length+' 条</label></div><p class="map-muted">'+(data.publishedObservationError?'独立公开记录校验失败。':publishedRows.length?'独立审核的记录，不代表原始统计。':'本站暂无该车型独立公开的真实记录。')+' 不会把三类数据相加。</p><button id="sight-fit" class="map-action" '+(!v?'disabled':'')+'>定位当前图层</button></div>'+
  '<div class="map-panel-block sightings-block"><h3>添加一次实际目击</h3><button id="sight-pick" class="map-action" '+(!v?'disabled':'')+'>⌖ 在地图上选位置</button><div class="sight-coordinate-row"><label>X<input id="sight-x" type="number" step="any" min="-11008" max="10112" placeholder="游戏 X 坐标" value="'+H(sightX)+'"></label><label>Y<input id="sight-y" type="number" step="any" min="-9088" max="11008" placeholder="游戏 Y 坐标" value="'+H(sightY)+'"></label></div><label class="sight-field">实际目击时间<input id="sight-time" type="datetime-local" value="'+H(sightTime)+'"></label><label class="sight-field">备注（可选）<input id="sight-note" type="text" maxlength="200" placeholder="例如场景、版本" value="'+H(sightNote)+'"></label><label class="sight-confirm"><input type="checkbox" id="sight-confirm" '+(sightConfirm?'checked':'')+'> 我确认这是实际游戏目击记录，而非推测位置或示例数据。</label><button id="sight-save" class="map-action sight-save" disabled>保存到本机</button></div>'+
  '<div class="map-panel-block sightings-block"><h3>本机记录 · '+localRows.length+' 条（全部车型 '+observations.count+' 条）</h3><p class="map-muted">只保存在当前浏览器，不影响图鉴、点位清单或公开统计。</p><div class="sight-export-actions"><button id="sight-json">导出 JSON</button><button id="sight-csv">导出 CSV</button><button id="sight-import">导入</button><input id="sight-file" type="file" accept=".json,.csv,application/json,text/csv" hidden></div><p class="sight-status" id="sight-status" role="status">'+H(sightStatus)+'</p>'+(lastRemoved?'<button id="sight-undo">撤销上次删除</button>':'')+
  rows.map(r=>'<div class="sight-record"><div><strong>X '+H(r.x)+' · Y '+H(r.y)+'</strong><small>'+H(new Date(r.observedAt).toLocaleString())+' · '+(r.method==='map-click'?'地图选点':'坐标输入')+'</small>'+(r.note?'<p>'+H(r.note)+'</p>':'')+'</div><button data-sight-locate="'+H(r.id)+'" aria-label="定位记录">⌖</button><button data-sight-remove="'+H(r.id)+'" aria-label="删除记录">×</button></div>').join('')+(localRows.length>rows.length?'<button id="sight-more">显示更多记录</button>':'')+'</div>';
  const find=id=>content.querySelector(id),status=(message)=>{sightStatus=message;const n=find('#sight-status');if(n)n.textContent=message};
  const confirm=find('#sight-confirm'),saveButton=find('#sight-save');
  const validate=()=>{saveButton.disabled=!v||!validDraft()||!sightConfirm||!sightTime||!Number.isFinite(Date.parse(sightTime))||!!observations.issue};
  find('#sight-query').oninput=e=>{sightQuery=e.target.value;find('#sight-vehicle').innerHTML=sightOptions()};
  find('#sight-vehicle').onchange=e=>selectSightVehicle(e.target.value);
  content.querySelectorAll('[name=sight-layer]').forEach(b=>b.onchange=()=>{if(b.checked){prefs.observationLayer=b.value;prefs.observationVehicle=vehicle;save();refresh();renderSightings()}});
  find('#sight-fit').onclick=()=>fitCurrentLayer();
  find('#sight-pick').onclick=startSightPick;
  for(let [name,set] of [['x',value=>sightX=value],['y',value=>sightY=value]])find('#sight-'+name).oninput=e=>{set(e.target.value);sightMethod='coordinate';sightConfirm=false;confirm.checked=false;updateDraftMarker();validate()};
  find('#sight-time').oninput=e=>{sightTime=e.target.value;sightConfirm=false;confirm.checked=false;validate()};
  find('#sight-note').oninput=e=>sightNote=e.target.value;
  confirm.onchange=()=>{sightConfirm=confirm.checked;validate()};validate();
  saveButton.onclick=()=>{const d=validDraft();if(!d||!v||!sightConfirm)return;try{observations.add({...d,vehicle,observedAt:new Date(sightTime).toISOString(),method:sightMethod,note:sightNote},data.vehicleBySlug);prefs.observationLayer='local';prefs.observationVehicle=vehicle;clearDraft();sightStatus='已保存实际目击（仅本机，未审核）。';refresh();renderSightings()}catch(e){status(e.message)}};
  find('#sight-json').onclick=()=>observations.exportFile('json');find('#sight-csv').onclick=()=>observations.exportFile('csv');find('#sight-import').onclick=()=>find('#sight-file').click();
  find('#sight-file').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{const res=await observations.importFile(file,data.vehicleBySlug);sightStatus='已导入 '+res.added+' 条本机记录；跳过 '+res.duplicate+' 条相同编号。';if(serial===generation){refresh();renderSightings()}}catch(err){status('导入失败：'+err.message)}};
  content.querySelectorAll('[data-sight-locate]').forEach(b=>b.onclick=()=>{const r=localRows.find(x=>x.id===b.dataset.sightLocate);if(r){prefs.observationLayer='local';prefs.observationVehicle=vehicle;refresh();fit(map,[],[r],70);renderSightings()}});
  content.querySelectorAll('[data-sight-remove]').forEach(b=>b.onclick=()=>{try{lastRemoved=observations.remove(b.dataset.sightRemove);sightStatus='已删除，可撤销。';refresh();renderSightings()}catch(e){status(e.message)}});
  if(lastRemoved)find('#sight-undo').onclick=()=>{try{observations.restore(lastRemoved);lastRemoved=null;sightStatus='已恢复上次删除。';refresh();renderSightings()}catch(e){status(e.message)}};
  if(find('#sight-more'))find('#sight-more').onclick=()=>{sightLimit+=60;renderSightings()};
 }
 document.querySelector('#cancel-sighting-pick').onclick=()=>{stopSightPick();renderSightings()};
 map.on('click',event=>{if(!pickingSight)return;const p=inverse(event.lngLat.lng,event.lngLat.lat);stopSightPick();if(!observations?.validPoint(p.x,p.y)){sightX='';sightY='';sightConfirm=false;sightStatus='该位置超出有效游戏坐标范围，没有保存。'}else{sightX=String(p.x);sightY=String(p.y);sightMethod='map-click';sightConfirm=false;sightStatus='已选择点位。确认真实游戏目击后才会保存。'}updateDraftMarker();renderSightings()});

 function setRoute(){let p=new URLSearchParams();if(vehicle)p.set('vehicle',vehicle);if(heatId)p.set('heat',heatId);if(referenceAll)p.set('reference','all');else if(referenceOnly&&vehicle)p.set('reference','vehicle');if(current)p.set('point',current.id);if(sharedRoute&&routeNodes.length)p.set('route',routeNodes.map(({x,y})=>x+','+y).join(';'));if(tab==='sightings')p.set('collect','1');else if(tab==='categories'&&vehicle)p.set('tab','categories');else if(tab==='settings'&&!vehicle&&!referenceAll)p.set('tab','settings');history.replaceState(null,'','#/map'+(p.size?'?'+p:'') )}
 function refresh(){map._referenceOnly=referenceOnly;const wide=referenceAll||!referenceOnly&&wideHeat(data,vehicle,heatId);if(!!map._referenceOverview!==wide){map._referenceOverview=wide;map.setRenderWorldCopies(!wide);map.setMinZoom(wide?-1.2:(map._overviewCamera?.zoom??1.2));map.setMaxBounds(null)}updateMap(map,data,[...selected],vehicle,heatId,referenceAll);prefs.selected=[...selected];save();renderSelection()}
 function renderSelection(){if(!vehicle&&!heatId&&!referenceAll){box.hidden=true;box.innerHTML='';return}const v=data.vehicleBySlug.get(vehicle),h=data.heatById.get(heatId);if(!v&&!h&&!referenceAll){box.hidden=true;return}const active=(referenceAvailable(data,vehicle,heatId,referenceAll,referenceOnly)&&prefs.referenceDensity)||(observationMode(vehicle)==='publisher'&&!referenceOnly&&hasHeat(data,vehicle,heatId)&&prefs.sightingHeat!==false);box.hidden=false;box.innerHTML='<div class="reference-selection-content"><strong>'+H(referenceAll?'全库固定点参考分布':h?heatName(data,h):v?.name_display||v?.name_en)+'</strong><div class="map-muted">'+(referenceAll?uniqueReference(referenceFixed(data,'',true)).length+' 处独立位置 · 参考热力（固定点）':infoMarkup(data,vehicle,heatId,referenceOnly))+'</div>'+(active?'<div class="reference-selection-legend">'+referenceLegend()+'</div>':'')+(vehicle&&observationMode(vehicle)!=='publisher'?'<div class="map-observation-status '+(observationMode(vehicle)==='local'?'local':'published')+'">'+(observationMode(vehicle)==='local'?'本机自报（紫色，未审核） '+localFor(vehicle).length+' 条':'本站独立公开（青色） '+publishedFor(data,vehicle).length+' 条')+'</div>':'')+'</div>'+(v?'<a class="map-action" href="#/vehicles/'+encodeURIComponent(vehicle)+'">载具详情</a>':'')+'<button id="clear-map-vehicle" aria-label="取消载具筛选">×</button>';updateSelectionOffset();box.querySelector('#clear-map-vehicle').onclick=()=>{stopSightPick();if(referenceAutoCollapsed){controlPanel.classList.remove('collapsed');openPanelButton.hidden=true;referenceAutoCollapsed=false}referenceAll=false;referenceOnly=false;vehicle='';heatId='';current=null;syncVisibleLabels();clearDraft();refresh();setRoute();render()}}
 function selectVehicle(slug,id='',forceReference=false){referenceAutoCollapsed=false;prefs.observationLayer='publisher';prefs.observationVehicle='';referenceAll=false;referenceOnly=forceReference;vehicle=slug;heatId=id;current=null;syncVisibleLabels();clearDraft();refresh();fitCurrentLayer();setRoute();render()}
 function selectReferenceAll(){if(!controlPanel.classList.contains('collapsed')){referenceAutoCollapsed=true;controlPanel.classList.add('collapsed');openPanelButton.hidden=false}prefs.observationLayer='publisher';prefs.observationVehicle='';referenceAll=true;referenceOnly=false;vehicle='';heatId='';current=null;syncVisibleLabels();clearDraft();refresh();fitCurrentLayer();setRoute();render()}
 function selectHeat(id){let h=data.heatById.get(id);if(h)selectVehicle(h.vehicleSlug||'',id)}
 function expandMapPanel(){controlPanel.classList.remove('collapsed');openPanelButton.hidden=true}
 function chooseTab(t){if(routeDrawing){routeDrawing=false;routeBanner.hidden=true;map.getCanvas().style.cursor=''}if(pickingSight)stopSightPick();tab=t;updateDraftMarker();document.querySelectorAll('[data-map-tab],[data-compact-tab],[data-rail-tab]').forEach(b=>{const k=b.dataset.mapTab||b.dataset.compactTab||b.dataset.railTab,active=k===t||(t==='sightings'&&k==='checklist'&&!b.dataset.railTab);b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))});content.scrollTop=0;setRoute();render()}
 function locateMarker(m){map.easeTo({center:xyz(m.x,m.y),zoom:Math.max(map.getZoom(),4.4),duration:300,offset:innerWidth>=768?[120,0]:[0,-80]})}
 function chooseMarker(m){if(!m)return;expandMapPanel();current=m;syncVisibleLabels();locateMarker(m);chooseTab('details');setRoute();const cid=String(m.id);loadPointDetail(m).then(detail=>{if(current&&String(current.id)===cid&&serial===generation){current=detail;if(tab==='details')render()}}).catch(()=>{if(current&&String(current.id)===cid&&serial===generation){current={...current,detailError:true};if(tab==='details')render()}})}

 let activeGallery=[],galleryIndex=0;const dialog=document.querySelector('#map-image-dialog');
 function showGallery(){let img=dialog.querySelector('img');img.src=pointPhotoURL(activeGallery[galleryIndex]);dialog.querySelector('.map-image-count').textContent=(galleryIndex+1)+' / '+activeGallery.length;dialog.querySelector('.map-image-prev').disabled=activeGallery.length<2;dialog.querySelector('.map-image-next').disabled=activeGallery.length<2}
 function openGallery(paths,index){if(!paths?.length)return;activeGallery=paths;galleryIndex=index;showGallery();dialog.showModal()}
 const moveGallery=d=>{if(activeGallery.length){galleryIndex=(galleryIndex+d+activeGallery.length)%activeGallery.length;showGallery()}};
 dialog.querySelector('.map-image-close').onclick=()=>dialog.close();dialog.querySelector('.map-image-prev').onclick=()=>moveGallery(-1);dialog.querySelector('.map-image-next').onclick=()=>moveGallery(1);dialog.addEventListener('keydown',e=>{if(e.key==='ArrowRight')moveGallery(1);if(e.key==='ArrowLeft')moveGallery(-1)});
 function bindCompletion(){
  content.querySelectorAll('[data-complete]').forEach(b=>b.onclick=()=>{let id=String(b.dataset.complete),old=new Set(prefs.completed);if(old.has(id))old.delete(id);else old.add(id);prefs.completed=[...old];save();syncVisibleLabels();refresh();render()});
  content.querySelectorAll('[data-checklist-toggle]').forEach(b=>b.onclick=()=>{let id=String(b.dataset.checklistToggle),old=new Set(prefs.checklist);if(old.has(id))old.delete(id);else old.add(id);prefs.checklist=[...old];save();render()});
  content.querySelectorAll('[data-locate-point]').forEach(b=>b.onclick=()=>locateMarker(current));
  content.querySelectorAll('[data-share-point]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(location.href);b.textContent='✓ 已复制链接'}catch(e){b.textContent='请复制当前网址'}});
  content.querySelectorAll('[data-point-image]').forEach(b=>b.onclick=()=>openGallery(b.dataset.galleryKind==='supplement'?current.supplement?.gallery:current.gallery,+b.dataset.pointImage));
  content.querySelectorAll('.point-gallery img').forEach(i=>i.addEventListener('error',()=>{let button=i.closest('button');if(button){button.classList.add('image-unavailable');button.disabled=true;button.textContent='图片暂未导入'}}));
 }
 function mapArchive(){
  return {
   format:'fanxing-map-progress',
   version:1,
   savedAt:new Date().toISOString(),
   completed:[...new Set(prefs.completed)],
   checklist:[...new Set(prefs.checklist)]
  };
 }
 function readArchive(raw){
  const archive=JSON.parse(raw.replace(/^\uFEFF/,''));
  if(archive?.format!=='fanxing-map-progress'||archive.version!==1)throw Error('请选择繁星库地图存档（版本 1）。');
  let skipped=0;
  const unknown=new Set();
  function markerIds(field,label){
   if(!Object.hasOwn(archive,field))throw Error('存档缺少「'+label+'」字段。');
   const values=archive[field];
   if(!Array.isArray(values)||values.some(id=>typeof id==='string'?!id.trim():!Number.isSafeInteger(id)))throw Error('「'+label+'」字段中的点位编号格式不正确。');
   return normalizePointIds(values,data.catalog.aliases).filter(id=>{
    if(data.markerById.has(id))return true;
    skipped++;
    unknown.add(id);
    return false;
   });
  }
  const completed=markerIds('completed','已完成'),checklist=markerIds('checklist','已收藏');
  if(skipped&&!completed.length&&!checklist.length)throw Error('文件中的点位在繁星库里均无对应记录。未识别编号：'+[...unknown].slice(0,5).join('、'));
  return {completed,checklist,skipped,unknown:[...unknown],migration:archive.migration};
 }
 async function migrationWrites(migration){
  if(migration===undefined)return {writes:[],message:''};
  const validList=values=>Array.isArray(values)&&values.every(id=>typeof id==='string'&&id.trim());
  if(!migration||!validList(migration.story)||!validList(migration.permanentlySold)||!validList(migration.warnings))throw Error('助手迁移资料缺少字段或格式有误。');
  const trophies=await loadJSON('data/trophies.json');
  const knownStory=new Set(trophies.chapters.flatMap(c=>c.missions.map(m=>m.id)));
  const knownVehicles=new Set(data.vehicles.vehicles.map(v=>v.slug));
  const story=[...new Set(migration.story)],sold=[...new Set(migration.permanentlySold)];
  const unknown=story.filter(id=>!knownStory.has(id)).concat(sold.filter(id=>!knownVehicles.has(id)));
  if(unknown.length)throw Error('助手迁移资料含无对应的任务或载具编号：'+unknown.slice(0,5).join('、'));
  const completionKey='fanxing-completion-v1',garageKey='fanxing-vehicle-garage-v1';
  const completion=JSON.parse(localStorage.getItem(completionKey)||'[]');
  const garage=JSON.parse(localStorage.getItem(garageKey)||'{}');
  const nextGarage={...garage};
  sold.forEach(slug=>{nextGarage[slug]={...nextGarage[slug],sold:true}});
  const writes=[];
  if(story.length)writes.push([completionKey,JSON.stringify([...new Set([...completion,...story])])]);
  if(sold.length)writes.push([garageKey,JSON.stringify(nextGarage)]);
  const warnings=migration.warnings.slice(0,10).map(message=>message.slice(0,180));
  return {writes,message:'迁移  '+story.length+' 条主线和 '+sold.length+' 条永久出售记录。'+(warnings.length?'未迁移：'+warnings.join(' '):'')};
 }
 let archiveStatus='';
 function archiveControls(){
  return '<div class="map-panel-block"><h3>地图存档</h3><p class="map-muted">存档包含已完成和已收藏的点位。导入会合并现有进度。</p><div class="map-archive-actions"><button class="map-action" id="map-archive-export">导出 JSON 文件</button><button class="map-action" id="map-archive-import">导入 JSON 文件</button><button class="map-action" id="map-archive-clear">清除进度</button></div><input type="file" id="map-archive-file" accept=".json,application/json" hidden><p class="map-muted" id="map-archive-status" role="status">'+H(archiveStatus)+'</p></div>';
 }
 function bindArchive(){
  const control=id=>content.querySelector('#map-archive-'+id);
  function report(message){
   archiveStatus=message;
   const status=control('status');
   if(status)status.textContent=message;
  }
  function apply(completed,checklist,message,extraWrites=[]){
   const next={...prefs,completed,checklist};
   const writes=[[storeKey,JSON.stringify(next)],...extraWrites];
   const previous=writes.map(([key])=>[key,localStorage.getItem(key)]);
   let applied=0;
   try{
    for(const [key,value] of writes){localStorage.setItem(key,value);applied++;}
   }catch(error){
    for(const [key,value] of previous.slice(0,applied).reverse()){
     if(value===null)localStorage.removeItem(key);
     else localStorage.setItem(key,value);
    }
    throw error;
   }
   prefs=next;
   archiveStatus=message;
   syncVisibleLabels();
   refresh();
   render();
  }
  function run(action){
   try{action()}catch(error){report(error instanceof SyntaxError?'无法读取 JSON 文件。':error.message||'操作失败，请检查浏览器的存储权限。')}
  }
  control('export').onclick=()=>run(()=>{
   const archive=mapArchive();
   const url=URL.createObjectURL(new Blob([JSON.stringify(archive,null,2)],{type:'application/json'}));
   const link=document.createElement('a');
   link.href=url;
   link.download='fanxing-map-progress-'+archive.savedAt.slice(0,10)+'.json';
   document.body.append(link);
   link.click();
   link.remove();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
   report('已生成地图存档文件。');
  });
  const fileInput=control('file');
  control('import').onclick=()=>fileInput.click();
  fileInput.onchange=async()=>{
   const file=fileInput.files[0];
   fileInput.value='';
   if(!file)return;
   if(file.size>2*1024*1024){report('存档文件超过 2 MB。');return;}
   let raw;
   try{raw=await file.text()}catch{report('无法读取存档文件。');return;}
   if(serial!==generation||tab!=='checklist')return;
   try{
    const {completed,checklist,skipped,unknown,migration}=readArchive(raw);
    const {writes,message}=await migrationWrites(migration);
    if(serial!==generation||tab!=='checklist')return;
    const mergedCompleted=[...new Set([...prefs.completed,...completed])];
    const mergedChecklist=[...new Set([...prefs.checklist,...checklist])];
    const addedCompleted=mergedCompleted.length-new Set(prefs.completed).size;
    const addedChecklist=mergedChecklist.length-new Set(prefs.checklist).size;
    apply(mergedCompleted,mergedChecklist,'已导入，新增 '+addedCompleted+' 个已完成点位和 '+addedChecklist+' 个已收藏点位。'+(skipped?'跳过 '+skipped+' 条未匹配记录，点位编号：'+unknown.slice(0,5).join('、')+'。':'')+message,writes);
   }catch(error){
    if(serial===generation&&tab==='checklist')report(error instanceof SyntaxError?'无法读取 JSON 文件。':error.message||'导入失败。');
   }
  };
  control('clear').onclick=()=>run(()=>{
   if(!prefs.completed.length&&!prefs.checklist.length){report('当前没有需要清除的点位进度。');return;}
   if(confirm('清除地图上的已完成和已收藏记录？如需备份，请先取消并导出 JSON 文件。')){
    apply([],[],'已清除当前地图进度。');
   }
  });
 }
 function render(){if(tab==='sightings'){renderSightings();return}if(tab==='settings'){const count=data.catalog.meta.catalogMarkerCount||data.catalog.meta.markerCount;content.innerHTML='<div class="map-panel-block map-local-summary"><span>点位进度保存在当前浏览器</span><button class="map-action" id="map-observation-entry">独立目击</button></div><div class="map-panel-block"><span class="map-panel-caption">1）选择地图范围</span><div class="map-game-choice map-game-selected"><strong>GTA VI</strong><small>雷奥奈达州</small><span>✓</span></div></div><div class="map-panel-block"><span class="map-panel-caption">2）选择底图风格</span><div class="map-theme-buttons"><button data-full-theme="day" class="'+(prefs.theme==='day'?'active':'')+'">▧ 白天地图</button><button data-full-theme="night" class="'+(prefs.theme==='night'?'active':'')+'">▧ 夜间地图</button></div><label class="map-switch"><span>3D 地形与建筑 <small>放大后按需加载</small></span><input type="checkbox" id="mesh3d-toggle" '+(prefs.mesh3d?'checked':'')+'></label><label class="map-switch">立体倾斜视角 <input type="checkbox" id="pitch-toggle" '+(prefs.pitch?'checked':'')+'></label><label class="map-switch"><span>放大自动倾斜 <small>相机视角</small></span><input type="checkbox" id="auto-tilt-toggle" '+(prefs.autoTilt?'checked':'')+'></label><label class="map-switch"><span>点位名称 <small>高倍显示</small></span><input type="checkbox" id="point-name-toggle" '+(prefs.pointLabels?'checked':'')+'></label><label class="map-switch">显示目击热力 <input type="checkbox" id="sighting-heat-toggle" '+(prefs.sightingHeat!==false&&!referenceOnly&&hasHeat(data,vehicle,heatId)&&observationMode(vehicle)==='publisher'?'checked':'')+' '+(referenceOnly||!hasHeat(data,vehicle,heatId)||observationMode(vehicle)!=='publisher'?'disabled':'')+'></label><label class="map-switch">参考热力（固定点密度） <input type="checkbox" id="fixed-density-toggle" '+(prefs.referenceDensity&&referenceAvailable(data,vehicle,heatId,referenceAll,referenceOnly)?'checked':'')+' '+(!referenceAvailable(data,vehicle,heatId,referenceAll,referenceOnly)?'disabled':'')+'></label><label class="map-switch">显示固定点位 <input type="checkbox" id="fixed-markers-toggle" '+((referenceAll?prefs.referenceOverviewMarkers:prefs.referenceMarkers)&&referenceFixed(data,vehicle,referenceAll).length?'checked':'')+' '+(!referenceFixed(data,vehicle,referenceAll).length?'disabled':'')+'></label><label class="map-switch">地图地名 <input type="checkbox" id="region-label-toggle" '+(prefs.labels?'checked':'')+'></label><p class="map-muted">立体视角为底图相机倾斜；真实建筑、高程及县域边界资源尚未导入。</p></div><div class="map-panel-block"><span class="map-panel-caption">3）游戏区域</span><div class="map-info-row">雷奥奈达州 <small>Leonida</small></div><p class="map-muted">'+H(count)+' 个点位 · '+H(data.catalog.meta.categoryCount)+' 个类别</p>'+regionMarkup(data)+'</div><div class="map-panel-block map-state-summary"><h3>当前地图信息</h3><dl><dt>当前地图</dt><dd>GTA6 雷奥奈达州</dd><dt>底图样式</dt><dd>'+ (prefs.theme==='day'?'白天地图':'夜间地图') +'</dd><dt>坐标范围</dt><dd>X: −11008 ~ 10112<br>Y: −9088 ~ 11008</dd><dt>地图尺寸</dt><dd>32768 × 32768</dd><dt>已显示类别</dt><dd>'+selected.size+'</dd><dt>鼠标位置</dt><dd id="map-state-coordinates">—</dd><dt>比例尺</dt><dd id="map-state-scale">—</dd></dl><button class="map-action" id="map-measure-route">测量距离 / 绘制路线</button></div>'+mapToolsMarkup()+'<div class="map-panel-block"><span class="map-panel-caption">4）载具刷新分布</span>'+(!referenceOnly&&observationMode(vehicle)==='publisher'?spotMarkup(heatSpots(data,vehicle,heatId)):'')+'<div class="map-theme-buttons heat-catalog-tabs"><button data-heat-mode="reference" class="'+(heatMode==='reference'?'active':'')+'">参考热力</button><button data-heat-mode="heat" class="'+(heatMode==='heat'?'active':'')+'">目击热力 ('+data.heatIndex.entries.length+')</button><button data-heat-mode="all" class="'+(heatMode==='all'?'active':'')+'">全部图鉴</button></div>'+(heatMode==='reference'?'<div class="reference-panel-summary"><p class="map-muted">只使用已核对的固定位置，位置等权；不代表实际目击或刷新概率。'+referenceLegend()+'</p><button id="map-reference-all" class="map-action '+(referenceAll?'active':'')+'">查看全库参考分布 · '+uniqueReference(referenceFixed(data,'',true)).length+' 处</button><select id="map-reference-group" aria-label="参考热力载具类别"><option value="">全部载具类别</option>'+[...new Set(data.vehicles.vehicles.filter(v=>getFixed(data,v.slug).length).map(v=>v.category_zh||v.category_en))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'zh-CN')).map(c=>'<option value="'+H(c)+'" '+(referenceGroup===c?'selected':'')+'>'+H(c)+'</option>').join('')+'</select></div>':'')+(heatMode==='heat'?'<select id="map-heat-group" aria-label="载具热力类型"><option value="">全部类型</option>'+data.heatIndex.groups.map(g=>'<option value="'+H(g.id)+'" '+(heatGroup===g.id?'selected':'')+'>'+H(heatGroupZh[g.id]||g.name)+'</option>').join('')+'</select>':'')+''+(heatMode==='heat'?'<div class="heat-frequency-control"><label>目击次数排行（非空间统计）<select id="heat-frequency-sort"><option value="count-desc" '+(heatSort==='count-desc'?'selected':'')+'>次数从高到低</option><option value="count-asc" '+(heatSort==='count-asc'?'selected':'')+'>次数从低到高</option><option value="catalog" '+(heatSort==='catalog'?'selected':'')+'>原目录顺序</option></select></label><p class="map-muted">次数排序依据原始目击统计；空间分布使用已导入的带权重网格，二者不混淆。</p></div>':'')+'<input id="map-vehicle-search" type="search" placeholder="搜索载具名称..." value="'+H(query)+'"><div id="map-vehicle-results"></div></div><p class="map-muted">原生底图至 '+H(data.tiles.maxNativeZoom)+' 级（7–8 级按需加载；网络异常时使用本地 6 级底图）。<br>目击目录：'+H(data.heatIndex.meta.totalReportedSamples)+' 次已记录统计；'+Object.keys(data.heatData).length+' 项空间分布已导入。</p>';bindMapTools();content.querySelector('#map-measure-route').onclick=()=>{toolsOpen=true;startRoute()};const ss=content.querySelector('#map-state-scale');if(ss)ss.textContent=document.querySelector('#map-scale span')?.textContent||'—';content.querySelector('#map-observation-entry').onclick=()=>chooseTab('sightings');content.querySelectorAll('[data-full-theme]').forEach(b=>b.onclick=()=>{prefs.theme=b.dataset.fullTheme;save();themeMap(map,prefs.theme);render()});content.querySelector('#mesh3d-toggle').onchange=e=>{prefs.mesh3d=e.target.checked;save();if(e.target.checked)meshLoadFailed=false;syncMesh3d()};content.querySelector('#pitch-toggle').onchange=e=>{prefs.autoTilt=false;setPitch(e.target.checked);const a=content.querySelector('#auto-tilt-toggle');if(a)a.checked=false};content.querySelector('#auto-tilt-toggle').onchange=e=>{prefs.autoTilt=e.target.checked;save();if(prefs.autoTilt)setPitch(map.getZoom()>=5.5)};content.querySelector('#point-name-toggle').onchange=e=>{prefs.pointLabels=e.target.checked;save();syncVisibleLabels()};content.querySelector('#region-label-toggle').onchange=e=>{prefs.labels=e.target.checked;save();toggleRegionLabels(map,prefs.labels);updateLocationName()};content.querySelectorAll('[data-region-id]').forEach(b=>b.onclick=()=>{const p=regionAnchors(data).find(p=>p.id===b.dataset.regionId);if(p){const rings=p.rings||[];map.getSource('region-outline')?.setData(fc(rings.map(r=>({type:'Feature',geometry:{type:'LineString',coordinates:[...r,r[0]].map(([x,y])=>xyz(x,y))},properties:{}}))));if(rings.length){const pts=rings.flat().map(([x,y])=>({x,y}));fit(map,[],pts,60)}else fit(map,[],[p],60)}});content.querySelector('#sighting-heat-toggle').onchange=e=>{prefs.sightingHeat=e.target.checked;save();syncObservationLayers(map,data,vehicle,heatId,referenceAll);renderSelection()};bindSpots(content,map,heatSpots(data,vehicle,heatId));content.querySelector('#fixed-density-toggle').onchange=e=>{prefs.referenceDensity=e.target.checked;save();syncObservationLayers(map,data,vehicle,heatId,referenceAll);renderSelection()};content.querySelector('#fixed-markers-toggle').onchange=e=>{if(referenceAll)prefs.referenceOverviewMarkers=e.target.checked;else prefs.referenceMarkers=e.target.checked;save();syncObservationLayers(map,data,vehicle,heatId,referenceAll)};let refGroup=content.querySelector('#map-reference-group');if(refGroup)refGroup.onchange=()=>{referenceGroup=refGroup.value;heatPage=1;drawVehicles()};let allRef=content.querySelector('#map-reference-all');if(allRef)allRef.onclick=selectReferenceAll;let input=content.querySelector('#map-vehicle-search');input.oninput=()=>{query=input.value;heatPage=1;drawVehicles()};content.querySelectorAll('[data-heat-mode]').forEach(b=>b.onclick=()=>{heatMode=b.dataset.heatMode;query='';heatGroup='';referenceGroup='';heatPage=1;render()});let group=content.querySelector('#map-heat-group');if(group)group.onchange=()=>{heatGroup=group.value;heatPage=1;drawVehicles()};let order=content.querySelector('#heat-frequency-sort');if(order)order.onchange=()=>{heatSort=order.value;heatPage=1;drawVehicles()};drawVehicles();}
 else if(tab==='categories'){renderCategoryPanel()}
 else if(tab==='details'){content.innerHTML=current?(current.detailLoaded?detailCard(current,data):'<div class="source-point-card"><h3>'+H(current.name)+'</h3><p class="map-muted">'+(current.detailError?'点位详情加载失败，请重新点击点位。':'正在加载点位详情…')+'</p></div>'):'<p class="map-muted">点击地图上的点位，查看详细信息。</p>';bindCompletion()}
 else {let savedSet=new Set(prefs.checklist),completedSet=new Set(prefs.completed),historyRows=data.catalog.markers,saved=historyRows.filter(m=>savedSet.has(String(m.id))),completed=historyRows.filter(m=>completedSet.has(String(m.id))&&!savedSet.has(String(m.id)));let rows=list=>list.map(m=>'<button class="map-check-row" data-check-id="'+H(m.id)+'">'+(completedSet.has(String(m.id))?'✓ ':'○ ')+H(m.name)+'</button>').join('');content.innerHTML='<div class="map-panel-block map-checklist-overview"><h3>我的地图清单</h3><p class="map-muted">进度保存在当前设备。</p><div class="map-checklist-stats"><span><b>'+completedSet.size+'</b> 已完成</span><span><b>'+saved.length+'</b> 待查看清单</span></div><label class="map-switch">隐藏地图上已完成点位 <input type="checkbox" id="hide-completed-points" '+(prefs.hideCompleted?'checked':'')+'></label><button id="checklist-observation-entry" class="map-action">独立目击记录</button></div>'+archiveControls()+'<h3 class="map-section-title">已收藏点位</h3>'+rows(saved)+'<div class="map-panel-block"><h3>已完成点位 '+completedSet.size+'</h3></div>'+rows(completed);bindArchive();content.querySelector('#hide-completed-points').onchange=e=>{hideDone(e.target.checked)};content.querySelector('#checklist-observation-entry').onclick=()=>chooseTab('sightings');content.querySelectorAll('[data-check-id]').forEach(b=>b.onclick=()=>chooseMarker(data.markerById.get(b.dataset.checkId)))}}
 function drawVehicles(){
  const q=query.toLowerCase().trim(),sub=content.querySelector('#map-vehicle-results');if(!sub)return;
  let rows=[],renderRow,summary='';
  if(heatMode==='reference'){
   rows=data.vehicles.vehicles.map(v=>({v,n:getFixed(data,v.slug).length})).filter(({v,n})=>n&&(!referenceGroup||(v.category_zh||v.category_en)===referenceGroup)&&(!q||[fullVehicleName(v),v.name_display,v.name_en,v.manufacturer_en,v.manufacturer_zh,v.slug].some(x=>String(x||'').toLowerCase().includes(q)))).sort((a,b)=>b.n-a.n||fullVehicleName(a.v).localeCompare(fullVehicleName(b.v),'zh-CN'));
   summary='款 · 已核对固定点位';
   renderRow=({v,n})=>'<button class="map-vehicle-row '+(vehicle===v.slug&&!referenceAll?'active':'')+'" data-vehicle="'+H(v.slug)+'"><span>'+H(fullVehicleName(v))+'<small>'+H(v.name_en)+'</small></span><b>'+n+' 处</b></button>';
  }else if(heatMode==='heat'){
   rows=data.heatIndex.entries.filter(h=>(!heatGroup||h.group===heatGroup)&&(!q||[h.nameEn,h.nameZh,heatName(data,h),h.vehicleSlug,h.heatId].some(v=>String(v||'').toLowerCase().includes(q))));
   if(heatSort!=='catalog')rows.sort((a,b)=>heatSort==='count-desc'?b.sampleCount-a.sampleCount:a.sampleCount-b.sampleCount);
   const max=Math.max(1,...rows.map(h=>Number(h.sampleCount)||0));summary='项 · 目击次数 / 空间分布';
   renderRow=h=>'<button class="map-vehicle-row '+(!referenceOnly&&(heatId===h.heatId||!heatId&&vehicle&&h.vehicleSlug===vehicle)?'active':'')+'" data-heat="'+H(h.heatId)+'"><span>'+H(heatName(data,h))+'<small>'+H(h.nameEn)+' · '+(hasHeat(data,h.vehicleSlug,h.heatId)?heatLabel(data,h.vehicleSlug,h.heatId):getFixed(data,h.vehicleSlug).length?getFixed(data,h.vehicleSlug).length+' 处固定点 · 参考热力':'暂无固定点位')+'</small><i class="heat-frequency-bar"><span style="width:'+Math.max(0,Math.min(100,100*(Number(h.sampleCount)||0)/max))+'%"></span></i></span><b>'+H(h.sampleCount)+'</b></button>';
  }else{
   rows=data.vehicles.vehicles.filter(v=>!q||[v.name_display,v.name_en,v.manufacturer_en,v.manufacturer_zh,v.slug].some(s=>String(s||'').toLowerCase().includes(q)));
   summary='款 · 全部图鉴';
   renderRow=v=>'<button class="map-vehicle-row '+(vehicle===v.slug?'active':'')+'" data-vehicle="'+H(v.slug)+'"><span>'+H(v.name_display||v.name_en)+'<small>'+H(v.name_en)+'</small></span><b>'+getFixed(data,v.slug).length+'</b></button>';
  }
  const total=Math.max(1,Math.ceil(rows.length/8));heatPage=Math.min(total,Math.max(1,heatPage));
  sub.innerHTML='<p class="map-muted map-vehicle-result-summary">'+rows.length+' '+summary+'</p>'+rows.slice((heatPage-1)*8,heatPage*8).map(renderRow).join('')+(rows.length?'':'<p class="map-muted">未找到匹配载具。</p>')+'<div class="map-list-pagination"><button id="map-vehicle-prev" '+(heatPage===1?'disabled':'')+'>上一页</button><span>'+heatPage+' / '+total+'</span><button id="map-vehicle-next" '+(heatPage===total?'disabled':'')+'>下一页</button></div>';
  sub.querySelectorAll('[data-heat]').forEach(b=>b.onclick=()=>selectHeat(b.dataset.heat));
  sub.querySelectorAll('[data-vehicle]').forEach(b=>b.onclick=()=>selectVehicle(b.dataset.vehicle,'',heatMode==='reference'));
  sub.querySelector('#map-vehicle-prev').onclick=()=>{heatPage--;drawVehicles()};
  sub.querySelector('#map-vehicle-next').onclick=()=>{heatPage++;drawVehicles()};
 }
 function categoryMeta(c,count){
  const icon=c.sprite?'<span aria-hidden="true" class="map-category-icon category-sprite" style="background-position:'+c.sprite[0]+'px '+c.sprite[1]+'px"></span>':iconHTML(c);
  const badges=(c.robbery?'<span class="category-heist" title="可抢劫点位" aria-label="可抢劫">H</span>':'')+
   (c.platinum?'<span class="category-platinum" title="100% 完成度所需内容"><img src="assets/map/platinum.png" alt="100% 完成度所需"></span>':'');
  return icon+'<small>'+(c.canCount?count+'/':'')+c.count+'</small><span class="category-badges">'+badges+'</span>';
 }
 function hideDone(enabled){
  prefs.hideCompleted=enabled;
  syncVisibleLabels();
  refresh();
 }
 function renderCategoryPanel(){
  if(categoryListKey){renderCategoryList();return}
  content.innerHTML='<div class="map-category-head"><div class="map-search-wrap">'+mi('search')+'<input id="map-category-search" type="search" aria-label="搜索分类或点位名称" placeholder="搜索分类或点位名称..." value="'+H(categoryQuery)+'"></div><div class="map-category-actions"><button id="show-all-categories">'+mi('all')+' 显示全部</button><button id="toggle-done" aria-pressed="'+!!prefs.hideCompleted+'"><span class="hide-done-check" aria-hidden="true"></span>隐藏已完成</button><button id="hide-all-categories">'+mi('clear')+'<span>清除全部 (<span id="map-selected-count">'+selected.size+'</span>)</span></button></div></div><div id="map-category-list"></div>';
  content.querySelector('#map-category-search').oninput=e=>{categoryQuery=e.target.value;drawCategories(categoryQuery)};
  content.querySelector('#toggle-done').onclick=e=>{
   hideDone(!prefs.hideCompleted);
   e.currentTarget.setAttribute('aria-pressed',String(prefs.hideCompleted));
  };
  content.querySelector('#show-all-categories').onclick=()=>{selected=new Set(data.categoryByKey.keys());refresh();drawCategories(categoryQuery)};
  content.querySelector('#hide-all-categories').onclick=()=>{selected.clear();refresh();drawCategories(categoryQuery)};
  drawCategories(categoryQuery);
 }
 function showCategoryList(key){categoryListKey=key;categoryListQuery='';categoryListPage=1;categoryOnlyPending=false;content.scrollTop=0;renderCategoryList()}
 function renderCategoryList(){
  const c=data.categoryByKey.get(categoryListKey);if(!c){categoryListKey='';renderCategoryPanel();return}
  const all=data.catalog.markers.filter(m=>m.key===c.key&&!m.supplementalFixed),done=new Set(prefs.completed),q=categoryListQuery.trim().toLowerCase(),n=all.filter(m=>done.has(String(m.id))).length;
  const filtered=all.filter(m=>(!categoryOnlyPending||!done.has(String(m.id)))&&(!q||[m.name,m.en,m.id].some(x=>String(x||'').toLowerCase().includes(q))));
  const total=Math.max(1,Math.ceil(filtered.length/30));categoryListPage=Math.min(total,categoryListPage);
  content.innerHTML='<div class="category-list-heading"><button id="category-list-back" aria-label="返回分类">'+mi('left')+'</button><div>'+iconHTML(c)+'<strong>'+H(c.name)+'</strong><small>'+n+' / '+all.length+' 已完成</small></div><button id="category-list-visible" aria-pressed="'+selected.has(c.key)+'">'+(selected.has(c.key)?'隐藏':'显示')+'</button></div><div class="map-search-wrap">'+mi('search')+'<input id="category-point-search" type="search" placeholder="搜索本类点位..." value="'+H(categoryListQuery)+'"></div><label class="map-list-filter"><input type="checkbox" id="category-pending-only" '+(categoryOnlyPending?'checked':'')+'> 仅显示未完成</label><div class="category-point-list">'+filtered.slice((categoryListPage-1)*30,categoryListPage*30).map(m=>'<button class="map-check-row" data-category-point="'+H(m.id)+'">'+iconHTML(c)+'<span>'+H(markerName(m,data))+'<small>'+H(m.en||m.id)+'</small></span><i>'+(done.has(String(m.id))?'✓':'›')+'</i></button>').join('')+(filtered.length?'':'<p class="map-muted">没有匹配的点位</p>')+'</div><div class="map-list-pagination"><button id="category-prev" '+(categoryListPage===1?'disabled':'')+'>上一页</button><span>'+categoryListPage+' / '+total+'</span><button id="category-next" '+(categoryListPage===total?'disabled':'')+'>下一页</button></div>';
  content.querySelector('#category-list-back').onclick=()=>{categoryListKey='';renderCategoryPanel()};
  content.querySelector('#category-list-visible').onclick=()=>{if(selected.has(c.key))selected.delete(c.key);else selected.add(c.key);refresh();renderCategoryList()};
  content.querySelector('#category-pending-only').onchange=e=>{categoryOnlyPending=e.target.checked;categoryListPage=1;renderCategoryList()};
  content.querySelector('#category-point-search').oninput=e=>{const cursor=e.target.selectionStart;categoryListQuery=e.target.value;categoryListPage=1;renderCategoryList();const input=content.querySelector('#category-point-search');input.focus();try{input.setSelectionRange(cursor,cursor)}catch{}};
  content.querySelectorAll('[data-category-point]').forEach(b=>b.onclick=()=>{const m=data.markerById.get(b.dataset.categoryPoint);selected.add(c.key);refresh();chooseMarker(m)});
  content.querySelector('#category-prev').onclick=()=>{categoryListPage--;renderCategoryList();content.scrollTop=0};content.querySelector('#category-next').onclick=()=>{categoryListPage++;renderCategoryList();content.scrollTop=0};
 }
 function drawCategories(q){
  const selectionCount=content.querySelector('#map-selected-count');if(selectionCount){selectionCount.textContent=selected.size;selectionCount.closest('button').disabled=!selected.size}
  let el=content.querySelector('#map-category-list'),filter=q.trim().toLowerCase(),counts=new Map(),done=new Set(prefs.completed);
  for(let m of data.catalog.markers)if(!m.supplementalFixed&&done.has(String(m.id)))counts.set(m.key,(counts.get(m.key)||0)+1);
  const hits=filter?data.catalog.markers.filter(m=>!m.supplementalFixed&&[m.name,m.en,m.id].some(v=>String(v||'').toLowerCase().includes(filter))).slice(0,30):[];
  const result=hits.length?'<div class="map-point-search-results"><h3>匹配点位</h3>'+hits.map(m=>'<button class="map-check-row" data-find-point="'+H(m.id)+'">⌖ '+H(m.name)+'</button>').join('')+'</div>':'';
  el.innerHTML=result+data.catalog.groups.map(g=>{
   let cs=g.categories.filter(c=>!filter||(g.name+c.name).toLowerCase().includes(filter)),collapsed=!filter&&collapsedGroups.has(g.name);
   return cs.length?'<div class="map-category-group"><div class="map-group-heading"><h3>'+mi(g.symbol||'layers')+H(g.name)+'</h3><input type="checkbox" data-group-select="'+H(g.name)+'" aria-label="选择'+H(g.name)+'全部类别" '+(cs.every(c=>selected.has(c.key))?'checked':'')+'><button class="map-group-toggle" data-group-toggle="'+H(g.name)+'" aria-label="展开或收起'+H(g.name)+'">'+mi(collapsed?'right':'down')+'</button></div><div class="map-category-grid" '+(collapsed?'hidden':'')+'>'+cs.map(c=>'<div class="map-type-item '+(selected.has(c.key)?'active':'')+'"><label class="map-category-row"><span class="map-category-title">'+H(c.name)+'</span><span class="map-category-sub">'+categoryMeta(c,counts.get(c.key)||0)+'</span><input type="checkbox" data-category="'+H(c.key)+'" aria-label="显示'+H(c.name)+'" '+(selected.has(c.key)?'checked':'')+'></label><button class="map-category-drill" data-category-list="'+H(c.key)+'" title="查看'+H(c.name)+'点位列表" aria-label="查看'+H(c.name)+'点位列表">'+mi('right')+'</button></div>').join('')+'</div></div>':''
  }).join('');
  // Personal pins belong to this device and stay outside the catalog totals.
  if(!filter||'用户标记点我的标记点'.includes(filter)||manualPoints.some(p=>p.name.toLowerCase().includes(filter))){
   const closed=collapsedGroups.has('用户标记点'),checked=prefs.hidePersonal?'':'checked';
   el.insertAdjacentHTML('beforeend',`<div class="map-category-group">
    <div class="map-group-heading"><h3>${mi('group10')}用户标记点</h3>
    <input type="checkbox" data-personal-toggle aria-label="选择用户标记点" ${checked}>
    <button class="map-group-toggle" data-group-toggle="用户标记点" aria-label="展开或收起用户标记点">${mi(closed?'right':'down')}</button></div>
    <div class="map-category-grid" ${closed?'hidden':''}>
     <div class="map-type-item ${checked?'active':''}"><label class="map-category-row">
      <span class="map-category-title">我的标记点</span>
      <span class="map-category-sub">${mi('group10')}<small>${manualPoints.length}</small></span>
      <input type="checkbox" data-personal-toggle aria-label="显示我的标记点" ${checked}></label>
      <button class="map-category-drill" id="open-personal" aria-label="管理我的标记点">${mi('right')}</button>
     </div></div></div>`);
   el.querySelectorAll('[data-personal-toggle]').forEach(b=>b.onchange=()=>{
    prefs.hidePersonal=!b.checked;save();renderPersonalLayers();drawCategories(q);
   });
   el.querySelector('#open-personal').onclick=openPersonalTools;
  }
  function groupState(){el.querySelectorAll('[data-group-select]').forEach(b=>{const g=data.catalog.groups.find(g=>g.name===b.dataset.groupSelect),cs=g.categories.filter(c=>!filter||(g.name+c.name).toLowerCase().includes(filter)),on=cs.filter(c=>selected.has(c.key)).length;b.checked=on===cs.length;b.indeterminate=on>0&&on<cs.length})}
  groupState();
  el.querySelectorAll('[data-category]').forEach(b=>b.onchange=()=>{if(b.checked)selected.add(b.dataset.category);else selected.delete(b.dataset.category);b.closest('.map-type-item').classList.toggle('active',b.checked);refresh();groupState();const n=content.querySelector('#map-selected-count');if(n){n.textContent=selected.size;n.closest('button').disabled=!selected.size}});
  el.querySelectorAll('[data-category-list]').forEach(b=>b.onclick=()=>showCategoryList(b.dataset.categoryList));
  el.querySelectorAll('[data-group-toggle]').forEach(b=>b.onclick=()=>{let g=b.dataset.groupToggle;if(collapsedGroups.has(g))collapsedGroups.delete(g);else collapsedGroups.add(g);drawCategories(q)});
  el.querySelectorAll('[data-group-select]').forEach(b=>b.onchange=()=>{let group=data.catalog.groups.find(g=>g.name===b.dataset.groupSelect);for(let c of group?.categories||[]){if(filter&&!(group.name+c.name).toLowerCase().includes(filter))continue;if(b.checked)selected.add(c.key);else selected.delete(c.key)}refresh();drawCategories(q)});
  el.querySelectorAll('[data-find-point]').forEach(b=>b.onclick=()=>{let m=data.markerById.get(b.dataset.findPoint);selected.add(m.key);refresh();chooseMarker(m)});
 }
 const visiblePointLabels=new Map();
 function syncVisibleLabels(){
  const visible=new Map();
  if(prefs.pointLabels&&map.getZoom()>=5.6&&map.getLayer('points')){
   const features=map.queryRenderedFeatures({layers:['points','fixed-points'].filter(id=>map.getLayer(id)&&map.getLayoutProperty(id,'visibility')!=='none')});
   for(const f of features){const id=String(f.properties?.id||'');if(!id||visible.has(id)||(prefs.hideCompleted&&prefs.completed.includes(id)))continue;visible.set(id,f);if(visible.size>=80)break}
  }
  // Keep the selected name available even below the normal label zoom.
  const active=current&&String(current.id);
  if(active&&!(prefs.hideCompleted&&prefs.completed.includes(active))){
   visible.set(active,{properties:{name:markerName(current,data)},geometry:{coordinates:xyz(current.x,current.y)}});
  }
  for(const [id,label] of visiblePointLabels)if(!visible.has(id)){label.remove();visiblePointLabels.delete(id)}
  for(const [id,f] of visible){
   let el=visiblePointLabels.get(id)?.getElement();
   if(!el){
    el=document.createElement('span');
    el.className='map-visible-name';
    visiblePointLabels.set(id,new maplibregl.Marker({element:el,anchor:'bottom',offset:[0,-27]}).setLngLat(f.geometry.coordinates).addTo(map));
   }
   const name=String(f.properties.name||'');
   if(el.textContent!==name)el.textContent=name;
   el.classList.toggle('is-selected',id===active);
  }
 }
 map.on('click',e=>{
  if(!current||routeDrawing||pickingSight||tab==='sightings')return;
  if(map.queryRenderedFeatures(e.point,{layers:['points','fixed-points']}).length)return;
  current=null;
  syncVisibleLabels();
  setRoute();
  if(tab==='details')render();
 });
 map.on('idle',syncVisibleLabels);
 map.on('zoomend',()=>{if(prefs.autoTilt&&Math.abs(map.getPitch()-(map.getZoom()>=5.5?48:0))>1)setPitch(map.getZoom()>=5.5)});
 function setPitch(on){prefs.pitch=on;save();map.easeTo({pitch:on?48:0,duration:400});let toggle=content.querySelector('#pitch-toggle');if(toggle)toggle.checked=on;document.querySelector('#map-pitch').classList.toggle('active',on)}
 document.querySelectorAll('[data-map-tab],[data-compact-tab],[data-rail-tab]').forEach(b=>b.onclick=()=>{expandMapPanel();chooseTab(b.dataset.mapTab||b.dataset.compactTab||b.dataset.railTab)});document.querySelector('#map-rail-tools').onclick=()=>{
  expandMapPanel();openPersonalTools();
 };
 function openPersonalTools(){toolsOpen=true;chooseTab('settings');
  content.querySelector('#map-tools-section')?.scrollIntoView({block:'nearest'});
 };
 document.querySelector('#map-rail-more').onclick=document.querySelector('#map-rail-menu').onclick=()=>document.querySelector('#mobile-nav').click();document.querySelector('#map-rail-search').onclick=()=>{expandMapPanel();categoryListKey='';chooseTab('categories');content.querySelector('#map-category-search')?.focus()};document.querySelector('#map-close-panel').onclick=()=>{document.querySelector('#map-control-panel').classList.add('collapsed');document.querySelector('#map-open-panel').hidden=false};document.querySelector('#map-open-panel').onclick=()=>{if(pickingSight)stopSightPick();document.querySelector('#map-control-panel').classList.remove('collapsed');document.querySelector('#map-open-panel').hidden=true};document.querySelector('#map-zoom-in').onclick=()=>map.zoomIn();document.querySelector('#map-zoom-out').onclick=()=>map.zoomOut();document.querySelector('#map-home').onclick=()=>{if(vehicle||heatId||referenceAll)fitCurrentLayer();else map.easeTo({center:xyz(-260,715),zoom:3.3,bearing:0})};document.querySelector('#map-north').onclick=()=>map.easeTo({bearing:0,pitch:0,duration:350});document.querySelector('#map-pitch').onclick=()=>{prefs.autoTilt=false;setPitch(!prefs.pitch);const a=content.querySelector('#auto-tilt-toggle');if(a)a.checked=false};document.querySelector('#map-pitch').classList.toggle('active',prefs.pitch);
 const nativeNotice=document.querySelector('#map-native-notice'),scaleNode=document.querySelector('#map-scale');const updateMapScale=()=>{nativeNotice.hidden=true;const c=map.getContainer(),w=c.clientWidth,h=c.clientHeight;if(w<120||h<80)return;const a=map.unproject([w/2-50,h/2]),b=map.unproject([w/2+50,h/2]);const p=inverse(a.lng,a.lat),q=inverse(b.lng,b.lat),distance=Math.hypot(q.x-p.x,q.y-p.y);if(!Number.isFinite(distance)||distance<=0)return;const magnitude=10**Math.floor(Math.log10(distance)),nice=[5,2,1].map(n=>n*magnitude).find(n=>n<=distance)||magnitude;scaleNode.querySelector('span').textContent=nice.toLocaleString('zh-CN')+' 游戏单位';const stat=content.querySelector('#map-state-scale');if(stat)stat.textContent=scaleNode.querySelector('span').textContent;scaleNode.querySelector('i').style.width=(100*nice/distance)+'px'};map.on('moveend',updateMapScale);map.on('resize',updateMapScale);updateMapScale();map.on('mousemove',e=>{let p=inverse(e.lngLat.lng,e.lngLat.lat);document.querySelector('#map-coords').textContent='X: '+p.x+' · Y: '+p.y;const stat=content.querySelector('#map-state-coordinates');if(stat)stat.textContent='X: '+p.x+' Y: '+p.y});bindMarkerClicks(map,data,(m)=>{if(!pickingSight&&!routeDrawing&&tab!=='sightings')chooseMarker(m)});if(target&&data.markerById.has(target)){const m=data.markerById.get(target);if(!m.supplementalFixed)selected.add(m.key)}if(referenceAll){referenceAutoCollapsed=true;controlPanel.classList.add('collapsed');openPanelButton.hidden=false}refresh();if((vehicle||heatId||referenceAll)&&!d){if(directHeat){const fixed=getFixed(data,vehicle),positions=fixed.length?fixed:getHeatFit(data,vehicle,heatId);if(positions.length){const x=positions.reduce((a,p)=>a+p.x,0)/positions.length,y=positions.reduce((a,p)=>a+p.y,0)/positions.length;map.jumpTo({center:xyz(x,y),zoom:3.3})}}else fitCurrentLayer();}if(sharedRoute&&routeNodes.length&&!target&&!vehicle&&!heatId&&!referenceAll)fit(map,[],routeNodes,70);if(target&&data.markerById.has(target)&&tab!=='sightings')chooseMarker(data.markerById.get(target));else chooseTab(tab);map.resize();
 progress.advance();
 if(guideReady)await guideReady;
 if(serial!==generation)return;
 // The initial load precedes route fitting, GeoJSON updates and custom 3D tiles.
 // Only the final camera's idle frame can finish startup.
 const {loading,label}=progress;
 let frame;
 const slowTimer=setTimeout(()=>{
  label.textContent='地图加载较慢，请检查网络或重试';
  const retry=document.createElement('button');
  retry.textContent='重新加载';
  retry.onclick=()=>location.reload();
  label.append(' ',retry);
 },30000);
 function cleanup(){
  clearTimeout(slowTimer);
  cancelAnimationFrame(frame);
  map.off('idle',checkView);
  map.off('remove',cleanup);
 }
 function pendingLayer(){
  if(map.isMoving())return '正在定位地图…';
  if(!map.loaded()||!map.areTilesLoaded()||!map.isSourceLoaded(prefs.theme))return '正在加载当前视野的底图…';
  const mesh=map._fanxingMesh3d;
  if(importingMesh||(mesh?.active&&(!mesh.total||mesh.loading)))return '正在加载地形和建筑…';
  return '';
 }
 function checkView(){
  if(serial!==generation)return cleanup();
  const pending=pendingLayer();
  if(pending){
   if(!label.querySelector('button'))label.textContent=pending;
   return;
  }
  cancelAnimationFrame(frame);
  frame=requestAnimationFrame(()=>{
   if(serial!==generation)return cleanup();
   if(pendingLayer())return;
   cleanup();
   progress.advance();
   requestAnimationFrame(()=>loading.remove());
  });
 }
 map.on('remove',cleanup);
 map.on('idle',checkView);
 map.triggerRepaint();
 }catch(e){if(serial===generation){const node=document.querySelector('#full-map-loading');if(node)node.textContent='地图加载失败，请刷新重试。';console.warn('Full map:',e.message)}}}
 function addGuideSpots(map,markers,hints,source) {
  const features=[...markers.map(m=>({...m,reference:false})),...hints.map(m=>({...m,reference:true}))].map(m=>({
   type:'Feature',geometry:{type:'Point',coordinates:xyz(m.x,m.y)},
   properties:{id:String(m.id||''),name:m.name||'',reference:m.reference}
  }));
  map.addSource(source,{type:'geojson',data:fc(features)});
  map.addLayer({id:source,source,type:'circle',paint:{'circle-radius':7,'circle-color':['case',['get','reference'],'#f8ba64','#33cbb3'],'circle-stroke-width':2,'circle-stroke-color':'#fff'}});
  return features.length;
 }
 async function mountPointPreview(panel, ids, {openPoint,openAnimal,hints=[]} = {}) {
  const serial=generation;
  panel.innerHTML='<div class="weapon-mini-canvas" aria-label="武器拾取点预览"></div><div class="weapon-mini-controls"><button type="button" data-weapon-theme="day">白天</button><button type="button" data-weapon-theme="night">黑夜</button><button type="button" data-fit-weapon aria-label="回到拾取点">◎</button></div>';
  if(openPoint||openAnimal){
   panel.querySelector('.weapon-mini-canvas').setAttribute('aria-label','地图位置预览');
   panel.querySelector('.weapon-mini-controls').remove();
   panel.insertAdjacentHTML('beforeend','<a class="property-map-overlay" href="#/map?'+(openAnimal?'animal='+encodeURIComponent(openAnimal):'point='+encodeURIComponent(openPoint))+'"><span>点击打开全屏地图</span></a>');
  }
  try {
   const data=await loadData();
   if(serial!==generation||!panel.isConnected)return;
   const markers=ids.map(id=>data.markerById.get(id)).filter(Boolean);
   if(!markers.length&&!hints.length)return;
   const rec=await createMap(panel.querySelector('.weapon-mini-canvas'),data,{theme:prefs.theme,preview:true});
   if(serial!==generation||!panel.isConnected){rec.dispose();return}
   const map=rec.map;
   addGuideSpots(map,markers,hints,'weapon-preview-points');
   map.on('click','weapon-preview-points',event=>{const id=event.features?.[0]?.properties?.id;if(id)location.hash='#/map?point='+encodeURIComponent(id)});
   map.on('mouseenter','weapon-preview-points',()=>{map.getCanvas().style.cursor='pointer'});
   map.on('mouseleave','weapon-preview-points',()=>{map.getCanvas().style.cursor=''});
   function recenter(){fit(map,markers,hints,38)}
   const fitButton=panel.querySelector('[data-fit-weapon]');if(fitButton)fitButton.onclick=recenter;
   for(const button of panel.querySelectorAll('[data-weapon-theme]'))button.onclick=()=>themeMap(map,button.dataset.weaponTheme);
   recenter();
  }catch{if(serial===generation&&panel.isConnected)panel.textContent='地图预览暂时无法加载。'}
 }
 function dispose(){generation++;document.querySelectorAll('[data-map-vehicle]').forEach(x=>{x._mapObserver?.disconnect();x._mapResizeObserver?.disconnect()});for(let rec of [...instances])rec.dispose();routeMap=null;document.querySelector('#map-site-rail')?.remove();document.body.classList.remove('map-mode')}
 return {open,previewHTML,mountPreview,mountPointPreview,mountWeaponPreview:mountPointPreview,dispose};
})();
