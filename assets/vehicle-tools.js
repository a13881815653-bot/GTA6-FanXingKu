'use strict';
const VehicleTools = (() => {
 const garageKey='fanxing-vehicle-garage-v1';
 const mapKey='fanxing-map-prefs-v1';
 const rank={query:'',scroll:0};
 let scoreRequest,pointRequest;
 const normalize=value=>String(value??'').normalize('NFKC').toLowerCase();
 const search=(v,q)=>normalize([name(v),v.name_en,v.name_zh,v.manufacturer_en,v.manufacturer_zh,v.category_zh,v.based_on_zh,v.based_on_en,v.slug].join(' ')).includes(normalize(q.trim()));
 const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
 const write=(key,value)=>localStorage.setItem(key,JSON.stringify(value));
 async function json(path){
  const response=await fetch(path);
  if(!response.ok)throw Error('载具资料加载失败');
  return response.json();
 }
 const points=()=>pointRequest??=json('data/map/catalog-index.json?v=20261212-catalog-004-008').then(data=>{
  const result=new Map();
  for(const point of data.markers){
   if(!vehicleLookup.has(point.vehicle))continue;
   if(!result.has(point.vehicle))result.set(point.vehicle,[]);
   result.get(point.vehicle).push(point);
  }
  return result;
 }).catch(error=>{pointRequest=null;throw error});
 const scores=()=>scoreRequest??=json('data/vehicle-scores.json').catch(error=>{scoreRequest=null;throw error});
 const thumb=v=>img(v.cover_url,name(v),'loading="lazy" decoding="async"');
 const rows=(list,fn)=>list.map(fn).join('');
 const mapState=()=>read(mapKey,{});
 const garageState=()=>read(garageKey,{});
 const done=()=>new Set((mapState().completed||[]).map(String));
 function setDone(ids){
  const prefs=mapState();
  write(mapKey,{...prefs,completed:[...ids]});
 }
 function frame(title,body){
  document.title=title+' · 繁星库';
  $('#header-crumb').textContent=title;
  $('#app').innerHTML='<main class="guide-page vehicle-tool"><a class="linkbtn" href="#/">返回载具数据库</a><h1>'+title+'</h1>'+body+'</main>';
  window.scrollTo(0,0);
 }
 async function ranking(isCurrent){
  const values=await scores();
  if(!isCurrent())return;
  const sorted=[...catalog.vehicles].sort((a,b)=>(values[b.slug]??-Infinity)-(values[a.slug]??-Infinity));
  let lastScore=null,place=0;
  const ranked=sorted.map((v,i)=>{
   const score=values[v.slug];
   if(score!==lastScore)place=i+1;
   lastScore=score;
   return {v,score,place};
  });
  frame('载具评分排行榜','<form class="vehicle-tool-search"><input type="search" aria-label="搜索排行榜" placeholder="搜索中英文名称、厂商或车型"></form><p id="vehicle-rank-count" role="status"></p><div class="vehicle-tool-jumps"><button id="vehicle-rank-top">回到顶部</button><button id="vehicle-rank-bottom">滑到底部</button></div><div class="vehicle-rank-list" id="vehicle-rank-list">'+rows(ranked,({v,score,place})=>'<a class="vehicle-tool-row" href="'+ref(v.slug)+'?from=ranking"><b>'+(score==null?'—':place)+'</b>'+thumb(v)+'<span>'+html(name(v))+'<small>'+html(v.name_en)+'</small></span><strong>'+(score==null?'暂无评分':score.toFixed(1))+'</strong></a>')+'</div>');
  const list=$('#vehicle-rank-list'),input=$('.vehicle-tool-search input');
  input.form.onsubmit=e=>e.preventDefault();
  input.value=rank.query;
  function filter(){
   let count=0;
   [...list.children].forEach((row,i)=>{row.hidden=!search(ranked[i].v,rank.query);if(!row.hidden)count++});
   $('#vehicle-rank-count').textContent=count+' 辆 · 综合评分从高到低';
  }
  filter();
  list.scrollTop=rank.scroll;
  list.onscroll=()=>{if(list.isConnected)rank.scroll=list.scrollTop};
  list.onclick=()=>{rank.scroll=list.scrollTop};
  input.oninput=()=>{rank.query=input.value;rank.scroll=0;filter();list.scrollTop=0};
  $('#vehicle-rank-top').onclick=()=>{list.scrollTop=0};
  $('#vehicle-rank-bottom').onclick=()=>{list.scrollTop=list.scrollHeight};
 }
 function collect(v,pointMap,button){
  const existing=document.querySelector('#vehicle-acquisition');
  if(existing)existing.remove();
  const panel=document.createElement('div');
  panel.id='vehicle-acquisition';
  panel.className='vehicle-acquisition';
  const fixed=pointMap.get(v.slug)||[];
  panel.innerHTML='<label>获取位置 <select aria-label="获取位置">'+rows(fixed,point=>'<option value="'+html(point.id)+'">'+html(point.name)+' · #'+html(point.seq??point.id)+'</option>')+'<option value="" selected>无 / 路上取得</option></select></label><button type="button">确认加入车库</button><button type="button">取消</button><p role="status"></p>';
  button.after(panel);
  const [confirmButton,cancel]=panel.querySelectorAll('button');
  cancel.onclick=()=>{panel.remove();button.focus()};
  confirmButton.onclick=()=>{
   try{
    const id=panel.querySelector('select').value;
    const state=garageState();
    if(state[v.slug]?.sold)throw Error('这辆车已有永久出售记录，请在车库恢复。');
    if(id){
     const ids=done();ids.add(id);setDone(ids);
    }else{
     state[v.slug]={...state[v.slug],street:true};
     write(garageKey,state);
    }
    panel.remove();
    button.textContent='已加入我的车库';
   }catch(error){panel.querySelector('[role=status]').textContent=error.message}
  };
  panel.querySelector('select').focus();
 }
 async function garage(isCurrent){
  const pointMap=await points();
  if(!isCurrent())return;
  const state=garageState(),ids=done();
  const active=[],sold=[];
  for(const v of catalog.vehicles){
   const entry=state[v.slug];
   const fixed=(pointMap.get(v.slug)||[]).filter(point=>ids.has(String(point.id)));
   if(entry?.sold)sold.push({v,entry,fixed});
   else if(entry?.street||fixed.length)active.push({v,entry,fixed});
  }
  function vehicleRow({v,entry,fixed},archived){
   const source=[...(entry?.street?['路上取得']:[]),...fixed.map(p=>p.name+' · #'+(p.seq??p.id))].join('、');
   return '<div class="vehicle-tool-row">'+thumb(v)+'<a href="'+ref(v.slug)+'">'+html(name(v))+'<small>'+html(source)+'</small></a><button '+(archived?'data-restore':'data-sell')+'="'+html(v.slug)+'">'+(archived?'恢复':'出售')+'</button></div>';
  }
  frame('我的车库','<h2>当前持有 · '+active.length+'</h2>'+rows(active,row=>vehicleRow(row,false))+(active.length?'':'<p>可从载具详情加入，或在地图上勾选对应载具点位。</p>')+'<h2>永久出售记录 · '+sold.length+'</h2>'+rows(sold,row=>vehicleRow(row,true))+'<p id="vehicle-garage-status" role="status"></p>');
  for(const button of document.querySelectorAll('[data-sell],[data-restore]')){
   button.onclick=async()=>{
    try{
     const slug=button.dataset.sell||button.dataset.restore;
     const next=garageState();
     if(button.dataset.restore){
      if(!confirm('恢复这辆车到我的车库？'))return;
      const saved=next[slug];
      next[slug]={street:saved.street||!(pointMap.get(slug)||[]).some(point=>done().has(String(point.id)))};
     }else{
      const permanent=confirm('如果这是只能获取一次的载具，请确定为永久出售，地图仍会保留完成勾。点取消可继续选择普通出售。');
      if(permanent)next[slug]={...next[slug],sold:true};
      else{
       if(!confirm('普通出售这辆车并取消在繁星库中对应的地图完成勾？'))return;
       const ids=done();
       for(const point of pointMap.get(slug)||[])ids.delete(String(point.id));
       setDone(ids);
       delete next[slug];
      }
     }
     write(garageKey,next);
     await garage(isCurrent);
    }catch(error){const status=$('#vehicle-garage-status');if(status)status.textContent=error.message}
   };
  }
 }
 const fields=[
  ['车型',d=>d.vehicle.category?.name_zh||d.vehicle.category?.name_en],
  ['速度',d=>d.vehicle.stats?.speed],
  ['加速',d=>d.vehicle.stats?.acceleration],
  ['柏油路操控性',d=>d.vehicle.stats?.asphalt_handling],
  ['越野操控性',d=>d.vehicle.stats?.offroad_handling],
  ['刚度',d=>d.vehicle.stats?.strength],
  ['公路评级',d=>d.vehicle.stats?.rating_asphalt],
  ['越野评级',d=>d.vehicle.stats?.rating_offroad],
  ['实测极速',d=>d.vehicle.stats?.top_speed_kmh],
  ['座位数',d=>d.vehicle.specs?.seats],
  ['驱动形式',d=>d.vehicle.specs?.drivetrain],
  ['注册费用',d=>moneyText(d.vehicle.economy?.cost_to_register)]
 ];
 async function detail(slug){
  if(!detailCache.has(slug))detailCache.set(slug,await json('data/vehicles/'+encodeURIComponent(slug)+'.json?v=20261212'));
  return detailCache.get(slug);
 }
 async function compare(params,isCurrent){
  const base=params.get('base');
  if(!vehicleLookup.has(base)){frame('车辆对比','<p>请从载具详情选择要对比的载具。</p>');return}
  const requested=params.get('with');
  const other=vehicleLookup.has(requested)&&requested!==base?requested:null;
  const [first,second]=await Promise.all([detail(base),other?detail(other):null]);
  const parent=first.vehicle.parent_vehicle?.slug;
  const family=parent&&vehicleLookup.has(parent)?(await detail(parent)).vehicle:first.vehicle;
  if(!isCurrent())return;
  const quick=[...new Set([parent,...(family.standout_variants||[]).map(v=>v.slug)])].filter(slug=>slug!==base&&vehicleLookup.has(slug));
  const link=slug=>'#/compare?base='+encodeURIComponent(base)+'&amp;with='+encodeURIComponent(slug);
  const pick=v=>'<a class="vehicle-tool-row" href="'+link(v.slug)+'">'+thumb(v)+'<span>'+html(name(v))+'<small>'+html(v.name_en)+'</small></span></a>';
  const chosen=[base,other].map(slug=>slug?'<a href="'+ref(slug)+'">'+thumb(vehicleLookup.get(slug))+'<strong>'+html(name(vehicleLookup.get(slug)))+'</strong></a>':'<button type="button" id="vehicle-compare-add">＋<br>添加对比车辆</button>');
  const table=second?'<table class="vehicle-compare-table"><thead><tr><th scope="col">参数</th><th scope="col">'+html(name(first.vehicle))+'</th><th scope="col">'+html(name(second.vehicle))+'</th></tr></thead><tbody>'+rows(fields,([label,get])=>'<tr><th scope="row">'+label+'</th><td>'+fmt(get(first))+'</td><td>'+fmt(get(second))+'</td></tr>')+'</tbody></table>':'';
  frame('车辆对比','<div class="vehicle-compare-cards">'+chosen.join('')+'</div>'+table+'<details id="vehicle-compare-picker"><summary>'+(other?'更换对比车辆':'选择对比车辆')+'</summary>'+(quick.length?'<h3>基础款与变体</h3>'+rows(quick,slug=>pick(vehicleLookup.get(slug))):'')+'<label>搜索其他载具 <input type="search" id="vehicle-compare-search" placeholder="中英文名称、厂商或车型"></label><div id="vehicle-compare-results"></div></details>');
  const input=$('#vehicle-compare-search'),picker=$('#vehicle-compare-picker');
  const add=$('#vehicle-compare-add');
  if(add)add.onclick=()=>{picker.open=true;input.focus()};
  input.oninput=()=>{
   const query=input.value.trim();
   const matches=query?catalog.vehicles.filter(v=>v.slug!==base&&search(v,query)):[];
   $('#vehicle-compare-results').innerHTML=rows(matches.slice(0,30),pick)+(query&&!matches.length?'<p>没有找到匹配载具。</p>':'')+(matches.length>30?'<p>共 '+matches.length+' 辆，请缩小搜索范围。</p>':'');
  };
 }
 function bindDetail(v,fromRanking){
  const heading=$('.detail-header');
  const bar=document.createElement('div');
  bar.className='vehicle-tool-links';
  bar.innerHTML=(fromRanking?'<a class="linkbtn" href="#/ranking">返回排行榜</a>':'')+'<a class="linkbtn" href="#/compare?base='+encodeURIComponent(v.slug)+'">对比</a><button class="linkbtn" type="button">加入我的车库</button>';
  heading.after(bar);
  const button=bar.querySelector('button');
  button.onclick=async()=>{
   button.disabled=true;
   try{const pointMap=await points();if(button.isConnected)collect(v,pointMap,button)}
   catch{if(button.isConnected)button.textContent='点位加载失败，点此重试'}
   finally{button.disabled=false}
  };
 }
 function bindList(){
  const holder=document.createElement('div');
  holder.className='vehicle-tool-links';
  holder.innerHTML='<a class="linkbtn" href="#/ranking">评分排行榜</a><a class="linkbtn" href="#/garage">我的车库</a>';
  $('.controls').prepend(holder);
 }
 const matches=hash=>/^#\/(ranking|garage|compare)(?:\?|$)/.test(hash);
 async function open(hash,isCurrent){
  const [path,query]=hash.split('?');
  frame('载具工具','<p>正在加载…</p>');
  try{
   if(path==='#/ranking')await ranking(isCurrent);
   if(path==='#/garage')await garage(isCurrent);
   if(path==='#/compare')await compare(new URLSearchParams(query),isCurrent);
  }catch(error){if(isCurrent())frame('载具工具','<p>'+html(error.message)+'</p>')}
 }
 return {matches,open,bindList,bindDetail};
})();
