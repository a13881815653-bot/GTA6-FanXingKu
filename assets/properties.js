'use strict';
window.FanxingProperties = (() => {
  const cache = new Map();
  const html = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[char]);
  const name = record => record.nameZh || record.name;
  const location = record => [record.locationZh || record.location, record.stateRegionZh || record.stateRegion].filter(Boolean).join(' · ');
  const kind = record => record.kind === 'Garage' ? '车库' : '安全屋';
  const price = record => record.price == null ? '剧情/版本解锁' : '$' + Number(record.price).toLocaleString('en-US');
  const detailPath = slug => '#/properties/' + encodeURIComponent(slug);
  const mapPath = record => '#/map?point=' + encodeURIComponent(record.mapPoint);
  const coverPath = record => /^assets\/property-media\/[\w.-]+\.(?:jpg|avif|webp|png)$/i.test(record.mainImage || '') ? record.mainImage : 'assets/no-photo.svg';
  const groupLabels = {purchasable:'可购买车库',story:'剧情车库',edition:'版本与 GTA+ 车库'};
  const chapterNames = {'Chapter 1':'第一章','Chapter 2':'第二章','Chapter 3':'第三章','Chapter 4':'第四章','Chapter 5':'第五章','Chapter 6':'第六章'};

  function load(name) {
    if (!cache.has(name)) {
      cache.set(name, fetch('data/properties/'+name+'.json').then(response => {
        if (!response.ok) throw Error('HTTP '+response.status);
        return response.json();
      }).catch(error => {cache.delete(name);throw error;}));
    }
    return cache.get(name);
  }
  function badges(record, includeCapacity = false) {
    const tags = [kind(record),record.classZh || record.class];
    if (includeCapacity && record.capacityVehicles != null) tags.push('车辆容量 '+record.capacityVehicles);
    return '<div class="weapon-tags property-tags">'+tags.filter(Boolean).map(tag=>'<span>'+html(tag)+'</span>').join('')+'</div>';
  }
  function photo(record, lazy = true) {
    const src = html(coverPath(record));
    return `<div class="property-photo">
      <img class="property-photo-blur" src="${src}" alt="" aria-hidden="true" ${lazy?'loading="lazy"':''} decoding="async">
      <img class="property-photo-front" src="${src}" alt="${html(name(record))}" ${lazy?'loading="lazy"':''} decoding="async">
    </div>`;
  }
  function card(record) {
    return `<a class="weapon-card property-card" href="${detailPath(record.slug)}">
      ${photo(record)}
      <div class="weapon-card-body">
        <h3>${html(name(record))}</h3><p>${html(location(record))}</p>
        ${badges(record,true)}
        <div class="weapon-card-footer"><strong>${html(price(record))}</strong></div>
      </div>
    </a>`;
  }
  const grid = records => '<div class="property-grid">'+records.map(card).join('')+'</div>';
  const groupTitle = (title,count) => `<h2 class="property-group-title">${html(title)} <small>${count}</small></h2>`;

  function renderList(app, catalog, query) {
    const groups = catalog.groups;
    const all = Object.values(groups).flat();
    const needle = query.trim().toLocaleLowerCase();
    const matches = needle ? all.filter(record => [
      name(record),record.name,location(record),record.location,record.stateRegion,kind(record),record.kind,record.class,record.classZh
    ].some(value=>String(value||'').toLocaleLowerCase().includes(needle))).sort((a,b)=>a.slug.localeCompare(b.slug)) : all;
    const garageCount = Object.keys(groupLabels).reduce((count,key)=>count+groups[key].length,0);
    app.innerHTML = `<main id="main" class="weapon-database property-database">
      <form class="weapon-filters property-filters" aria-label="资产搜索">
        <h1><img class="side-icon" src="assets/nav-icons/properties.png" alt=""> GTA 6 资产</h1>
        <input name="q" type="search" aria-label="搜索资产" placeholder="搜索资产名称、地点、区域…" value="${html(query)}">
        <button type="submit">搜索</button>
      </form>
      <p class="property-subtitle">可购买与可解锁的车库、安全屋：价格、容量、位置与解锁方式</p>
      <p class="weapon-results" aria-live="polite">共 ${matches.length} 处资产</p>
      ${needle ? (matches.length ? grid(matches) : '<p>没有匹配的资产。</p>') : `
        <section>${groupTitle('车库',garageCount)}
        ${Object.entries(groupLabels).map(([key,label])=>`<section class="property-subgroup"><h3>• ${label} <small>${groups[key].length}</small></h3>${grid(groups[key])}</section>`).join('')}</section>
        <section>${groupTitle('安全屋',groups.safehouses.length)}${grid(groups.safehouses)}</section>`}
    </main>`;
    app.querySelector('form').onsubmit=event=>{
      event.preventDefault();
      const q=event.currentTarget.elements.q.value.trim();
      window.location.hash='#/properties'+(q?'?'+new URLSearchParams({q}):'');
    };
  }

  function paragraphs(text) {
    return String(text || '').split(/\n\s*\n/).filter(Boolean).map(line=>'<p>'+html(line)+'</p>').join('');
  }
  const infoLabels = {
    'Property Type':'资产类型','Property Style':'资产风格','Location':'位置','State / Region':'州 / 郡',
    'Vehicles Capacity':'车辆容量','Price':'价格','How To Unlock':'解锁方式','Features':'特色',
    'Residents':'住户','Parked Vehicles':'停放载具','Available After Mission (Story Mode)':'剧情解锁任务'
  };
  function formatInfo(value) {
    if (!Array.isArray(value)) return html(value);
    return value.map(entry=>{
      if (typeof entry !== 'object' || !entry) return html(entry);
      const label=html(entry.nameZh || entry.name);
      if (entry.localVehicle) return '<a href="#/vehicles/'+encodeURIComponent(entry.localVehicle)+'">'+label+'</a>';
      if (entry.kind === 'missions' && /^[a-z0-9-]+$/.test(entry.slug)) return '<a href="https://www.antwen.cn/gta6/missions/'+encodeURIComponent(entry.slug)+'" target="_blank" rel="noopener">'+label+'</a>';
      return label;
    }).join('、');
  }
  function infoRows(record) {
    const values={...record.info,...record.infoValues};
    Object.assign(values,{'Location':record.locationZh || record.location,'State / Region':record.stateRegionZh || record.stateRegion});
    if (record.capacityVehicles != null) values['Vehicles Capacity']=record.capacityVehicles;
    if (record.price != null) values.Price=price(record);
    return Object.entries(values).filter(([,value])=>value!=null&&value!=='').map(([label,value])=>`<tr><th scope="row">${html(infoLabels[label] || label)}</th><td>${formatInfo(value)}</td></tr>`).join('');
  }
  function missionLink(mission) {
    if (!mission || !/^[a-z0-9-]+$/.test(mission.slug)) return '';
    return `<p class="property-mission">关联任务：<a href="https://www.antwen.cn/gta6/missions/${encodeURIComponent(mission.slug)}" target="_blank" rel="noopener">${html(mission.nameZh || mission.name)}</a>${mission.chapter?'（'+html(chapterNames[mission.chapter] || mission.chapter)+'）':''}</p>`;
  }

  function renderDetail(app,{record,prev,next,related=[]}) {
    const assetName=name(record);
    const fullMap=record.mapPoint ? mapPath(record) : '';
    const features=record.featuresZh || record.features;
    document.title=assetName+' · GTA6繁星库';
    document.querySelector('#header-crumb').innerHTML='<a class="header-previous" href="#/properties">GTA 6 资产</a><span class="header-small-sep">/</span><span>'+html(assetName)+'</span>';
    app.innerHTML=`<main id="main" class="weapon-database property-database">
      <header class="property-hero weapon-card">${photo(record,false)}
        <div class="property-hero-body"><h1>${html(assetName)}</h1><p>${html(record.name)}</p>
        <div class="property-hero-tags">${badges(record)}<strong>${html(price(record))}</strong></div>
        <p>${html(location(record))}${record.capacityVehicles!=null?' · 车辆容量 '+record.capacityVehicles:''}</p></div>
      </header>
      <div class="property-detail-grid">
        <div class="property-detail-primary">
          ${record.descriptionZh || record.description ? `<section class="property-panel"><h2>介绍</h2>${paragraphs(record.descriptionZh || record.description)}</section>` : ''}
          ${record.howToUnlockZh || record.howToUnlock ? `<section class="property-panel"><h2>解锁方式</h2>${paragraphs(record.howToUnlockZh || record.howToUnlock)}${missionLink(record.unlockMission)}</section>` : ''}
          ${features?`<section class="property-panel"><h2>特色</h2>${paragraphs(features)}</section>`:''}
          ${fullMap ? `<section class="property-panel"><h2>地图位置</h2>
            <div class="weapon-mini-map property-mini-map" data-property-map></div>
            <p class="property-coords">坐标: ${html(record.coords.x)}, ${html(record.coords.y)} · ${html(record.mapPoint)}</p>
            <a class="property-map-link" href="${fullMap}">在 GTA 6 地图上查看 →</a>
          </section>` : ''}
        </div>
        <section class="property-panel"><h2>资产信息</h2><table class="property-info"><tbody>${infoRows(record)}</tbody></table></section>
      </div>
      ${related.length ? `<section class="property-related">${groupTitle('同区域资产',related.length)}${grid(related)}</section>` : ''}
      <nav class="property-prev-next" aria-label="相邻资产">
        ${prev?`<a class="linkbtn" href="${detailPath(prev.slug)}">← ${html(name(prev))}</a>`:'<span></span>'}
        ${next?`<a class="linkbtn" href="${detailPath(next.slug)}">${html(name(next))} →</a>`:''}
      </nav>
    </main>`;
    const preview=app.querySelector('[data-property-map]');
    if(preview) FanxingMap.mountPointPreview(preview,[record.mapPoint],{openPoint:record.mapPoint});
  }

  async function open(hash,app,isCurrent) {
    const [route,query]=hash.split('?');
    const slug=route.split('/')[2];
    document.title='GTA 6 资产 · 繁星库';
    document.querySelector('#header-crumb').textContent='GTA 6 资产';
    app.innerHTML='<main id="main" class="loading">正在载入资产资料…</main>';
    try {
      if(slug&&!/^[a-z0-9-]+$/.test(slug))throw Error('Invalid property');
      const data=await load(slug||'catalog');
      if(!isCurrent())return;
      if(slug)renderDetail(app,data);else renderList(app,data,new URLSearchParams(query).get('q')||'');
      window.scrollTo(0,0);
    }catch{
      if(isCurrent())app.innerHTML='<main id="main" class="empty">资产资料载入失败。 <a class="linkbtn" href="#/properties">返回资产数据库</a></main>';
    }
  }
  return {open};
})();
