'use strict';
window.FanxingWeapons = (() => {
  const pageSize = 24;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const name = item => item.name_zh || item.name_display || item.name_en;
  const path = slug => '#/weapons/' + encodeURIComponent(slug);
  const money = value => value == null ? '' : '$' + Number(value).toLocaleString('zh-CN');
  const cover = url => typeof url === 'string' && /^https:\/\/cdn-imgs\.antwen\.cn\/gta6\/weapons\//.test(url) ? url : 'assets/no-photo.svg';
  const translations = {
    '12-Gauge':'12 号口径','40mm Grenade':'40mm 榴弹','66mm Rocket':'66mm 火箭弹',
    '.338 Magnum':'.338 马格南','.357 Magnum':'.357 马格南','.44 Magnum':'.44 马格南','.50 Magnum':'.50 马格南',
    'Rocket Launcher':'火箭筒','Single Shot':'单发','Semi-Automatic':'半自动','Full Auto':'全自动','Longarm':'长枪（主武器栏）','Sidearm':'短枪（副武器栏）',
    'Ammu-Nation (Expanded stores only)':'武装国度（仅限大型扩展门店）','Ammu-Nation':'武装国度'
  };
  const zh = value => translations[value] || value;
  const pending = new Map();
  function load(file) {
    if (!pending.has(file)) {
      pending.set(file, fetch(file).then(res => {
        if (!res.ok) throw Error('HTTP ' + res.status);
        return res.json();
      }).catch(error => {
        pending.delete(file);
        throw error;
      }));
    }
    return pending.get(file);
  }
  function renderList(app, catalog, params) {
    const query = params.get('q') || '';
    const category = params.get('category') || '';
    const variant = params.get('variant') || '';
    const manufacturer = params.get('manufacturer') || '';
    const sort = params.get('sort') || '';
    const needle = query.trim().toLowerCase();
    const categoryBySlug = new Map(catalog.categories.map(c => [c.slug,c.name_zh]));
    const makerBySlug = new Map(catalog.manufacturers.map(m => [m.slug,m.name_zh]));
    const rows = catalog.weapons.filter(w =>
      (!category || w.category_zh === (categoryBySlug.get(category) || category)) &&
      (!manufacturer || w.manufacturer_zh === (makerBySlug.get(manufacturer) || manufacturer)) &&
      (variant === 'shop' ? Number(w.buy_price)>0 : !variant || Boolean(w.is_variant) === (variant === 'unique' || variant === 'variant')) &&
      (!needle || [w.name_en, w.name_zh, w.name_zh_hant, w.manufacturer_zh, w.manufacturer_en, w.caliber, w.category_zh, w.category_en].some(v => String(v ?? '').toLowerCase().includes(needle)))
    );
    const compare = {
      name: (a,b)=>String(a.name_en||name(a)).localeCompare(String(b.name_en||name(b)),'en'),
      price: (a,b)=>(b.buy_price ?? -1)-(a.buy_price ?? -1),
      range: (a,b)=>(b.stat_range ?? -1)-(a.stat_range ?? -1),
      damage: (a,b)=>(b.stat_damage ?? -1)-(a.stat_damage ?? -1)
    };
    if (compare[sort]) rows.sort(compare[sort]);
    const pages = Math.max(1,Math.ceil(rows.length/pageSize));
    const page = Math.max(1,Math.min(pages,Math.floor(Number(params.get('page'))) || 1));
    const href = changes => {
      const next = new URLSearchParams(params);
      for (const [key,value] of Object.entries(changes)) {
        if (value) next.set(key,value); else next.delete(key);
      }
      return '#/weapons' + (next.size ? '?' + next.toString() : '');
    };
    const chip = (label,count,key,value,active) => `<a class="weapon-chip ${active?'active':''}" href="${escape(href({[key]:value,page:''}))}" ${active?'aria-current="true"':''}>${escape(label)} <small>(${count})</small></a>`;
    const pageNumbers = [...new Set([1,page-1,page,page+1,pages])].filter(n=>n>=1&&n<=pages).sort((a,b)=>a-b);
    const pageLink = (n,label=n) => `<a class="weapon-page ${n===page?'active':''}" href="${escape(href({page:n===1?'':n}))}">${label}</a>`;
    app.innerHTML = `<main id="main" class="weapon-database">
      <form class="weapon-filters" aria-label="武器筛选">
        <h1>⌖ GTA 6 武器</h1>
        <input name="q" type="search" aria-label="搜索武器" placeholder="搜索武器名称、制造商、口径或分类" value="${escape(query)}">
        <button type="submit">搜索</button>
        <select name="sort" aria-label="排序方式">${[['','默认排序'],['damage','伤害最高'],['range','射程最远'],['price','价格排序'],['name','名称 A-Z']].map(([v,label])=>`<option value="${v}" ${sort===v?'selected':''}>${label}</option>`).join('')}</select>
      </form>
      <nav class="weapon-chips weapon-types" aria-label="武器类型">${[['全部武器',catalog.stats.totalWeapons,''],['标准武器',catalog.stats.baseCount,'base'],['独特变体',catalog.stats.variantCount,'unique'],['商店可购',catalog.stats.shopCount,'shop']].map(([l,n,v])=>chip(l,n,'variant',v,v===variant)).join('')}</nav>
      <nav class="weapon-chips weapon-categories" aria-label="武器分类">${chip('全部分类',catalog.weapons.length,'category','',!category)}${catalog.categories.map(c=>chip(c.name_zh,c.count,'category',c.slug,c.slug===category)).join('')}</nav>
      <p class="weapon-results" aria-live="polite">共匹配 ${rows.length} 把武器 · 第 ${page} / ${pages} 页${manufacturer?' · '+escape(makerBySlug.get(manufacturer)||manufacturer):''}</p>
      <div class="weapon-grid">${rows.slice((page-1)*pageSize,page*pageSize).map(w=>listCard(w)).join('') || '<p>没有匹配的武器。</p>'}</div>
      ${pages>1?`<nav class="weapon-pagination" aria-label="武器分页">${page>1?pageLink(page-1,'上一页'):'<span aria-disabled="true">上一页</span>'}${pageNumbers.map((n,i)=>(i>0&&n-pageNumbers[i-1]>1?'…':'')+pageLink(n)).join('')}${page<pages?pageLink(page+1,'下一页'):'<span aria-disabled="true">下一页</span>'}</nav>`:''}
    </main>`;
    const form = app.querySelector('form');
    const navigate = () => { location.hash=href({q:form.elements.q.value.trim(),sort:form.elements.sort.value,page:''}); };
    form.onsubmit = event => {event.preventDefault();navigate();};
    form.elements.sort.onchange=navigate;
  }
  function listCard(w) {
    return `<a class="weapon-card" href="${path(w.slug)}">
      <div class="weapon-card-media"><img src="${escape(cover(w.cover_url))}" alt="" loading="lazy" decoding="async"><span class="weapon-badge">${w.is_variant?'独特变体':'标准武器'}</span></div>
      <div class="weapon-card-body"><h2>${escape(name(w))}</h2><p>${escape(w.name_en)}</p>
      <div class="weapon-tags">${[w.category_zh,w.manufacturer_zh,zh(w.caliber)].filter(Boolean).map(v=>`<span>${escape(v)}</span>`).join('')}</div>
      <div class="weapon-card-footer"><span>${w.stat_damage!=null?'⊕ 伤害 '+Number(w.stat_damage).toFixed(1):''}</span><strong>${money(w.buy_price)||'查看档案'}</strong></div></div>
    </a>`;
  }
  const fieldList = items => '<dl class="weapon-specs">' + items.filter(([,v])=>v != null && v !== '').map(([k,v])=>`<div><dt>${escape(k)}</dt><dd>${escape(v)}</dd></div>`).join('') + '</dl>';
  function renderDetail(app, data) {
    const w = data.weapon;
    const s = w.specs || {};
    const stats = w.stats || {};
    const variants = [w.parent_weapon, ...(w.variant_weapons || [])].filter(v=>v?.slug);
    const positions = w.locations || [];
    const sources = w.obtained_from || [];
    const shops = w.shop_sources || [];
    const attachments = w.attachments || [];
    const finishes = w.finishes || [];
    const images = w.images || [];
    const statBars = [['伤害',stats.damage],['精准度',stats.accuracy],['操控性',stats.handling],['射程',stats.range]];
    const categoryLink = '#/weapons?category=' + encodeURIComponent(w.category?.slug || '');
    const makerLink = '#/weapons?manufacturer=' + encodeURIComponent(w.manufacturer?.slug || '');
    app.innerHTML = `<main id="main" class="weapon-database">
      <div class="weapon-detail-layout">
        <aside class="weapon-panel weapon-summary">
          <button class="weapon-cover-button" type="button" aria-label="查看武器大图"><img src="${escape(cover(images[0]?.url))}" alt="${escape(name(w))}"><span class="weapon-badge">${w.is_variant?'独特变体':'标准武器'}</span><span class="weapon-cover-count">⌕ ${images.length}</span></button>
          <div class="weapon-summary-title">
            ${w.manufacturer ? `<a href="${escape(makerLink)}">${escape(w.manufacturer.name_zh)} · ${escape(w.manufacturer.name_en)}</a>` : ''}
            <h1>${escape(name(w))}</h1><p>${escape(w.name_en)}</p>
            <a class="weapon-badge weapon-category-link" href="${escape(categoryLink)}">${escape(w.category?.name_zh||'')}</a>
          </div>
          ${fieldList([['官方售价',money(s.buy_price)],['弹匣 / 射速',stats.magazine!=null?stats.magazine+' 发':stats.fire_rate]])}
          <div class="weapon-summary-specs">${fieldList([['武器分类',w.category?.name_zh],['细分类型',zh(s.weapon_class)],['携带栏位',zh(s.weapon_group)],['射击模式',zh(s.fire_mode)],['弹药口径',zh(s.caliber)],['购买商店',zh(s.store)],['解锁条件',s.unlock_requirement]])}</div>
        </aside>
        <div class="weapon-detail-content">
        <section class="weapon-panel">
          <h2>${escape(name(w))} 简介</h2>
          <p>${escape(name(w))}（${escape(w.name_en)}）是《GTA 6》中的一把${escape(w.category?.name_zh||'武器')}${w.manufacturer?.name_zh?'，由'+escape(w.manufacturer.name_zh)+'制造':''}${s.caliber?'，使用 '+escape(zh(s.caliber))+' 口径弹药':''}${stats.magazine!=null?'，标准弹匣 '+stats.magazine+' 发':''}${s.buy_price?'，商店售价 '+money(s.buy_price):''}。${positions.length?'地图已收录 '+positions.length+' 处固定刷新点。':''}</p>
          ${w.description_zh ? `<p>${escape(w.description_zh)}</p>` : ''}
          <h2 class="weapon-performance-heading">性能参数</h2>
          <div class="weapon-bars">${statBars.filter(([,v])=>v!=null).map(([label,value])=>`<div><span>${label}</span><strong>${Number(value).toFixed(1)}</strong><progress max="10" value="${Number(value)}"></progress></div>`).join('')}</div>
          ${fieldList([['综合评分',stats.overall!=null?stats.overall+' / 10':null],['弹匣容量',stats.magazine!=null?stats.magazine+' 发':null],['弹药口径',zh(s.caliber)],['射击模式',zh(s.fire_mode)]])}
        </section>
      ${images.length > 1 ? `<section><h2>图集</h2><div class="weapon-grid">${images.slice(1).map(i=>`<a class="weapon-card" href="${escape(cover(i.originalUrl || i.url))}" target="_blank" rel="noopener"><img src="${escape(cover(i.thumbUrl || i.url))}" alt="${escape(name(w))}" loading="lazy"></a>`).join('')}</div></section>` : ''}
      ${sources.length ? `<section><h2>获取线索</h2><ul class="weapon-location-list">${sources.map(entry=>`<li>${escape(entry.text_zh || entry.text)}</li>`).join('')}</ul></section>` : ''}
      ${shops.length ? `<section><h2>游戏内商店</h2>${fieldList(shops.map(shop=>[shop.npc_name || shop.name, money(shop.cost)]))}</section>` : ''}
      ${attachments.length ? `<section><h2>游戏内配件</h2>${attachments.map(group=>`<details><summary>${escape(group.slot_zh || group.slot)}</summary><ul>${(group.items || []).map(item=>`<li>${escape(item.name_zh || item.name)}${item.price != null ? ' · ' + escape(money(item.price)) : ''}</li>`).join('')}</ul></details>`).join('')}</section>` : ''}
      ${finishes.length ? `<section><h2>涂装</h2><ul>${finishes.map(f=>`<li>${escape(f.name_zh || f.name)}</li>`).join('')}</ul></section>` : ''}
      <section class="weapon-panel"><h2>地图固定刷新位置 (${positions.length} 处)</h2>${positions.length ? `<ul class="weapon-location-list weapon-pickups">${positions.map(p=>`<li><div class="weapon-pickup-label"><span class="weapon-badge">${escape(p.pin_label||'武器拾取点')}</span><strong title="${escape(p.instance_name||name(w))}">${escape(p.instance_name || name(w))}</strong></div>${p.mapPoint ? `<a class="linkbtn" href="#/map?point=${encodeURIComponent(p.mapPoint)}">在 GTA 6 互动地图中定位</a>` : ''}</li>`).join('')}</ul>` : '<p>暂无已收录的拾取点。</p>'}${positions.some(p=>p.mapPoint)?'<div class="weapon-mini-map" data-weapon-map></div>':''}</section>
      ${variants.length ? `<section><h2>基础款与变体</h2><ul class="weapon-location-list">${variants.map(v=>`<li><a href="${path(v.slug)}">${escape(name(v))}</a></li>`).join('')}</ul></section>` : ''}
        </div></div>
        ${data.relatedWeapons?.length ? `<section class="weapon-panel"><h2>同分类武器推荐 · ${escape(w.category?.name_zh||'')}</h2><a href="${escape(categoryLink)}">查看全部 →</a><div class="weapon-grid">${data.relatedWeapons.map(listCard).join('')}</div></section>` : ''}
        <dialog class="weapon-gallery"><button type="button" data-close>关闭</button><button type="button" data-prev>上一张</button><img alt=""><button type="button" data-next>下一张</button><p aria-live="polite"></p></dialog>
    </main>`;
    const dialog=app.querySelector('.weapon-gallery');
    let index=0;
    const show = () => {
      const current=images[index];
      dialog.querySelector('img').src=cover(current?.originalUrl || current?.url);
      dialog.querySelector('img').alt=name(w);
      dialog.querySelector('p').textContent=(index+1)+' / '+images.length;
    };
    app.querySelector('.weapon-cover-button').onclick=()=>{ if(images.length){show();dialog.showModal();} };
    for (const [selector,step] of [['[data-prev]',-1],['[data-next]',1]]) dialog.querySelector(selector).onclick=()=>{index=(index+step+images.length)%images.length;show();};
    dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    const preview=app.querySelector('[data-weapon-map]');
    if(preview) FanxingMap.mountWeaponPreview(preview,positions.filter(p=>p.mapPoint).map(p=>p.mapPoint));
  }
  async function open(hash, app, isCurrent) {
    const [route,search] = hash.split('?');
    document.title = '武器数据库 · GTA6繁星库';
    document.querySelector('#header-crumb').textContent = 'GTA 6 武器';
    app.innerHTML = '<main id="main" class="loading">正在载入武器资料…</main>';
    try {
      const slug = route.split('/')[2];
      if (slug && !/^[a-z0-9-]+$/.test(slug)) throw Error('Invalid weapon');
      const data = await load(slug ? 'data/weapons/' + slug + '.json?v=2' : 'data/weapons/catalog.json');
      if (!isCurrent()) return;
      if (slug) {
        document.querySelector('#header-crumb').innerHTML='<a class="header-previous" href="#/weapons">GTA 6 武器</a><span class="header-small-sep">/</span><span>'+escape(name(data.weapon))+'</span>';
        renderDetail(app,data);
      } else renderList(app,data,new URLSearchParams(search));
      window.scrollTo(0,0);
    } catch {
      if (isCurrent()) app.innerHTML = '<main id="main" class="empty">武器资料载入失败。<a class="linkbtn" href="#/weapons">返回武器数据库</a></main>';
    }
  }
  return {open};
})();
