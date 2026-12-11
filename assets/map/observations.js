'use strict';
/* Independent user-reported observations; never derived from fixed markers
 * or mixed with publisher counts or spatial layers. */
window.FanxingObservations=(()=>{
 const storageKey='fanxing-local-sightings-v1';
 const format='fanxing-local-sightings-v1',provenance='independent-user-reported-unverified';
 const publishedFormat='fanxing-published-sightings-v1',publishedProvenance='independent-reviewed';
 const fields=['id','vehicle','x','y','observedAt','method','note'],maxRows=10000,maxBytes=4*1024*1024;
 const validPoint=(x,y)=>typeof x==='number'&&Number.isFinite(x)&&x>=-11008&&x<=10112&&typeof y==='number'&&Number.isFinite(y)&&y>=-9088&&y<=11008;
 function normalize(r,vehicles){
  if(!r||typeof r!=='object'||Array.isArray(r)||typeof r.id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(r.id)||typeof r.vehicle!=='string'||!r.vehicle||r.vehicle.length>200||(vehicles&&!vehicles.has(r.vehicle))||!validPoint(r.x,r.y)||typeof r.observedAt!=='string'||!Number.isFinite(Date.parse(r.observedAt))||!['map-click','coordinate'].includes(r.method)||typeof r.note!=='string'||r.note.length>200)throw Error('记录字段、车型编号、游戏坐标或时间无效');
  return {id:r.id,vehicle:r.vehicle,x:r.x,y:r.y,observedAt:new Date(r.observedAt).toISOString(),method:r.method,note:r.note};
 }
 function decode(bundle,type,source,vehicles,max=maxRows){
  if(!bundle||bundle.format!==type||bundle.provenance!==source||!Array.isArray(bundle.records)||bundle.records.length>max)throw Error('未知目击记录格式或数量超限');
  const byId=new Map();
  for(const row of bundle.records){const r=normalize(row,vehicles),old=byId.get(r.id);if(old&&JSON.stringify(old)!==JSON.stringify(r))throw Error('记录编号重复且内容不同');byId.set(r.id,r)}
  return [...byId.values()];
 }
 let rows=[],issue='';
 try{let raw=localStorage.getItem(storageKey);if(raw)rows=decode(JSON.parse(raw),format,provenance)}catch(e){issue='本机存档未能读取，不覆盖原文件。';console.warn(issue,e.message)}
 function save(next){
  if(issue)throw Error(issue);if(next.length>maxRows)throw Error('本机记录已满，请先导出再整理');
  const raw=JSON.stringify({format,provenance,records:next});if(raw.length>maxBytes)throw Error('本机记录文件已满，请先导出再整理');localStorage.setItem(storageKey,raw);rows=next;
 }
 const id=()=>globalThis.crypto?.randomUUID?.()||'obs-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,14);
 const forVehicle=vehicle=>vehicle?rows.filter(r=>r.vehicle===vehicle):[];
 function recordPublished(bundle,vehicles){
  if(!bundle||!bundle.sources||typeof bundle.sources!=='object'||Array.isArray(bundle.sources))throw Error('独立公开记录缺少来源说明');
  for(let [key,src] of Object.entries(bundle.sources)){
   if(!/^[A-Za-z0-9_-]{1,100}$/.test(key)||!src||typeof src.license!=='string'||!src.license.trim()||typeof src.description!=='string'||!src.description.trim()||typeof src.url!=='string')throw Error('独立公开来源信息无效');
   let u=new URL(src.url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('独立公开来源网址无效');
  }
  if(!Array.isArray(bundle.records)||bundle.records.length>50000||bundle.records.some(r=>!r||typeof r.sourceId!=='string'||!Object.prototype.hasOwnProperty.call(bundle.sources,r.sourceId)))throw Error('独立公开记录缺少有效来源');
  return decode({...bundle,records:bundle.records.map(r=>({...r,note:r.note??''}))},publishedFormat,publishedProvenance,vehicles,50000);
 }
 function add(r,vehicles){const value=normalize({...r,id:r.id||id()},vehicles);if(rows.some(x=>x.id===value.id))throw Error('记录编号已存在');save(rows.concat(value));return value}
 function remove(id){const r=rows.find(x=>x.id===id);if(r)save(rows.filter(x=>x.id!==id));return r}
 function restore(r){if(!rows.some(x=>x.id===r.id))save(rows.concat(r))}
 function exportFile(kind){
  let body=JSON.stringify({format,provenance,exportedAt:new Date().toISOString(),records:rows},null,2),type='application/json',suffix='json';
  if(kind==='csv'){
   const quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
   const protectNote=v=>/^\s*[=+\-@']|^[\t\r]/.test(v)?"'"+v:v;
   body='\ufeff'+['format','provenance',...fields].map(quote).join(',')+'\r\n'+rows.map(r=>[format,provenance,r.id,r.vehicle,r.x,r.y,r.observedAt,r.method,protectNote(r.note)].map(quote).join(',')).join('\r\n');type='text/csv;charset=utf-8';suffix='csv';
  }
  const object=URL.createObjectURL(new Blob([body],{type})),a=document.createElement('a');a.href=object;a.download='fanxing-independent-sightings-'+new Date().toISOString().slice(0,10)+'.'+suffix;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(object),1000);
 }
 function parseCSV(text){
  let all=[],row=[],cell='',quoted=false,closed=false;text=text.replace(/^\ufeff/,'');
  const finishCell=()=>{row.push(cell);cell='';closed=false};
  const finishRow=()=>{finishCell();if(row.some(x=>x!=='')){all.push(row);if(all.length>maxRows+1)throw Error('CSV 记录数量超限')}row=[]};
  for(let i=0;i<text.length;i++){const ch=text[i];
   if(quoted){if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++}else{quoted=false;closed=true}}else cell+=ch}
   else if(ch===',')finishCell();
   else if(ch==='\r'||ch==='\n'){if(ch==='\r'&&text[i+1]==='\n')i++;finishRow()}
   else if(ch==='"'&&!cell&&!closed)quoted=true;
   else if(ch==='"'||closed)throw Error('CSV 引号格式无效');
   else cell+=ch;
   if(cell.length>1000||row.length>20)throw Error('CSV 字段超限');
  }
  if(quoted)throw Error('CSV 缺少结束引号');if(cell||row.length||closed)finishRow();
  const keys=all.shift()||[],expected=['format','provenance',...fields];
  if(keys.length!==expected.length||new Set(keys).size!==keys.length||!expected.every(k=>keys.includes(k)))throw Error('CSV 缺少字段，请使用本站导出的 CSV');
  return {format,provenance,records:all.map(cells=>{
   if(cells.length!==keys.length)throw Error('CSV 行字段数量不匹配');const r=Object.fromEntries(keys.map((k,i)=>[k,cells[i]]));
   if(r.format!==format||r.provenance!==provenance||!r.x.trim()||!r.y.trim())throw Error('CSV 来源标识或坐标无效');
   if(/^'(?:\s*[=+\-@']|[\t\r])/.test(r.note))r.note=r.note.slice(1);
   return {...r,x:Number(r.x),y:Number(r.y)};
  })};
 }
 async function importFile(file,vehicles){
  if(!file||file.size>maxBytes)throw Error('请选择 4 MB 以内的独立目击 JSON 或 CSV 文件');
  let text=await file.text(),bundle=/\.csv$/i.test(file.name)?parseCSV(text):JSON.parse(text);
  const incoming=decode(bundle,format,provenance,vehicles),merged=new Map(rows.map(r=>[r.id,r]));let added=0;
  for(const r of incoming){const old=merged.get(r.id);if(old&&JSON.stringify(old)!==JSON.stringify(r))throw Error('记录编号冲突，未导入任何数据');if(!old){merged.set(r.id,r);added++}}
  if(added)save([...merged.values()]);return {added,duplicate:incoming.length-added};
 }
 return {validPoint,forVehicle,get count(){return rows.length},get issue(){return issue},recordPublished,add,remove,restore,exportFile,importFile};
})();
