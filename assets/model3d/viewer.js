'use strict';
/* Local renderer for independently supplied, explicitly authorized GLB assets.
 * The presence of a catalog model ID does not imply that a model is available.
 */
window.FanxingVehicleModels = (() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const root = new URL('./', document.baseURI);
  const fileUrl = path => new URL(path, root).href;
  const pathPattern = /^assets\/model3d\/models\/([a-f0-9]{64})\.glb$/;
  const commitRootPattern = /^https:\/\/raw\.githubusercontent\.com\/a13881815653-bot\/GTA6-FanXingKu\/[a-f0-9]{40}\/$/i;
  const maxBytes = 45 * 1024 * 1024;
  let manifestPromise, hostingPromise, libraryPromise, activeDialog;

  async function readJson(path) {
    const response = await fetch(fileUrl(path));
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  }
  function manifest() {
    if (!manifestPromise) manifestPromise = readJson('data/model3d/manifest.json').then(m => {
      if (m?.format !== 'fanxing-model3d-v1' || !m.entries || typeof m.entries !== 'object' || Array.isArray(m.entries))
        throw new Error('Invalid 3D manifest');
      return m;
    }).catch(error => {
      manifestPromise = null;
      throw error;
    });
    return manifestPromise;
  }
  function hosting() {
    if (!hostingPromise) hostingPromise = readJson('data/map/photo-hosting.json').catch(() => ({}));
    return hostingPromise;
  }
  function validEntry(entry) {
    if (!entry || typeof entry !== 'object') return false;
    const match = String(entry.path || '').match(pathPattern);
    return !!match && match[1] === entry.sha256 &&
      Number.isSafeInteger(entry.bytes) && entry.bytes > 20 && entry.bytes <= maxBytes &&
      typeof entry.source === 'string' && entry.source.trim() &&
      typeof entry.license === 'string' && entry.license.trim();
  }
  const remoteModelID = /^[a-z0-9_][a-z0-9_-]*$/;
  const sharedTextureName = /^[a-f0-9]{16}(?:_lit)?\.webp$/;
  const sizeLabel = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.ceil(bytes / 1024) + ' KB';
  function remoteEntry(registry, slug) {
    return remoteModelEntry(registry, registry?.remote?.bindings?.[slug]);
  }
  function remoteModelEntry(registry, id) {
    const remote = registry?.remote;
    if (!remote || !commitRootPattern.test(remote.assetRoot || '')) return null;
    if (typeof id !== 'string' || !remoteModelID.test(id)) return null;
    const qualities = remote.models?.[id];
    if (!qualities || typeof qualities !== 'object') return null;
    for (const quality of ['lod', 'hi']) {
      const item = qualities[quality];
      if (!item || item.path !== 'models/' + quality + '/' + id + '.glb' ||
          !/^[a-f0-9]{64}$/.test(item.sha256 || '') ||
          !Number.isSafeInteger(item.bytes) || item.bytes <= 20 || item.bytes > maxBytes ||
          !Array.isArray(item.textures)) return null;
      for (const name of item.textures) {
        const tex = remote.textures?.[name];
        if (!sharedTextureName.test(name) || tex?.path !== 'shared/textures/' + name ||
            !/^[a-f0-9]{64}$/.test(tex.sha256 || '') || !Number.isSafeInteger(tex.bytes) ||
            tex.bytes <= 0 || tex.bytes > 32 * 1024 * 1024) return null;
      }
    }
    return {remote:true, modelId:id, assetRoot: remote.assetRoot, lod:qualities.lod, hi:qualities.hi, wheel:remote.wheels?.mounts?.[id], components:remote.wheels?.components};
  }
  // The independently delivered collection includes models absent from the
  // current vehicle catalog. Expose them by their exact asset ID rather than
  // guessing a vehicle name or fabricating a catalog record.
  async function directory(host, vehicles, media) {
    host.innerHTML='<main id="main" class="model3d-directory"><section class="controls"><div class="toolbar"><h1 class="catalog-heading">◇ 3D 模型库</h1><div class="searchbox"><input type="search" aria-label="搜索模型" placeholder="搜索车型名称或模型编号…" class="model3d-search"></div></div><p class="model3d-directory-summary" role="status">正在读取模型目录…</p></section><div class="grid model3d-directory-grid"></div><div class="pagination model3d-directory-pages"></div></main>';
    const main=host.querySelector('.model3d-directory');
    try {
      const registry=await manifest();
      if (!main.isConnected) return;
      const remote=registry.remote;
      if (!remote) {
        main.querySelector('.model3d-directory-summary').textContent='独立模型库暂未收录。';
        return;
      }
      const byId=new Map();
      for(const record of vehicles){
        const id=remote.bindings?.[record.slug];
        if(!id)continue;
        if(!byId.has(id))byId.set(id,[]);
        byId.get(id).push(record);
      }
      const rows=Object.keys(remote.models).sort().map(id=>{
        const associated=byId.get(id)||[];
        const primary=associated.find(v=>!v.is_standout)||associated[0];
        const title=primary?.name_display||primary?.name_zh||primary?.name_en||id;
        const cover=primary&&media[primary.cover_url];
        return {id,associated,primary,title,cover,search:[id,...associated.flatMap(v=>[v.name_display,v.name_zh,v.name_en,v.manufacturer_zh,v.manufacturer_en])].join(' ').toLowerCase()};
      });
      const input=main.querySelector('.model3d-search'),grid=main.querySelector('.model3d-directory-grid'),
        pages=main.querySelector('.model3d-directory-pages'),summary=main.querySelector('.model3d-directory-summary');
      let page=1;
      function render(){
        const filtered=rows.filter(row=>row.search.includes(input.value.trim().toLowerCase()));
        const n=Math.max(1,Math.ceil(filtered.length/24));
        page=Math.min(n,page);
        summary.textContent='原始双档模型 '+rows.length+' 种 · 匹配 '+filtered.length+' 种 · 第 '+page+' / '+n+' 页（轮组按原始配置装配）';
        grid.innerHTML=filtered.slice((page-1)*24,page*24).map(row=>
          '<article class="card model3d-directory-card"><div class="cover">'+
          (row.cover?'<img loading="lazy" decoding="async" alt="图鉴参考图片" src="'+esc(row.cover)+'">':'<div class="model3d-directory-empty">◇<small>未关联图鉴</small></div>')+
          '</div><div class="model3d-directory-info"><h3>'+esc(row.title)+'</h3><span class="en">'+esc(row.id)+'</span><p>'+ (row.associated.length?'关联 '+row.associated.length+' 条载具资料':'原始模型编号 · 未关联载具资料')+'</p><div class="model3d-panel-actions"><button type="button" data-model-id="'+esc(row.id)+'" class="model3d-open">查看 3D 模型</button>'+
          (row.primary?'<a href="#/vehicles/'+encodeURIComponent(row.primary.slug)+'" class="model3d-directory-link">载具详情 ›</a>':'')+'</div></div></article>'
        ).join('')||'<p class="empty">未找到匹配模型。</p>';
        pages.innerHTML='<button type="button" data-dir-page="'+(page-1)+'" '+(page===1?'disabled':'')+'>上一页</button><span>'+page+' / '+n+'</span><button type="button" data-dir-page="'+(page+1)+'" '+(page===n?'disabled':'')+'>下一页</button>';
        grid.querySelectorAll('[data-model-id]').forEach(b=>b.onclick=()=>{
          const model=remoteModelEntry(registry,b.dataset.modelId);
          if(model)open(rows.find(r=>r.id===b.dataset.modelId).title,model);
        });
        pages.querySelectorAll('[data-dir-page]').forEach(b=>b.onclick=()=>{
          page=Number(b.dataset.dirPage);render();main.scrollIntoView({block:'start'});
        });
      }
      input.addEventListener('input',()=>{page=1;render()});
      render();
    } catch(error) {
      if(main.isConnected)main.querySelector('.model3d-directory-summary').textContent='模型目录暂无法载入，请稍后刷新。';
    }
  }
  async function assetUrl(entry) {
    const images = await hosting();
    if (Array.isArray(images.externalModelPaths) && images.externalModelPaths.includes(entry.path)) {
      if (!commitRootPattern.test(images.rawBase || '')) throw new Error('Invalid model hosting manifest');
      return images.rawBase + entry.path;
    }
    return fileUrl(entry.path);
  }
  function library() {
    if (!libraryPromise) {
      /* Disallow accidental third-party decoder loading. Imports accept only
       * embedded, uncompressed models, so these are deliberately unused. */
      window.ModelViewerElement = {
        dracoDecoderLocation: fileUrl('assets/model3d/vendor/'),
        ktx2TranscoderLocation: fileUrl('assets/model3d/vendor/'),
        lottieLoaderLocation: fileUrl('assets/model3d/vendor/unused-lottie-loader.js')
      };
      libraryPromise = import(fileUrl('assets/model3d/vendor/model-viewer.min.js?v=4.0.0'))
        .then(() => customElements.whenDefined('model-viewer')).catch(error => {
          libraryPromise = null;
          throw error;
        });
    }
    return libraryPromise;
  }
  function panel(metadata) {
    const modelName = metadata?.model;
    return '<section class="panel model3d-panel" data-model3d-panel ' + (modelName ? '' : 'hidden') +
      '><h2><span class="section-icon" aria-hidden="true">◇</span>3D 模型</h2>' +
      '<p class="model3d-status" role="status">正在核对可用模型…</p>' +
      (modelName ? '<p class="notes">模型编号：' + esc(modelName) +
        (metadata.wheelCount != null ? ' · 车轮：' + esc(metadata.wheelCount) : '') + '</p>' : '') +
      '<div class="model3d-panel-actions"><button class="model3d-open" type="button" hidden>查看 3D 模型</button><button class="model3d-photo-open" type="button" hidden>多角度图片预览</button></div></section>';
  }
  async function mount(panelNode, options) {
    if (!panelNode) return;
    const status = panelNode.querySelector('.model3d-status');
    const button = panelNode.querySelector('.model3d-open');
    const fallback = panelNode.querySelector('.model3d-photo-open');
    // Use only the existing original, locally mapped vehicle images. Never
    // invent intermediate viewpoints or label a slideshow as a 3D model.
    const pictures = [...new Set((options.photos || []).filter(path =>
      typeof path === 'string' && /^assets\/media\/[a-f0-9]+\.(?:webp|png|jpg|jpeg|avif)$/i.test(path)))];
    if (pictures.length) {
      panelNode.hidden = false;
      fallback.hidden = false;
      fallback.textContent = pictures.length > 1 ? '多角度图片预览（非 3D）' : '原始图片预览（非 3D）';
      fallback.onclick = () => openPictures(options.name, pictures);
    }
    try {
      const registry = await manifest();
      if (!panelNode.isConnected) return;
      const entries = registry.entries;
      const local = Object.prototype.hasOwnProperty.call(entries, options.slug) && entries[options.slug];
      const entry = validEntry(local) ? local : remoteEntry(registry, options.slug);
      if (!entry) {
        status.textContent = pictures.length
          ? '独立授权模型文件暂未收录，可查看 ' + pictures.length + ' 张原始图鉴图片（非 3D）。'
          : '已记录模型资料，独立可用的授权模型文件暂未收录。';
        button.hidden = true;
        return;
      }
      panelNode.hidden = false;
      status.textContent = entry.remote
        ? '已收录双档原始3D模型 · 低模 ' + sizeLabel(entry.lod.bytes) + ' · 高清 ' + sizeLabel(entry.hi.bytes) + '（按需加载）'
        : '已收录独立授权模型，可旋转、缩放并查看材质。';
      button.hidden = false;
      button.onclick = () => open(options.name, entry);
    } catch (error) {
      if (panelNode.isConnected) status.textContent = '模型目录暂无法载入，请稍后重试。';
    }
  }

  function openPictures(title, pictures) {
    dispose();
    const dialog = document.createElement('dialog');
    dialog.className = 'model3d-dialog model3d-photo-dialog';
    dialog.setAttribute('aria-label', '原始图片预览（非 3D）');
    dialog.innerHTML = '<div class="model3d-window"><header class="model3d-header"><div><span class="model3d-eyebrow">原始图鉴 · 非 3D</span><h2 class="model3d-title"></h2></div><button class="model3d-close" type="button" aria-label="关闭图片预览">×</button></header>' +
      '<div class="model3d-stage model3d-photo-stage"><img class="model3d-original-image" draggable="false" alt="载具的原始图片"><button type="button" class="model3d-image-prev" aria-label="上一张">‹</button><button type="button" class="model3d-image-next" aria-label="下一张">›</button><div class="model3d-photo-counter" aria-live="polite"></div><div class="model3d-message" role="status"><span class="model3d-spinner" aria-hidden="true"></span><span class="model3d-message-text">正在载入原始图片…</span></div></div>' +
      '<footer class="model3d-footer"><div class="model3d-tools"><button data-photo-zoom-out type="button">−</button><span data-photo-zoom-value aria-live="polite">100%</span><button data-photo-zoom-in type="button">＋</button><button data-photo-reset type="button">重置</button><button data-model-expand type="button" aria-pressed="false">扩大预览</button></div><span class="model3d-hint">滑动切换图片 · 放大后拖动查看 · 非连续 360°</span></footer></div>';
    dialog.querySelector('.model3d-title').textContent = title;
    const stage = dialog.querySelector('.model3d-photo-stage');
    const image = stage.querySelector('img');
    const previous = stage.querySelector('.model3d-image-prev');
    const next = stage.querySelector('.model3d-image-next');
    const count = stage.querySelector('.model3d-photo-counter');
    const message = stage.querySelector('.model3d-message');
    const messageText = message.querySelector('.model3d-message-text');
    const plus = dialog.querySelector('[data-photo-zoom-in]');
    const minus = dialog.querySelector('[data-photo-zoom-out]');
    const zoomValue = dialog.querySelector('[data-photo-zoom-value]');
    const expand = dialog.querySelector('[data-model-expand]');
    let current = 0, zoom = 1, tx = 0, ty = 0, gesture = null, request = 0;
    function updateTransform() {
      const maxX = Math.max(0, stage.clientWidth * (zoom - 1) / 2);
      const maxY = Math.max(0, stage.clientHeight * (zoom - 1) / 2);
      tx = Math.max(-maxX, Math.min(maxX, tx));
      ty = Math.max(-maxY, Math.min(maxY, ty));
      image.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + zoom + ')';
      zoomValue.textContent = Math.round(zoom * 100) + '%';
      plus.disabled = zoom >= 3;
      minus.disabled = zoom <= 1;
      stage.classList.toggle('model3d-zoomed', zoom > 1);
    }
    function changeZoom(delta) {
      zoom = Math.max(1, Math.min(3, zoom + delta));
      if (zoom === 1) tx = ty = 0;
      updateTransform();
    }
    function show(index) {
      current = (pictures.length + index) % pictures.length;
      zoom = 1; tx = ty = 0; updateTransform();
      const serial = ++request;
      message.hidden = false;
      message.classList.remove('model3d-error');
      messageText.textContent = '正在载入原始图片…';
      count.textContent = (current + 1) + ' / ' + pictures.length;
      image.onload = () => { if (activeDialog === dialog && serial === request) message.hidden = true; };
      image.onerror = () => {
        if (activeDialog !== dialog || serial !== request) return;
        message.classList.add('model3d-error');
        messageText.textContent = '原始图片载入失败，可切换其他图片。';
      };
      image.src = fileUrl(pictures[current]);
    }
    previous.hidden = next.hidden = pictures.length < 2;
    previous.onclick = () => show(current - 1);
    next.onclick = () => show(current + 1);
    plus.onclick = () => changeZoom(.25);
    minus.onclick = () => changeZoom(-.25);
    dialog.querySelector('[data-photo-reset]').onclick = () => { zoom = 1; tx = ty = 0; updateTransform(); };
    expand.onclick = () => {
      const enlarged = dialog.classList.toggle('model3d-max');
      expand.textContent = enlarged ? '恢复预览' : '扩大预览';
      expand.setAttribute('aria-pressed', String(enlarged));
      updateTransform();
    };
    stage.addEventListener('pointerdown', e => {
      if (e.target.closest('button') || !e.isPrimary || e.button !== 0) return;
      gesture = {pointer: e.pointerId, x: e.clientX, y: e.clientY, tx, ty};
      try { stage.setPointerCapture(e.pointerId); } catch (_) {}
    });
    stage.addEventListener('pointermove', e => {
      if (!gesture || gesture.pointer !== e.pointerId || zoom <= 1) return;
      tx = gesture.tx + e.clientX - gesture.x;
      ty = gesture.ty + e.clientY - gesture.y;
      updateTransform();
    });
    stage.addEventListener('pointerup', e => {
      if (!gesture || gesture.pointer !== e.pointerId) return;
      const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
      gesture = null;
      if (zoom === 1 && pictures.length > 1 && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.35)
        show(current + (dx < 0 ? 1 : -1));
    });
    stage.addEventListener('pointercancel', () => { gesture = null; });
    dialog.addEventListener('keydown', e => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); show(current - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); show(current + 1); }
      if (e.key === '+' || e.key === '=') changeZoom(.25);
      if (e.key === '-') changeZoom(-.25);
    });
    dialog.querySelector('.model3d-close').onclick = dispose;
    dialog.addEventListener('close', () => { if (activeDialog === dialog) dispose(); });
    dialog.addEventListener('click', e => { if (e.target === dialog) dispose(); });
    document.body.append(dialog);
    activeDialog = dialog;
    dialog.showModal();
    show(current);
  }

  function dispose() {
    if (!activeDialog) return;
    const holder = activeDialog;
    activeDialog = null;
    holder.querySelector('model-viewer')?.remove();
    holder.modelCleanup?.();
    if (holder.open) holder.close();
    holder.remove();
  }
  async function open(title, entry) {
    dispose();
    const dialog = document.createElement('dialog');
    dialog.className = 'model3d-dialog';
    dialog.setAttribute('aria-label', '载具 3D 模型查看器');
    dialog.innerHTML = '<div class="model3d-window"><header class="model3d-header"><div><span class="model3d-eyebrow">载具模型 · 独立预览</span><h2 class="model3d-title"></h2></div><button class="model3d-close" type="button" aria-label="关闭模型">×</button></header>' +
      (entry.remote ? '<div class="model3d-quality" aria-label="模型画质"><button type="button" data-model-quality="lod" aria-pressed="true">低模 · ' + sizeLabel(entry.lod.bytes) + '</button><button type="button" data-model-quality="hi" aria-pressed="false">高清 · ' + sizeLabel(entry.hi.bytes) + '</button><span class="model3d-hint">' + (entry.wheel?.status==='mounted'?'原始轮组已装配':entry.wheel?.status==='unconfigured'?'暂无原厂轮组配置':'原始模型预览') + '</span></div>' : '') +
      '<div class="model3d-stage"><div class="model3d-message" role="status" aria-live="polite"><span class="model3d-spinner" aria-hidden="true"></span><span class="model3d-message-text">正在初始化查看器…</span></div></div>' +
      '<footer class="model3d-footer"><div class="model3d-tools"><button type="button" data-model-rotate aria-pressed="false" disabled>自动旋转</button><button type="button" data-model-reset disabled>重置视角</button><button type="button" data-model-expand aria-pressed="false">扩大预览</button></div><span class="model3d-hint">拖动旋转 · 手势或滚轮缩放</span></footer></div>';
    dialog.querySelector('.model3d-title').textContent = title;
    const stage = dialog.querySelector('.model3d-stage'), message = dialog.querySelector('.model3d-message');
    const messageText = dialog.querySelector('.model3d-message-text'), rotate = dialog.querySelector('[data-model-rotate]');
    const reset = dialog.querySelector('[data-model-reset]'), expand = dialog.querySelector('[data-model-expand]');
    const qualityButtons = [...dialog.querySelectorAll('[data-model-quality]')];
    let viewer, serial=0, currentQuality='lod', blobUrl, controller;
    dialog.modelCleanup=()=>{controller?.abort();if(blobUrl)URL.revokeObjectURL(blobUrl);};
    dialog.querySelector('.model3d-close').onclick = dispose;
    dialog.addEventListener('close', () => { if (activeDialog === dialog) dispose(); });
    dialog.addEventListener('click', e => { if (e.target === dialog) dispose(); });
    document.body.append(dialog);activeDialog = dialog;dialog.showModal();
    expand.onclick = () => {
      const enlarged = dialog.classList.toggle('model3d-max');
      expand.textContent = enlarged ? '恢复预览' : '扩大预览';
      expand.setAttribute('aria-pressed', String(enlarged));
    };
    const setBusy = busy => qualityButtons.forEach(b => b.disabled=busy);
    const failed = (text, request) => {
      if (activeDialog !== dialog || request!==serial) return;
      message.hidden = false;message.classList.add('model3d-error');messageText.textContent = text;
      rotate.disabled = reset.disabled = true;setBusy(false);
    };
    rotate.onclick = () => {
      if (!viewer) return;
      const on=rotate.getAttribute('aria-pressed')!=='true';
      rotate.setAttribute('aria-pressed', String(on));rotate.textContent=on?'停止旋转':'自动旋转';
      if(on)viewer.setAttribute('auto-rotate','');else viewer.removeAttribute('auto-rotate');
    };
    reset.onclick = () => {
      if(!viewer)return;
      rotate.setAttribute('aria-pressed','false');rotate.textContent='自动旋转';
      viewer.removeAttribute('auto-rotate');viewer.cameraOrbit='210deg 70deg 90%';viewer.cameraTarget='auto auto auto';viewer.fieldOfView='auto';
      if(typeof viewer.resetTurntableRotation==='function')viewer.resetTurntableRotation(0);
      if(typeof viewer.jumpCameraToGoal==='function')viewer.jumpCameraToGoal();
    };
    async function load(quality) {
      const request=++serial;currentQuality=quality;
      controller?.abort();controller=new AbortController();
      if(blobUrl){URL.revokeObjectURL(blobUrl);blobUrl=null;}
      qualityButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.modelQuality===quality)));
      let orbit='210deg 70deg 90%',target='auto auto auto';
      if(viewer?.loaded){
        try{
          const o=viewer.getCameraOrbit(), t=viewer.getCameraTarget();
          if([o.theta,o.phi,o.radius].every(Number.isFinite))orbit=o.theta+'rad '+o.phi+'rad '+o.radius+'m';
          if([t.x,t.y,t.z].every(Number.isFinite))target=t.x+'m '+t.y+'m '+t.z+'m';
        }catch(_){}
      }
      if(viewer){viewer.removeAttribute('src');viewer.remove();viewer=null}
      setBusy(true);rotate.disabled=reset.disabled=true;
      rotate.setAttribute('aria-pressed','false');rotate.textContent='自动旋转';
      message.hidden=false;message.classList.remove('model3d-error');messageText.textContent='正在初始化查看器…';
      try{
        const signal=controller.signal;
        const assembled=entry.remote&&entry.wheel?.status==='mounted';
        if(assembled)messageText.textContent='正在装配原厂轮组…';
        const [src]=await Promise.all([assembled?import(fileUrl('assets/model3d/wheels.js?v=3')).then(m=>m.assemble(entry,quality,signal)):entry.remote?Promise.resolve(entry.assetRoot+entry[quality].path):assetUrl(entry),library()]);
        if(activeDialog!==dialog||request!==serial){if(assembled)URL.revokeObjectURL(src);return;}
        if(assembled)blobUrl=src;
        const v=document.createElement('model-viewer');viewer=v;
        v.setAttribute('alt',title+'的 3D 模型');v.setAttribute('camera-controls','');v.setAttribute('touch-action','pan-y');
        v.setAttribute('environment-image','neutral');v.setAttribute('shadow-intensity','0.6');
        v.setAttribute('camera-orbit',orbit);v.setAttribute('camera-target',target);
        v.setAttribute('interaction-prompt','none');v.setAttribute('loading','eager');
        v.addEventListener('progress',event=>{
          if(activeDialog!==dialog||request!==serial||message.hidden||message.classList.contains('model3d-error'))return;
          const progress=event.detail?.totalProgress;
          messageText.textContent=(entry.remote?(quality==='hi'?'正在载入高清模型…':'正在载入低模…'):'正在载入模型…')+(Number.isFinite(progress)?' '+Math.round(progress*100)+'%':'');
        });
        v.addEventListener('load',()=>{
          if(activeDialog!==dialog||request!==serial)return;
          message.hidden=true;reset.disabled=rotate.disabled=false;setBusy(false);
        },{once:true});
        v.addEventListener('error',()=>failed('模型载入失败。请检查网络、模型资源及浏览器 WebGL 支持；可切换另一个档位。',request));
        stage.prepend(v);messageText.textContent=quality==='hi'?'正在载入高清模型…':'正在载入模型…';v.dataset.quality=quality;v.setAttribute('src',src);
      }catch(error){failed('3D 查看器暂无法启动，请刷新重试。',request)}
    }
    qualityButtons.forEach(b=>b.onclick=()=>{
      if(b.dataset.modelQuality!==currentQuality||message.classList.contains('model3d-error'))load(b.dataset.modelQuality);
    });
    load('lod');
  }
  return {panel, mount, dispose, directory};
})();
