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
      return m.entries;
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
      const entries = await manifest();
      if (!panelNode.isConnected) return;
      const entry = Object.prototype.hasOwnProperty.call(entries, options.slug) && entries[options.slug];
      if (!validEntry(entry)) {
        status.textContent = pictures.length
          ? '独立授权模型文件暂未收录，可查看 ' + pictures.length + ' 张原始图鉴图片（非 3D）。'
          : '已记录模型资料，独立可用的授权模型文件暂未收录。';
        button.hidden = true;
        return;
      }
      panelNode.hidden = false;
      status.textContent = '已收录独立授权模型，可旋转、缩放并查看材质。';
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
    if (holder.open) holder.close();
    holder.remove();
  }
  async function open(title, entry) {
    dispose();
    const dialog = document.createElement('dialog');
    dialog.className = 'model3d-dialog';
    dialog.setAttribute('aria-label', '载具 3D 模型查看器');
    dialog.innerHTML = '<div class="model3d-window"><header class="model3d-header"><div><span class="model3d-eyebrow">载具模型 · 独立预览</span><h2 class="model3d-title"></h2></div><button class="model3d-close" type="button" aria-label="关闭模型">×</button></header>' +
      '<div class="model3d-stage"><div class="model3d-message" role="status" aria-live="polite"><span class="model3d-spinner" aria-hidden="true"></span><span class="model3d-message-text">正在初始化查看器…</span></div></div>' +
      '<footer class="model3d-footer"><div class="model3d-tools"><button type="button" data-model-rotate aria-pressed="false" disabled>自动旋转</button><button type="button" data-model-reset disabled>重置视角</button><button type="button" data-model-expand aria-pressed="false">扩大预览</button></div><span class="model3d-hint">拖动旋转 · 手势或滚轮缩放</span></footer></div>';
    dialog.querySelector('.model3d-title').textContent = title;
    const stage = dialog.querySelector('.model3d-stage');
    const message = dialog.querySelector('.model3d-message');
    const messageText = dialog.querySelector('.model3d-message-text');
    const rotate = dialog.querySelector('[data-model-rotate]');
    const reset = dialog.querySelector('[data-model-reset]');
    const expand = dialog.querySelector('[data-model-expand]');
    dialog.querySelector('.model3d-close').onclick = dispose;
    dialog.addEventListener('close', () => { if (activeDialog === dialog) dispose(); });
    dialog.addEventListener('click', e => { if (e.target === dialog) dispose(); });
    document.body.append(dialog);
    activeDialog = dialog;
    dialog.showModal();
    expand.onclick = () => {
      const enlarged = dialog.classList.toggle('model3d-max');
      expand.textContent = enlarged ? '恢复预览' : '扩大预览';
      expand.setAttribute('aria-pressed', String(enlarged));
    };
    const failed = text => {
      if (activeDialog !== dialog) return;
      message.hidden = false;
      message.classList.add('model3d-error');
      messageText.textContent = text;
      rotate.disabled = reset.disabled = true;
    };
    try {
      const [src] = await Promise.all([assetUrl(entry), library()]);
      if (activeDialog !== dialog) return;
      const viewer = document.createElement('model-viewer');
      viewer.setAttribute('alt', title + '的 3D 模型');
      viewer.setAttribute('camera-controls', '');
      viewer.setAttribute('touch-action', 'pan-y');
      viewer.setAttribute('environment-image', 'neutral');
      viewer.setAttribute('shadow-intensity', '0.6');
      viewer.setAttribute('camera-orbit', '30deg 70deg auto');
      viewer.setAttribute('interaction-prompt', 'none');
      viewer.setAttribute('loading', 'eager');
      viewer.addEventListener('progress', event => {
        if (activeDialog !== dialog || message.hidden || message.classList.contains('model3d-error')) return;
        const progress = event.detail?.totalProgress;
        messageText.textContent = Number.isFinite(progress) ? '正在载入模型… ' + Math.round(progress * 100) + '%' : '正在载入模型…';
      });
      viewer.addEventListener('load', () => {
        if (activeDialog !== dialog) return;
        message.hidden = true;
        reset.disabled = rotate.disabled = false;
      }, {once: true});
      viewer.addEventListener('error', () => failed('模型载入失败。请检查文件完整性、网络及浏览器 WebGL 支持。'));
      rotate.onclick = () => {
        const on = rotate.getAttribute('aria-pressed') !== 'true';
        rotate.setAttribute('aria-pressed', String(on));
        rotate.textContent = on ? '停止旋转' : '自动旋转';
        if (on) viewer.setAttribute('auto-rotate', '');
        else viewer.removeAttribute('auto-rotate');
      };
      reset.onclick = () => {
        rotate.setAttribute('aria-pressed', 'false');
        rotate.textContent = '自动旋转';
        viewer.removeAttribute('auto-rotate');
        viewer.cameraOrbit = '30deg 70deg auto';
        viewer.cameraTarget = 'auto auto auto';
        viewer.fieldOfView = 'auto';
        if (typeof viewer.resetTurntableRotation === 'function') viewer.resetTurntableRotation(0);
        if (typeof viewer.jumpCameraToGoal === 'function') viewer.jumpCameraToGoal();
      };
      stage.prepend(viewer);
      messageText.textContent = '正在载入模型…';
      viewer.setAttribute('src', src);
    } catch (error) {
      failed('3D 查看器暂无法启动，请刷新重试。');
    }
  }
  return {panel, mount, dispose};
})();
