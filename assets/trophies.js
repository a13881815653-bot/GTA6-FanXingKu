'use strict';
window.FanxingTrophies = (() => {
  const key='fanxing-completion-v1', mapKey='fanxing-map-prefs-v1';
  const grade={platinum:'白金',gold:'金杯',silver:'银杯',bronze:'铜杯'};
  const colors={story:'#e65793',tasks:'#f2ad39',exploration:'#63ddd1',discoveries:'#65c9ed'};
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fetchJSON=path=>fetch(path).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json();});
  let resources;
  function read(k,fallback){try{return JSON.parse(localStorage.getItem(k))??fallback;}catch{return fallback;}}
  function mapHref(categories=[]){return '#/map'+(categories.length?'?type='+encodeURIComponent(categories.map(x=>x.startsWith('gta6_category_')?x:'gta6_category_'+x).join(',')):'');}
  function siteHref(path){return ({'/gta6/vehicles':'#/','/gta6/weapons':'#/weapons','/gta6/animals-model':'#/animals'})[path]||'https://www.antwen.cn'+path;}
  function progress(item, counts, manual, chapterCount,totalStory) {
    const groups=(item.mapCategories||[]).map(name=>counts.get(name.replace(/^gta6_category_/,''))||{done:0,total:0});
    if(item.trackingMode==='story_missions')return {done:chapterCount,target:totalStory,complete:chapterCount===totalStory};
    const mode=item.trackingMode;
    if(mode==='map_sum'||mode==='map_sets'||mode==='map_each_min1'){
      const done=mode==='map_sum'?groups.reduce((n,g)=>n+g.done,0):groups.filter(g=>g.total&&g.done>=(mode==='map_sets'?g.total:1)).length;
      const target=item.targetCount||(mode==='map_sum'?groups.reduce((n,g)=>n+g.total,0):groups.length);
      return {done,target,complete:manual||target>0&&done>=target};
    }
    return {done:0,target:0,complete:manual};
  }
  function draw(app,data,atlas,view) {
    const saved=read(key,[]);
    const manual=new Set(Array.isArray(saved)?saved:[]);
    const donePoints=new Set((read(mapKey,{}).completed||[]).map(String));
    const counts=new Map();
    for(const marker of atlas.markers){
      if(marker.supplementalFixed)continue;
      const key=marker.key.replace(/^gta6_category_/,'');
      const row=counts.get(key)||{done:0,total:0};row.total++;if(donePoints.has(String(marker.id)))row.done++;counts.set(key,row);
    }
    const story=data.chapters.flatMap(c=>c.missions);
    const storyDone=()=>story.filter(m=>manual.has(m.id)).length;
    let tab=view, q='',filterGrade='',category='',status='',spoilers=false;
    const revealed=new Set();
    const trophyKey=t=>'trophy:'+t.trophyId;
    const state=item=>progress(item,counts,manual.has(item.id),storyDone(),story.length);
    const trophyState=t=>t.trackingMode==='checklist_100'?{complete:manual.has(trophyKey(t))||data.groups.every(g=>g.items.every(i=>state(i).complete))}:progress(t,counts,manual.has(trophyKey(t)),storyDone(),story.length);
    function save(){try{localStorage.setItem(key,JSON.stringify([...manual]));}catch{}}
    function toggle(id){if(manual.has(id))manual.delete(id);else manual.add(id);save();}
    function toggleStory(missions){const all=missions.every(m=>manual.has(m.id));for(const m of missions){if(all)manual.delete(m.id);else manual.add(m.id);}save();}
    const groupScore=g=>g.items.reduce((n,item)=>{const p=state(item);return n+item.weight*(item.trackingMode==='story_missions'?p.done/p.target:p.complete?1:0);},0);
    const decimal=n=>String(Math.round(n*10)/10);
    const checkButton=(id,label,checked)=>`<button class="trophy-check" data-toggle="${esc(id)}" aria-label="标记完成：${esc(label)}" aria-pressed="${checked}">${checked?'✓':''}</button>`;
    const meter=(p,label)=>p.target?`<div class="trophy-meter"><span>${label}</span><strong>${Math.min(p.done,p.target)} / ${p.target}</strong><progress value="${Math.min(p.done,p.target)}" max="${p.target}"></progress></div>`:'';
    const detailLink=(t,label)=>`<button type="button" class="trophy-title" data-detail="${esc(t.id||trophyKey(t))}">${esc(label)}</button>`;
    function checklist(){
      return `<details class="trophy-tips"><summary>100% 完成说明与开荒建议（约 100–120 小时，无错失项）</summary>
       <p>${esc(data.tips.summary)}</p><p>${esc(data.tips.mustFullClear)}</p><ul>${data.tips.habits.map(h=>`<li><strong>${esc(h.title)}</strong> ${esc(h.desc)}</li>`).join('')}</ul></details>
       ${data.groups.map(g=>`<section class="trophy-group" style="--section-color:${colors[g.id]}">
        <h2>${esc(g.title)} <small>占 ${g.weight}%</small><span>${decimal(groupScore(g))}% / ${g.weight}%</span></h2>
        <div class="trophy-grid">${g.items.map(item=>{const p=state(item);return `<article class="trophy-card">
          <div class="trophy-card-head">${checkButton(item.id,item.title,p.complete)}<div>${detailLink(item,item.title)}
          <span class="trophy-weight">+${item.weight}%</span><p>${esc(item.targetText)}</p></div></div>
          ${meter(p,item.trackingMode==='story_missions'?'主线进度':'地图进度')}
          ${item.mapCategories?.length?`<a class="trophy-map" href="${mapHref(item.mapCategories)}">⌖ 有地图点位</a>`:''}</article>`;}).join('')}</div>
       </section>`).join('')}`;
    }
    function trophyList(){
      const filtered=data.trophies.filter(t=>{
        const p=trophyState(t);
        const text=[t.nameZh,t.nameEn,t.detailZh].join(' ').toLowerCase();
        return (!filterGrade||t.type===filterGrade)&&(!category||(category==='map_trackable'?t.mapCategories?.length:t.category===category))&&
          (!status||(status==='complete'?p.complete:!p.complete))&&text.includes(q.trim().toLowerCase());
      });
      const options=(values,current)=>values.map(([id,label])=>`<option value="${esc(id)}"${id===current?' selected':''}>${esc(label)}</option>`).join('');
      return `<div class="trophy-filters">
        <input type="search" aria-label="搜索奖杯" placeholder="搜索奖杯…" value="${esc(q)}" data-trophy-filter="q">
        <select aria-label="奖杯等级" data-trophy-filter="grade">${options([['','全部等级'],...Object.entries(grade)],filterGrade)}</select>
        <select aria-label="奖杯分类" data-trophy-filter="category">${options(data.categories.map(c=>[c.id==='all'?'':c.id,c.label]),category)}</select>
        <select aria-label="完成状态" data-trophy-filter="status">${options([['','全部状态'],['complete','已完成'],['pending','未完成']],status)}</select>
        <label><input type="checkbox" data-show-spoilers ${spoilers?'checked':''}> 显示隐藏奖杯</label>
       </div><p>共匹配 ${filtered.length} 枚奖杯</p>
       <div class="trophy-grid">${filtered.map(t=>{
        const p=trophyState(t), hidden=t.hidden&&!spoilers&&!revealed.has(t.trophyId);
        return `<article class="trophy-card trophy-grade-${esc(t.type)}"><div class="trophy-card-head">
          ${hidden?'<span class="trophy-image trophy-masked">?</span>':`<img class="trophy-image" src="${esc(t.sourceIconUrl)}" alt="" loading="lazy">`}
          <div>${detailLink(t,hidden?'隐藏奖杯':t.nameZh)} <small>${grade[t.type]}</small>
          <p>${hidden?'点击查看奖杯提示':esc(t.detailZh)}</p></div>${checkButton(trophyKey(t),hidden?'隐藏奖杯':t.nameZh,p.complete)}</div>
          ${t.hidden?`<button class="trophy-reveal" data-reveal="${t.trophyId}">${hidden?'显示剧透':'隐藏剧透'}</button>`:''}
          ${meter(p,'地图进度')}${t.mapCategories?.length?`<a class="trophy-map" href="${mapHref(t.mapCategories)}">⌖ 有地图点位</a>`:''}
        </article>`;}).join('')||'<p>没有符合筛选条件的奖杯。</p>'}</div>`;
    }
    function render(){
      const overall=data.groups.reduce((n,g)=>n+groupScore(g),0);
      const items=data.groups.flatMap(g=>g.items);
      const marked=items.filter(i=>state(i).complete).length;
      const earned=data.trophies.filter(t=>trophyState(t).complete).length;
      app.innerHTML=`<main id="main" class="guide-page trophy-page">
       <header class="trophy-hero"><div>
        <h1>🏆 GTA 6 100% 收集与奖杯</h1>
        <p>按游戏内 100% 统计整理：5 章主线、劫掠、探索和图鉴，对应 55 个奖杯与地图点位</p>
        <a class="linkbtn" href="https://www.antwen.cn/gta6/trophies" target="_blank" rel="noopener">PSN / Xbox 同步入口 ↗</a>
        <a class="linkbtn" href="#/map">打开大地图</a>
       </div><div class="trophy-overall"><small>100% 完成度</small><div><strong>${decimal(overall)}%</strong> 已完成 ${marked} / 35 项</div>
       <progress max="100" value="${overall}"></progress>
       <ul>${data.groups.map(g=>`<li style="--section-color:${colors[g.id]}">${esc(g.title.split('、')[1])} ${decimal(groupScore(g))}/${g.weight}%</li>`).join('')}</ul></div></header>
       <div class="trophy-tab-row"><div role="tablist" aria-label="收集与奖杯">
         <button role="tab" data-tab="checklist" aria-selected="${tab==='checklist'}">100% 收集清单 (${marked}/35)</button>
         <button role="tab" data-tab="trophies" aria-selected="${tab==='trophies'}">全部奖杯 (${earned}/55)</button></div>
         <small>完成进度保存在当前浏览器</small></div>
       ${tab==='checklist'?checklist():trophyList()}
       <dialog class="trophy-dialog" aria-labelledby="trophy-dialog-title"></dialog>
      </main>`;
    }
    function details(id){
      const t=id.startsWith('trophy:')?data.trophies.find(e=>trophyKey(e)===id):null;
      const item=t||data.groups.flatMap(g=>g.items).find(e=>e.id===id);
      if(!item)return;
      const dialog=app.querySelector('dialog'), storyItem=item.trackingMode==='story_missions';
      dialog.innerHTML=`<button type="button" class="trophy-close" data-close aria-label="关闭详情">×</button>
       <h2 id="trophy-dialog-title">${esc(item.title||item.nameZh)}</h2><p>${esc(item.targetText||item.detailZh)}</p>
       <p>${esc(item.tip)}</p>${item.mapCategories?.length?`<a class="linkbtn" href="${mapHref(item.mapCategories)}">${esc(item.mapLabel||'在互动地图查看')}</a>`:''}
       ${item.siteLink?`<a class="linkbtn" href="${esc(siteHref(item.siteLink.href))}">${esc(item.siteLink.href==='/gta6/animals-model'?'打开 GTA 6 动物图鉴':item.siteLink.label)}</a>`:''}
       ${item.relatedTrophyIds?.length?`<h3>关联奖杯</h3><ul>${item.relatedTrophyIds.map(i=>{const t=data.trophies.find(x=>x.trophyId===i);return t?`<li><button data-detail="${trophyKey(t)}">${esc(t.nameZh)}</button></li>`:'';}).join('')}</ul>`:''}
       ${storyItem?data.chapters.map(c=>`<details class="trophy-chapter"><summary>${esc(c.title)} · ${c.missions.filter(m=>manual.has(m.id)).length}/${c.missions.length}</summary>
        <button type="button" data-chapter="${esc(c.id)}">勾选 / 清除整章</button><ul>${c.missions.map(m=>`<li>${checkButton(m.id,m.nameZh,manual.has(m.id))} ${m.route?`<a href="#/missions/${esc(m.route)}">${esc(m.nameZh)}</a>`:esc(m.nameZh)}</li>`).join('')}</ul></details>`).join(''):''}`;
      if(!dialog.open)dialog.showModal();
    }
    app.onclick=event=>{
      if(!event.target.closest('.trophy-page'))return;
      const b=event.target.closest('button');
      if(!b)return;
      if(b.hasAttribute('data-close')){app.querySelector('dialog').close();return;}
      if(b.dataset.tab){tab=b.dataset.tab;render();return;}
      if(b.dataset.detail){details(b.dataset.detail);return;}
      if(b.dataset.reveal){
        const id=Number(b.dataset.reveal);if(revealed.has(id))revealed.delete(id);else revealed.add(id);render();return;
      }
      const inside=!!b.closest('dialog');
      const opened=inside?[...app.querySelectorAll('dialog details')].map((d,i)=>d.open?i:-1).filter(i=>i>=0):[];
      if(b.dataset.chapter){const chapter=data.chapters.find(c=>c.id===b.dataset.chapter);toggleStory(chapter.missions);}
      else if(b.dataset.toggle){if(b.dataset.toggle==='100_main_story')toggleStory(story);else toggle(b.dataset.toggle);}
      else return;
      render();
      if(inside){details('100_main_story');for(const i of opened)app.querySelectorAll('dialog details')[i].open=true;}
    };
    app.onchange=event=>{
      if(!event.target.closest('.trophy-page'))return;
      const {trophyFilter}=event.target.dataset;
      if(trophyFilter==='grade')filterGrade=event.target.value;
      else if(trophyFilter==='category')category=event.target.value;
      else if(trophyFilter==='status')status=event.target.value;
      else if(event.target.hasAttribute('data-show-spoilers'))spoilers=event.target.checked;
      else return;
      render();
    };
    app.oninput=event=>{
      if(event.target.dataset.trophyFilter!=='q')return;
      q=event.target.value;const cursor=event.target.selectionStart;render();
      const input=app.querySelector('[data-trophy-filter="q"]');input.focus();input.setSelectionRange(cursor,cursor);
    };
    render();
  }
  async function open(hash,app,isCurrent){
    document.title='GTA 6 100% 收集与奖杯 · 繁星库';
    document.querySelector('#header-crumb').textContent='GTA 6 100% 收集与奖杯';
    app.innerHTML='<main class="loading">正在载入收集清单…</main>';
    try{
      resources ||= Promise.all([fetchJSON('data/trophies.json'),fetchJSON('data/map/catalog-index.json')]).catch(e=>{resources=null;throw e;});
      const [data,atlas]=await resources;
      if(!isCurrent())return;
      draw(app,data,atlas,new URLSearchParams(hash.split('?')[1]).get('tab')==='trophies'?'trophies':'checklist');
      window.scrollTo(0,0);
    }catch{if(isCurrent())app.innerHTML='<main class="empty">收集与奖杯资料载入失败。</main>';}
  }
  return {open,matches:h=>/^#\/trophies(?:\?|$)/.test(h)};
})();
