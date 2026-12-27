import {Platform} from 'react-native';

/**
 * Generates a self-contained, strict-CSP offline HTML shell for PDF.js rendering
 * inside a sandboxed WebView.
 *
 * Security guarantees:
 * - connect-src 'none' blocks every outbound network request
 * - isEvalSupported: false disables dynamic JS evaluation inside PDF.js
 * - Lazy page rendering & bounded canvas pool (keeps RAM low on low-end devices)
 */
export function buildPdfViewerHtml(options: {
  initialTheme: 'light' | 'dark' | 'sepia';
  initialScrollMode: 'vertical' | 'horizontal' | 'single';
  initialPage: number;
}): string {
  const baseAssetPrefix =
    Platform.OS === 'android' ? 'file:///android_asset/pdfjs' : 'pdfjs';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes" />
<meta http-equiv="Content-Security-Policy" content="default-src 'self' file: 'unsafe-inline' data: blob:; connect-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline';" />
<title>unfold PDF</title>
<style>
  :root {
    --bg: #F5F5F0;
    --page-bg: #FFFFFF;
    --text: #101114;
    --filter: none;
  }
  body.theme-dark {
    --bg: #101114;
    --page-bg: #181A1F;
    --text: #F5F5F0;
    --filter: invert(0.9) hue-rotate(180deg);
  }
  body.theme-sepia {
    --bg: #F4ECD8;
    --page-bg: #FBF6E8;
    --text: #3B2E1E;
    --filter: sepia(0.28) contrast(0.96);
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    overflow: hidden;
  }
  #scroller {
    width: 100%;
    height: 100%;
    overflow-y: auto;
    overflow-x: auto;
    padding: 12px 8px 80px 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    -webkit-overflow-scrolling: touch;
  }
  body.mode-horizontal #scroller {
    flex-direction: row;
    align-items: flex-start;
    overflow-x: auto;
    overflow-y: auto;
    scroll-snap-type: x mandatory;
    padding: 12px 16px;
  }
  body.mode-single #scroller {
    justify-content: flex-start;
    align-items: center;
    padding: 12px 8px 80px 8px;
  }
  body.mode-single .page-slot {
    display: none;
  }
  body.mode-single .page-slot.single-active {
    display: block;
  }
  .page-slot {
    position: relative;
    background: var(--page-bg);
    box-shadow: 0 2px 10px rgba(0,0,0,0.12);
    border-radius: 3px;
    flex-shrink: 0;
    overflow: hidden;
    user-select: text;
    -webkit-user-select: text;
  }
  body.mode-horizontal .page-slot {
    scroll-snap-align: center;
  }
  .page-canvas {
    display: block;
    width: 100%;
    height: 100%;
    filter: var(--filter);
  }
  .text-layer {
    position: absolute;
    left: 0;
    top: 0;
    right: 0;
    bottom: 0;
    overflow: hidden;
    line-height: 1;
    pointer-events: auto;
  }
  .text-layer span {
    position: absolute;
    color: transparent;
    white-space: pre;
    transform-origin: 0% 0%;
    cursor: text;
  }
  .text-layer span.search-hit {
    background: rgba(183, 255, 235, 0.55);
    border-bottom: 2px solid #0D6E59;
    border-radius: 2px;
  }
  .text-layer span.search-hit-active {
    background: rgba(253, 176, 34, 0.6);
    border-bottom: 2px solid #B42318;
  }
  .anno-layer {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .anno-layer.interactive {
    pointer-events: auto;
    touch-action: none;
  }
  .page-placeholder {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    opacity: 0.45;
  }
  .page-badge {
    position: absolute;
    right: 8px;
    bottom: 8px;
    background: rgba(16,17,20,0.68);
    color: #F5F5F0;
    font-size: 11px;
    padding: 2px 6px;
    border-radius: 4px;
    pointer-events: none;
  }
</style>
</head>
<body class="theme-${options.initialTheme} mode-${options.initialScrollMode}">
<div id="scroller"></div>
<script src="${baseAssetPrefix}/pdf.worker.legacy.js"></script>
<script src="${baseAssetPrefix}/pdf.legacy.js"></script>
<script>
(function() {
  var scroller = document.getElementById('scroller');
  var pdfDoc = null;
  var totalPages = 0;
  var currentPage = ${Math.max(1, options.initialPage)};
  var rotationDeg = 0;
  var zoomScale = 1.0;
  var scrollMode = '${options.initialScrollMode}';
  var activeTool = 'read'; // read | highlight | underline | ink | note
  var activeColor = '#B7FFEB';
  var annotations = [];
  var pageSlots = [];
  var renderedCache = new Map();
  var MAX_RENDERED_PAGES = 6;
  var searchHits = [];
  var activeHitIndex = -1;
  var currentSearchQuery = '';
  var observer = null;
  var draftPoints = [];
  var draftPage = 0;

  function post(type, payload) {
    try {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: type, payload: payload || {} }));
    } catch (e) {}
  }

  function b64ToUint8(b64) {
    var bin = atob(b64);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function evictFarPages(anchorPage) {
    if (renderedCache.size <= MAX_RENDERED_PAGES) return;
    var keys = Array.from(renderedCache.keys());
    keys.sort(function(a, b) { return Math.abs(b - anchorPage) - Math.abs(a - anchorPage); });
    while (renderedCache.size > MAX_RENDERED_PAGES && keys.length > 0) {
      var evictPage = keys.shift();
      if (Math.abs(evictPage - anchorPage) <= 1) continue;
      var slot = pageSlots[evictPage - 1];
      if (slot) {
        var canvas = slot.querySelector('canvas');
        if (canvas) {
          canvas.width = 1;
          canvas.height = 1;
        }
        var tl = slot.querySelector('.text-layer');
        if (tl) tl.innerHTML = '';
        slot.dataset.rendered = '0';
      }
      renderedCache.delete(evictPage);
    }
  }

  function renderAnnotationsForPage(pageNum) {
    var slot = pageSlots[pageNum - 1];
    if (!slot) return;
    var svg = slot.querySelector('.anno-layer');
    if (!svg) return;
    svg.innerHTML = '';
    var pageAnnos = annotations.filter(function(a) { return a.page === pageNum; });
    for (var i = 0; i < pageAnnos.length; i++) {
      var a = pageAnnos[i];
      if (a.type === 'ink' && a.points && a.points.length > 1) {
        var path = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        var pts = a.points.map(function(p) { return (p.x * 100) + ',' + (p.y * 100); }).join(' ');
        path.setAttribute('points', pts);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', a.color || '#0D6E59');
        path.setAttribute('stroke-width', '0.7');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(path);
      } else if ((a.type === 'highlight' || a.type === 'underline') && a.rects) {
        for (var j = 0; j < a.rects.length; j++) {
          var r = a.rects[j];
          var rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
          rect.setAttribute('x', (r.x * 100) + '%');
          rect.setAttribute('width', (r.width * 100) + '%');
          if (a.type === 'highlight') {
            rect.setAttribute('y', (r.y * 100) + '%');
            rect.setAttribute('height', (r.height * 100) + '%');
            rect.setAttribute('fill', a.color || '#B7FFEB');
            rect.setAttribute('fill-opacity', '0.45');
          } else {
            rect.setAttribute('y', ((r.y + r.height) * 100 - 0.35) + '%');
            rect.setAttribute('height', '0.45%');
            rect.setAttribute('fill', a.color || '#0D6E59');
          }
          svg.appendChild(rect);
        }
      } else if (a.type === 'note' && a.points && a.points[0]) {
        var pt = a.points[0];
        var circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', (pt.x * 100) + '%');
        circle.setAttribute('cy', (pt.y * 100) + '%');
        circle.setAttribute('r', '1.8%');
        circle.setAttribute('fill', '#B7FFEB');
        circle.setAttribute('stroke', '#101114');
        circle.setAttribute('stroke-width', '0.4');
        svg.appendChild(circle);
      }
    }
  }

  function renderTextOverlay(page, viewport, textLayerEl, pageNum) {
    textLayerEl.innerHTML = '';
    page.getTextContent().then(function(textContent) {
      var items = textContent.items || [];
      var q = currentSearchQuery.toLowerCase();
      for (var i = 0; i < items.length; i++) {
        var item = items[i];
        if (!item.str) continue;
        var tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
        var fontHeight = Math.hypot(tx[2], tx[3]);
        var span = document.createElement('span');
        span.textContent = item.str;
        span.style.left = tx[4] + 'px';
        span.style.top = (tx[5] - fontHeight) + 'px';
        span.style.fontSize = fontHeight + 'px';
        var angle = Math.atan2(tx[1], tx[0]);
        if (Math.abs(angle) > 0.01) {
          span.style.transform = 'rotate(' + angle + 'rad)';
        }
        if (q && item.str.toLowerCase().indexOf(q) !== -1) {
          span.className = 'search-hit';
        }
        textLayerEl.appendChild(span);
      }
    }).catch(function(){});
  }

  function renderPage(pageNum) {
    if (!pdfDoc || pageNum < 1 || pageNum > totalPages) return;
    var slot = pageSlots[pageNum - 1];
    if (!slot || slot.dataset.rendered === '1' || slot.dataset.rendering === '1') return;
    slot.dataset.rendering = '1';

    pdfDoc.getPage(pageNum).then(function(page) {
      var baseWidth = Math.max(280, scroller.clientWidth - 20) * zoomScale;
      var unscaled = page.getViewport({ scale: 1, rotation: rotationDeg });
      var scale = baseWidth / unscaled.width;
      var viewport = page.getViewport({ scale: scale, rotation: rotationDeg });

      slot.style.width = Math.round(viewport.width) + 'px';
      slot.style.height = Math.round(viewport.height) + 'px';

      var canvas = slot.querySelector('canvas');
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);

      var ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function() {
        slot.dataset.rendered = '1';
        slot.dataset.rendering = '0';
        var ph = slot.querySelector('.page-placeholder');
        if (ph) ph.style.display = 'none';
        renderedCache.set(pageNum, true);
        renderTextOverlay(page, viewport, slot.querySelector('.text-layer'), pageNum);
        renderAnnotationsForPage(pageNum);
        evictFarPages(pageNum);
      });
    }).catch(function() {
      slot.dataset.rendering = '0';
    });
  }

  function buildSlots() {
    scroller.innerHTML = '';
    pageSlots = [];
    renderedCache.clear();
    if (observer) observer.disconnect();

    var estWidth = Math.max(280, scroller.clientWidth - 20) * zoomScale;
    var estHeight = Math.round(estWidth * 1.414);

    observer = new IntersectionObserver(function(entries) {
      var mostVisiblePage = currentPage;
      var bestRatio = 0;
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        var p = Number(e.target.dataset.page);
        if (e.isIntersecting) {
          renderPage(p);
          renderPage(p + 1);
          if (e.intersectionRatio > bestRatio) {
            bestRatio = e.intersectionRatio;
            mostVisiblePage = p;
          }
        }
      }
      if (bestRatio > 0 && mostVisiblePage !== currentPage) {
        currentPage = mostVisiblePage;
        post('pageChanged', { page: currentPage, totalPages: totalPages });
      }
    }, { root: scroller, threshold: [0.05, 0.35, 0.6] });

    for (var p = 1; p <= totalPages; p++) {
      var slot = document.createElement('div');
      slot.className = 'page-slot';
      slot.dataset.page = String(p);
      slot.dataset.rendered = '0';
      slot.style.width = Math.round(estWidth) + 'px';
      slot.style.height = estHeight + 'px';

      var ph = document.createElement('div');
      ph.className = 'page-placeholder';
      ph.textContent = 'Page ' + p;
      slot.appendChild(ph);

      var canvas = document.createElement('canvas');
      canvas.className = 'page-canvas';
      slot.appendChild(canvas);

      var textLayer = document.createElement('div');
      textLayer.className = 'text-layer';
      slot.appendChild(textLayer);

      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'anno-layer' + (activeTool !== 'read' ? ' interactive' : ''));
      svg.setAttribute('viewBox', '0 0 100 100');
      svg.setAttribute('preserveAspectRatio', 'none');
      slot.appendChild(svg);

      var badge = document.createElement('div');
      badge.className = 'page-badge';
      badge.textContent = p + ' / ' + totalPages;
      slot.appendChild(badge);

      attachSlotInteractions(slot, p);
      scroller.appendChild(slot);
      pageSlots.push(slot);
      observer.observe(slot);
    }

    goToPage(currentPage);
  }

  function attachSlotInteractions(slot, pageNum) {
    var svg = slot.querySelector('.anno-layer');
    var lastTap = 0;

    slot.addEventListener('touchend', function(ev) {
      if (activeTool !== 'read') return;
      var sel = window.getSelection ? window.getSelection().toString().trim() : '';
      if (sel.length > 0) {
        post('textSelected', { text: sel, page: pageNum });
        return;
      }
      var now = Date.now();
      if (now - lastTap < 280) {
        zoomScale = zoomScale > 1.25 ? 1.0 : 1.75;
        rerenderAll();
        post('zoomChanged', { zoom: zoomScale });
      }
      lastTap = now;
    });

    svg.addEventListener('pointerdown', function(ev) {
      if (activeTool === 'read') return;
      var rect = svg.getBoundingClientRect();
      var x = (ev.clientX - rect.left) / rect.width;
      var y = (ev.clientY - rect.top) / rect.height;
      if (activeTool === 'note') {
        post('annotationCreated', {
          page: pageNum,
          type: 'note',
          color: activeColor,
          points: [{ x: x, y: y }]
        });
        return;
      }
      draftPage = pageNum;
      draftPoints = [{ x: x, y: y }];
    });

    svg.addEventListener('pointermove', function(ev) {
      if (draftPage !== pageNum || activeTool === 'read' || activeTool === 'note') return;
      var rect = svg.getBoundingClientRect();
      var x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      var y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
      draftPoints.push({ x: x, y: y });
    });

    svg.addEventListener('pointerup', function() {
      if (draftPage !== pageNum || draftPoints.length === 0) return;
      var pts = draftPoints;
      draftPoints = [];
      draftPage = 0;

      if (activeTool === 'ink') {
        post('annotationCreated', {
          page: pageNum,
          type: 'ink',
          color: activeColor,
          points: pts
        });
      } else if (activeTool === 'highlight' || activeTool === 'underline') {
        var minX = Math.min.apply(null, pts.map(function(p) { return p.x; }));
        var maxX = Math.max.apply(null, pts.map(function(p) { return p.x; }));
        var minY = Math.min.apply(null, pts.map(function(p) { return p.y; }));
        var maxY = Math.max.apply(null, pts.map(function(p) { return p.y; }));
        post('annotationCreated', {
          page: pageNum,
          type: activeTool,
          color: activeColor,
          rects: [{
            x: minX,
            y: minY,
            width: Math.max(0.04, maxX - minX),
            height: Math.max(0.025, maxY - minY)
          }]
        });
      }
    });
  }

  function rerenderAll() {
    renderedCache.clear();
    for (var i = 0; i < pageSlots.length; i++) {
      pageSlots[i].dataset.rendered = '0';
      pageSlots[i].dataset.rendering = '0';
    }
    renderPage(currentPage);
    if (currentPage > 1) renderPage(currentPage - 1);
    if (currentPage < totalPages) renderPage(currentPage + 1);
  }

  function goToPage(pageNum) {
    var clamped = Math.max(1, Math.min(totalPages || 1, pageNum));
    currentPage = clamped;
    if (scrollMode === 'single') {
      for (var i = 0; i < pageSlots.length; i++) {
        if (i === clamped - 1) pageSlots[i].classList.add('single-active');
        else pageSlots[i].classList.remove('single-active');
      }
      scroller.scrollTop = 0;
    }
    var slot = pageSlots[clamped - 1];
    if (slot) {
      if (scrollMode !== 'single') {
        slot.scrollIntoView({ behavior: 'auto', block: 'start', inline: 'center' });
      }
      renderPage(clamped);
    }
    post('pageChanged', { page: clamped, totalPages: totalPages });
  }

  function runSearch(query) {
    currentSearchQuery = (query || '').trim();
    searchHits = [];
    activeHitIndex = -1;
    if (!pdfDoc || !currentSearchQuery) {
      post('searchResults', { hits: [], query: '' });
      rerenderAll();
      return;
    }
    var qLower = currentSearchQuery.toLowerCase();
    var p = 1;
    function next() {
      if (p > totalPages) {
        post('searchResults', { hits: searchHits, query: currentSearchQuery });
        rerenderAll();
        if (searchHits.length > 0) {
          goToPage(searchHits[0].page);
        }
        return;
      }
      var pageNumber = p++;
      pdfDoc.getPage(pageNumber).then(function(page) {
        return page.getTextContent();
      }).then(function(tc) {
        var joined = (tc.items || []).map(function(i) { return i.str; }).join(' ');
        var idx = joined.toLowerCase().indexOf(qLower);
        if (idx !== -1) {
          var start = Math.max(0, idx - 36);
          var end = Math.min(joined.length, idx + qLower.length + 48);
          searchHits.push({
            id: 'hit_' + pageNumber + '_' + idx,
            page: pageNumber,
            snippet: joined.slice(start, end),
            matchIndex: idx
          });
        }
        next();
      }).catch(function() { next(); });
    }
    next();
  }

  function loadPdf(base64Data, password) {
    var bytes = b64ToUint8(base64Data);
    var task = pdfjsLib.getDocument({
      data: bytes,
      password: password || undefined,
      isEvalSupported: false,
      disableAutoFetch: true,
      disableStream: true
    });
    task.promise.then(function(doc) {
      pdfDoc = doc;
      totalPages = doc.numPages;
      buildSlots();
      Promise.all([
        doc.getMetadata().catch(function() { return {}; }),
        doc.getOutline().catch(function() { return []; })
      ]).then(async function(res) {
        var meta = (res[0] && res[0].info) ? res[0].info : {};
        var outline = res[1] || [];
        var mappedOutline = [];
        async function resolvePageNumber(dest) {
          try {
            var resolved = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
            if (Array.isArray(resolved) && resolved[0]) {
              var idx = await doc.getPageIndex(resolved[0]);
              return idx + 1;
            }
          } catch (e) {}
          return 1;
        }
        async function mapItems(items, depth) {
          for (var i = 0; i < items.length && mappedOutline.length < 150; i++) {
            var it = items[i];
            var pageNum = await resolvePageNumber(it.dest);
            var prefix = depth > 0 ? '  '.repeat(Math.min(depth, 3)) + '↳ ' : '';
            mappedOutline.push({
              id: 'ol_' + mappedOutline.length + '_' + (it.title || ''),
              title: prefix + (it.title || 'Section'),
              page: pageNum
            });
            if (Array.isArray(it.items) && it.items.length > 0) {
              await mapItems(it.items, depth + 1);
            }
          }
        }
        await mapItems(outline, 0);
        post('loaded', {
          pageCount: totalPages,
          metadata: {
            title: meta.Title || undefined,
            author: meta.Author || undefined,
            subject: meta.Subject || undefined
          },
          outline: mappedOutline
        });
      });
    }).catch(function(err) {
      if (err && err.name === 'PasswordException') {
        post('passwordRequired', { code: err.code === 2 ? 'INVALID_PASSWORD' : 'PASSWORD_REQUIRED' });
      } else {
        post('error', { message: err && err.message ? err.message : 'Unable to render PDF document.' });
      }
    });
  }

  window.__unfoldCmd = function(cmd) {
    if (!cmd || !cmd.type) return;
    switch (cmd.type) {
      case 'loadPdf':
        loadPdf(cmd.base64, cmd.password);
        break;
      case 'goToPage':
        goToPage(cmd.page);
        break;
      case 'setTheme':
        document.body.classList.remove('theme-light', 'theme-dark', 'theme-sepia');
        document.body.classList.add('theme-' + cmd.theme);
        break;
      case 'setScrollMode':
        scrollMode = cmd.mode;
        document.body.classList.remove('mode-vertical', 'mode-horizontal', 'mode-single');
        document.body.classList.add('mode-' + cmd.mode);
        goToPage(currentPage);
        break;
      case 'rotate':
        rotationDeg = (rotationDeg + 90) % 360;
        rerenderAll();
        break;
      case 'setZoom':
        zoomScale = Math.max(0.75, Math.min(3.5, cmd.zoom || 1.0));
        rerenderAll();
        break;
      case 'search':
        runSearch(cmd.query);
        break;
      case 'setTool':
        activeTool = cmd.tool || 'read';
        activeColor = cmd.color || '#B7FFEB';
        var layers = document.querySelectorAll('.anno-layer');
        for (var i = 0; i < layers.length; i++) {
          if (activeTool === 'read') layers[i].classList.remove('interactive');
          else layers[i].classList.add('interactive');
        }
        break;
      case 'setAnnotations':
        annotations = cmd.annotations || [];
        for (var p = 1; p <= totalPages; p++) {
          renderAnnotationsForPage(p);
        }
        break;
    }
  };

  post('ready', {});
})();
</script>
</body>
</html>`;
}
