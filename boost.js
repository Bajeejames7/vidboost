// Main world: tunes whatever video player the page / embed iframe uses.
(() => {
  if (window.__vidboost) return;
  window.__vidboost = true;
  const DEF = { enabled: true, buffer: 180, cap: 0, hud: true, startLow: false, shield: true, sandboxEmbeds: false, strictSites: ['vidbox.*', 'vidrift.*'] };
  const cfg = () => {
    try { return Object.assign({}, DEF, JSON.parse(document.documentElement.getAttribute('data-vidboost') || '{}')); }
    catch { return DEF; }
  };
  const players = new Set();
  let stalls = 0, blockedN = 0;

  // ---------- hls.js (what most free-stream embeds use) ----------
  function tuneHlsConfig(c) {
    c = c || {};
    const s = cfg();
    if (!s.enabled) return c;
    return Object.assign({}, c, {
      maxBufferLength: 30,                          // short at first so quality can settle, raised to s.buffer later
      maxMaxBufferLength: Math.max(600, s.buffer),
      maxBufferSize: 300 * 1000 * 1000,             // allow ~300 MB of buffered video
      backBufferLength: 120,                        // keep 2 min behind the playhead so small rewinds are instant
      startLevel: s.startLow ? 0 : -1,              // start lowest = instant start, ABR climbs up
      abrEwmaDefaultEstimate: 3000000,
      abrBandWidthFactor: 0.8,                      // drop quality early before a stall
      abrBandWidthUpFactor: 0.55,                   // only go up when clearly sustainable
      abrEwmaSlowVoD: 12,
      abrEwmaFastVoD: 4,
      startFragPrefetch: true,
      fragLoadingMaxRetry: 8,
      fragLoadingRetryDelay: 500,
      fragLoadingMaxRetryTimeout: 8000,
      manifestLoadingMaxRetry: 6,
      levelLoadingMaxRetry: 6,
      nudgeMaxRetry: 10,
      maxBufferHole: 0.5,
      highBufferWatchdogPeriod: 2,
      lowLatencyMode: false
    });
  }
  function applyCap(h) {
    const s = cfg();
    if (!h.levels || !h.levels.length) return;
    if (!s.enabled || !s.cap) { if (h.autoLevelCapping !== -1) h.autoLevelCapping = -1; return; }
    let idx = 0;
    h.levels.forEach((l, i) => { if ((l.height || 0) <= s.cap) idx = i; });
    if (h.autoLevelCapping !== idx) h.autoLevelCapping = idx;
    if (h.currentLevel > idx) h.nextLevel = idx;
  }
  function wrapHls(H) {
    if (!H || H.__vb || typeof H !== 'function') return H;
    class VBHls extends H {
      constructor(c) {
        super(tuneHlsConfig(c));
        players.add({ type: 'hls', p: this });
        const E = H.Events || {};
        this.on(E.MANIFEST_PARSED || 'hlsManifestParsed', () => applyCap(this));
        // Big buffer only once ABR has found the right quality; otherwise minutes of
        // low-quality video get buffered and you're stuck watching 266p.
        let frags = 0, grown = false;
        this.on(E.FRAG_LOADED || 'hlsFragLoaded', () => {
          if (grown || ++frags < 6) return;
          const top = this.autoLevelCapping >= 0 ? this.autoLevelCapping : this.levels.length - 1;
          if (this.loadLevel >= top || frags >= 20) {
            grown = true;
            this.config.maxBufferLength = cfg().buffer;
          }
        });
        this.on(E.ERROR || 'hlsError', (_, d) => {   // self-heal instead of freezing
          if (!d || !d.fatal) return;
          if (d.type === 'networkError') setTimeout(() => { try { this.startLoad(); } catch {} }, 1000);
          else if (d.type === 'mediaError') { try { this.recoverMediaError(); } catch {} }
        });
      }
    }
    try {
      Object.getOwnPropertyNames(H).forEach(k => {
        if (!['prototype', 'length', 'name'].includes(k)) { try { VBHls[k] = H[k]; } catch {} }
      });
    } catch {}
    VBHls.__vb = true;
    return VBHls;
  }
  let _Hls;
  try {
    Object.defineProperty(window, 'Hls', { configurable: true, get: () => _Hls, set: v => { _Hls = wrapHls(v); } });
  } catch {}

  // ---------- JW Player (123movies-style embeds) ----------
  // JW bundles its own hls.js (no window.Hls) and caps the buffer at 25 s (maxMaxBufferLength: 25).
  // Its setup() takes hlsjsConfig and passes it to hls.js, so we add ours there.
  function jwHlsConfig() {
    const s = cfg();
    const buf = Math.min(s.buffer, 120);   // fixed for the whole video here, so not the full 180 s (quality must settle first)
    return {
      maxBufferLength: buf, maxMaxBufferLength: Math.max(600, s.buffer), maxBufferSize: 300 * 1000 * 1000,
      abrBandWidthFactor: 0.8, abrBandWidthUpFactor: 0.55, abrEwmaSlowVoD: 12, abrEwmaFastVoD: 4,
      startFragPrefetch: true, fragLoadingMaxRetryTimeout: 8000, manifestLoadingMaxRetry: 6, levelLoadingMaxRetry: 6,
      nudgeMaxRetry: 10, maxBufferHole: 0.5, highBufferWatchdogPeriod: 2,
    };
  }
  function wrapJw(jw) {
    if (!jw || jw.__vb || typeof jw !== 'function') return jw;
    const patch = p => {
      if (!p || typeof p.setup !== 'function' || p.__vb) return;
      const setup = p.setup;
      p.setup = function (c) {
        if (c && typeof c === 'object' && cfg().enabled) {
          c = Object.assign({}, c, { hlsjsConfig: Object.assign({}, c.hlsjsConfig, jwHlsConfig()) });
        }
        const r = setup.call(this, c);
        players.add({ type: 'jw', p: this });
        return r;
      };
      p.__vb = true;
    };
    // Proxy, not a copy: jwplayer.key = ... and friends must land on the real function.
    return new Proxy(jw, {
      apply(t, self, args) { const p = Reflect.apply(t, self, args); patch(p); return p; },
      get(t, k, r) { return k === '__vb' ? true : Reflect.get(t, k, r); },
    });
  }
  let _jw;
  try { Object.defineProperty(window, 'jwplayer', { configurable: true, get: () => _jw, set: v => { _jw = wrapJw(v); } }); } catch {}
  // Quality cap through JW's own menu (index 0 is "Auto"). Only touches it when the cap setting changes.
  function applyJwCap(p) {
    try {
      const s = cfg(), want = s.enabled ? s.cap : 0;
      const levels = p.getQualityLevels() || [];
      if (levels.length < 2 || p.__vbCap === want + ':' + levels.length) return;
      p.__vbCap = want + ':' + levels.length;
      const h = l => l.height || parseInt(l.label) || 0;
      // JW can't cap auto mode, only pin one quality. Pin only when the cap is below the best quality;
      // otherwise (e.g. 1080p cap on a 1080p stream) stay on Auto so it can drop on a slow line.
      let idx = 0;
      const top = Math.max(...levels.map(h));
      if (want && want < top) levels.forEach((l, i) => { if (h(l) && h(l) <= want && (!idx || h(l) > h(levels[idx]))) idx = i; });
      if (p.getCurrentQuality() !== idx) p.setCurrentQuality(idx);
    } catch {}
  }

  // ---------- Video.js (VHS) ----------
  let _vjs;
  function tuneVjs(v) {
    try {
      const V = v && (v.Vhs || v.VhsHandler);
      if (V && cfg().enabled) { V.GOAL_BUFFER_LENGTH = 60; V.MAX_GOAL_BUFFER_LENGTH = cfg().buffer; V.BANDWIDTH_VARIANCE = 1.4; }
    } catch {}
    return v;
  }
  try { Object.defineProperty(window, 'videojs', { configurable: true, get: () => _vjs, set: v => { _vjs = tuneVjs(v); } }); } catch {}

  // ---------- Shaka ----------
  let _shaka;
  function tuneShaka(sh) {
    try {
      const P = sh && sh.Player;
      if (!P || P.prototype.__vb) return sh;
      const load = P.prototype.load;
      P.prototype.load = function (...a) {
        if (cfg().enabled) {
          this.configure({ streaming: { bufferingGoal: cfg().buffer, rebufferingGoal: 4, bufferBehind: 120,
            retryParameters: { maxAttempts: 8, baseDelay: 500 } } });
        }
        return load.apply(this, a);
      };
      P.prototype.__vb = true;
    } catch {}
    return sh;
  }
  try { Object.defineProperty(window, 'shaka', { configurable: true, get: () => _shaka, set: v => { _shaka = tuneShaka(v); } }); } catch {}

  // ---------- plain <video> elements ----------
  const seen = new WeakSet();
  function tuneVideo(v) {
    if (seen.has(v)) return;
    seen.add(v);
    if (cfg().enabled && !(v.currentSrc || v.src || '').startsWith('blob:')) v.preload = 'auto';
    v.addEventListener('waiting', () => { if (v.currentTime > 1) stalls++; updateHud(); });
    ensureHud();
  }
  new MutationObserver(() => document.querySelectorAll('video').forEach(tuneVideo))
    .observe(document, { childList: true, subtree: true });

  // ---------- redirect + pop-up shield ----------
  // Everywhere: no pop-ups without a real click. On "strict" sites (vidbox.wtf by default, plus any
  // site turned on from the popup) and every embed inside them: no pop-ups/pop-unders at all, no
  // scripted jumps to other sites, no invisible click-catcher links over the player.
  const hostOf = u => { try { return new URL(u, location.href).hostname; } catch { return ''; } };
  const siteOf = h => h.split('.').slice(-2).join('.');
  const sameSite = u => { const h = hostOf(u); return !!h && siteOf(h) === siteOf(location.hostname); };
  // 'vidbox.*' matches the site on any domain ending, so mirror domains (vidbox.wtf, vidbox.ac...) are covered
  const siteMatch = (h, d) => d.endsWith('.*')
    ? new RegExp('(^|\\.)' + d.slice(0, -2).replace(/\./g, '\\.') + '\\.[a-z]{2,}$', 'i').test(h)
    : h === d || h.endsWith('.' + d);
  let strictCache = null;
  function strict() {
    const s = cfg();
    if (!s.enabled || !s.shield) return false;
    if (strictCache !== null) return strictCache;
    const hosts = [location.hostname, hostOf(document.referrer)];
    try { for (const o of location.ancestorOrigins || []) hosts.push(hostOf(o)); } catch {}
    const list = s.strictSites || [];
    return (strictCache = hosts.some(h => h && list.some(d => siteMatch(h, d))));
  }
  window.addEventListener('message', e => { if (e.source === window && e.data && e.data.__vb === 'cfg') strictCache = null; });
  function blocked(kind, url) {
    blockedN++;
    try { console.info('[VidBoost] blocked ' + kind + ': ' + (url || '(blank)')); } catch {}
    updateHud();
  }
  const fakeWin = () => ({ closed: false, opener: null, close() {}, focus() {}, blur() {}, postMessage() {},
    location: { href: '', assign() {}, replace() {} },
    document: { write() {}, writeln() {}, open() {}, close() {}, body: null, documentElement: null } });

  const _open = window.open;
  function vbOpen(url, ...rest) {
    if (cfg().enabled) {
      const u = String(url == null ? '' : url);
      if (strict() && (!u || u.startsWith('about:') || u.startsWith('javascript:') || !sameSite(u))) { blocked('pop-up', u); return fakeWin(); }
      if (navigator.userActivation && !navigator.userActivation.isActive) { blocked('pop-up', u); return null; }
    }
    return _open.call(this, url, ...rest);
  }
  window.open = vbOpen;
  // ad scripts grab a clean window.open from a fresh blank iframe: give them ours instead
  try {
    const cw = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true, enumerable: cw.enumerable,
      get() { const w = cw.get.call(this); try { if (w && w.open !== vbOpen) w.open = vbOpen; } catch {} return w; }
    });
  } catch {}

  // scripted clicks on links to other sites (classic pop-under / redirect trick)
  const _aclick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (strict() && this.href && !sameSite(this.href)) { blocked('scripted link', this.href); return; }
    return _aclick.call(this);
  };
  const _dispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (ev) {
    try {
      if (ev && ev.type === 'click' && this instanceof Element && strict()) {
        const a = this.closest('a[href]');
        if (a && !sameSite(a.href)) { blocked('scripted link', a.href); return false; }
      }
    } catch {}
    return _dispatch.call(this, ev);
  };
  const _submit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () {
    if (strict() && this.action && !sameSite(this.action)) { blocked('scripted form', this.action); return; }
    return _submit.call(this);
  };

  // invisible / page-covering links to other sites that sit over the player
  function overlayLink(t) {
    const a = t && t.closest && t.closest('a[href]');
    if (!a || !/^https?:/.test(a.href) || sameSite(a.href)) return null;
    const r = a.getBoundingClientRect(), cs = getComputedStyle(a);
    const big = r.width * r.height > innerWidth * innerHeight * 0.3;
    const clear = +cs.opacity < 0.1 || (!a.innerText.trim() && !a.querySelector('img,video,svg,picture,canvas'));
    return big || clear ? a : null;
  }
  let lastLink = { href: '', t: 0 };
  const guardClick = e => {
    if (!e.isTrusted || !strict()) return;
    const a = overlayLink(e.target);
    if (a) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.type === 'click') { blocked('overlay link', a.href); a.remove(); }
      return;
    }
    const l = e.target && e.target.closest && e.target.closest('a[href]');
    if (l && e.type === 'click') lastLink = { href: l.href, t: Date.now() };
  };
  ['pointerdown', 'mousedown', 'click', 'auxclick'].forEach(t => window.addEventListener(t, guardClick, true));

  // top page: cancel scripted jumps to other sites (the "click anywhere -> ad site" redirect)
  if (window === window.top && window.navigation) {
    navigation.addEventListener('navigate', e => {
      if (!strict() || e.hashChange || e.downloadRequest !== null) return;
      if (e.navigationType === 'traverse' || e.navigationType === 'reload') return;
      const url = e.destination.url;
      if (sameSite(url)) return;
      if (e.userInitiated && lastLink.href === url && Date.now() - lastLink.t < 3000) return;
      if (e.cancelable) { e.preventDefault(); blocked('redirect', url); }
    });
  }

  // embed frames: tell the background our host, so tab-level jumps we (or ads inside us) start are blocked
  if (window !== window.top && strict()) {
    let topHost = '';
    try { const ao = location.ancestorOrigins; topHost = hostOf(ao[ao.length - 1]); } catch {}
    if (!topHost) topHost = hostOf(document.referrer);
    if (location.hostname && (!topHost || siteOf(topHost) !== siteOf(location.hostname))) {
      window.postMessage({ __vb: 'embed', host: location.hostname }, '*');
    }
  }

  // top page: embeds from other sites (the player iframes) get a sandbox without pop-up or
  // top-navigation rights, so their ad scripts can't send this tab to an ad site on click.
  const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-presentation allow-pointer-lock ' +
    'allow-orientation-lock allow-modals allow-downloads';
  function lockFrame(f) {
    if (f.__vbLocked || f.hasAttribute('sandbox') || !strict() || !cfg().sandboxEmbeds) return;
    const src = f.getAttribute('src') || '';
    if (!/^(https?:)?\/\//i.test(src) || sameSite(src)) return;
    f.__vbLocked = true;
    f.setAttribute('sandbox', SANDBOX);
    // sandbox only applies from the next load: re-insert the same element so it loads again, locked
    if (f.isConnected && f.parentNode) { const p = f.parentNode, n = f.nextSibling; f.remove(); p.insertBefore(f, n); }
  }
  if (window === window.top) {
    const _setAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (n, v) {
      const r = _setAttr.call(this, n, v);
      if (this instanceof HTMLIFrameElement && String(n).toLowerCase() === 'src') lockFrame(this);
      return r;
    };
    const srcDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
    Object.defineProperty(HTMLIFrameElement.prototype, 'src', {
      configurable: true, enumerable: srcDesc.enumerable, get() { return srcDesc.get.call(this); },
      set(v) { srcDesc.set.call(this, v); if (!this.__vbLocked) lockFrame(this); }
    });
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
      if (n.nodeType !== 1) return;
      if (n.tagName === 'IFRAME') lockFrame(n); else if (n.querySelectorAll) n.querySelectorAll('iframe').forEach(lockFrame);
    }))).observe(document, { childList: true, subtree: true });
  }

  // ---------- HUD (Alt+B toggles) ----------
  let hud;
  const mainVideo = () => [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth - a.clientWidth)[0];
  function ensureHud() {
    if (hud || !document.documentElement) return;
    hud = document.createElement('div');
    hud.style.cssText = 'position:fixed;top:8px;left:8px;z-index:2147483647;font:12px/1.5 Consolas,ui-monospace,monospace;' +
      'background:rgba(17,17,27,.82);color:#cdd6f4;padding:6px 9px;border-radius:8px;user-select:none;pointer-events:auto';
    hud.addEventListener('click', e => {
      const c = e.target.dataset && e.target.dataset.cap;
      if (c == null) return;
      e.stopPropagation(); e.preventDefault();
      window.postMessage({ __vb: 'set', patch: { cap: +c } }, '*');
    }, true);
    document.documentElement.appendChild(hud);
    setInterval(updateHud, 1000);
  }
  const fmt = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function updateHud() {
    if (!hud) return;
    const s = cfg();
    const v = mainVideo();
    if (!v || !s.hud || !s.enabled || v.clientWidth < 200) { hud.style.display = 'none'; return; }
    hud.style.display = '';
    if (document.fullscreenElement && hud.parentNode !== document.fullscreenElement) document.fullscreenElement.appendChild(hud);
    if (!document.fullscreenElement && hud.parentNode !== document.documentElement) document.documentElement.appendChild(hud);
    let ahead = 0;
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime + 0.5 && v.buffered.end(i) > v.currentTime) ahead = v.buffered.end(i) - v.currentTime;
    }
    let bw = '', loading = '';
    players.forEach(({ type, p }) => {
      if (type === 'jw') {
        applyJwCap(p);
        try {
          const e = p.getConfig().bandwidthEstimate;
          if (e) bw = (e / 1e6).toFixed(1) + ' Mbps';
          const vq = p.getVisualQuality && p.getVisualQuality();
          const lh = vq && vq.level && (vq.level.height || parseInt(vq.level.label));
          if (lh && lh !== v.videoHeight) loading = ' → ' + lh + 'p';
        } catch {}
        return;
      }
      if (type !== 'hls') return;
      applyCap(p);
      if (p.bandwidthEstimate) bw = (p.bandwidthEstimate / 1e6).toFixed(1) + ' Mbps';
      const l = p.levels && p.levels[p.loadLevel];
      if (l && l.height && l.height !== v.videoHeight) loading = ' → ' + l.height + 'p';
    });
    const col = ahead > 30 ? '#a6e3a1' : ahead > 8 ? '#f9e2af' : '#f38ba8';
    const caps = [0, 1080, 720, 480, 360].map(c =>
      `<span data-cap="${c}" style="cursor:pointer;padding:0 5px;border-radius:4px;${s.cap === c ? 'background:#89b4fa;color:#11111b' : ''}">${c ? c + 'p' : 'auto'}</span>`).join('');
    hud.innerHTML = `<b style="color:#89b4fa">VidBoost</b> buffer <b style="color:${col}">${fmt(ahead)}</b> · ` +
      `${v.videoHeight ? v.videoHeight + 'p' : '-'}${loading}${bw ? ' · ' + bw : ''} · stalls ${stalls}` +
      `${blockedN ? ' · blocked ' + blockedN : ''}<br>${caps}`;
  }
  window.addEventListener('message', e => { if (e.source === window && e.data && e.data.__vb === 'cfg') updateHud(); });
  window.addEventListener('keydown', e => {
    if (e.altKey && e.code === 'KeyB') window.postMessage({ __vb: 'set', patch: { hud: !cfg().hud } }, '*');
  }, true);
})();
