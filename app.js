(() => {
  'use strict';

  const REPO_OWNER = 'namlosen';
  const REPO_NAME = 'rs-grenland';
  const DIST_BRANCH = 'distribusjon';
  const MAIN_BRANCH = 'main';
  const API_BASE = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}`;
  const REPO_WEB_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}`;

  const STORAGE_KEYS = {
    token: 'rs_grenland_ro_token_v1',
    favorites: 'rs_grenland_favorites_v1',
    recents: 'rs_grenland_recents_v1',
    theme: 'rs_grenland_theme_v1',
    textScale: 'rs_grenland_text_scale_v1',
    regName: 'rs_grenland_registered_name_v1',
    regUnit: 'rs_grenland_registered_unit_v1',
    regAt: 'rs_grenland_registered_at_v1',
    regIssue: 'rs_grenland_registered_issue_v1',
    myFeedback: 'rs_grenland_my_feedback_v1',
  };

  const FEEDBACK_TYPES = [
    { code: 'feil_i_rutine', label: 'Feil / utdatert i rutine', shortLabel: 'Feil i rutine' },
    { code: 'oppdatering', label: 'Ny retningslinje / oppdatering', shortLabel: 'Oppdatering' },
    { code: 'forbedringsforslag', label: 'Forbedringsforslag', shortLabel: 'Forbedring' },
    { code: 'nytt_innhold', label: 'Nytt tiltakskort / skjema / dokument', shortLabel: 'Nytt innhold' },
    { code: 'dod_lenke', label: 'Død lenke / manglende vedlegg', shortLabel: 'Død lenke' },
    { code: 'teknisk_feil', label: 'Teknisk feil i appen', shortLabel: 'Teknisk feil' },
  ];
  const FEEDBACK_PRIORITIES = [
    { code: 'lav', label: 'Lav' },
    { code: 'normal', label: 'Normal' },
    { code: 'hoy', label: 'Høy' },
    { code: 'kritisk', label: 'Kritisk' },
  ];
  const FEEDBACK_CHECKLIST = [
    'Utdatert informasjon eller gammel praksis',
    'Feil lovhjemmel, paragraf eller retningslinje',
    'Manglende steg eller uklart innhold',
    'Død lenke eller manglende vedlegg/skjema',
    'Skrivefeil, layout eller formatering',
    'Forslag til nytt tiltakskort, mal eller skjema',
    'Påvirker operativt arbeid i patrulje',
    'Teknisk feil eller visningsproblem i appen',
  ];
  const FEEDBACK_GROUPS = [
    'Admin avgjør',
    'Patrulje / Operativ',
    'Etterforskning',
    'Trafikk / Vegtrafikk',
    'Våpen / Forvaltning',
    'Krimteknisk',
    'Skjema / Maler',
    'HMS / Verneombud',
    'App / Teknisk',
  ];

  // Detect OS & device class accurately (including modern iPadOS reporting MacIntel + touch)
  const ua = navigator.userAgent || '';
  const isIPad = /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isIPhone = /iPhone|iPod/i.test(ua);
  const isIOS = isIPhone || isIPad;
  const isAndroid = /Android/i.test(ua);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  function detectPlatformInfo() {
    const w = window.innerWidth || screen.width || 0;
    const h = window.innerHeight || screen.height || 0;
    const platform = isIPhone ? 'iPhone (iOS)' : isIPad ? 'iPad (iPadOS)' : isAndroid ? 'Android' : (/Mac/i.test(ua) ? 'Mac' : /Win/i.test(ua) ? 'Windows PC' : 'PC / Nettleser');
    const deviceClass = isIPhone || (isAndroid && Math.min(w, h) < 640) ? 'Telefon' : (isIPad || (isAndroid && Math.min(w, h) >= 640)) ? 'Nettbrett' : (w < 640 ? 'Telefon' : w <= 1024 ? 'Nettbrett' : 'PC');
    return { platform, deviceClass, viewport: `${w}x${h}` };
  }

  const state = {
    token: '',
    registeredName: '',
    registeredUnit: '',
    registeredAt: '',
    registeredIssueNumber: 0,
    manifest: null,
    index: null,
    distTree: null,
    mainTree: null,
    favorites: new Set(),
    recents: [],
    theme: 'system',
    textScale: 'normal',
    route: { view: 'home', id: null, query: '' },
    historyStack: [],
    isDownloadingApk: false,
    apkProgressText: '',
    apkProgressPct: 0,
    isSyncing: false,
    offlineCachedAt: null,
    activeBlobUrls: [],
    updateNotice: null,
    feedbackAttachments: [],
    feedbackSubmitting: false,
    feedbackProgressText: '',
    myFeedbackReports: [],
  };

  // ---------- IndexedDB Offline Store ----------
  function openDb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return resolve(null);
      const req = indexedDB.open('rs_grenland_offline_v1', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbGet(storeName, key) {
    try {
      const db = await openDb();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      });
    } catch { return null; }
  }

  async function idbSet(storeName, key, val) {
    try {
      const db = await openDb();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(val, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch { /* ignore quota errors */ }
  }

  async function idbClearAll() {
    try {
      const db = await openDb();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(['meta', 'blobs'], 'readwrite');
        tx.objectStore('meta').clear();
        tx.objectStore('blobs').clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch { /* ignore */ }
  }

  // ---------- Helpers ----------
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '';
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} B`;
  }

  function formatNorwegianDate(iso) {
    if (!iso || typeof iso !== 'string') return '';
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return iso;
    return `${m[3]}.${m[2]}.${m[1]}`;
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  function extractTokenFromInput(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    // Match #t=... or #token=...
    const hashMatch = s.match(/[#&?](?:t|token|secret)=([^&\s]+)/i);
    if (hashMatch) {
      try { return decodeURIComponent(hashMatch[1]).trim(); } catch { return hashMatch[1].trim(); }
    }
    // Match raw github token
    const patMatch = s.match(/(?:github_pat_|ghp_)[A-Za-z0-9_]+/);
    if (patMatch) return patMatch[0];
    return s;
  }

  function buildPrivateInviteUrl(token) {
    const cleanBase = `${location.origin}${location.pathname}`;
    return `${cleanBase}#t=${encodeURIComponent(token)}`;
  }

  function buildAndroidDeepLink(token) {
    return `rsgrenland://update?url=${encodeURIComponent(REPO_WEB_URL)}&mode=token&secret=${encodeURIComponent(token)}`;
  }

  function loadPreferences() {
    try {
      const favs = JSON.parse(localStorage.getItem(STORAGE_KEYS.favorites) || '[]');
      state.favorites = new Set(Array.isArray(favs) ? favs : []);
    } catch { state.favorites = new Set(); }
    try {
      const recs = JSON.parse(localStorage.getItem(STORAGE_KEYS.recents) || '[]');
      state.recents = Array.isArray(recs) ? recs : [];
    } catch { state.recents = []; }
    state.theme = localStorage.getItem(STORAGE_KEYS.theme) || 'system';
    state.textScale = localStorage.getItem(STORAGE_KEYS.textScale) || 'normal';
    state.registeredName = (localStorage.getItem(STORAGE_KEYS.regName) || '').trim();
    state.registeredUnit = (localStorage.getItem(STORAGE_KEYS.regUnit) || '').trim();
    state.registeredAt = localStorage.getItem(STORAGE_KEYS.regAt) || '';
    state.registeredIssueNumber = Number(localStorage.getItem(STORAGE_KEYS.regIssue) || '0') || 0;
    try {
      const savedFb = JSON.parse(localStorage.getItem(STORAGE_KEYS.myFeedback) || '[]');
      state.myFeedbackReports = Array.isArray(savedFb) ? savedFb : [];
    } catch { state.myFeedbackReports = []; }
    applyVisualPreferences();
  }

  function validateFullName(raw) {
    const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
    if (cleaned.length < 4) return { ok: false, error: 'Skriv inn ditt fulle navn (minst fornavn og etternavn).' };
    const parts = cleaned.split(' ').filter((p) => /[A-Za-zÆØÅæøå]{2,}/.test(p));
    if (parts.length < 2) {
      return { ok: false, error: 'Skriv inn både fornavn og etternavn (f.eks. Ola Nordmann).' };
    }
    return { ok: true, value: cleaned };
  }

  async function logAccessRegistration(fullName, unit) {
    const info = detectPlatformInfo();
    const nowIso = new Date().toISOString();
    const ver = state.manifest?.appVersionName || '1.7.0';
    const payload = {
      fullName,
      unit: unit || '',
      event: 'access',
      platform: info.platform,
      deviceClass: info.deviceClass,
      viewport: info.viewport,
      appVersion: ver,
      timestamp: nowIso,
    };
    const title = `[RS-LOGG] ${fullName} • ${info.platform}`;
    const body = [
      `### Registrert tilgang til Patruljeappen`,
      `- **Fullt navn:** ${fullName}`,
      unit ? `- **Lag / BID:** ${unit}` : null,
      `- **Plattform:** ${info.platform} (${info.deviceClass}, ${info.viewport})`,
      `- **Appversjon:** v${ver}`,
      `- **Tidspunkt (UTC):** ${nowIso}`,
      '',
      `<!-- RS_LOG_JSON ${JSON.stringify(payload)} -->`,
    ].filter((x) => x !== null).join('\n');

    async function postIssue(withLabels) {
      const reqBody = withLabels ? { title, body, labels: ['brukerlogg'] } : { title, body };
      return fetch(`${API_BASE}/issues`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${state.token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(reqBody),
      });
    }

    let res = await postIssue(true);
    if (res.status === 422) {
      res = await postIssue(false);
    }
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      throw new Error('Invitasjonsnøkkelen mangler loggtilgang (Issues: Read and write på rs-grenland). Kontakt administrator for oppdatert QR-kode.');
    }
    if (!res.ok) {
      throw new Error(`Kunne ikke registrere tilgang (HTTP ${res.status}). Prøv igjen.`);
    }
    const created = await res.json();
    state.registeredName = fullName;
    state.registeredUnit = unit || '';
    state.registeredAt = nowIso;
    state.registeredIssueNumber = created.number || 0;
    localStorage.setItem(STORAGE_KEYS.regName, state.registeredName);
    localStorage.setItem(STORAGE_KEYS.regUnit, state.registeredUnit);
    localStorage.setItem(STORAGE_KEYS.regAt, state.registeredAt);
    localStorage.setItem(STORAGE_KEYS.regIssue, String(state.registeredIssueNumber));
    return created;
  }

  async function logApkDownloadEvent() {
    if (!state.token || !state.registeredName) return;
    const info = detectPlatformInfo();
    const nowIso = new Date().toISOString();
    const ver = state.manifest?.appVersionName || '1.7.0';
    const ev = {
      event: 'apk_download',
      fullName: state.registeredName,
      unit: state.registeredUnit || '',
      platform: info.platform,
      deviceClass: info.deviceClass,
      appVersion: ver,
      timestamp: nowIso,
    };
    const commentBody = `**APK lastet ned:** \`Rutinesamling-Grenland.apk\` (v${ver}) på ${info.platform} (${nowIso})\n\n<!-- RS_EVENT_JSON ${JSON.stringify(ev)} -->`;
    try {
      if (state.registeredIssueNumber > 0) {
        const res = await fetch(`${API_BASE}/issues/${state.registeredIssueNumber}/comments`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${state.token}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ body: commentBody }),
        });
        if (res.ok) return;
      }
      // Fallback: log as standalone issue if original issue number is missing
      await fetch(`${API_BASE}/issues`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${state.token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: `[RS-LOGG] ${state.registeredName} • ${info.platform} (APK v${ver})`,
          body: `${commentBody}\n\n<!-- RS_LOG_JSON ${JSON.stringify({ ...ev, event: 'apk_download', viewport: info.viewport })} -->`,
          labels: ['brukerlogg'],
        }),
      });
    } catch { /* never block verified APK save if secondary log comment fails */ }
  }

  function applyVisualPreferences() {
    const root = document.documentElement;
    if (state.theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', state.theme);
    root.setAttribute('data-text-scale', state.textScale);
  }

  function saveFavorites() {
    localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify([...state.favorites]));
    updateNavBadges();
  }

  function recordRecent(routineId) {
    state.recents = [routineId, ...state.recents.filter((id) => id !== routineId)].slice(0, 10);
    localStorage.setItem(STORAGE_KEYS.recents, JSON.stringify(state.recents));
  }

  // ---------- GitHub Private API (100% CORS-compatible via Git Trees & Git Blobs API) ----------
  async function ghJson(path, token = state.token) {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error('Ugyldig eller utløpt tilgangsnøkkel. Kontroller at nøkkelen har Contents: Read-only på rs-grenland.');
    }
    if (res.status === 404) {
      throw new Error('Fant ikke det private repoet eller distribusjonsgrenen. Kontroller tilgangsnøkkelen.');
    }
    if (!res.ok) {
      throw new Error(`Kunne ikke kontakte GitHub (HTTP ${res.status}).`);
    }
    return res.json();
  }

  async function ghBlobRaw(sha, onProgress = null, token = state.token) {
    const res = await fetch(`${API_BASE}/git/blobs/${sha}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github.raw',
      },
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`Nedlasting feilet (HTTP ${res.status}).`);
    }
    if (!onProgress || !res.body) {
      return new Uint8Array(await res.arrayBuffer());
    }
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      onProgress(received);
    }
    const merged = new Uint8Array(received);
    let pos = 0;
    for (const c of chunks) {
      merged.set(c, pos);
      pos += c.byteLength;
    }
    return merged;
  }

  async function syncFromPrivateRepo(token, { silent = false } = {}) {
    state.isSyncing = true;
    try {
      const distTreeResp = await ghJson(`/git/trees/${DIST_BRANCH}?recursive=1`, token);
      const distMap = {};
      for (const item of distTreeResp.tree || []) {
        if (item.type === 'blob') distMap[item.path] = { sha: item.sha, size: item.size };
      }
      if (!distMap['manifest.json'] || !distMap['index.json']) {
        throw new Error('Distribusjonspakken mangler manifest.json eller index.json.');
      }

      const [manifestBytes, indexBytes] = await Promise.all([
        ghBlobRaw(distMap['manifest.json'].sha, null, token),
        ghBlobRaw(distMap['index.json'].sha, null, token),
      ]);
      const decoder = new TextDecoder('utf-8');
      const manifest = JSON.parse(decoder.decode(manifestBytes));
      const index = JSON.parse(decoder.decode(indexBytes));

      const prevAppVer = state.manifest?.appVersionName || '';
      const prevContentVer = state.manifest?.version || '';
      if (
        (prevAppVer && manifest.appVersionName && prevAppVer !== manifest.appVersionName) ||
        (prevContentVer && manifest.version && prevContentVer !== manifest.version)
      ) {
        state.updateNotice = {
          appVersionName: manifest.appVersionName || '',
          contentVersion: manifest.version || '',
          releaseNotes: manifest.appReleaseNotes || '',
          isNewApp: Boolean(prevAppVer && manifest.appVersionName && prevAppVer !== manifest.appVersionName),
        };
      }

      state.token = token;
      state.distTree = distMap;
      state.manifest = manifest;
      state.index = index;
      state.offlineCachedAt = new Date().toISOString();

      localStorage.setItem(STORAGE_KEYS.token, token);
      await Promise.all([
        idbSet('meta', 'distTree', distMap),
        idbSet('meta', 'manifest', manifest),
        idbSet('meta', 'index', index),
        idbSet('meta', 'cachedAt', state.offlineCachedAt),
      ]);

      // Fetch main tree in background for instant attachment/image resolution
      ensureMainTree(token).catch(() => {});
      return true;
    } catch (err) {
      if (!silent) throw err;
      return false;
    } finally {
      state.isSyncing = false;
    }
  }

  async function ensureMainTree(token = state.token) {
    if (state.mainTree) return state.mainTree;
    const cached = await idbGet('meta', 'mainTree');
    if (cached && !navigator.onLine) {
      state.mainTree = cached;
      return cached;
    }
    const resp = await ghJson(`/git/trees/${MAIN_BRANCH}?recursive=1`, token);
    const map = {};
    for (const item of resp.tree || []) {
      if (item.type === 'blob' && item.path.startsWith('innhold/')) {
        map[item.path.slice('innhold/'.length)] = { sha: item.sha, size: item.size };
      }
    }
    state.mainTree = map;
    await idbSet('meta', 'mainTree', map);
    return map;
  }

  function guessMimeType(path) {
    const ext = (path.split('.').pop() || '').toLowerCase();
    const map = {
      pdf: 'application/pdf',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      gif: 'image/gif',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      doc: 'application/msword',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    };
    return map[ext] || 'application/octet-stream';
  }

  async function fetchPrivateContentBlob(relPath) {
    const clean = relPath.replace(/^\/+/, '');
    const cached = await idbGet('blobs', clean);
    if (cached && cached.bytes) {
      return new Blob([cached.bytes], { type: cached.mime || guessMimeType(clean) });
    }
    const tree = await ensureMainTree();
    let entry = tree[clean];
    if (!entry) {
      const decoded = decodeURIComponent(clean);
      entry = tree[decoded];
    }
    if (!entry) {
      throw new Error(`Fant ikke filen «${clean}» i det private repoet.`);
    }
    const bytes = await ghBlobRaw(entry.sha);
    const mime = guessMimeType(clean);
    await idbSet('blobs', clean, { bytes, mime });
    return new Blob([bytes], { type: mime });
  }

  async function openPrivateAttachment(relPath, displayName) {
    showToast(`Laster ${displayName || relPath}…`);
    try {
      const blob = await fetchPrivateContentBlob(relPath);
      const url = URL.createObjectURL(blob);
      const ext = (relPath.split('.').pop() || '').toLowerCase();
      if (ext === 'pdf' || ['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
        const win = window.open(url, '_blank', 'noopener');
        if (!win) {
          // Safari/iOS popup blocker fallback: direct download/view link
          const a = document.createElement('a');
          a.href = url;
          a.target = '_blank';
          a.rel = 'noopener';
          a.download = displayName || relPath.split('/').pop();
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = displayName || relPath.split('/').pop();
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (err) {
      showToast(err.message || 'Kunne ikke åpne vedlegget.');
    }
  }

  // ---------- Browser-side Android APK Download + SHA-256 Verification ----------
  async function downloadAndroidApk() {
    if (state.isDownloadingApk) return;
    if (!state.manifest || !state.distTree) {
      showToast('Synkroniserer først…');
      await syncFromPrivateRepo(state.token);
    }
    const manifest = state.manifest;
    const chunksMeta = manifest.apkChunks || [];
    if (!chunksMeta.length) {
      showToast('Fant ingen APK-deler i distribusjonsgrenen.');
      return;
    }

    state.isDownloadingApk = true;
    const totalBytes = manifest.apkSizeBytes || chunksMeta.reduce((s, c) => s + (c.sizeBytes || 0), 0);
    let completedBase = 0;

    const updateProgress = (bytesNow, label) => {
      const pct = totalBytes > 0 ? Math.min(100, Math.round((bytesNow / totalBytes) * 100)) : 0;
      state.apkProgressPct = pct;
      state.apkProgressText = label || `Laster ned Android-app… ${pct} % (${formatBytes(bytesNow)} / ${formatBytes(totalBytes)})`;
      document.querySelectorAll('[data-apk-progress-text]').forEach((el) => { el.textContent = state.apkProgressText; });
      document.querySelectorAll('[data-apk-progress-bar]').forEach((el) => { el.style.width = `${pct}%`; });
      document.querySelectorAll('[data-apk-progress-wrap]').forEach((el) => { el.classList.remove('hidden'); });
      document.querySelectorAll('[data-apk-btn]').forEach((el) => { el.disabled = true; });
    };

    try {
      updateProgress(0, 'Kobler til privat GitHub-lager…');
      const partArrays = [];
      for (let i = 0; i < chunksMeta.length; i++) {
        const meta = chunksMeta[i];
        const treeEntry = state.distTree[meta.name];
        if (!treeEntry) throw new Error(`Mangler APK-del ${meta.name}.`);
        const partBytes = await ghBlobRaw(treeEntry.sha, (partReceived) => {
          updateProgress(completedBase + partReceived);
        });
        partArrays.push(partBytes);
        completedBase += partBytes.byteLength;
        updateProgress(completedBase);
      }

      updateProgress(totalBytes, 'Setter sammen APK og kjører SHA-256 sikkerhetskontroll…');
      const fullApk = new Uint8Array(completedBase);
      let pos = 0;
      for (const arr of partArrays) {
        fullApk.set(arr, pos);
        pos += arr.byteLength;
      }

      if (manifest.apkSha256 && window.crypto && window.crypto.subtle) {
        const digestBuf = await crypto.subtle.digest('SHA-256', fullApk);
        const actualSha = Array.from(new Uint8Array(digestBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        if (actualSha.toLowerCase() !== manifest.apkSha256.toLowerCase()) {
          throw new Error('SHA-256 sikkerhetskontroll feilet – avbrøt nedlasting.');
        }
      }

      const blob = new Blob([fullApk], { type: 'application/vnd.android.package-archive' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = manifest.apkFile || 'Rutinesamling-Grenland.apk';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);

      logApkDownloadEvent();
      updateProgress(totalBytes, `Ferdig! Åpne «${manifest.apkFile || 'Rutinesamling-Grenland.apk'}» for å installere.`);
      showToast('APK lastet ned og SHA-256-verifisert!');
    } catch (err) {
      showToast(err.message || 'Kunne ikke laste ned APK.');
      document.querySelectorAll('[data-apk-progress-text]').forEach((el) => {
        el.textContent = err.message || 'Nedlasting feilet.';
      });
    } finally {
      state.isDownloadingApk = false;
      document.querySelectorAll('[data-apk-btn]').forEach((el) => { el.disabled = false; });
    }
  }

  // ---------- Safe Markdown Renderer ----------
  function formatInline(raw) {
    let s = escapeHtml(raw);
    // Inline code
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    // Images: ![alt](url)
    s = s.replace(/!\[([^\]]*)\]\((?:&lt;([^&]+)&gt;|([^)\s]+))\)/g, (_, alt, u1, u2) => {
      const target = (u1 || u2 || '').trim();
      if (target.startsWith('http://') || target.startsWith('https://')) {
        return `<img src="${target}" alt="${alt}" class="private-img" loading="lazy" />`;
      }
      return `<img data-private-img="${target}" alt="${alt}" class="private-img" loading="lazy" />`;
    });
    // Links: [label](url)
    s = s.replace(/\[([^\]]+)\]\((?:&lt;([^&]+)&gt;|([^)\s]+))\)/g, (_, label, u1, u2) => {
      const target = (u1 || u2 || '').trim();
      if (target.startsWith('rutine:')) {
        const rid = target.slice('rutine:'.length).trim();
        return `<a href="#rutine-${rid}" data-open-routine="${rid}">${label}</a>`;
      }
      if (target.startsWith('vedlegg/') || target.startsWith('bilder/')) {
        return `<a href="#vedlegg" data-open-att="${target}" data-att-label="${label}">${label}</a>`;
      }
      if (target.startsWith('http://') || target.startsWith('https://') || target.startsWith('mailto:') || target.startsWith('tel:')) {
        return `<a href="${target}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      }
      return label;
    });
    // Bold & Italic
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    // Clickable Norwegian phone numbers (avoid touching existing tags/attributes)
    s = s.replace(/(<[^>]+>)|(\b(?:\+47[\s-]?)?(?:02800|112|113|110|[2-9]\d[\s-]?\d{2}[\s-]?\d{2}[\s-]?\d{2}|[49]\d{2}[\s-]?\d{2}[\s-]?\d{3})\b)/g, (m, tag, phone) => {
      if (tag) return tag;
      const digits = phone.replace(/[^\d+]/g, '');
      return `<a class="tel-link" href="tel:${digits}">📞 ${phone}</a>`;
    });
    return s;
  }

  function renderMarkdown(md) {
    if (!md) return '';
    const lines = md.replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }

      // Callout / Blockquote
      if (line.trim().startsWith('>')) {
        const qLines = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          qLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        const first = qLines[0] || '';
        const calloutMatch = first.match(/^\[!(VIKTIG|OBS|TIPS|INFO|ADVARSEL|IMPORTANT|NOTE|WARNING)\]\s*(.*)$/i);
        if (calloutMatch) {
          const kind = calloutMatch[1].toUpperCase();
          const isInfo = kind === 'TIPS' || kind === 'INFO' || kind === 'NOTE';
          const bodyLines = [calloutMatch[2], ...qLines.slice(1)].filter(Boolean);
          out.push(`<div class="md-callout${isInfo ? ' info' : ''}"><div class="md-callout-title">${escapeHtml(kind)}</div><div>${bodyLines.map((l) => `<p>${formatInline(l)}</p>`).join('')}</div></div>`);
        } else {
          out.push(`<div class="md-callout info">${qLines.map((l) => `<p>${formatInline(l)}</p>`).join('')}</div>`);
        }
        continue;
      }

      // Headings
      const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const level = Math.min(4, hMatch[1].length + 1);
        out.push(`<h${level}>${formatInline(hMatch[2].trim())}</h${level}>`);
        i++;
        continue;
      }

      // Horizontal rule
      if (/^[-*_]{3,}\s*$/.test(line.trim())) {
        out.push('<hr />');
        i++;
        continue;
      }

      // Markdown table
      if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
        const splitRow = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const headers = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          rows.push(splitRow(lines[i]));
          i++;
        }
        out.push(
          `<div class="md-table-wrap"><table><thead><tr>${headers.map((h) => `<th>${formatInline(h)}</th>`).join('')}</tr></thead><tbody>${rows
            .map((r) => `<tr>${r.map((c) => `<td>${formatInline(c)}</td>`).join('')}</tr>`)
            .join('')}</tbody></table></div>`
        );
        continue;
      }

      // Unordered list
      if (/^\s*[-*•]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
          i++;
        }
        out.push(`<ul>${items.map((it) => `<li>${formatInline(it)}</li>`).join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
          i++;
        }
        out.push(`<ol>${items.map((it) => `<li>${formatInline(it)}</li>`).join('')}</ol>`);
        continue;
      }

      // Paragraph
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].trim().startsWith('>') &&
        !/^#{1,4}\s+/.test(lines[i]) &&
        !/^\s*[-*•]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i])
      ) {
        pLines.push(lines[i]);
        i++;
      }
      out.push(`<p>${pLines.map(formatInline).join('<br />')}</p>`);
    }
    return out.join('\n');
  }

  async function hydratePrivateImages(container) {
    state.activeBlobUrls.forEach((u) => URL.revokeObjectURL(u));
    state.activeBlobUrls = [];
    const imgs = container.querySelectorAll('img[data-private-img]');
    for (const img of imgs) {
      const path = img.getAttribute('data-private-img');
      if (!path) continue;
      try {
        const blob = await fetchPrivateContentBlob(path);
        const url = URL.createObjectURL(blob);
        state.activeBlobUrls.push(url);
        img.src = url;
      } catch {
        img.alt = img.alt || 'Bilde utilgjengelig offline';
      }
    }
  }

  // ---------- Search ----------
  function searchRoutines(query) {
    const q = query.trim().toLowerCase();
    if (!q || !state.index) return [];
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
    if (!tokens.length) return [];

    const scored = [];
    for (const r of state.index.routines || []) {
      const title = (r.title || '').toLowerCase();
      const kw = (r.keywords || []).join(' ').toLowerCase();
      const cat = (r.categoryPath || []).join(' ').toLowerCase();
      const body = (r.plainText || '').toLowerCase();
      const atts = (r.attachments || []).map((a) => `${a.name} ${a.label}`).join(' ').toLowerCase();

      let score = 0;
      let matchedAll = true;
      for (const tok of tokens) {
        let tokScore = 0;
        if (title.includes(tok)) tokScore += 25;
        if (kw.includes(tok)) tokScore += 15;
        if (cat.includes(tok)) tokScore += 10;
        if (atts.includes(tok)) tokScore += 10;
        if (body.includes(tok)) tokScore += 5;
        if (tokScore === 0) { matchedAll = false; break; }
        score += tokScore;
      }
      if (!matchedAll) continue;
      if (r.isArchive) score -= 4;
      scored.push({ routine: r, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 40).map((x) => x.routine);
  }

  function getAllUniqueAttachments() {
    if (!state.index) return [];
    const map = new Map();
    for (const r of state.index.routines || []) {
      for (const att of r.attachments || []) {
        if (!map.has(att.path)) {
          map.set(att.path, { ...att, routineTitle: r.title, routineId: r.id });
        }
      }
    }
    const list = [...map.values()];
    const priorityRe = /fritak|taushetsplikt|forkynnelse|besøksforbud|samtykke|skjema|erklæring/i;
    list.sort((a, b) => {
      const pa = priorityRe.test(a.name) ? 0 : 1;
      const pb = priorityRe.test(b.name) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      if (a.extension === 'pdf' && b.extension !== 'pdf') return -1;
      if (b.extension === 'pdf' && a.extension !== 'pdf') return 1;
      return a.name.localeCompare(b.name, 'nb');
    });
    return list;
  }

  // ---------- QR Generation & High-Res Shareable PNG Card ----------
  function createQrModel(text) {
    if (typeof window.qrcode !== 'function') throw new Error('QR-biblioteket ble ikke lastet.');
    const qr = window.qrcode(0, 'M');
    qr.addData(text, 'Byte');
    qr.make();
    return qr;
  }

  function buildQrSvgString(text) {
    const qr = createQrModel(text);
    const count = qr.getModuleCount();
    const border = 3;
    const size = count + border * 2;
    let d = '';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          d += `M${c + border},${r + border}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#FFFFFF"/><path d="${d}" fill="#0F172A"/></svg>`;
  }

  function exportQrCardPng(url) {
    const qr = createQrModel(url);
    const count = qr.getModuleCount();
    const W = 1080;
    const H = 1440;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const drawPoster = (emblemImg) => {
      ctx.fillStyle = '#F4F7FB';
      ctx.fillRect(0, 0, W, H);

      const grad = ctx.createLinearGradient(0, 0, W, 330);
      grad.addColorStop(0, '#0A355F');
      grad.addColorStop(1, '#124670');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, 330);

      // Draw crisp Norwegian Riksløven shield emblem
      if (emblemImg) {
        ctx.save();
        roundRect(ctx, W / 2 - 68, 34, 136, 136, 30);
        ctx.clip();
        ctx.drawImage(emblemImg, W / 2 - 68, 34, 136, 136);
        ctx.restore();
        ctx.strokeStyle = 'rgba(242,201,76,0.55)';
        ctx.lineWidth = 3;
        roundRect(ctx, W / 2 - 68, 34, 136, 136, 30);
        ctx.stroke();
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.font = '700 54px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText('Patruljeappen', W / 2, 238);
      ctx.fillStyle = 'rgba(255,255,255,0.90)';
      ctx.font = '500 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText('Privat invitasjon  •  Patruljeseksjonen', W / 2, 286);

      const cardX = 110;
      const cardY = 370;
      const cardW = W - 220;
      const cardH = 815;
      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, cardX, cardY, cardW, cardH, 36);
      ctx.fill();
      ctx.strokeStyle = '#D7E0EC';
      ctx.lineWidth = 3;
      ctx.stroke();

      const qrBox = 635;
      const border = 3;
      const cell = Math.floor(qrBox / (count + border * 2));
      const actualQr = cell * (count + border * 2);
      const qx = Math.floor((W - actualQr) / 2);
      const qy = cardY + 52;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(qx, qy, actualQr, actualQr);
      ctx.fillStyle = '#0F172A';
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(qx + (c + border) * cell, qy + (r + border) * cell, cell, cell);
          }
        }
      }

      ctx.fillStyle = '#0A355F';
      ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText('Skann med mobilkameraet', W / 2, cardY + cardH - 72);
      ctx.fillStyle = '#475569';
      ctx.font = '500 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText('iPhone / iPad  •  Android  •  Nettbrett  •  PC', W / 2, cardY + cardH - 30);

      ctx.fillStyle = '#0F172A';
      ctx.font = '600 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText('1. Skann QR-koden og skriv inn ditt fulle navn', W / 2, 1255);
      ctx.fillText('2. Android: Last ned APK  •  iPhone/iPad/PC: Åpnes direkte som offline-app', W / 2, 1300);
      ctx.fillStyle = '#64748B';
      ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText('Privat tilgangsinvitasjon • Kun for intern deling på Patruljeseksjonen', W / 2, 1368);

      canvas.toBlob((blob) => {
        if (!blob) return;
        const u = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = u;
        a.download = 'RS-Grenland-Privat-Invitasjon-QR.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 30000);
        showToast('QR-invitasjonskort med Riksløven lastet ned som PNG!');
      }, 'image/png');
    };

    const img = new Image();
    img.onload = () => drawPoster(img);
    img.onerror = () => drawPoster(null);
    img.src = 'icon.png';
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function openQrModal() {
    if (!state.token) return;
    const dialog = document.getElementById('qr-dialog');
    const host = document.getElementById('qr-svg-host');
    const inviteUrl = buildPrivateInviteUrl(state.token);
    host.innerHTML = buildQrSvgString(inviteUrl);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  // ---------- Navigation & UI Rendering ----------
  function navigate(view, id = null, { pushHistory = true, query = '' } = {}) {
    if (pushHistory && state.route.view) {
      state.historyStack.push({ ...state.route });
      if (state.historyStack.length > 30) state.historyStack.shift();
    }
    state.route = { view, id, query };
    closeDrawer();
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function selectTab(tab) {
    state.historyStack = [];
    navigate(tab, null, { pushHistory: false });
  }

  function goBack() {
    const prev = state.historyStack.pop();
    if (prev) {
      state.route = prev;
      render();
    } else {
      selectTab('home');
    }
  }

  function openDrawer() {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('drawer-backdrop').classList.remove('hidden');
  }

  function closeDrawer() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('drawer-backdrop').classList.add('hidden');
  }

  function updateNavBadges() {
    const routinesCount = (state.index?.routines || []).filter((r) => !r.isArchive).length;
    const formsCount = getAllUniqueAttachments().length;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
    set('nav-count-routines', routinesCount);
    set('nav-count-forms', formsCount);
    set('nav-count-favs', state.favorites.size);
    set('sidebar-version', `v${state.manifest?.appVersionName || '1.6.0'}`);
  }

  function renderSidebarCategories() {
    const host = document.getElementById('sidebar-categories');
    if (!host || !state.index) return;
    const tops = (state.index.categories || [])
      .filter((c) => !c.parentId && !c.isArchive)
      .sort((a, b) => a.order - b.order);

    host.innerHTML = tops.map((c) => {
      const count = (state.index.routines || []).filter(
        (r) => r.categoryId === c.id || r.categoryId.startsWith(`${c.id}/`)
      ).length;
      const active = state.route.view === 'category' && state.route.id === c.id;
      return `<button class="cat-nav-btn${active ? ' active' : ''}" data-open-cat="${escapeHtml(c.id)}" type="button">
        <span>${escapeHtml(c.title)}</span>
        <span class="text-xs">${count}</span>
      </button>`;
    }).join('');
  }

  function renderPlatformHero() {
    const ver = escapeHtml(state.manifest?.appVersionName || '1.6.0');
    const apkSize = formatBytes(state.manifest?.apkSizeBytes || 71000000);
    const routineCount = (state.index?.routines || []).length;
    const attCount = getAllUniqueAttachments().length;

    if (isAndroid) {
      return `
        <section class="hero-card">
          <div class="hero-top">
            <div>
              <h2 class="hero-title">Installer Patruljeappen på Android (v${ver})</h2>
              <p class="hero-desc">
                Privat invitasjon bekreftet! Last ned den signerte Android-appen direkte (${apkSize}) og aktiver sømløs trådløs oppdatering med ett trykk – eller bruk alle ${routineCount} rutiner rett her i nettleseren.
              </p>
            </div>
            <span class="chip">Android klar</span>
          </div>
          <div class="hero-actions">
            <button class="btn btn-primary" type="button" data-apk-btn>
              ⬇ Last ned Android-app (v${ver} • ${apkSize})
            </button>
            <a class="btn btn-secondary" href="${escapeHtml(buildAndroidDeepLink(state.token))}">
              🔄 Aktiver trådløs oppdatering i appen
            </a>
            <button class="btn btn-outline" type="button" data-copy-android-setup>
              📋 Kopier oppsettlenke
            </button>
          </div>
          <div class="progress-wrap ${state.isDownloadingApk ? '' : 'hidden'}" data-apk-progress-wrap>
            <div class="text-sm muted" data-apk-progress-text>${escapeHtml(state.apkProgressText)}</div>
            <div class="progress-bar-track"><div class="progress-bar-fill" data-apk-progress-bar style="width:${state.apkProgressPct}%"></div></div>
          </div>
        </section>`;
    }

    if (isIOS) {
      if (isStandalone) {
        return `
          <section class="hero-card">
            <div class="hero-top">
              <div>
                <h2 class="hero-title">Patruljeappen er installert på ${isIPad ? 'iPad' : 'iPhone'}</h2>
                <p class="hero-desc">
                  Alle ${routineCount} rutiner og ${attCount} vedlegg er synkronisert (v${ver}) og tilgjengelige offline. PDF-skjemaer kan fylles ut og signeres med Apple Merking (Markup).
                </p>
              </div>
              <span class="chip">iOS Offline-app</span>
            </div>
          </section>`;
      }
      return `
        <section class="hero-card">
          <div class="hero-top">
            <div>
              <h2 class="hero-title">Installer Patruljeappen på ${isIPad ? 'iPad' : 'iPhone'}</h2>
              <p class="hero-desc">
                Privat invitasjon bekreftet! På iOS kjører Patruljeappen som fullskjerm offline-app med alle ${routineCount} rutiner og ${attCount} skjemaer/vedlegg – uten App Store.
              </p>
            </div>
            <span class="chip">iOS / Safari klar</span>
          </div>
          <div class="ios-steps">
            <div class="ios-step"><strong>1. Trykk Del (⬆)</strong>Nederst (eller øverst på iPad) i Safari-verktøylinjen.</div>
            <div class="ios-step"><strong>2. Legg til på Hjem-skjerm</strong>Velg «Legg til på Hjem-skjerm» og trykk «Legg til».</div>
            <div class="ios-step"><strong>3. Åpne offline</strong>Åpne Patruljeappen-ikonet – nøkkelen og rutinene er lagret lokalt!</div>
          </div>
          <div class="hero-actions">
            <button class="btn btn-primary" type="button" data-nav-jump="browse">📚 Åpne alle ${routineCount} rutiner nå</button>
            <button class="btn btn-secondary" type="button" data-nav-jump="forms">✍️ Åpne skjemaer &amp; PDF-maler</button>
          </div>
        </section>`;
    }

    // Desktop / PC / Mac
    return `
      <section class="hero-card">
        <div class="hero-top">
          <div>
            <h2 class="hero-title">Patruljeappen – Klar for PC, nettbrett, iOS og Android (v${ver})</h2>
            <p class="hero-desc">
              Alle ${routineCount} rutiner og ${attCount} vedlegg er synkronisert offline i nettleseren din. Du kan også laste ned den signerte Android-appen (${apkSize}) eller åpne en utskriftsvennlig privat QR-invitasjon for kollegaer på patruljeseksjonen.
            </p>
          </div>
          <span class="chip">PC &amp; Nettbrett</span>
        </div>
        <div class="hero-actions">
          <button class="btn btn-primary" type="button" data-open-qr>▦ Vis / last ned privat QR-invitasjon</button>
          <button class="btn btn-secondary" type="button" data-apk-btn>⬇ Last ned Android APK (v${ver})</button>
          <button class="btn btn-outline" type="button" data-nav-jump="forms">✍️ Skjemaer &amp; vedlegg (${attCount})</button>
        </div>
        <div class="progress-wrap ${state.isDownloadingApk ? '' : 'hidden'}" data-apk-progress-wrap>
          <div class="text-sm muted" data-apk-progress-text>${escapeHtml(state.apkProgressText)}</div>
          <div class="progress-bar-track"><div class="progress-bar-fill" data-apk-progress-bar style="width:${state.apkProgressPct}%"></div></div>
        </div>
      </section>`;
  }

  function renderHomeView() {
    const tops = (state.index?.categories || [])
      .filter((c) => !c.parentId && !c.isArchive)
      .sort((a, b) => a.order - b.order);
    const icons = ['🛡️', '🔎', '🏛️', '📁'];
    const recents = state.recents
      .map((id) => (state.index?.routines || []).find((r) => r.id === id))
      .filter(Boolean)
      .slice(0, 4);

    const updateBannerHtml = state.updateNotice ? `
      <section class="card" style="border-color:var(--accent); background:color-mix(in srgb, var(--accent-soft) 55%, var(--surface));">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">
          <div>
            <h2 style="margin:0 0 4px; font-size:1.05rem;">✨ Ny versjon av Patruljeappen er publisert${state.updateNotice.appVersionName ? ` (v${escapeHtml(state.updateNotice.appVersionName)})` : ''}!</h2>
            <p class="text-sm muted" style="margin:0;">
              ${isAndroid
                ? 'Last ned den nye Android-utgaven med ett trykk, eller bruk de oppdaterte rutinene direkte her.'
                : 'Rutiner og innhold ble automatisk oppdatert til nyeste versjon på enheten din.'}
            </p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${isAndroid ? `<button class="btn btn-primary btn-sm" type="button" data-apk-btn>⬇ Oppdater Android APK</button>` : ''}
            <button class="btn btn-outline btn-sm" type="button" id="dismiss-update-notice">OK</button>
          </div>
        </div>
      </section>` : '';

    return `
      <div class="card-stack">
        ${updateBannerHtml}
        ${renderPlatformHero()}

        <section class="card">
          <form id="home-search-form" class="quick-search-bar">
            <input id="home-search-input" type="search" class="search-input" placeholder="Søk i rutiner, skjemaer, telefonnumre og stikkord…" />
            <button class="btn btn-primary" type="submit">Søk</button>
          </form>
          <div class="quick-chips">
            ${['Narkotika', 'Førerkort', 'Ny sak', 'Besøksforbud', 'Taushetsplikt', 'Beslag', 'Rus'].map(
              (t) => `<button class="chip" type="button" data-quick-search="${escapeHtml(t)}">${escapeHtml(t)}</button>`
            ).join('')}
          </div>
        </section>

        <section>
          <div class="section-head">
            <h2>Kategorier</h2>
            <button class="btn btn-ghost btn-sm" type="button" data-nav-jump="browse">Vis alle →</button>
          </div>
          <div class="grid-cards">
            ${tops.map((c, idx) => {
              const cnt = (state.index.routines || []).filter(
                (r) => r.categoryId === c.id || r.categoryId.startsWith(`${c.id}/`)
              ).length;
              const subs = (state.index.categories || []).filter((sc) => sc.parentId === c.id).length;
              return `
                <button class="cat-card" type="button" data-open-cat="${escapeHtml(c.id)}">
                  <div class="cat-icon-box" aria-hidden="true">${icons[idx % icons.length]}</div>
                  <div class="card-body">
                    <div class="card-title">${escapeHtml(c.title)}</div>
                    <div class="card-sub">${cnt} rutiner${subs ? ` • ${subs} undermapper` : ''}</div>
                  </div>
                  <span class="card-chevron" aria-hidden="true">›</span>
                </button>`;
            }).join('')}
          </div>
        </section>

        ${recents.length ? `
          <section>
            <div class="section-head"><h2>Nylig lest</h2></div>
            <div class="grid-2">
              ${recents.map(renderRoutineRowCard).join('')}
            </div>
          </section>
        ` : ''}

        <section class="card" style="border-color:color-mix(in srgb, var(--accent) 40%, var(--border));">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap;">
            <div>
              <h2 style="margin:0 0 4px; font-size:1.05rem;">📝 Meld inn feil, oppdatering eller forbedringsforslag</h2>
              <p class="text-sm muted" style="margin:0;">
                Oppdaget utdatert rutine, død lenke eller har forslag? Send inn med bilde, dokument og sjekkliste direkte til administrator.
              </p>
            </div>
            <button class="btn btn-secondary" type="button" data-open-feedback="">Åpne Innmeldingsportal →</button>
          </div>
        </section>

        ${state.index?.introMarkdown ? `
          <section class="card">
            <div class="section-head"><h2>Om Patruljeappen</h2></div>
            <div class="md-body">${renderMarkdown(state.index.introMarkdown)}</div>
          </section>
        ` : ''}
      </div>`;
  }

  function renderRoutineRowCard(r) {
    const fav = state.favorites.has(r.id);
    const metaParts = [];
    if (r.categoryPath?.length) metaParts.push(r.categoryPath.join(' › '));
    if (r.attachments?.length) metaParts.push(`${r.attachments.length} vedlegg`);
    if (r.updatedAt) metaParts.push(formatNorwegianDate(r.updatedAt));
    return `
      <button class="routine-card" type="button" data-open-routine="${escapeHtml(r.id)}">
        <div class="card-body">
          <div class="card-title">${fav ? '⭐ ' : ''}${escapeHtml(r.title)}</div>
          <div class="card-sub">${escapeHtml(metaParts.join(' • '))}</div>
        </div>
        <span class="card-chevron" aria-hidden="true">›</span>
      </button>`;
  }

  function renderCategoryView(catId) {
    const cats = state.index?.categories || [];
    const routines = state.index?.routines || [];

    if (!catId) {
      const tops = cats.filter((c) => !c.parentId && !c.isArchive).sort((a, b) => a.order - b.order);
      const archives = cats.filter((c) => !c.parentId && c.isArchive).sort((a, b) => a.order - b.order);
      return `
        <div class="card-stack">
          <section>
            <div class="section-head"><h2>Alle rutinekategorier</h2></div>
            <div class="grid-cards">
              ${tops.map((c) => {
                const cnt = routines.filter((r) => r.categoryId === c.id || r.categoryId.startsWith(`${c.id}/`)).length;
                return `<button class="cat-card" type="button" data-open-cat="${escapeHtml(c.id)}">
                  <div class="cat-icon-box">📂</div>
                  <div class="card-body">
                    <div class="card-title">${escapeHtml(c.title)}</div>
                    <div class="card-sub">${cnt} rutiner</div>
                  </div>
                  <span class="card-chevron">›</span>
                </button>`;
              }).join('')}
            </div>
          </section>
          ${archives.length ? `
            <section>
              <div class="section-head"><h2>Arkiv / øvrige sider</h2></div>
              <div class="grid-cards">
                ${archives.map((c) => {
                  const cnt = routines.filter((r) => r.categoryId === c.id || r.categoryId.startsWith(`${c.id}/`)).length;
                  return `<button class="cat-card" type="button" data-open-cat="${escapeHtml(c.id)}">
                    <div class="cat-icon-box">🗄️</div>
                    <div class="card-body">
                      <div class="card-title">${escapeHtml(c.title)}</div>
                      <div class="card-sub">${cnt} rutiner</div>
                    </div>
                    <span class="card-chevron">›</span>
                  </button>`;
                }).join('')}
              </div>
            </section>
          ` : ''}
        </div>`;
    }

    const cat = cats.find((c) => c.id === catId);
    const childCats = cats.filter((c) => c.parentId === catId).sort((a, b) => a.order - b.order);
    const directRoutines = routines.filter((r) => r.categoryId === catId).sort((a, b) => a.order - b.order);

    return `
      <div class="card-stack">
        <div class="section-head">
          <h2>${escapeHtml(cat?.title || catId)}</h2>
        </div>
        ${childCats.length ? `
          <section>
            <div class="section-head"><h2 class="text-sm muted">Undermapper</h2></div>
            <div class="grid-cards">
              ${childCats.map((sc) => {
                const cnt = routines.filter((r) => r.categoryId === sc.id || r.categoryId.startsWith(`${sc.id}/`)).length;
                return `<button class="cat-card" type="button" data-open-cat="${escapeHtml(sc.id)}">
                  <div class="cat-icon-box">📁</div>
                  <div class="card-body">
                    <div class="card-title">${escapeHtml(sc.title)}</div>
                    <div class="card-sub">${cnt} rutiner</div>
                  </div>
                  <span class="card-chevron">›</span>
                </button>`;
              }).join('')}
            </div>
          </section>
        ` : ''}
        ${directRoutines.length ? `
          <section>
            <div class="section-head"><h2 class="text-sm muted">Rutiner (${directRoutines.length})</h2></div>
            <div class="grid-2">
              ${directRoutines.map(renderRoutineRowCard).join('')}
            </div>
          </section>
        ` : ''}
      </div>`;
  }

  function renderRoutineDetailView(routineId) {
    const r = (state.index?.routines || []).find((x) => x.id === routineId);
    if (!r) return `<div class="card"><p>Fant ikke rutinen.</p></div>`;
    recordRecent(r.id);
    const isFav = state.favorites.has(r.id);
    const atts = r.attachments || [];

    return `
      <div class="routine-layout">
        <article class="routine-article">
          ${r.categoryPath?.length ? `<div class="breadcrumb">${escapeHtml(r.categoryPath.join(' › '))}</div>` : ''}
          <div class="routine-header-row">
            <div>
              <h1>${escapeHtml(r.title)}</h1>
              <div class="text-xs muted" style="margin-top:6px;">
                ${[r.owner ? `Ansvarlig: ${r.owner}` : '', r.updatedAt ? `Oppdatert: ${formatNorwegianDate(r.updatedAt)}` : ''].filter(Boolean).map(escapeHtml).join(' • ')}
              </div>
            </div>
            <button class="btn btn-outline btn-sm" type="button" data-toggle-fav="${escapeHtml(r.id)}">
              ${isFav ? '⭐ Lagret' : '☆ Favoritt'}
            </button>
          </div>
          <div class="md-body">${renderMarkdown(r.markdown)}</div>
        </article>

        <aside class="routine-aside">
          <div class="card">
            <div class="section-head"><h2>Vedlegg (${atts.length})</h2></div>
            ${atts.length ? `
              <div class="att-list">
                ${atts.map((a) => `
                  <button class="att-item" type="button" data-open-att="${escapeHtml(a.path)}" data-att-label="${escapeHtml(a.name)}">
                    <span class="ext-pill">${escapeHtml(a.extension || 'FIL')}</span>
                    <div class="card-body">
                      <div class="card-title text-sm">${escapeHtml(a.name)}</div>
                      <div class="card-sub text-xs">${formatBytes(a.sizeBytes)}</div>
                    </div>
                  </button>`).join('')}
              </div>` : `<p class="muted text-sm" style="margin:0;">Ingen vedlegg på denne rutinen.</p>`}
          </div>
          ${r.keywords?.length ? `
            <div class="card">
              <div class="section-head"><h2>Stikkord</h2></div>
              <div class="device-pill-row">
                ${r.keywords.map((k) => `<button class="chip" type="button" data-quick-search="${escapeHtml(k)}">${escapeHtml(k)}</button>`).join('')}
              </div>
            </div>` : ''}
          <div class="card">
            <div class="section-head"><h2>Feil eller endring?</h2></div>
            <p class="text-sm muted" style="margin:0 0 10px;">Fant du utdatert tekst, død lenke eller har forslag til denne rutinen?</p>
            <button class="btn btn-secondary btn-full" type="button" data-open-feedback="${escapeHtml(r.id)}">📝 Meld inn om denne rutinen</button>
          </div>
        </aside>
      </div>`;
  }

  function renderFormsView(filterQuery = '') {
    const all = getAllUniqueAttachments();
    const q = filterQuery.trim().toLowerCase();
    const filtered = q
      ? all.filter((a) => a.name.toLowerCase().includes(q) || a.routineTitle.toLowerCase().includes(q))
      : all;

    return `
      <div class="card-stack">
        <section class="card">
          <div class="section-head">
            <h2>Skjemaer &amp; vedlegg (${filtered.length})</h2>
          </div>
          <p class="text-sm muted" style="margin:0 0 12px;">
            ${isIOS
              ? 'Trykk på et PDF-skjema (f.eks. Fritak fra taushetsplikt) for å åpne det i Safari og fylle ut / signere med iOS Merking (penn-ikonet).'
              : isAndroid
                ? 'For full Adobe-lignende Fyll ut &amp; signer med automatiske feltbokser, bruk den installerte Android-appen – eller åpne PDF-ene rett her.'
                : 'Alle 79 skjemaer og dokumenter hentes sikkert fra det private repoet og mellomlagres offline i nettleseren.'}
          </p>
          <input id="forms-filter-input" type="search" class="search-input" value="${escapeHtml(filterQuery)}" placeholder="Filtrer skjemaer (f.eks. taushetsplikt, besøksforbud, rus)…" />
        </section>

        <div class="grid-2">
          ${filtered.map((a) => `
            <button class="form-card" type="button" data-open-att="${escapeHtml(a.path)}" data-att-label="${escapeHtml(a.name)}">
              <span class="ext-pill">${escapeHtml(a.extension || 'FIL')}</span>
              <div class="card-body">
                <div class="card-title">${escapeHtml(a.name)}</div>
                <div class="card-sub">${escapeHtml(a.routineTitle)}${a.sizeBytes ? ` • ${formatBytes(a.sizeBytes)}` : ''}</div>
              </div>
              <span class="card-chevron">↗</span>
            </button>`).join('')}
        </div>
      </div>`;
  }

  function renderSearchView(query) {
    const results = searchRoutines(query);
    return `
      <div class="card-stack">
        <section class="card">
          <form id="page-search-form" class="quick-search-bar">
            <input id="page-search-input" type="search" class="search-input" value="${escapeHtml(query)}" placeholder="Skriv søkeord…" autofocus />
            <button class="btn btn-primary" type="submit">Søk</button>
          </form>
        </section>
        ${query.trim().length >= 2 ? `
          <section>
            <div class="section-head"><h2>Søkeresultater (${results.length})</h2></div>
            ${results.length
              ? `<div class="grid-2">${results.map(renderRoutineRowCard).join('')}</div>`
              : `<div class="card"><p class="muted" style="margin:0;">Ingen treff for «${escapeHtml(query)}».</p></div>`}
          </section>` : `
          <div class="card">
            <p class="muted" style="margin:0 0 10px;">Prøv et hurtigsøk:</p>
            <div class="device-pill-row">
              ${['Narkotika', 'Førerkort', 'Besøksforbud', 'Taushetsplikt', 'Beslag', 'Ny sak', 'Promille'].map(
                (t) => `<button class="chip" type="button" data-quick-search="${escapeHtml(t)}">${escapeHtml(t)}</button>`
              ).join('')}
            </div>
          </div>`}
      </div>`;
  }

  function renderFavoritesView() {
    const favRoutines = (state.index?.routines || []).filter((r) => state.favorites.has(r.id));
    return `
      <div class="card-stack">
        <div class="section-head"><h2>Favoritter (${favRoutines.length})</h2></div>
        ${favRoutines.length
          ? `<div class="grid-2">${favRoutines.map(renderRoutineRowCard).join('')}</div>`
          : `<div class="card"><p class="muted" style="margin:0;">Ingen favoritter ennå. Åpne en rutine og trykk «☆ Favoritt» for rask tilgang på vakt.</p></div>`}
      </div>`;
  }

  function renderFeedbackView(preselectedRoutineId = null) {
    const routines = (state.index?.routines || []).filter((r) => !r.isArchive).sort((a, b) => a.title.localeCompare(b.title, 'nb'));
    const preRoutine = preselectedRoutineId ? routines.find((r) => r.id === preselectedRoutineId) : null;
    const atts = state.feedbackAttachments || [];

    return `
      <div class="card-stack">
        <section class="card" style="border-color:color-mix(in srgb, #d97706 45%, var(--border)); background:color-mix(in srgb, #fef3c7 22%, var(--surface));">
          <strong style="display:block; margin-bottom:4px;">🛡️ Viktig om taushetsplikt</strong>
          <p class="text-sm muted" style="margin:0;">
            Ikke inkluder taushetsbelagte personopplysninger, navn på publikum eller BL/PO-saksnummer. Innmeldingen går direkte til administrator for kvalitetssikring og videresending til aktuell faggruppe.
          </p>
        </section>

        <form id="feedback-portal-form" class="card-stack">
          <section class="card">
            <div class="section-head"><h2>1. Type innmelding &amp; hastegrad</h2></div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px;">
              <div>
                <label class="field-label" for="fb-type">Kategori *</label>
                <select id="fb-type" class="text-input" style="margin-top:6px;">
                  ${FEEDBACK_TYPES.map((t) => `<option value="${t.code}">${escapeHtml(t.label)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="field-label" for="fb-priority">Hastegrad *</label>
                <select id="fb-priority" class="text-input" style="margin-top:6px;">
                  ${FEEDBACK_PRIORITIES.map((p) => `<option value="${p.code}"${p.code === 'normal' ? ' selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="field-label" for="fb-routine">Gjelder rutine (valgfritt)</label>
                <select id="fb-routine" class="text-input" style="margin-top:6px;">
                  <option value="">Generelt / hele appen</option>
                  ${routines.map((r) => `<option value="${escapeHtml(r.id)}"${preRoutine && preRoutine.id === r.id ? ' selected' : ''}>${escapeHtml(r.title)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="field-label" for="fb-group">Foreslått faggruppe / mottaker</label>
                <select id="fb-group" class="text-input" style="margin-top:6px;">
                  ${FEEDBACK_GROUPS.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join('')}
                </select>
              </div>
            </div>
          </section>

          <section class="card">
            <div class="section-head"><h2>2. Sjekk av det som passer (valgfritt)</h2></div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(250px, 1fr)); gap:8px;">
              ${FEEDBACK_CHECKLIST.map((item, idx) => `
                <label style="display:flex; align-items:flex-start; gap:8px; font-size:0.9rem; cursor:pointer; padding:4px 2px;">
                  <input type="checkbox" name="fb-check" value="${escapeHtml(item)}" id="fb-chk-${idx}" style="margin-top:3px;" />
                  <span>${escapeHtml(item)}</span>
                </label>`).join('')}
            </div>
          </section>

          <section class="card">
            <div class="section-head"><h2>3. Beskrivelse &amp; forslag</h2></div>
            <div class="card-stack" style="gap:10px;">
              <div>
                <label class="field-label" for="fb-title">Kort overskrift *</label>
                <input id="fb-title" type="text" class="text-input" required minlength="3" maxlength="110" placeholder="F.eks. Utdatert prosedyre eller nytt tiltakskort" style="margin-top:6px;" />
              </div>
              <div>
                <label class="field-label" for="fb-desc">Hva er feil, utdatert eller kan forbedres? *</label>
                <textarea id="fb-desc" class="text-input" rows="4" required minlength="10" placeholder="Beskriv tydelig hva som bør endres eller forbedres…" style="margin-top:6px; resize:vertical;"></textarea>
              </div>
              <div>
                <label class="field-label" for="fb-solution">Forslag til ny tekst eller løsning (valgfritt)</label>
                <textarea id="fb-solution" class="text-input" rows="3" placeholder="Lim gjerne inn konkret forslag, ny lenke eller kilde…" style="margin-top:6px; resize:vertical;"></textarea>
              </div>
            </div>
          </section>

          <section class="card">
            <div class="section-head"><h2>4. Bilder &amp; dokumenter (${atts.length}/5)</h2></div>
            <p class="text-sm muted" style="margin:0 0 10px;">Ta bilde med kameraet, velg skjermbilde fra galleri, eller last opp PDF/Word-dokument (maks 2,5 MB per fil).</p>
            <div class="hero-actions" style="margin-bottom:10px;">
              <label class="btn btn-secondary" style="cursor:pointer;">
                📸 Ta bilde
                <input id="fb-camera-input" type="file" accept="image/*" capture="environment" style="display:none;" />
              </label>
              <label class="btn btn-outline" style="cursor:pointer;">
                📎 Legg til bilde / dokument
                <input id="fb-file-input" type="file" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt" multiple style="display:none;" />
              </label>
            </div>
            <div id="fb-att-list" style="display:flex; flex-direction:column; gap:8px;">
              ${atts.map((a) => `
                <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 10px; border:1px solid var(--border); border-radius:10px; background:var(--subtle);">
                  <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                    ${a.previewUrl ? `<img src="${a.previewUrl}" alt="" style="width:42px; height:42px; object-fit:cover; border-radius:8px;" />` : `<span style="font-size:1.3rem;">📄</span>`}
                    <div style="min-width:0;">
                      <div style="font-weight:600; font-size:0.88rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(a.name)}</div>
                      <div class="text-xs muted">${a.isImage ? 'Bilde' : 'Dokument'} • ${formatBytes(a.sizeBytes)}</div>
                    </div>
                  </div>
                  <button type="button" class="btn btn-outline btn-sm" data-remove-fb-att="${escapeHtml(a.id)}">✕</button>
                </div>`).join('')}
            </div>
          </section>

          <section class="card">
            <div class="section-head"><h2>5. Innsender &amp; oppfølging</h2></div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px; margin-bottom:10px;">
              <div>
                <label class="field-label" for="fb-name">Fullt navn *</label>
                <input id="fb-name" type="text" class="text-input" required minlength="2" value="${escapeHtml(state.registeredName || '')}" placeholder="F.eks. Ola Nordmann" style="margin-top:6px;" />
              </div>
              <div>
                <label class="field-label" for="fb-unit">Lag / enhet / BID (valgfritt)</label>
                <input id="fb-unit" type="text" class="text-input" value="${escapeHtml(state.registeredUnit || '')}" placeholder="F.eks. Lag 2" style="margin-top:6px;" />
              </div>
            </div>
            <label style="display:flex; align-items:center; gap:8px; font-size:0.9rem; margin-bottom:6px; cursor:pointer;">
              <input id="fb-followup" type="checkbox" checked /> Jeg ønsker tilbakemelding når saken er behandlet
            </label>
            <label style="display:flex; align-items:center; gap:8px; font-size:0.9rem; cursor:pointer;">
              <input id="fb-contact" type="checkbox" checked /> Administrator / faggruppe kan kontakte meg ved spørsmål
            </label>
            <div id="fb-error" class="alert alert-error hidden" style="margin-top:10px;"></div>
            <div id="fb-progress" class="text-sm muted hidden" style="margin-top:10px;"></div>
            <button id="fb-submit-btn" class="btn btn-primary btn-full" type="submit" style="margin-top:14px;">
              🚀 Send innmelding til administrator
            </button>
          </section>
        </form>

        ${state.myFeedbackReports.length ? `
          <section class="card">
            <div class="section-head"><h2>Dine siste innmeldinger (${state.myFeedbackReports.length})</h2></div>
            <div class="card-stack" style="gap:8px;">
              ${state.myFeedbackReports.slice(0, 10).map((rep) => `
                <div style="padding:10px 12px; border:1px solid var(--border); border-radius:12px; background:var(--subtle);">
                  <div style="display:flex; justify-content:space-between; gap:8px; font-size:0.8rem;" class="muted">
                    <span>#${escapeHtml(rep.issueNumber || '–')} • ${escapeHtml(rep.typeLabel)}</span>
                    <span>${escapeHtml(formatNorwegianDate(rep.createdAt))}</span>
                  </div>
                  <div style="font-weight:700; margin-top:2px;">${escapeHtml(rep.title)}</div>
                </div>`).join('')}
            </div>
          </section>` : ''}
      </div>`;
  }

  function renderSettingsView() {
    const ver = escapeHtml(state.manifest?.appVersionName || '1.8.3');
    const apkSize = formatBytes(state.manifest?.apkSizeBytes || 71000000);
    const isAdminBid = (state.registeredUnit || '').trim().toUpperCase().includes('TON002');
    const adminHref = `admin.html#admin=${encodeURIComponent(state.token || '')}`;
    return `
      <div class="card-stack">
        ${isAdminBid ? `
          <section class="card" style="border-color:var(--primary); background:color-mix(in srgb, var(--primary-soft) 65%, var(--surface));">
            <div class="section-head"><h2>🛡️ Superbruker / Master Admin (TON002)</h2></div>
            <p class="text-sm muted" style="margin:0 0 12px;">
              Du er gjenkjent som administrator via BID <strong>TON002</strong>. Åpne Master Admin Dashboard direkte for innmeldinger, videresending til faggrupper og kollegaoversikt.
            </p>
            <a class="btn btn-primary" href="${escapeHtml(adminHref)}">🛡️ Åpne Master Admin Dashboard</a>
          </section>` : ''}
        <section class="card">
          <div class="section-head"><h2>Privat invitasjon &amp; deling</h2></div>
          <p class="text-sm muted" style="margin:0 0 14px;">
            Del denne private QR-koden eller invitasjonslenken med kollegaer på Patruljeseksjonen. Den fungerer på iPhone, iPad, Android, nettbrett og PC.
          </p>
          <div class="hero-actions">
            <button class="btn btn-primary" type="button" data-open-qr>▦ Vis &amp; last ned privat QR-kode</button>
            <button class="btn btn-secondary" type="button" data-copy-invite>📋 Kopier privat invitasjonslenke</button>
          </div>
        </section>

        <section class="card">
          <div class="section-head"><h2>Android-app &amp; trådløs oppdatering</h2></div>
          <div class="kv-list" style="margin-bottom:14px;">
            <div class="kv-row"><span class="muted">Registrert bruker</span><strong>${escapeHtml(state.registeredName || '–')}${state.registeredUnit ? ` (${escapeHtml(state.registeredUnit)})` : ''}</strong></div>
            <div class="kv-row"><span class="muted">Appversjon</span><strong>v${ver}</strong></div>
            <div class="kv-row"><span class="muted">Innholdsversjon</span><strong>${escapeHtml(state.index?.version || '–')}</strong></div>
            <div class="kv-row"><span class="muted">Offline-innhold</span><strong>${(state.index?.routines || []).length} rutiner • ${getAllUniqueAttachments().length} vedlegg</strong></div>
            <div class="kv-row"><span class="muted">Kilde</span><strong>Privat GitHub (${REPO_OWNER}/${REPO_NAME})</strong></div>
          </div>
          <div class="hero-actions">
            <button class="btn btn-primary" type="button" data-apk-btn>⬇ Last ned Android APK (v${ver} • ${apkSize})</button>
            <a class="btn btn-secondary" href="${escapeHtml(buildAndroidDeepLink(state.token))}">🔄 Aktiver oppdatering i Android-appen</a>
            <button class="btn btn-outline" type="button" id="sync-now-btn">↻ Synkroniser rutiner nå</button>
          </div>
          <div class="progress-wrap ${state.isDownloadingApk ? '' : 'hidden'}" data-apk-progress-wrap style="margin-top:12px;">
            <div class="text-sm muted" data-apk-progress-text>${escapeHtml(state.apkProgressText)}</div>
            <div class="progress-bar-track"><div class="progress-bar-fill" data-apk-progress-bar style="width:${state.apkProgressPct}%"></div></div>
          </div>
        </section>

        <section class="card">
          <div class="section-head"><h2>Utseende &amp; lesbarhet</h2></div>
          <div class="card-stack">
            <div>
              <div class="field-label" style="margin-bottom:6px;">Fargetema</div>
              <div class="segmented">
                ${[['system', 'System'], ['light', 'Lys'], ['dark', 'Mørk']].map(
                  ([k, label]) => `<button type="button" class="${state.theme === k ? 'active' : ''}" data-set-theme="${k}">${label}</button>`
                ).join('')}
              </div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:6px;">Tekststørrelse</div>
              <div class="segmented">
                ${[['small', 'Liten'], ['normal', 'Normal'], ['large', 'Stor']].map(
                  ([k, label]) => `<button type="button" class="${state.textScale === k ? 'active' : ''}" data-set-scale="${k}">${label}</button>`
                ).join('')}
              </div>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="section-head"><h2>Sikkerhet på denne enheten</h2></div>
          <p class="text-sm muted" style="margin:0 0 12px;">
            Fjerner den skrivebeskyttede tilgangsnøkkelen og alle mellomlagrede rutiner/vedlegg fra denne nettleseren.
          </p>
          <button class="btn btn-danger" type="button" id="logout-btn">Logg ut og slett lokale data</button>
        </section>
      </div>`;
  }

  function render() {
    const content = document.getElementById('content-area');
    const titleEl = document.getElementById('topbar-title');
    const subEl = document.getElementById('topbar-subtitle');
    const backBtn = document.getElementById('topbar-back-btn');

    const { view, id, query } = state.route;
    const isDetail = view === 'routine' || (view === 'category' && Boolean(id)) || view === 'search';
    backBtn.classList.toggle('hidden', !isDetail);

    const activeNav = (view === 'category' || view === 'routine') ? 'browse' : (view === 'search' ? 'home' : view);
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-nav') === activeNav);
    });

    if (view === 'home') {
      titleEl.textContent = 'Patruljeappen';
      const rawSub = (state.index?.subtitle || 'Patruljeseksjonen').replace(/\s*[•·\-–]\s*Grenland politistasjon/gi, '').trim();
      subEl.textContent = rawSub || 'Patruljeseksjonen';
      content.innerHTML = renderHomeView();
    } else if (view === 'browse') {
      titleEl.textContent = 'Rutiner';
      subEl.textContent = `${(state.index?.routines || []).length} rutiner tilgjengelig offline`;
      content.innerHTML = renderCategoryView(null);
    } else if (view === 'category') {
      const cat = (state.index?.categories || []).find((c) => c.id === id);
      titleEl.textContent = cat?.title || 'Kategori';
      subEl.textContent = 'Patruljeappen';
      content.innerHTML = renderCategoryView(id);
    } else if (view === 'routine') {
      const r = (state.index?.routines || []).find((x) => x.id === id);
      titleEl.textContent = r?.title || 'Rutine';
      subEl.textContent = r?.categoryPath?.join(' › ') || 'Patruljeappen';
      content.innerHTML = renderRoutineDetailView(id);
    } else if (view === 'forms') {
      titleEl.textContent = 'Skjemaer & vedlegg';
      subEl.textContent = `${getAllUniqueAttachments().length} filer`;
      content.innerHTML = renderFormsView(query || '');
    } else if (view === 'favorites') {
      titleEl.textContent = 'Favoritter';
      subEl.textContent = `${state.favorites.size} lagrede rutiner`;
      content.innerHTML = renderFavoritesView();
    } else if (view === 'feedback') {
      titleEl.textContent = 'Innmeldingsportal';
      subEl.textContent = 'Feil, oppdateringer & forbedringer';
      content.innerHTML = renderFeedbackView(id || null);
    } else if (view === 'search') {
      titleEl.textContent = 'Søk';
      subEl.textContent = query ? `Søker etter «${query}»` : 'Søk i alle rutiner og skjemaer';
      content.innerHTML = renderSearchView(query || '');
    } else if (view === 'settings') {
      titleEl.textContent = 'App, QR & innstillinger';
      subEl.textContent = `Versjon ${state.manifest?.appVersionName || '1.8.0'}`;
      content.innerHTML = renderSettingsView();
    }

    updateNavBadges();
    renderSidebarCategories();
    hydratePrivateImages(content);
    wireContentEvents();
  }

  function wireContentEvents() {
    const content = document.getElementById('content-area');

    const homeForm = document.getElementById('home-search-form');
    if (homeForm) {
      homeForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = document.getElementById('home-search-input')?.value || '';
        navigate('search', null, { query: q });
      });
    }

    const pageForm = document.getElementById('page-search-form');
    if (pageForm) {
      pageForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const q = document.getElementById('page-search-input')?.value || '';
        navigate('search', null, { pushHistory: false, query: q });
      });
    }

    const formsFilter = document.getElementById('forms-filter-input');
    if (formsFilter) {
      formsFilter.addEventListener('input', (e) => {
        state.route.query = e.target.value;
        const caret = e.target.selectionStart;
        content.innerHTML = renderFormsView(e.target.value);
        wireContentEvents();
        const refreshed = document.getElementById('forms-filter-input');
        if (refreshed) { refreshed.focus(); refreshed.setSelectionRange(caret, caret); }
      });
    }

    const syncBtn = document.getElementById('sync-now-btn');
    if (syncBtn) {
      syncBtn.addEventListener('click', async () => {
        syncBtn.disabled = true;
        showToast('Synkroniserer fra privat GitHub-repo…');
        try {
          await syncFromPrivateRepo(state.token);
          render();
          showToast(`Oppdatert til v${state.manifest.appVersionName} (${state.index.version})!`);
        } catch (err) {
          showToast(err.message || 'Kunne ikke synkronisere.');
        } finally {
          syncBtn.disabled = false;
        }
      });
    }

    const dismissUpd = document.getElementById('dismiss-update-notice');
    if (dismissUpd) {
      dismissUpd.addEventListener('click', () => {
        state.updateNotice = null;
        render();
      });
    }

    wireFeedbackPortalEvents();

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        localStorage.removeItem(STORAGE_KEYS.token);
        localStorage.removeItem(STORAGE_KEYS.regName);
        localStorage.removeItem(STORAGE_KEYS.regUnit);
        localStorage.removeItem(STORAGE_KEYS.regAt);
        localStorage.removeItem(STORAGE_KEYS.regIssue);
        await idbClearAll();
        state.token = '';
        state.registeredName = '';
        state.registeredUnit = '';
        state.registeredAt = '';
        state.registeredIssueNumber = 0;
        state.index = null;
        state.manifest = null;
        showGate();
        showToast('Tilgangsnøkkel og lokale data er slettet.');
      });
    }
  }

  async function compressWebImageToJpeg(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Kunne ikke lese bildet.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Ugyldig bildefil.'));
        img.onload = () => {
          const maxSide = 1280;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (Math.max(w, h) > maxSide) {
            const scale = maxSide / Math.max(w, h);
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          const b64 = dataUrl.split(',')[1] || '';
          const sizeBytes = Math.floor((b64.length * 3) / 4);
          const base = (file.name || 'foto').replace(/\.[^.]+$/, '');
          resolve({
            id: `att_${Math.random().toString(36).slice(2, 10)}`,
            name: `${base}.jpg`,
            mime: 'image/jpeg',
            isImage: true,
            sizeBytes,
            base64: b64,
            previewUrl: dataUrl,
          });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function readWebFileAsAttachment(file) {
    if ((file.type || '').startsWith('image/')) {
      return compressWebImageToJpeg(file);
    }
    if (file.size > 2600000) {
      throw new Error(`Filen «${file.name}» er over 2,5 MB.`);
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Kunne ikke lese filen.'));
      reader.onload = () => {
        const res = String(reader.result || '');
        const b64 = res.includes(',') ? res.split(',')[1] : res;
        resolve({
          id: `att_${Math.random().toString(36).slice(2, 10)}`,
          name: file.name || 'dokument.pdf',
          mime: file.type || guessMimeType(file.name || ''),
          isImage: false,
          sizeBytes: file.size || Math.floor((b64.length * 3) / 4),
          base64: b64,
          previewUrl: '',
        });
      };
      reader.readAsDataURL(file);
    });
  }

  function wireFeedbackPortalEvents() {
    const form = document.getElementById('feedback-portal-form');
    if (!form) return;

    const handleFiles = async (fileList) => {
      const files = Array.from(fileList || []);
      for (const f of files) {
        if (state.feedbackAttachments.length >= 5) {
          showToast('Maks 5 vedlegg per innmelding.');
          break;
        }
        try {
          const att = await readWebFileAsAttachment(f);
          const total = state.feedbackAttachments.reduce((s, a) => s + a.sizeBytes, 0) + att.sizeBytes;
          if (total > 4500000) {
            showToast('Samlet vedleggsstørrelse kan maks være 4,5 MB.');
            break;
          }
          state.feedbackAttachments.push(att);
        } catch (err) {
          showToast(err.message || 'Kunne ikke legge til fil.');
        }
      }
      render();
    };

    const camIn = document.getElementById('fb-camera-input');
    const fileIn = document.getElementById('fb-file-input');
    if (camIn) camIn.addEventListener('change', (e) => handleFiles(e.target.files));
    if (fileIn) fileIn.addEventListener('change', (e) => handleFiles(e.target.files));

    form.querySelectorAll('[data-remove-fb-att]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-remove-fb-att');
        state.feedbackAttachments = state.feedbackAttachments.filter((a) => a.id !== id);
        render();
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('fb-error');
      const progBox = document.getElementById('fb-progress');
      const submitBtn = document.getElementById('fb-submit-btn');
      errBox.classList.add('hidden');

      const typeCode = document.getElementById('fb-type').value;
      const typeObj = FEEDBACK_TYPES.find((t) => t.code === typeCode) || FEEDBACK_TYPES[0];
      const priorityCode = document.getElementById('fb-priority').value;
      const prioObj = FEEDBACK_PRIORITIES.find((p) => p.code === priorityCode) || FEEDBACK_PRIORITIES[1];
      const routineId = document.getElementById('fb-routine').value || null;
      const routineObj = routineId ? (state.index?.routines || []).find((r) => r.id === routineId) : null;
      const suggestedGroup = document.getElementById('fb-group').value || 'Admin avgjør';
      const checklist = Array.from(form.querySelectorAll('input[name="fb-check"]:checked')).map((el) => el.value);
      const title = document.getElementById('fb-title').value.trim();
      const description = document.getElementById('fb-desc').value.trim();
      const suggestedSolution = document.getElementById('fb-solution').value.trim();
      const reporterName = document.getElementById('fb-name').value.trim();
      const reporterUnit = document.getElementById('fb-unit').value.trim();
      const wantFollowUp = document.getElementById('fb-followup').checked;
      const canBeContacted = document.getElementById('fb-contact').checked;

      if (title.length < 3 || description.length < 10 || reporterName.length < 2) {
        errBox.textContent = 'Fyll ut overskrift (minst 3 tegn), beskrivelse (minst 10 tegn) og fullt navn.';
        errBox.classList.remove('hidden');
        return;
      }

      submitBtn.disabled = true;
      progBox.classList.remove('hidden');
      progBox.textContent = 'Sender innmelding til administrator…';

      try {
        const info = detectPlatformInfo();
        const nowIso = new Date().toISOString();
        const appVer = state.manifest?.appVersionName || '1.8.0';
        const contentVer = state.index?.version || '';
        const atts = state.feedbackAttachments || [];
        const CHUNK = 48000;

        const payload = {
          schemaVersion: 1,
          id: `fb-${Math.random().toString(36).slice(2, 12)}`,
          type: typeObj.code,
          typeLabel: typeObj.label,
          priority: prioObj.code,
          priorityLabel: prioObj.label,
          title,
          description,
          suggestedSolution,
          routineId: routineObj ? routineObj.id : null,
          routineTitle: routineObj ? routineObj.title : null,
          categoryPath: routineObj?.categoryPath?.join(' › ') || '',
          suggestedGroup,
          checklist,
          reporterName,
          reporterUnit,
          wantFollowUp,
          canBeContacted,
          platform: `${info.platform} (${info.deviceClass})`,
          appVersion: appVer,
          contentVersion: contentVer,
          attachmentCount: atts.length,
          attachmentsMeta: atts.map((a) => ({
            id: a.id,
            name: a.name,
            mime: a.mime,
            sizeBytes: a.sizeBytes,
            kind: a.isImage ? 'image' : 'document',
            chunks: Math.max(1, Math.ceil((a.base64 || '').length / CHUNK)),
          })),
          createdAt: nowIso,
        };

        const issueTitle = `[INNMELDING] [${typeObj.shortLabel}] ${title}`.slice(0, 120);
        const lines = [
          '### Innmelding til Patruljeappen',
          `- **Type:** ${typeObj.label}`,
          `- **Hastegrad:** ${prioObj.label}`,
          `- **Foreslått faggruppe:** ${suggestedGroup}`,
          routineObj ? `- **Gjelder rutine:** ${routineObj.title}` : '- **Område:** Generelt / hele appen',
          `- **Innsender:** ${reporterName}${reporterUnit ? ` (${reporterUnit})` : ''}`,
          `- **Ønsker tilbakemelding:** ${wantFollowUp ? 'Ja' : 'Nei'} • **Kan kontaktes:** ${canBeContacted ? 'Ja' : 'Nei'}`,
          `- **Enhet & versjon:** ${payload.platform} • App v${appVer}`,
          atts.length ? `- **Vedlegg (${atts.length}):** ${atts.map((a) => a.name).join(', ')}` : null,
          checklist.length ? '\n#### Avkryssede punkter\n' + checklist.map((c) => `- [x] ${c}`).join('\n') : null,
          `\n#### Beskrivelse\n${description}`,
          suggestedSolution ? `\n#### Forslag til løsning / oppdatert tekst\n${suggestedSolution}` : null,
          `\n<!-- RS_FEEDBACK_JSON ${JSON.stringify(payload)} -->`,
        ].filter(Boolean);

        const postIssue = (withLabels) => fetch(`${API_BASE}/issues`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${state.token}`,
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(withLabels ? { title: issueTitle, body: lines.join('\n'), labels: ['tilbakemelding'] } : { title: issueTitle, body: lines.join('\n') }),
        });

        let res = await postIssue(true);
        if (res.status === 422) res = await postIssue(false);
        if (!res.ok) throw new Error(`Kunne ikke sende innmelding (HTTP ${res.status}).`);
        const created = await res.json();

        for (let i = 0; i < atts.length; i++) {
          const a = atts[i];
          const b64 = a.base64 || '';
          const totalParts = Math.max(1, Math.ceil(b64.length / CHUNK));
          for (let p = 0; p < totalParts; p++) {
            progBox.textContent = `Laster opp vedlegg ${i + 1} av ${atts.length} (${p + 1}/${totalParts})…`;
            const slice = b64.slice(p * CHUNK, (p + 1) * CHUNK);
            const meta = { attId: a.id, name: a.name, mime: a.mime, kind: a.isImage ? 'image' : 'document', sizeBytes: a.sizeBytes, part: p, total: totalParts };
            const kb = Math.max(1, Math.round(a.sizeBytes / 1024));
            const cBody = `📎 **Vedlegg:** \`${a.name}\` (del ${p + 1}/${totalParts}, ${kb} KB)\n<!-- RS_ATT_CHUNK ${JSON.stringify(meta)} -->\n<!-- RS_ATT_DATA ${slice} -->`;
            const cr = await fetch(`${API_BASE}/issues/${created.number}/comments`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${state.token}`,
                Accept: 'application/vnd.github+json',
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ body: cBody }),
            });
            if (!cr.ok) throw new Error(`Kunne ikke laste opp vedlegg (HTTP ${cr.status}).`);
          }
        }

        state.feedbackAttachments = [];
        state.myFeedbackReports = [
          { issueNumber: created.number, title, typeLabel: typeObj.label, createdAt: nowIso },
          ...state.myFeedbackReports,
        ].slice(0, 25);
        localStorage.setItem(STORAGE_KEYS.myFeedback, JSON.stringify(state.myFeedbackReports));
        showToast(`Innmelding #${created.number} sendt til administrator!`);
        render();
      } catch (err) {
        errBox.textContent = err.message || 'Kunne ikke sende innmeldingen. Sjekk nettforbindelsen og prøv igjen.';
        errBox.classList.remove('hidden');
        submitBtn.disabled = false;
        progBox.classList.add('hidden');
      }
    });
  }

  // Global delegated click handlers
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-nav], [data-nav-jump], [data-open-cat], [data-open-routine], [data-open-feedback], [data-open-att], [data-quick-search], [data-toggle-fav], [data-apk-btn], [data-open-qr], [data-copy-invite], [data-copy-android-setup], [data-set-theme], [data-set-scale]');
    if (!target) return;

    if (target.hasAttribute('data-nav')) {
      selectTab(target.getAttribute('data-nav'));
    } else if (target.hasAttribute('data-nav-jump')) {
      selectTab(target.getAttribute('data-nav-jump'));
    } else if (target.hasAttribute('data-open-cat')) {
      navigate('category', target.getAttribute('data-open-cat'));
    } else if (target.hasAttribute('data-open-routine')) {
      e.preventDefault();
      navigate('routine', target.getAttribute('data-open-routine'));
    } else if (target.hasAttribute('data-open-feedback')) {
      e.preventDefault();
      const rid = target.getAttribute('data-open-feedback') || null;
      navigate('feedback', rid);
    } else if (target.hasAttribute('data-open-att')) {
      e.preventDefault();
      openPrivateAttachment(target.getAttribute('data-open-att'), target.getAttribute('data-att-label'));
    } else if (target.hasAttribute('data-quick-search')) {
      navigate('search', null, { query: target.getAttribute('data-quick-search') });
    } else if (target.hasAttribute('data-toggle-fav')) {
      const id = target.getAttribute('data-toggle-fav');
      if (state.favorites.has(id)) state.favorites.delete(id);
      else state.favorites.add(id);
      saveFavorites();
      render();
    } else if (target.hasAttribute('data-apk-btn')) {
      downloadAndroidApk();
    } else if (target.hasAttribute('data-open-qr')) {
      openQrModal();
    } else if (target.hasAttribute('data-copy-invite')) {
      navigator.clipboard?.writeText(buildPrivateInviteUrl(state.token))
        .then(() => showToast('Privat invitasjonslenke kopiert!'))
        .catch(() => showToast('Kunne ikke kopiere automatisk.'));
    } else if (target.hasAttribute('data-copy-android-setup')) {
      navigator.clipboard?.writeText(buildAndroidDeepLink(state.token))
        .then(() => showToast('Android-oppsettlenke kopiert – lim inn under Mer i appen!'))
        .catch(() => showToast('Kunne ikke kopiere automatisk.'));
    } else if (target.hasAttribute('data-set-theme')) {
      state.theme = target.getAttribute('data-set-theme');
      localStorage.setItem(STORAGE_KEYS.theme, state.theme);
      applyVisualPreferences();
      render();
    } else if (target.hasAttribute('data-set-scale')) {
      state.textScale = target.getAttribute('data-set-scale');
      localStorage.setItem(STORAGE_KEYS.textScale, state.textScale);
      applyVisualPreferences();
      render();
    }
  });

  // Static shell button handlers
  document.getElementById('open-drawer-btn').addEventListener('click', openDrawer);
  document.getElementById('close-drawer-btn').addEventListener('click', closeDrawer);
  document.getElementById('drawer-backdrop').addEventListener('click', closeDrawer);
  document.getElementById('topbar-back-btn').addEventListener('click', goBack);
  document.getElementById('topbar-search-btn').addEventListener('click', () => navigate('search', null, { query: '' }));
  document.getElementById('topbar-qr-btn').addEventListener('click', openQrModal);
  document.getElementById('sidebar-share-qr').addEventListener('click', openQrModal);

  document.getElementById('topbar-theme-btn').addEventListener('click', () => {
    const isDarkNow = state.theme === 'dark' || (state.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    state.theme = isDarkNow ? 'light' : 'dark';
    localStorage.setItem(STORAGE_KEYS.theme, state.theme);
    applyVisualPreferences();
    if (state.route.view === 'settings') render();
  });

  document.getElementById('sidebar-search-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      navigate('search', null, { query: e.target.value });
    }
  });

  // QR Modal handlers
  const qrDialog = document.getElementById('qr-dialog');
  document.getElementById('qr-close-btn').addEventListener('click', () => qrDialog.close());
  qrDialog.addEventListener('click', (e) => { if (e.target === qrDialog) qrDialog.close(); });
  document.getElementById('qr-download-png').addEventListener('click', () => exportQrCardPng(buildPrivateInviteUrl(state.token)));
  document.getElementById('qr-copy-link').addEventListener('click', () => {
    navigator.clipboard?.writeText(buildPrivateInviteUrl(state.token))
      .then(() => showToast('Privat invitasjonslenke kopiert!'));
  });
  document.getElementById('qr-print-btn').addEventListener('click', () => window.print());

  // Gate form handler
  document.getElementById('gate-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('token-input');
    const errBox = document.getElementById('gate-error');
    const btn = document.getElementById('gate-submit');
    const token = extractTokenFromInput(input.value);
    errBox.classList.add('hidden');
    if (!token) {
      errBox.textContent = 'Lim inn en gyldig invitasjonslenke eller tilgangsnøkkel.';
      errBox.classList.remove('hidden');
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Verifiserer tilgang…';
    try {
      await syncFromPrivateRepo(token);
      input.value = '';
      enterAfterAuth();
    } catch (err) {
      errBox.textContent = err.message || 'Kunne ikke verifisere tilgangsnøkkelen.';
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Lås opp privat invitasjon';
    }
  });

  // Mandatory Full Name Registration Gate handler
  document.getElementById('name-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameInput = document.getElementById('full-name-input');
    const unitInput = document.getElementById('unit-input');
    const errBox = document.getElementById('name-error');
    const btn = document.getElementById('name-submit');
    errBox.classList.add('hidden');

    const check = validateFullName(nameInput.value);
    if (!check.ok) {
      errBox.textContent = check.error;
      errBox.classList.remove('hidden');
      nameInput.focus();
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Registrerer tilgang…';
    try {
      await logAccessRegistration(check.value, unitInput.value.trim());
      showAppShell();
      showToast(`Velkommen, ${check.value}! Lagret offline på enheten.`);
    } catch (err) {
      errBox.textContent = err.message || 'Kunne ikke registrere navnet ditt. Sjekk internettforbindelsen og prøv igjen.';
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Registrer og åpne Patruljeappen';
    }
  });

  function enterAfterAuth() {
    if (!state.registeredName) {
      showNameGate();
    } else {
      showAppShell();
    }
  }

  function showNameGate() {
    document.getElementById('boot-loader').classList.add('hidden');
    document.getElementById('gate-view').classList.add('hidden');
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('name-gate-view').classList.remove('hidden');
    const input = document.getElementById('full-name-input');
    if (input) setTimeout(() => input.focus(), 60);
  }

  function showAppShell() {
    document.getElementById('boot-loader').classList.add('hidden');
    document.getElementById('gate-view').classList.add('hidden');
    document.getElementById('name-gate-view').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    render();
  }

  function showGate(errorMsg = '') {
    document.getElementById('boot-loader').classList.add('hidden');
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('name-gate-view').classList.add('hidden');
    document.getElementById('gate-view').classList.remove('hidden');
    const errBox = document.getElementById('gate-error');
    if (errorMsg) {
      errBox.textContent = errorMsg;
      errBox.classList.remove('hidden');
    } else {
      errBox.classList.add('hidden');
    }
  }

  // ---------- Bootstrap ----------
  async function init() {
    loadPreferences();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    // 1. Check URL hash fragment (#t=... or #token=...) from private QR code — immediately scrub from URL bar!
    const rawHash = window.location.hash || '';
    const hashToken = extractTokenFromInput(rawHash);
    if (hashToken && /[#&](?:t|token|secret)=/i.test(rawHash)) {
      try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
      document.getElementById('boot-status').textContent = 'Aktiverer privat QR-invitasjon…';
      try {
        await syncFromPrivateRepo(hashToken);
        enterAfterAuth();
        return;
      } catch (err) {
        showGate(err.message || 'QR-invitasjonen har en ugyldig eller utløpt tilgangsnøkkel.');
        return;
      }
    }

    // 2. Check previously saved token + offline IndexedDB cache (instant offline boot on iOS/Android/PC!)
    const savedToken = localStorage.getItem(STORAGE_KEYS.token) || '';
    if (!savedToken) {
      showGate();
      return;
    }
    state.token = savedToken;

    const [cachedIndex, cachedManifest, cachedDistTree, cachedMainTree] = await Promise.all([
      idbGet('meta', 'index'),
      idbGet('meta', 'manifest'),
      idbGet('meta', 'distTree'),
      idbGet('meta', 'mainTree'),
    ]);

    if (cachedIndex && cachedManifest) {
      state.index = cachedIndex;
      state.manifest = cachedManifest;
      state.distTree = cachedDistTree;
      state.mainTree = cachedMainTree;
      enterAfterAuth();
      if (navigator.onLine) {
        syncFromPrivateRepo(savedToken, { silent: true }).then((ok) => {
          if (ok && state.registeredName) render();
        });
      }
      return;
    }

    // 3. Token exists but no offline cache yet -> sync online
    document.getElementById('boot-status').textContent = 'Laster rutinesamling…';
    try {
      await syncFromPrivateRepo(savedToken);
      enterAfterAuth();
    } catch (err) {
      showGate(err.message || 'Kunne ikke laste data. Sjekk internettforbindelsen.');
    }
  }

  init();
})();
