(() => {
  'use strict';

  const RADIO_BROWSER_MIRRORS = [
    'https://de1.api.radio-browser.info',
    'https://nl1.api.radio-browser.info',
    'https://at1.api.radio-browser.info',
    'https://fi1.api.radio-browser.info',
    'https://all.api.radio-browser.info'
  ];

  const STORAGE_KEY = 'radio_tigre_station_index';
  const STREAM_TIMEOUT_MS = 12000;

  // Exactamente las 6 emisoras de El Salvador en el orden solicitado
  const STATIONS = [
    {
      id: 'yskl',
      number: 1,
      name: 'Radio Cadena YSKL',
      freq: '104.1',
      displayName: 'Radio Cadena YSKL 104.1',
      queries: ['YSKL', 'La Poderosa', 'Cadena YSKL'],
      matchTerms: ['yskl', 'poderosa'],
      wordTerms: ['yskl'],
      freqTerms: ['104.1', '770'],
      candidates: []
    },
    {
      id: 'fiesta',
      number: 2,
      name: 'Radio Fiesta',
      freq: '104.9',
      displayName: 'Radio Fiesta 104.9',
      queries: ['Radio Fiesta', 'Fiesta 104.9', 'Fiesta'],
      matchTerms: ['fiesta'],
      wordTerms: ['fiesta'],
      freqTerms: ['104.9'],
      candidates: []
    },
    {
      id: 'cool',
      number: 3,
      name: 'Cool FM',
      freq: '89.3',
      displayName: 'Cool FM 89.3',
      queries: ['Cool FM', 'Cool 89.3', 'Cool'],
      matchTerms: ['cool'],
      wordTerms: ['cool'],
      freqTerms: ['89.3'],
      candidates: []
    },
    {
      id: 'yxy',
      number: 4,
      name: 'YXY',
      freq: '105.7',
      displayName: 'YXY 105.7',
      queries: ['YXY', 'Radio YXY', '105.7'],
      matchTerms: ['yxy'],
      wordTerms: ['yxy'],
      freqTerms: ['105.7'],
      candidates: []
    },
    {
      id: 'abc',
      number: 5,
      name: 'ABC',
      freq: '100.1',
      displayName: 'ABC 100.1',
      queries: ['ABC 100.1', 'Radio ABC', 'ABC'],
      matchTerms: ['abc'],
      wordTerms: ['abc'],
      freqTerms: ['100.1'],
      candidates: []
    },
    {
      id: 'cuscatlan',
      number: 6,
      name: 'Radio Cadena Cuscatlán',
      freq: '98.5',
      displayName: 'Radio Cadena Cuscatlán 98.5',
      queries: ['Cuscatlan', 'Cadena Cuscatlan', 'Radio Cadena Cuscatlan'],
      matchTerms: ['cuscatlan'],
      wordTerms: ['cuscatlan'],
      freqTerms: ['98.5'],
      candidates: []
    }
  ];

  // Referencias DOM
  const audio = document.getElementById('radio-audio');
  const apiStatusEl = document.getElementById('api-status');
  const stationCounterEl = document.getElementById('station-counter');
  const stationNumberEl = document.getElementById('station-number');
  const stationFreqEl = document.getElementById('station-freq');
  const stationNameEl = document.getElementById('station-name');
  const playbackBadgeEl = document.getElementById('playback-badge');
  const streamInfoEl = document.getElementById('stream-info');
  const hintUpEl = document.getElementById('hint-up');
  const hintDownEl = document.getElementById('hint-down');

  const btnUp = document.getElementById('btn-up');
  const btnDown = document.getElementById('btn-down');
  const btnPlay = document.getElementById('btn-play');
  const playIconWrap = document.getElementById('play-icon-wrap');
  const playBtnText = document.getElementById('play-btn-text');

  const openListBtn = document.getElementById('open-list-btn');
  const closeListBtn = document.getElementById('close-list-btn');
  const stationModal = document.getElementById('station-modal');
  const stationListEl = document.getElementById('station-list');
  const refreshApiBtn = document.getElementById('refresh-api-btn');

  const SVG_PLAY = '<svg viewBox="0 0 48 48"><polygon points="12,8 40,24 12,40" fill="currentColor" /></svg>';
  const SVG_PAUSE = '<svg viewBox="0 0 48 48"><rect x="10" y="8" width="10" height="32" rx="2" fill="currentColor" /><rect x="28" y="8" width="10" height="32" rx="2" fill="currentColor" /></svg>';

  const state = {
    currentIndex: loadSavedIndex(),
    isPlaying: false,
    isLoading: false,
    activeMirror: RADIO_BROWSER_MIRRORS[0],
    apiLoaded: false,
    apiError: false,
    playRequestId: 0,
    activeCandidateIdx: 0,
    streamTimeoutId: null,
    wakeLock: null,
    isResettingAudio: false
  };

  let catalogPromise = null;

  function loadSavedIndex() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = Number.parseInt(raw, 10);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < STATIONS.length) {
        return parsed;
      }
    } catch (_) {
      // Ignorar si localStorage no está disponible
    }
    return 0;
  }

  function saveIndex(index) {
    try {
      localStorage.setItem(STORAGE_KEY, String(index));
    } catch (_) {
      // Ignorar
    }
  }

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function hasWord(haystack, word) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
    return regex.test(haystack);
  }

  function isSalvadoranEntry(entry) {
    const cc = String(entry.countrycode || '').toUpperCase();
    const country = normalizeText(entry.country || '');
    const stateName = normalizeText(entry.state || '');
    const tags = normalizeText(entry.tags || '');
    const homepage = normalizeText(entry.homepage || '');
    const name = normalizeText(entry.name || '');

    if (cc === 'SV' || country.includes('salvador') || stateName.includes('salvador')) {
      return true;
    }
    if (tags.includes('salvador') || homepage.includes('.sv/') || homepage.endsWith('.sv') || name.includes('el salvador')) {
      return true;
    }
    return false;
  }

  function scoreEntryForStation(entry, station) {
    const rawUrl = (entry.url_resolved || entry.url || '').trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      return -1;
    }

    const nameNorm = normalizeText(entry.name);
    const tagsNorm = normalizeText(entry.tags);
    const combined = `${nameNorm} ${tagsNorm}`;
    const isSV = isSalvadoranEntry(entry);

    let matchedBrand = false;
    let score = 0;

    for (const term of station.wordTerms) {
      if (hasWord(nameNorm, term)) {
        score += 120;
        matchedBrand = true;
      } else if (hasWord(combined, term)) {
        score += 70;
        matchedBrand = true;
      } else if (nameNorm.includes(term) && term.length >= 4) {
        score += 55;
        matchedBrand = true;
      }
    }

    let matchedFreq = false;
    for (const freq of station.freqTerms) {
      if (combined.includes(freq)) {
        score += 85;
        matchedFreq = true;
      }
    }

    // Requerir coincidencia de nombre o frecuencia; si no es SV y no coincide marca+frecuencia, descartar
    if (!matchedBrand && !matchedFreq) {
      return -1;
    }
    if (!isSV && !(matchedBrand && matchedFreq)) {
      return -1;
    }

    if (isSV) score += 100;
    if (entry.lastcheckok === 1) score += 80;
    if (window.location.protocol === 'https:' && rawUrl.startsWith('https://')) {
      score += 40;
    } else if (rawUrl.startsWith('https://')) {
      score += 15;
    }

    const votes = Number(entry.votes) || 0;
    const clicks = Number(entry.clickcount) || 0;
    score += Math.min(40, Math.log10(votes + clicks + 1) * 12);

    return score;
  }

  function buildCandidates(entries, station) {
    const scored = [];
    const seenUrls = new Set();

    for (const entry of entries) {
      const score = scoreEntryForStation(entry, station);
      if (score < 0) continue;

      const urls = [entry.url_resolved, entry.url]
        .map((u) => (u || '').trim())
        .filter((u) => /^https?:\/\//i.test(u));

      for (const streamUrl of urls) {
        if (seenUrls.has(streamUrl)) continue;
        seenUrls.add(streamUrl);
        scored.push({
          url: streamUrl,
          stationuuid: entry.stationuuid || '',
          matchedName: (entry.name || station.name).trim(),
          codec: (entry.codec || '').toUpperCase(),
          bitrate: Number(entry.bitrate) || 0,
          lastcheckok: entry.lastcheckok === 1,
          score: streamUrl === entry.url_resolved ? score + 5 : score
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  async function fetchJsonFromMirrors(pathAndQuery) {
    const orderedMirrors = [
      state.activeMirror,
      ...RADIO_BROWSER_MIRRORS.filter((m) => m !== state.activeMirror)
    ];

    let lastErr = null;
    for (const mirror of orderedMirrors) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`${mirror}${pathAndQuery}`, {
          method: 'GET',
          signal: controller.signal
        });
        clearTimeout(timer);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        state.activeMirror = mirror;
        return data;
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
      }
    }

    throw lastErr || new Error('No se pudo conectar con Radio Browser');
  }

  async function loadStationsFromRadioBrowser(forceRefresh = false) {
    if (catalogPromise && !forceRefresh) {
      return catalogPromise;
    }

    catalogPromise = (async () => {
      state.apiError = false;
      apiStatusEl.textContent = 'Buscando en Radio Browser...';

      try {
        // 1) Traer emisoras de El Salvador en una sola consulta rápida
        const svEntries = await fetchJsonFromMirrors(
          '/json/stations/bycountrycodeexact/SV?order=votes&reverse=true&limit=250'
        );

        const listEntries = Array.isArray(svEntries) ? svEntries : [];
        for (const station of STATIONS) {
          station.candidates = buildCandidates(listEntries, station);
        }

        // 2) Para cualquier emisora faltante, hacer búsqueda puntual por nombre
        const missing = STATIONS.filter((s) => s.candidates.length === 0);
        if (missing.length > 0) {
          await Promise.all(
            missing.map(async (station) => {
              const extraEntries = [];
              for (const q of station.queries) {
                try {
                  const encoded = encodeURIComponent(q);
                  const found = await fetchJsonFromMirrors(
                    `/json/stations/search?name=${encoded}&order=votes&reverse=true&limit=25`
                  );
                  if (Array.isArray(found)) {
                    extraEntries.push(...found);
                  }
                } catch (_) {
                  // Probar siguiente consulta
                }
              }
              station.candidates = buildCandidates(extraEntries, station);
            })
          );
        }

        state.apiLoaded = true;
        const foundCount = STATIONS.filter((s) => s.candidates.length > 0).length;
        apiStatusEl.textContent = `Radio Browser · ${foundCount}/6 listas`;
        renderStationList();
        updateUI();
      } catch (err) {
        state.apiError = true;
        apiStatusEl.textContent = 'Sin conexión a Radio Browser';
        renderStationList();
        updateUI();
        throw err;
      }
    })();

    try {
      await catalogPromise;
    } finally {
      catalogPromise = null;
    }
  }

  function registerClick(candidate) {
    if (!candidate || !candidate.stationuuid) return;
    fetch(`${state.activeMirror}/json/url/${encodeURIComponent(candidate.stationuuid)}`, {
      method: 'GET',
      keepalive: true
    }).catch(() => {});
  }

  function clearStreamTimeout() {
    if (state.streamTimeoutId !== null) {
      clearTimeout(state.streamTimeoutId);
      state.streamTimeoutId = null;
    }
  }

  async function acquireWakeLock() {
    if (!('wakeLock' in navigator) || state.wakeLock) return;
    try {
      state.wakeLock = await navigator.wakeLock.request('screen');
      state.wakeLock.addEventListener('release', () => {
        state.wakeLock = null;
      });
    } catch (_) {
      // No soportado o rechazado
    }
  }

  function releaseWakeLock() {
    if (state.wakeLock) {
      state.wakeLock.release().catch(() => {});
      state.wakeLock = null;
    }
  }

  function stopAudioElement() {
    clearStreamTimeout();
    state.isResettingAudio = true;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    state.isResettingAudio = false;
  }

  function setStatus(type, badgeText, detailText) {
    playbackBadgeEl.className = `status-pill ${type}`;
    playbackBadgeEl.textContent = badgeText;
    if (detailText !== undefined) {
      streamInfoEl.textContent = detailText;
    }
  }

  function updateMediaSession(station) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: station.name,
        artist: `${station.freq} FM · El Salvador`,
        album: 'RADIO TIGRE'
      });
      navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
    } catch (_) {
      // Ignorar en navegadores sin MediaMetadata completo
    }
  }

  function updateUI() {
    const station = STATIONS[state.currentIndex];
    const nextIdx = (state.currentIndex + 1) % STATIONS.length;
    const prevIdx = (state.currentIndex - 1 + STATIONS.length) % STATIONS.length;
    const nextStation = STATIONS[nextIdx];
    const prevStation = STATIONS[prevIdx];

    stationCounterEl.textContent = `${station.number} / ${STATIONS.length}`;
    stationNumberEl.textContent = `#${station.number}`;
    stationFreqEl.textContent = `${station.freq} FM`;
    stationNameEl.textContent = station.name;

    hintUpEl.textContent = `${nextStation.number}. ${nextStation.displayName}`;
    hintDownEl.textContent = `${prevStation.number}. ${prevStation.displayName}`;

    if (state.isLoading) {
      btnPlay.classList.remove('is-playing');
      btnPlay.classList.add('is-loading');
      playIconWrap.innerHTML = SVG_PAUSE;
      playBtnText.textContent = 'PAUSA';
      btnPlay.setAttribute('aria-label', 'Pausar carga de emisora');
    } else if (state.isPlaying) {
      btnPlay.classList.add('is-playing');
      btnPlay.classList.remove('is-loading');
      playIconWrap.innerHTML = SVG_PAUSE;
      playBtnText.textContent = 'PAUSA';
      btnPlay.setAttribute('aria-label', 'Pausar emisora');
    } else {
      btnPlay.classList.remove('is-playing', 'is-loading');
      playIconWrap.innerHTML = SVG_PLAY;
      playBtnText.textContent = 'PLAY';
      btnPlay.setAttribute('aria-label', 'Reproducir emisora');
    }

    if (!state.isPlaying && !state.isLoading) {
      if (station.candidates.length > 0) {
        setStatus('status-idle', 'LISTA', 'Toca PLAY para escuchar');
      } else if (state.apiError) {
        setStatus('status-error', 'SIN RED', 'Sin conexión a Radio Browser');
      } else if (state.apiLoaded) {
        setStatus('status-error', 'NO HALLADA', 'Sin stream en Radio Browser');
      } else {
        setStatus('status-loading', 'BUSCANDO', 'Consultando Radio Browser...');
      }
    }

    updateMediaSession(station);
    renderStationList();
  }

  function renderStationList() {
    stationListEl.innerHTML = '';
    STATIONS.forEach((station, idx) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `station-item-btn${idx === state.currentIndex ? ' active' : ''}`;

      let stateClass = 'state-searching';
      let stateLabel = 'BUSCANDO';
      if (station.candidates.length > 0) {
        stateClass = 'state-ready';
        stateLabel = idx === state.currentIndex && state.isPlaying ? 'SONANDO' : 'LISTA';
      } else if (state.apiLoaded || state.apiError) {
        stateClass = 'state-missing';
        stateLabel = 'SIN STREAM';
      }

      btn.innerHTML = `
        <div class="station-item-left">
          <span class="station-item-num">${station.number}</span>
          <div>
            <div class="station-item-title">${station.name}</div>
            <div class="station-item-sub">${station.freq} FM · El Salvador</div>
          </div>
        </div>
        <span class="station-item-state ${stateClass}">${stateLabel}</span>
      `;

      btn.addEventListener('click', () => {
        closeModal();
        selectStation(idx, true);
      });

      li.appendChild(btn);
      stationListEl.appendChild(li);
    });
  }

  function failCurrentCandidate(requestId, failedIdx) {
    if (requestId !== state.playRequestId) return;
    if (failedIdx !== state.activeCandidateIdx) return;
    if (!state.isPlaying && !state.isLoading) return;
    const station = STATIONS[state.currentIndex];
    tryCandidate(station, failedIdx + 1, requestId);
  }

  async function tryCandidate(station, candidateIdx, requestId) {
    if (requestId !== state.playRequestId) return;

    if (candidateIdx >= station.candidates.length) {
      clearStreamTimeout();
      state.isPlaying = false;
      state.isLoading = false;
      releaseWakeLock();
      updateUI();
      setStatus('status-error', 'SIN SEÑAL', 'El stream no respondió');
      return;
    }

    state.activeCandidateIdx = candidateIdx;
    const candidate = station.candidates[candidateIdx];
    const qualityTag = candidate.bitrate > 0
      ? `${candidate.codec || 'AUDIO'} ${candidate.bitrate} kbps`
      : (candidate.codec || 'Stream en vivo');

    setStatus(
      'status-loading',
      'CONECTANDO',
      candidateIdx === 0
        ? `Conectando (${qualityTag})...`
        : `Probando stream alternativo (${candidateIdx + 1}/${station.candidates.length})...`
    );

    stopAudioElement();
    audio.src = candidate.url;
    audio.load();

    clearStreamTimeout();
    state.streamTimeoutId = setTimeout(() => {
      failCurrentCandidate(requestId, candidateIdx);
    }, STREAM_TIMEOUT_MS);

    try {
      await audio.play();
      if (requestId !== state.playRequestId) return;
      registerClick(candidate);
    } catch (err) {
      if (requestId !== state.playRequestId) return;
      // Si el navegador bloqueó autoplay sin gesto del usuario, pausar limpio
      if (err && err.name === 'NotAllowedError') {
        clearStreamTimeout();
        state.isPlaying = false;
        state.isLoading = false;
        updateUI();
        setStatus('status-idle', 'TOCA PLAY', 'Toca PLAY para iniciar audio');
        return;
      }
      // Intentar siguiente candidato si este formato/URL falló
      failCurrentCandidate(requestId, candidateIdx);
    }
  }

  async function playCurrentStation() {
    const requestId = ++state.playRequestId;
    const station = STATIONS[state.currentIndex];

    state.isPlaying = true;
    state.isLoading = true;
    updateUI();
    setStatus('status-loading', 'BUSCANDO', 'Buscando stream en Radio Browser...');
    acquireWakeLock();

    if (station.candidates.length === 0) {
      try {
        await loadStationsFromRadioBrowser(true);
      } catch (_) {
        // Error manejado abajo
      }
    }

    if (requestId !== state.playRequestId) return;

    if (station.candidates.length === 0) {
      state.isPlaying = false;
      state.isLoading = false;
      releaseWakeLock();
      updateUI();
      setStatus(
        'status-error',
        state.apiError ? 'SIN RED' : 'NO HALLADA',
        state.apiError
          ? 'No se pudo conectar a Radio Browser'
          : 'No se encontró stream en Radio Browser'
      );
      return;
    }

    tryCandidate(station, 0, requestId);
  }

  function pausePlayback() {
    state.playRequestId++;
    state.isPlaying = false;
    state.isLoading = false;
    stopAudioElement();
    releaseWakeLock();
    updateUI();
  }

  function togglePlayPause() {
    if (state.isPlaying || state.isLoading) {
      pausePlayback();
    } else {
      playCurrentStation();
    }
  }

  function selectStation(newIndex, autoplay = true) {
    state.currentIndex = (newIndex + STATIONS.length) % STATIONS.length;
    saveIndex(state.currentIndex);

    if (autoplay) {
      // Al cambiar de emisora suena sola
      playCurrentStation();
    } else {
      updateUI();
    }
  }

  function stationUp() {
    selectStation(state.currentIndex + 1, true);
  }

  function stationDown() {
    selectStation(state.currentIndex - 1, true);
  }

  function openModal() {
    renderStationList();
    stationModal.classList.remove('hidden');
  }

  function closeModal() {
    stationModal.classList.add('hidden');
  }

  // Eventos del reproductor HTML5 Audio
  audio.addEventListener('playing', () => {
    clearStreamTimeout();
    state.isLoading = false;
    state.isPlaying = true;
    updateUI();

    const station = STATIONS[state.currentIndex];
    const candidate = station.candidates[state.activeCandidateIdx];
    const info = candidate
      ? `${candidate.matchedName}${candidate.bitrate ? ` · ${candidate.bitrate} kbps` : ''}`
      : 'Transmitiendo en vivo';
    setStatus('status-live', 'EN VIVO', info);
  });

  audio.addEventListener('waiting', () => {
    if (state.isPlaying) {
      state.isLoading = true;
      setStatus('status-loading', 'CARGANDO', 'Almacenando búfer...');
    }
  });

  audio.addEventListener('error', () => {
    if (state.isResettingAudio || !audio.getAttribute('src')) return;
    failCurrentCandidate(state.playRequestId, state.activeCandidateIdx);
  });

  // Eventos de botones principales
  btnUp.addEventListener('click', stationUp);
  btnDown.addEventListener('click', stationDown);
  btnPlay.addEventListener('click', togglePlayPause);

  // Modal de emisoras
  openListBtn.addEventListener('click', openModal);
  closeListBtn.addEventListener('click', closeModal);
  refreshApiBtn.addEventListener('click', () => {
    loadStationsFromRadioBrowser(true).catch(() => {});
  });

  // Atajos de teclado (útil en tablero / pruebas)
  document.addEventListener('keydown', (event) => {
    if (!stationModal.classList.contains('hidden')) {
      if (event.key === 'Escape') closeModal();
      return;
    }

    if (event.key === 'ArrowUp' || event.key === 'PageUp') {
      event.preventDefault();
      stationUp();
    } else if (event.key === 'ArrowDown' || event.key === 'PageDown') {
      event.preventDefault();
      stationDown();
    } else if (event.key === ' ' && document.activeElement?.tagName !== 'BUTTON') {
      event.preventDefault();
      togglePlayPause();
    }
  });

  // Controles multimedia del carro / Bluetooth / pantalla bloqueada
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => {
        if (!state.isPlaying && !state.isLoading) playCurrentStation();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        pausePlayback();
      });
      navigator.mediaSession.setActionHandler('nexttrack', stationUp);
      navigator.mediaSession.setActionHandler('previoustrack', stationDown);
    } catch (_) {
      // Algunos navegadores no soportan todas las acciones
    }
  }

  // Re-adquirir wake lock al volver a la app si sigue sonando
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.isPlaying) {
      acquireWakeLock();
    }
  });

  // Inicialización
  updateUI();
  loadStationsFromRadioBrowser(false).catch(() => {});
})();
