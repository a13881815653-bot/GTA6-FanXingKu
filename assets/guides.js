'use strict';
window.FanxingGuides = (() => {
  const titles = {animals:'动物图鉴',strangers:'陌生人任务',missions:'任务图鉴',characters:'角色图鉴',gangs:'帮派图鉴'};
  const cache = new Map();
  function load(path) {
    if (!cache.has(path)) {
      cache.set(path,fetch('data/guides/'+path+'.json?v=2').then(response=>{
        if (!response.ok) throw Error('HTTP '+response.status);
        return response.json();
      }).catch(error=>{cache.delete(path);throw error;}));
    }
    return cache.get(path);
  }
  function pageLink(category,params,changes) {
    const query=new URLSearchParams(params);
    for(const [key,value] of Object.entries(changes)) {
      if(value) query.set(key,value);else query.delete(key);
    }
    return '#/'+category+(query.size?'?'+query:'');
  }
  function list(app,category,data,params) {
    const query=params.get('q')||'', group=params.get('group')||'';
    const needle=query.trim().toLocaleLowerCase();
    const rows=data.cards.filter(card=>(!group||card.group===group)&&
      (!needle||needle.split(/\s+/).every(term=>card.text.toLocaleLowerCase().includes(term))));
    const main=app.querySelector('main');
    const head=main.firstElementChild;
    const count=head?.nextElementSibling;
    if(category==='animals'||needle||group) {
      const pageSize=category==='animals'?24:Math.max(1,rows.length);
      const pages=Math.max(1,Math.ceil(rows.length/pageSize));
      const page=Math.max(1,Math.min(pages,Number(params.get('page'))||1));
      for(const element of [...main.children].slice(2)) element.remove();
      if(count)count.textContent='共 '+rows.length+(category==='animals'?' 种动物 · 第 '+page+' / '+pages+' 页':' 条记录');
      const grid=document.createElement('div');
      grid.className='gta6Db_grid__J06Vi';
      grid.innerHTML=rows.slice((page-1)*pageSize,page*pageSize).map(card=>card.html).join('')||'<p>没有匹配的记录。</p>';
      main.append(grid);
      if(pages>1){
        const nav=document.createElement('nav');
        nav.className='guide-pagination';nav.setAttribute('aria-label','分页');
        for(const [label,n] of [['上一页',page-1],...Array.from({length:pages},(_,i)=>[String(i+1),i+1]),['下一页',page+1]]){
          const el=document.createElement(n<1||n>pages?'span':'a');
          el.textContent=label;
          if(el.tagName==='A')el.href=pageLink(category,params,{page:n===1?'':n});
          if(n===page)el.setAttribute('aria-current','page');
          nav.append(el);
        }
        main.append(nav);
      }
    }
    head?.querySelectorAll('a[href]').forEach(a=>{
      const original=a.getAttribute('href');
      if(category==='animals'&&original.startsWith('#/animals')){
        const target=new URLSearchParams(original.split('?')[1]);
        const value=target.get('group')||'';
        a.href=pageLink(category,params,{group:value,page:''});
        a.classList.toggle('guide-current',value===group);
      }
    });
    const form=head?.querySelector('form');
    if(form){
      const input=form.querySelector('input[name="q"]');
      input.value=query;input.setAttribute('aria-label','搜索'+titles[category]);
      form.onsubmit=event=>{event.preventDefault();location.hash=pageLink(category,params,{q:input.value.trim(),page:''});};
    }
  }
  function detail(main,data) {
    const gallery=main.querySelectorAll('.gta6Db_clickableImg__A2fo3, .gta6Db_shotItem__tq1aE');
    const images=[...gallery].map(box=>box.querySelector('img')).filter(Boolean);
    if(images.length){
      const dialog=document.createElement('dialog');
      dialog.className='guide-gallery';dialog.innerHTML='<button type="button" data-close>关闭</button><button type="button" data-prev>上一张</button><img alt=""><button type="button" data-next>下一张</button><p></p>';
      main.append(dialog);
      let active=0;
      const refresh=()=>{dialog.querySelector('img').src=images[active].src;dialog.querySelector('img').alt=images[active].alt;dialog.querySelector('p').textContent=(active+1)+' / '+images.length;};
      images.forEach((image,index)=>{
        const button=image.closest('.gta6Db_clickableImg__A2fo3, .gta6Db_shotItem__tq1aE');
        button.tabIndex=0;button.setAttribute('role','button');button.setAttribute('aria-label','查看图片');
        button.onclick=()=>{active=index;refresh();dialog.showModal();};
        button.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();button.click();}};
      });
      dialog.querySelector('[data-close]').onclick=()=>dialog.close();
      dialog.querySelector('[data-prev]').onclick=()=>{active=(active+images.length-1)%images.length;refresh();};
      dialog.querySelector('[data-next]').onclick=()=>{active=(active+1)%images.length;refresh();};
    }
    for(const preview of main.querySelectorAll('.gta6Db_miniMap__MQWfv')){
      const link=preview.parentElement.querySelector('a[href^="#/map?"]');
      if(!link)continue;
      const params=new URLSearchParams(link.hash.split('?')[1]);
      const point=params.get('point');
      const animal=params.get('animal');
      if(point){
        preview.classList.add('weapon-mini-map');
        preview.removeAttribute('role');preview.removeAttribute('tabindex');
        FanxingMap.mountPointPreview(preview,[point],{openPoint:point});
      }else if(animal&&data.spots){
        preview.classList.add('weapon-mini-map');
        preview.removeAttribute('role');preview.removeAttribute('tabindex');
        FanxingMap.mountPointPreview(preview,data.spots.markers,{openAnimal:animal,hints:data.spots.hints});
      }else if(params.has('type')){
        preview.hidden=true;
      }
    }
    for(const link of main.querySelectorAll('[data-source-heat]')){
      const external=document.createElement('a');
      external.href=link.dataset.sourceHeat;
      external.target='_blank';external.rel='noopener noreferrer';
      external.className='gta6Db_mapLink__CYaoV';
      external.textContent='查看原始热力分布 ↗';
      link.after(external);
      link.textContent='在繁星库地图查看出没地点 →';
    }
    main.addEventListener('click',event=>{
      const a=event.target.closest('a[href^="#"]:not([href^="#/"])');
      if(!a)return;
      const target=document.getElementById(a.getAttribute('href').slice(1));
      if(target){event.preventDefault();target.scrollIntoView({behavior:'smooth',block:'start'});}
    });
  }
  async function open(hash,app,isCurrent) {
    const [route,search]=hash.split('?');
    const [,category,slug]=route.split('/');
    if(!titles[category])return;
    document.title=titles[category]+' · GTA6繁星库';
    document.querySelector('#header-crumb').textContent=titles[category];
    app.innerHTML='<main id="main" class="loading">正在载入图鉴…</main>';
    try{
      if(slug&&!/^[a-z0-9-]+$/.test(slug))throw Error('Invalid entry');
      const data=slug?(await load(category+'/group-'+slug[0]))[slug]:await load(category);
      if(!data)throw Error('Entry not found');
      if(!isCurrent())return;
      app.innerHTML='<main id="main" class="guide-page '+(slug?'guide-detail':'guide-index')+'">'+data.html+'</main>';
      if(slug){
        const crumb=document.querySelector('#header-crumb');
        const back=document.createElement('a');back.href='#/'+category;back.textContent=titles[category];
        crumb.replaceChildren(back,document.createTextNode(' / '+data.title));
        detail(app.querySelector('main'),data);
      }else list(app,category,data,new URLSearchParams(search));
      window.scrollTo(0,0);
    }catch{
      if(isCurrent())app.innerHTML='<main id="main" class="empty">图鉴载入失败。 <a href="#/'+category+'">返回图鉴</a></main>';
    }
  }
  return {open,matches:hash=>/^#\/(animals|strangers|missions|characters|gangs)(?:[/?]|$)/.test(hash)};
})();
