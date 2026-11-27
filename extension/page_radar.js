// FC 27 Market Radar Pro (PC & Console) - Main World Engine & UI
// Runs directly inside your authenticated EA Sports FC 27 Web App tab (PC, PS5 & Xbox).
// Read-only market scanner & live lowest-BIN verifier (no autobuyer / no autobidder).

(function () {
  if (window.__FC27_RADAR_PRO_LOADED__) return;
  window.__FC27_RADAR_PRO_LOADED__ = true;

  // =========================================================================
  // 1. CONFIGURAZIONE DI DEFAULT, PIATTAFORME & MULTI-LINGUA (i18n)
  // =========================================================================
  const FODDER_PRESETS = {
    pc: {
      84: { maxBid: 900, targetSell: 1350 },
      85: { maxBid: 2000, targetSell: 3000 },
      86: { maxBid: 3800, targetSell: 5400 },
      87: { maxBid: 6000, targetSell: 8200 },
      88: { maxBid: 9200, targetSell: 11800 },
      89: { maxBid: 15500, targetSell: 20500 },
      90: { maxBid: 23000, targetSell: 30000 },
      if: { maxBid: 10250, targetSell: 14000 }
    },
    console: {
      84: { maxBid: 800, targetSell: 1200 },
      85: { maxBid: 1800, targetSell: 2700 },
      86: { maxBid: 3300, targetSell: 4700 },
      87: { maxBid: 5200, targetSell: 7200 },
      88: { maxBid: 8000, targetSell: 10500 },
      89: { maxBid: 13500, targetSell: 17500 },
      90: { maxBid: 20000, targetSell: 26000 },
      if: { maxBid: 10000, targetSell: 13250 }
    }
  };

  const DEFAULT_SETTINGS = {
    // Platform & Language
    language: 'auto',          // 'auto' | 'en' | 'it' | 'es' | 'fr' | 'de'
    platform: 'auto',          // 'auto' | 'pc' | 'console'

    // Active categories
    scanIcons: true,
    scanHeroes: true,
    scanSpecials: true,
    scanMetaGold: true,
    scanFodder: true,
    scanTotw: true,

    // Deal filters
    autoBudget: true,
    maxBudgetPct: 100,
    minCardValue: 35000,
    minNetProfit: 12000,
    minDiscountPct: 15,
    minSupply: 2,
    minExpiresSec: 60,
    maxExpiresSec: 420,
    enableBinSnipes: true,
    enableRareCards: false,

    // Anti-softban speed controls
    speedMode: 'balanced',     // 'safe' | 'balanced' | 'turbo'
    minDelayMs: 1800,
    maxDelayMs: 2800,
    cyclePauseSec: 8,

    // Alerts (bring your own Telegram Bot Token & Chat ID)
    soundEnabled: true,
    desktopNotify: true,
    telegramEnabled: false,
    telegramToken: '',
    telegramChatId: '',

    // Auto-learned active promo rarity IDs
    livePromoIds: [],

    // Anti-trap & 24h player blacklist
    onlyStablePrices: false,
    ignoreHolo: true,
    blacklist: {},

    // Fodder & IF caps
    fodder: JSON.parse(JSON.stringify(FODDER_PRESETS.console))
  };

  let settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));

  function getActiveLang() {
    const dict = window.__FC27_RADAR_I18N__ || {};
    if (settings.language && settings.language !== 'auto' && dict[settings.language]) {
      return settings.language;
    }
    const urlMatch = (window.location.pathname || '').match(/^\/([a-z]{2})-[a-z]{2}\//i);
    if (urlMatch && dict[urlMatch[1].toLowerCase()]) return urlMatch[1].toLowerCase();
    const navLang = (navigator.language || 'en').slice(0, 2).toLowerCase();
    if (dict[navLang]) return navLang;
    return 'en';
  }

  function t(key) {
    const dict = window.__FC27_RADAR_I18N__ || {};
    const lang = getActiveLang();
    return (dict[lang] && dict[lang][key]) || (dict.en && dict.en[key]) || key;
  }

  function detectEaPlatform() {
    try {
      const user = window.services?.User?.getUser?.();
      const persona = user?.getSelectedPersona?.();
      if (persona) {
        if (typeof persona.isPC === 'function' && persona.isPC()) return 'pc';
        if (typeof persona.isPlaystation === 'function' && persona.isPlaystation()) return 'console';
        if (typeof persona.isXbox === 'function' && persona.isXbox()) return 'console';
        const pStr = String(persona.platform || persona.namespaceName || '').toLowerCase();
        if (pStr.includes('pc') || pStr.includes('origin') || pStr.includes('steam')) return 'pc';
        if (pStr.includes('ps') || pStr.includes('xbox') || pStr.includes('xbsx') || pStr.includes('xone')) return 'console';
      }
    } catch (e) {}
    return 'console';
  }

  function getActivePlatform() {
    if (settings.platform === 'pc' || settings.platform === 'console') return settings.platform;
    return detectEaPlatform();
  }

  function getPlatformBadge() {
    return getActivePlatform() === 'pc' ? 'PC' : 'PS/XBOX';
  }

  // Stato runtime
  let isRunning = false;
  let activeTab = 'deals'; // 'deals' | 'history' | 'fodder' | 'settings'
  let deals = [];          // Occasioni verificate live
  let tradeHistory = [];   // Storico reale acquisti & vendite (persistente)
  let alertedTradeIds = new Set();
  let floorCache = new Map(); // defId -> { floor, count, ts }
  let lastWaveAlerts = {};
  let waveStatus = {};
  let liveFodderPulse = {}; // rating/'if' -> { minBin, baseBin, pct, ts }
  let reqTimestamps = [];
  let logs = [];
  let statusState = 'idle'; // 'idle' | 'active' | 'warn' | 'error'
  let statusLabel = 'Pronto';
  let abortFlag = false;
  let capturedUtSid = '';
  let capturedUtasBase = 'https://utas.mob.v1.prd.futc-ext.gcp.ea.com/ut/game/fc27';

  // Intercetta in modo passivo il vero X-UT-SID e l'host UTAS usato dalla Web App (sia XHR che fetch!)
  (function hookNetworkForSession() {
    try {
      const origOpen = XMLHttpRequest.prototype.open;
      const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
      XMLHttpRequest.prototype.open = function (method, url) {
        if (typeof url === 'string' && url.includes('/ut/game/')) {
          const m = url.match(/^(https:\/\/[^/]+\/ut\/game\/[^/]+)/i);
          if (m && m[1]) capturedUtasBase = m[1];
        }
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
        if (typeof name === 'string' && name.toLowerCase() === 'x-ut-sid' && value) {
          capturedUtSid = String(value);
        }
        return origSetHeader.apply(this, arguments);
      };
    } catch (e) {}

    try {
      const origFetch = window.fetch;
      if (typeof origFetch === 'function') {
        window.fetch = function (input, init) {
          try {
            const url = typeof input === 'string' ? input : input?.url || '';
            if (url.includes('/ut/game/')) {
              const m = url.match(/^(https:\/\/[^/]+\/ut\/game\/[^/]+)/i);
              if (m && m[1]) capturedUtasBase = m[1];
            }
            const hdrs = init?.headers;
            if (hdrs) {
              if (typeof hdrs.get === 'function') {
                const sid = hdrs.get('X-UT-SID') || hdrs.get('x-ut-sid');
                if (sid) capturedUtSid = String(sid);
              } else if (typeof hdrs === 'object') {
                const sid = hdrs['X-UT-SID'] || hdrs['x-ut-sid'];
                if (sid) capturedUtSid = String(sid);
              }
            }
          } catch (e) {}
          return origFetch.apply(this, arguments);
        };
      }
    } catch (e) {}
  })();

  // =========================================================================
  // 2. BRIDGE CON BACKGROUND SCRIPT (Storage, Notifiche, Telegram)
  // =========================================================================
  let reqSeq = 1;
  const pendingBridge = new Map();

  window.addEventListener('message', (ev) => {
    if (ev.source !== window) return;
    const d = ev.data;
    if (!d || d.channel !== 'FC_RADAR_FROM_EXT') return;
    const resolver = pendingBridge.get(d.requestId);
    if (resolver) {
      pendingBridge.delete(d.requestId);
      resolver(d.response);
    }
  });

  function callExt(payload) {
    return new Promise((resolve) => {
      const requestId = `req_${Date.now()}_${reqSeq++}`;
      const timer = setTimeout(() => {
        pendingBridge.delete(requestId);
        resolve({ ok: false, error: 'timeout' });
      }, 6000);

      pendingBridge.set(requestId, (res) => {
        clearTimeout(timer);
        resolve(res);
      });

      window.postMessage({ channel: 'FC_RADAR_TO_EXT', requestId, payload }, '*');
    });
  }

  async function loadSettings() {
    const res = await callExt({ type: 'FC_RADAR_LOAD_SETTINGS' });
    if (res && res.ok && res.settings) {
      settings = {
        ...DEFAULT_SETTINGS,
        ...res.settings,
        fodder: { ...DEFAULT_SETTINGS.fodder, ...(res.settings.fodder || {}) }
      };
    }
  }

  async function saveSettings() {
    await callExt({ type: 'FC_RADAR_SAVE_SETTINGS', settings });
  }

  async function loadHistory() {
    const res = await callExt({ type: 'FC_RADAR_LOAD_HISTORY' });
    if (res && res.ok && Array.isArray(res.history)) {
      tradeHistory = res.history;
    }
  }

  async function saveHistory() {
    if (tradeHistory.length > 200) tradeHistory = tradeHistory.slice(0, 200);
    await callExt({ type: 'FC_RADAR_SAVE_HISTORY', history: tradeHistory });
  }

  function sendDesktopNotification(title, message) {
    if (!settings.desktopNotify) return;
    callExt({ type: 'FC_RADAR_NOTIFY', title, message });
  }

  function sendTelegramAlert(html) {
    if (!settings.telegramEnabled || !settings.telegramToken || !settings.telegramChatId) return;
    callExt({
      type: 'FC_RADAR_TELEGRAM',
      token: settings.telegramToken,
      chatId: settings.telegramChatId,
      html
    });
  }

  // =========================================================================
  // 3. UTILITÀ & SUONO ALLARME (WEB AUDIO API)
  // =========================================================================
  function fmt(n) {
    if (!n && n !== 0) return '0';
    return Math.round(n).toLocaleString('it-IT');
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function humanDelay() {
    let min = 1800;
    let max = 2800;
    if (settings.speedMode === 'safe') {
      min = 2800;
      max = 4500;
    } else if (settings.speedMode === 'turbo') {
      min = 1200;
      max = 1900;
    }
    const ms = Math.floor(min + Math.random() * (max - min));
    await sleep(ms);
  }

  function addLog(text, level = 'info') {
    const time = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    logs.unshift({ time, text, level });
    if (logs.length > 40) logs.pop();
    renderLog();
  }

  let sharedAudioCtx = null;
  let hasUserGesture = false;
  window.addEventListener('pointerdown', () => { hasUserGesture = true; }, { once: true, capture: true });
  window.addEventListener('keydown', () => { hasUserGesture = true; }, { once: true, capture: true });

  function playAlertSound(isBin = false) {
    if (!settings.soundEnabled || !hasUserGesture) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new AudioCtx();
      }
      if (sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => {});
      }
      const ctx = sharedAudioCtx;
      const now = ctx.currentTime;
      const notes = isBin ? [880, 1174, 1567] : [659, 880, 1046];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        gain.gain.setValueAtTime(0.001, now + idx * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.09 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.09);
        osc.stop(now + idx * 0.09 + 0.24);
      });
    } catch (e) {}
  }

  function getCardTypeName(rareflag) {
    switch (rareflag) {
      case 0: return 'Oro Comune';
      case 1: return 'Oro Raro';
      case 3: return 'TOTW (IF)';
      case 8: return 'UCL / Speciale';
      case 12: return 'Icona';
      case 71: return 'Eroe (Hero)';
      case 72: return 'Eroe Speciale';
      case 90: return 'Trailblazers';
      case 98: return 'Centurions';
      case 99: return 'RTTK';
    }
    try {
      const r = window.repositories?.Rarity?.getRarity?.(rareflag);
      const loc = r && r.name ? window.services?.Localization?.localize?.(r.name) : null;
      if (loc && loc !== r.name && loc.length < 36 && /^[a-zA-Z0-9\sÀ-ÿ\-\/\+\!]+$/.test(loc)) return loc;
    } catch (e) {}
    return rareflag >= 10 ? `Promo (${rareflag})` : 'Speciale';
  }

  // Scoperta automatica di TUTTE le rarità Promo & Icone Promo reali di EA FC 27
  let discoveredPromoIds = [];
  let promoCursor = 0;
  let bin59Cursor = 0;
  let emptyPromoCache = new Map(); // rarityId -> ts (salta per 30 min le rarità senza carte sul mercato PC)

  function getPromoRarityIds() {
    if (discoveredPromoIds.length > 0) return discoveredPromoIds;
    const ids = [];
    try {
      const repo = window.repositories?.Rarity;
      const loc = window.services?.Localization;
      if (repo && typeof repo.getRarity === 'function') {
        const skipWords = ['evo', 'evoluz', 'loan', 'prestit', 'sbc', 'scr', 'cosmetic', 'estetic', 'bronzo', 'bronze', 'argento', 'silver', 'oro ', 'gold', 'comune', 'common', 'raro', 'rare', 'totw', 'squadra della settimana', 'concept', 'concetto', 'storyline', 'obiettivo', 'objective', 'in prestito', 'moment'];
        for (let id = 8; id <= 250; id++) {
          if (id === 12 || id === 71 || id === 72) continue; // Già scansionate nei loro blocchi dedicati
          const r = repo.getRarity(id);
          if (!r || !r.name) continue;
          const label = (loc?.localize?.(r.name) || r.name || '').toLowerCase();
          if (!label || skipWords.some((w) => label.includes(w))) continue;
          ids.push(id);
        }
      }
    } catch (e) {}

    // Fallback se il repo non è ancora pronto
    if (ids.length === 0) {
      return [8, 18, 22, 30, 50, 51, 52, 65, 66, 85, 90, 91, 92, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 120, 130, 140, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160];
    }
    discoveredPromoIds = ids;
    addLog(`✨ Scoperte ${ids.length} rarità Promo/Icone Promo su FC 27!`, 'good');
    return discoveredPromoIds;
  }

  function getRpm() {
    const cutoff = Date.now() - 60000;
    reqTimestamps = reqTimestamps.filter((t) => t > cutoff);
    return reqTimestamps.length;
  }

  // =========================================================================
  // 4. INTERFACCIA DIRETTA API EA WEB APP
  // =========================================================================
  function getUserCoins() {
    try {
      const u = window.services?.User?.getUser?.();
      if (u && u.coins && typeof u.coins.amount === 'number') {
        return u.coins.amount;
      }
    } catch (e) {}
    try {
      const el = document.querySelector('.view-navbar-currency-coins');
      if (el && el.textContent) {
        const num = parseInt(el.textContent.replace(/[^0-9]/g, ''), 10);
        if (!isNaN(num)) return num;
      }
    } catch (e) {}
    return 0;
  }

  function getMaxAffordablePrice() {
    if (!settings.autoBudget) return Infinity;
    const coins = getUserCoins();
    if (coins <= 0) return Infinity;
    const pct = Math.max(10, Math.min(100, Number(settings.maxBudgetPct) || 100));
    return Math.floor((coins * pct) / 100);
  }

  function isWebAppReady() {
    return Boolean(
      window.services &&
      window.services.Item &&
      typeof window.services.Item.searchTransferMarket === 'function' &&
      typeof window.UTSearchCriteriaDTO === 'function'
    );
  }

  function queryMarket(opts = {}, page = 1) {
    return new Promise((resolve) => {
      if (!isWebAppReady()) {
        resolve({ status: 0, items: [] });
        return;
      }

      reqTimestamps.push(Date.now());
      updateStatsUI();

      const timeout = setTimeout(() => resolve({ status: 408, items: [] }), 7000);
      try {
        const criteria = new window.UTSearchCriteriaDTO();
        criteria.type = opts.type || 'player';
        if (opts.level) criteria.level = opts.level;
        if (opts.rarities) criteria.rarities = opts.rarities;
        if (opts.minBid) criteria.minBid = opts.minBid;
        if (opts.maxBid) criteria.maxBid = opts.maxBid;
        if (opts.minBuy) criteria.minBuy = opts.minBuy;
        if (opts.maxBuy) criteria.maxBuy = opts.maxBuy;
        if (opts.maskedDefId) criteria.maskedDefId = opts.maskedDefId;
        if (opts.rarities) criteria.rarities = opts.rarities;

        try {
          window.services.Item.clearTransferMarketCache?.();
        } catch (e) {}

        window.services.Item.searchTransferMarket(criteria, page).observe(undefined, (obs, ev) => {
          clearTimeout(timeout);
          if (ev && ev.status === 200 && ev.data && Array.isArray(ev.data.items)) {
            const mapped = ev.data.items.map((it) => {
              const staticData = it._staticData || window.repositories?.Item?.getStaticDataByDefId?.(it.definitionId);
              const cleanName = (s) => (s && s.trim() && s.trim() !== '---' ? s.trim() : '');
              const fullName = `${cleanName(staticData?.firstName)} ${cleanName(staticData?.lastName)}`.trim();
              const name =
                cleanName(staticData?.name) ||
                cleanName(staticData?.commonName) ||
                fullName ||
                `Card #${it.definitionId}`;

              const baseId =
                (typeof it.getBaseId === 'function' ? it.getBaseId() : 0) ||
                staticData?.id ||
                (it.definitionId ? (it.definitionId & 0x00ffffff) : 0);

              const quickSell =
                (typeof it.getDiscardValue === 'function' ? it.getDiscardValue() : 0) ||
                it._quickSellValue ||
                it.quickSellValue ||
                0;

              const isFoilDirect = Boolean(
                it.isFoil ||
                it.foil ||
                it._isFoil ||
                it.isHolo ||
                it.holo ||
                it.isSignature ||
                it.signature ||
                it.isFirstEdition ||
                it.firstEdition ||
                (it.cardsubtypeid && it.cardsubtypeid > 0) ||
                (it.cosmeticId && it.cosmeticId > 0)
              );

              return {
                id: it.id,
                rawEntity: it,
                baseId,
                defId: it.definitionId,
                discardValue: it.discardValue || 0,
                quickSell,
                isFoil: isFoilDirect,
                name,
                rating: it.rating || 0,
                rareflag: it.rareflag ?? 0,
                position: it.preferredPosition || '',
                tradeId: it._auction?.tradeId,
                buyNowPrice: it._auction?.buyNowPrice || 0,
                startingBid: it._auction?.startingBid || 0,
                currentBid: it._auction?.currentBid || it._auction?.startingBid || 0,
                hasBids: (it._auction?.currentBid || 0) > 0,
                expires: it._auction?.expires || 0,
                foundAt: Date.now()
              };
            });
            resolve({ status: 200, items: mapped });
          } else {
            resolve({ status: ev ? ev.status : 0, items: [] });
          }
        });
      } catch (err) {
        clearTimeout(timeout);
        resolve({ status: -1, items: [] });
      }
    });
  }

  function handleApiStatus(status) {
    if (status === 429 || status === 458 || status === 512 || status === 521) {
      addLog(`🛑 PROTEZIONE ANTI-SOFTBAN: EA ha risposto ${status}. Scansione fermata subito!`, 'err');
      stopScanner('error', `Blocco EA (${status}) - In pausa sicura`);
      sendDesktopNotification('FC 27 Radar - Stop Sicurezza', `EA ha restituito codice ${status}. Scansione fermata automaticamente.`);
      return false;
    }
    if (status === 401) {
      addLog('⚠️ Sessione EA scaduta (401). Ricarica la Web App.', 'warn');
      stopScanner('warn', 'Sessione scaduta (401)');
      return false;
    }
    return true;
  }

  function isFreshlyListed(expires, maxAgeSec = 600) {
    if (!expires || expires <= 0) return false;
    const durations = [3600, 10800, 21600, 43200, 86400, 259200];
    return durations.some((d) => expires <= d && expires >= d - maxAgeSec);
  }

  function roundToEaStep(price) {
    if (price <= 1000) return Math.max(200, Math.floor(price / 50) * 50);
    if (price <= 10000) return Math.floor(price / 100) * 100;
    if (price <= 50000) return Math.floor(price / 250) * 250;
    if (price <= 100000) return Math.floor(price / 500) * 500;
    return Math.floor(price / 1000) * 1000;
  }

  // =========================================================================
  // 5. VERIFICA VERO PREZZO MINIMO PC LIVE (ZERO FALSI POSITIVI!)
  // =========================================================================
  async function getRealCardFloor(card) {
    const cacheKey = `${card.defId}_${card.rareflag}_${card.isFoil ? 1 : 0}`;
    const cached = floorCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 3 * 60 * 1000) {
      return cached;
    }

    await humanDelay();
    if (abortFlag) return null;

    const matchCard = (c) =>
      c.defId &&
      card.defId &&
      c.defId === card.defId &&
      c.rating === card.rating &&
      c.rareflag === card.rareflag &&
      Boolean(c.isFoil) === Boolean(card.isFoil);

    let activeSearchOpts = { maskedDefId: card.baseId || (card.defId & 0x00ffffff) };
    if (card.rareflag && card.rareflag !== 1) activeSearchOpts.rarities = [card.rareflag];
    else if (card.rareflag === 1) activeSearchOpts.level = 'gold';

    let res = await queryMarket(activeSearchOpts);
    if (!handleApiStatus(res.status)) return null;

    if (res.items.filter(matchCard).length === 0) {
      await humanDelay();
      if (abortFlag) return null;
      const pureBaseId = card.defId ? (card.defId & 0x00ffffff) : activeSearchOpts.maskedDefId;
      const fallbackOpts = { maskedDefId: pureBaseId };
      const fallbackRes = await queryMarket(fallbackOpts);
      if (!handleApiStatus(fallbackRes.status)) return null;
      if (fallbackRes.items.length > 0) {
        res = fallbackRes;
        activeSearchOpts = fallbackOpts;
      }
    }

    // Rilevazione precisa OLO vs Normale:
    // 1. Flag diretto EA (isFoil / cardsubtypeid / cosmeticId / signature)
    // 2. Confronto con altre carte stesso giocatore + stesso rating + stessa rarità ma defId diverso (le Olo hanno scarto/prezzo più alto!)
    const samePlayerSameRarity = res.items.filter(
      (c) =>
        c.baseId &&
        card.baseId &&
        c.baseId === card.baseId &&
        c.rating === card.rating &&
        c.rareflag === card.rareflag
    );
    const otherDefSameRarity = samePlayerSameRarity.filter((c) => c.defId && card.defId && c.defId !== card.defId);
    let isHoloByCompare = false;
    if (otherDefSameRarity.length > 0) {
      const otherMinQuickSell = otherDefSameRarity.reduce((m, c) => (c.quickSell > 0 && c.quickSell < m ? c.quickSell : m), Infinity);
      const otherMinDiscard = otherDefSameRarity.reduce((m, c) => (c.discardValue > 0 && c.discardValue < m ? c.discardValue : m), Infinity);
      const otherMinBin = otherDefSameRarity.reduce((m, c) => (c.buyNowPrice > 0 && c.buyNowPrice < m ? c.buyNowPrice : m), Infinity);
      if (card.quickSell > 0 && otherMinQuickSell < Infinity && card.quickSell >= Math.round(otherMinQuickSell * 1.3)) {
        isHoloByCompare = true;
      } else if (card.discardValue > 0 && otherMinDiscard < Infinity && card.discardValue >= Math.round(otherMinDiscard * 1.3)) {
        isHoloByCompare = true;
      } else if (card.buyNowPrice > 0 && otherMinBin < Infinity && card.defId > otherDefSameRarity[0].defId && card.buyNowPrice > otherMinBin * 1.2) {
        isHoloByCompare = true;
      }
    }
    const isHolo = Boolean(card.isFoil) || isHoloByCompare;

    const allExactByTrade = new Map();
    const strictMatches = res.items.filter(matchCard);
    const matchedList =
      strictMatches.length > 0
        ? strictMatches
        : res.items.filter((c) => c.name === card.name && c.rating === card.rating && c.rareflag === card.rareflag);

    for (const c of matchedList) {
      if (c.tradeId) allExactByTrade.set(c.tradeId, c);
    }

    let exactMatches = Array.from(allExactByTrade.values());
    let binCards = exactMatches.filter((c) => c.buyNowPrice > 0).sort((a, b) => a.buyNowPrice - b.buyNowPrice);

    if (binCards.length === 0) {
      const liveTradeIds = new Set(exactMatches.map((c) => c.tradeId));
      const beforeLen = deals.length;
      deals = deals.filter((d) => !(d.dealType === 'BIN' && d.defId === card.defId && d.rareflag === card.rareflag && !liveTradeIds.has(d.tradeId)));
      if (deals.length !== beforeLen) {
        renderDeals();
        updatePillBadge();
      }
      const result = { floor: 0, secondBin: 0, thirdBin: 0, topBins: [], binCards: [], isHolo, count: exactMatches.length, ts: Date.now() };
      floorCache.set(cacheKey, result);
      addLog(`🔎 Verifica PC "${card.name}": 0 BIN (ea:${res.items.length}, 1°:${res.items[0]?.name || '-'})`, 'info');
      return result;
    }

    let realFloor = binCards[0].buyNowPrice;

    // Ricerca ESATTA del Compra Ora minimo assoluto su tutto il mercato PC (ZERO salti a vuoto!):
    // Passo 1: chiede ad EA TUTTE le carte con maxBuy = realFloor - 1 step (non può mai saltare oltre un 87.500 o 33.000!)
    // Se EA restituisce ancora una pagina piena (>= 18), scende di -10% e ripete per trovare il fondo assoluto.
    if (res.items.length >= 5 && realFloor > 5000) {
      for (let step = 0; step < 5 && !abortFlag; step++) {
        await humanDelay();
        if (abortFlag) break;
        const smallStep = realFloor >= 100000 ? 1000 : realFloor >= 50000 ? 500 : 250;
        const probeMax =
          step === 0
            ? roundToEaStep(realFloor - smallStep)
            : roundToEaStep(Math.min(realFloor - smallStep, Math.floor(realFloor * 0.88)));
        if (probeMax <= 1000) break;

        const resLower = await queryMarket({ ...activeSearchOpts, maxBuy: probeMax });
        if (!handleApiStatus(resLower.status)) return null;
        const lowerMatches = resLower.items.filter(matchCard);
        for (const c of lowerMatches) {
          if (c.tradeId) allExactByTrade.set(c.tradeId, c);
        }
        const lowerBinCards = lowerMatches.filter((c) => c.buyNowPrice > 0).sort((a, b) => a.buyNowPrice - b.buyNowPrice);
        if (lowerBinCards.length > 0) {
          realFloor = lowerBinCards[0].buyNowPrice;
          if (resLower.items.length < 18) break;
        } else {
          if (step > 0) {
            await humanDelay();
            if (abortFlag) break;
            const exactCheck = roundToEaStep(realFloor - smallStep);
            if (exactCheck > probeMax) {
              const resExact = await queryMarket({ ...activeSearchOpts, maxBuy: exactCheck });
              if (!handleApiStatus(resExact.status)) return null;
              const exactList = resExact.items.filter(matchCard);
              for (const c of exactList) {
                if (c.tradeId) allExactByTrade.set(c.tradeId, c);
              }
              const exactBins = exactList.filter((c) => c.buyNowPrice > 0).sort((a, b) => a.buyNowPrice - b.buyNowPrice);
              if (exactBins.length > 0) realFloor = exactBins[0].buyNowPrice;
            }
          }
          break;
        }
      }
    }

    exactMatches = Array.from(allExactByTrade.values());
    binCards = exactMatches.filter((c) => c.buyNowPrice > 0).sort((a, b) => a.buyNowPrice - b.buyNowPrice);
    const cheapestBinCard = binCards[0] || null;
    realFloor = binCards[0] ? binCards[0].buyNowPrice : 0;
    const secondBin = binCards[1] ? binCards[1].buyNowPrice : 0;
    const thirdBin = binCards[2] ? binCards[2].buyNowPrice : 0;
    const topBins = binCards.slice(0, 3).map((c) => c.buyNowPrice);

    // Controllo 1: SVENDITA COMPRA ORA REALE (pavimento stabile: 2° e 3° BIN entro il 12%)
    const maxBudgetBin = getMaxAffordablePrice();
    let triggeredBinOrRare = false;
    if (
      settings.enableBinSnipes &&
      cheapestBinCard &&
      cheapestBinCard.buyNowPrice <= maxBudgetBin &&
      isFreshlyListed(cheapestBinCard.expires, 600) &&
      !alertedTradeIds.has(cheapestBinCard.tradeId) &&
      secondBin >= settings.minCardValue &&
      thirdBin > 0 &&
      thirdBin <= secondBin * 1.12
    ) {
      const binNetResale = Math.floor(secondBin * 0.95);
      const binProfit = binNetResale - cheapestBinCard.buyNowPrice;
      const binDiscountPct = Math.round(((secondBin - cheapestBinCard.buyNowPrice) / secondBin) * 100);
      if (binProfit >= settings.minNetProfit && binDiscountPct >= settings.minDiscountPct && binDiscountPct <= 45) {
        registerDeal({ ...cheapestBinCard, isHolo }, 'BIN', cheapestBinCard.buyNowPrice, secondBin, binProfit, binDiscountPct, exactMatches.length, topBins);
        triggeredBinOrRare = true;
      }
    }

    // Controllo 2: 💎 CARTA RARA (pochi esemplari sul mercato: 2-4 copie totali, listata da <10 min così non segnala carte invendute da 59 min!)
    if (
      !triggeredBinOrRare &&
      settings.enableRareCards &&
      cheapestBinCard &&
      isFreshlyListed(cheapestBinCard.expires, 600) &&
      cheapestBinCard.buyNowPrice <= maxBudgetBin &&
      cheapestBinCard.buyNowPrice >= Math.max(40000, settings.minCardValue) &&
      !alertedTradeIds.has(cheapestBinCard.tradeId) &&
      binCards.length >= 2 &&
      binCards.length <= 4 &&
      secondBin > cheapestBinCard.buyNowPrice &&
      secondBin <= cheapestBinCard.buyNowPrice * 1.65 &&
      secondBin < 5000000
    ) {
      const rareNetResale = Math.floor(secondBin * 0.95);
      const rareProfit = rareNetResale - cheapestBinCard.buyNowPrice;
      const rareDiscountPct = Math.round(((secondBin - cheapestBinCard.buyNowPrice) / secondBin) * 100);
      if (rareProfit >= Math.max(10000, settings.minNetProfit) && rareDiscountPct >= 16) {
        registerDeal({ ...cheapestBinCard, isHolo }, 'RARA', cheapestBinCard.buyNowPrice, secondBin, rareProfit, rareDiscountPct, exactMatches.length, topBins);
      }
    }

    // Pulisce subito eventuali deal BIN già comprati
    const liveTradeIds = new Set(exactMatches.map((c) => c.tradeId));
    const beforeLen = deals.length;
    deals = deals.filter((d) => !(d.dealType === 'BIN' && d.defId === card.defId && d.rareflag === card.rareflag && !liveTradeIds.has(d.tradeId)));
    if (deals.length !== beforeLen) {
      renderDeals();
      updatePillBadge();
    }

    const result = {
      floor: realFloor,
      secondBin,
      thirdBin,
      topBins,
      binCards: binCards.slice(0, 5).map((c) => ({ tradeId: c.tradeId, price: c.buyNowPrice })),
      isHolo,
      count: exactMatches.length,
      ts: Date.now()
    };
    floorCache.set(cacheKey, result);
    addLog(`🔎 Verifica PC "${card.name}"${isHolo ? ' ✨OLO' : ''}: ${topBins.map(fmt).join(' • ')} cr`, 'info');
    return result;
  }

  // =========================================================================
  // 6. ANALISI GRANDI OCCASIONI (ASTE & SVENDITE BIN)
  // =========================================================================
  function isBlacklisted(defId) {
    if (!defId || !settings.blacklist) return false;
    const exp = settings.blacklist[String(defId)];
    if (!exp) return false;
    if (Date.now() > exp) {
      delete settings.blacklist[String(defId)];
      return false;
    }
    return true;
  }

  function isHighTierCandidate(card) {
    if (!card || !card.tradeId || !card.defId) return false;
    if (alertedTradeIds.has(card.tradeId)) return false;
    if (isBlacklisted(card.defId)) return false;

    // Scarta carte basse: Promo/Speciali ammesse da 83+, Oro/TOTW da 86+, Icone/Eroi sempre ammessi
    if (card.rareflag === 3 && card.rating < 86) return false;
    if (card.rareflag === 1 && card.rating < 86) return false;
    if (card.rareflag < 8 && card.rating < 85) return false;
    if (card.rareflag >= 8 && card.rating < 83) return false;

    const isExpiringAuction =
      card.expires >= settings.minExpiresSec &&
      card.expires <= settings.maxExpiresSec &&
      card.currentBid > 0;

    const isPotentialBinSnipe =
      settings.enableBinSnipes &&
      card.buyNowPrice > 0 &&
      card.expires >= 3000; // Listata negli ultimi 10 minuti (50m-60m)

    if (!isExpiringAuction && !isPotentialBinSnipe) return false;

    // Filtro automatico sul budget reale dell'utente (salta carte fuori portata PRIMA ancora del Price Check!)
    const maxBudget = getMaxAffordablePrice();
    if (maxBudget < Infinity) {
      const entryCandidate = isExpiringAuction ? card.currentBid : card.buyNowPrice;
      if (entryCandidate > maxBudget) return false;
    }

    // Pre-filtro leggero: esclude solo carte oro palesemente economiche
    // NON scarta più le aste con bid vicino al BIN (es. 150k bid / 160k BIN su una carta da 200k è un affarone!)
    if (isExpiringAuction) {
      if (card.buyNowPrice > 0 && card.buyNowPrice < settings.minCardValue && card.rareflag === 1) {
        return false; // Carta oro chiaramente economica
      }
    }

    return true;
  }

  async function evaluateHighTierCandidates(cards) {
    // Deduplica per tradeId e ordina per potenziale sconto migliore (non solo scadenza), così le Promo non restano mai in coda!
    const uniqueMap = new Map();
    for (const c of cards) {
      if (c && c.tradeId && !uniqueMap.has(c.tradeId)) uniqueMap.set(c.tradeId, c);
    }
    const candidates = Array.from(uniqueMap.values())
      .filter(isHighTierCandidate)
      .sort((a, b) => {
        const ratioA = a.buyNowPrice > 0 ? a.currentBid / a.buyNowPrice : 0.5;
        const ratioB = b.buyNowPrice > 0 ? b.currentBid / b.buyNowPrice : 0.5;
        return ratioA - ratioB;
      });
    const checkedDefIdsThisBatch = new Set();
    let checksDone = 0;

    // Anche se la carta è già in cache, controlla comunque se è un affare; per le nuove limita a 6 check per categoria
    for (const card of candidates) {
      if (abortFlag || checksDone >= 6) break;

      // Evita di controllare 5 volte lo stesso giocatore se sappiamo già che è sotto minCardValue
      const cacheKey = `${card.defId}_${card.rareflag}_${card.isFoil ? 1 : 0}`;
      const cached = floorCache.get(cacheKey);
      if (!cached && checkedDefIdsThisBatch.has(cacheKey)) continue;
      checkedDefIdsThisBatch.add(cacheKey);

      const floorInfo = await getRealCardFloor(card);
      if (!floorInfo || abortFlag) break;
      if (!cached) checksDone++;

      const cardTagged = floorInfo.isHolo ? { ...card, isHolo: true } : card;
      const realFloor = floorInfo.floor;
      const supplyCount = floorInfo.count || 0;
      const topBins = floorInfo.topBins || [realFloor];
      if (realFloor < settings.minCardValue) continue;
      if (supplyCount < (Number(settings.minSupply) || 1)) continue;

      // Controllo stabilità prezzo (anti-trappola: 1° e 2° BIN entro il 15%)
      const isPriceStable = topBins.length >= 2 && topBins[1] <= topBins[0] * 1.15;
      if (settings.onlyStablePrices && !isPriceStable) continue;

      const netResale = Math.floor(realFloor * 0.95);

      // CASO A: Svendita Compra Ora (listata da < 7 min, pavimento stabile, sconto reale max 45% no cap 15M!)
      if (
        settings.enableBinSnipes &&
        card.buyNowPrice > 0 &&
        isFreshlyListed(card.expires, 420) &&
        !alertedTradeIds.has(card.tradeId) &&
        floorInfo.secondBin >= settings.minCardValue &&
        floorInfo.thirdBin > 0 &&
        floorInfo.thirdBin <= floorInfo.secondBin * 1.12 &&
        card.buyNowPrice < floorInfo.secondBin
      ) {
        const binNetResale = Math.floor(floorInfo.secondBin * 0.95);
        const binProfit = binNetResale - card.buyNowPrice;
        const binDiscountPct = Math.round(((floorInfo.secondBin - card.buyNowPrice) / floorInfo.secondBin) * 100);
        if (binProfit >= settings.minNetProfit && binDiscountPct >= settings.minDiscountPct && binDiscountPct <= 45) {
          registerDeal(cardTagged, 'BIN', card.buyNowPrice, floorInfo.secondBin, binProfit, binDiscountPct, supplyCount, topBins);
          continue;
        }
      }

      // CASO B: Asta Favorevole in Scadenza (1 - 7 min)
      // REGOLA D'ORO: non usare MAI il Buy Now della carta stessa come "Vero Prezzo PC"!
      // Il prezzo reale di riferimento deve venire da ALTRE copie sul mercato (tradeId !== card.tradeId)!
      if (card.expires >= settings.minExpiresSec && card.expires <= settings.maxExpiresSec && card.currentBid > 0) {
        const otherBins = (floorInfo.binCards || [])
          .filter((b) => b.tradeId !== card.tradeId)
          .map((b) => b.price);
        if (otherBins.length === 0) continue; // Unica copia sul mercato: impossibile fidarsi del suo stesso BIN!

        // Se la carta stessa ha un BIN più basso delle altre copie (es. 190k invenduto per 59m vs 211k),
        // usa il minore tra i due così non sovrastima mai il prezzo di rivendita!
        const refOtherFloor =
          card.buyNowPrice > 0 ? Math.min(otherBins[0], card.buyNowPrice) : otherBins[0];
        if (refOtherFloor < settings.minCardValue) continue;
        const otherNetResale = Math.floor(refOtherFloor * 0.95);
        const bidProfit = otherNetResale - card.currentBid;
        const bidDiscountPct = Math.round(((refOtherFloor - card.currentBid) / refOtherFloor) * 100);
        if (bidProfit >= settings.minNetProfit && bidDiscountPct >= settings.minDiscountPct) {
          registerDeal(cardTagged, 'ASTA', card.currentBid, refOtherFloor, bidProfit, bidDiscountPct, supplyCount, otherBins.slice(0, 3));
        }
      }
    }
  }

  function registerDeal(card, dealType, entryPrice, realFloor, netProfit, discountPct, supplyCount = 0, topBins = []) {
    if (settings.ignoreHolo !== false && (card.isHolo || card.isFoil)) {
      return;
    }
    alertedTradeIds.add(card.tradeId);

    // Calcola il TETTO MAX OFFERTA SICURA (lascia sempre almeno minNetProfit E almeno 8% di cuscinetto anti-calo!)
    const netResale = Math.floor(realFloor * 0.95);
    const safetyMargin = Math.max(settings.minNetProfit, Math.round(realFloor * 0.08));
    const maxSafeBid = Math.max(0, roundToEaStep(netResale - safetyMargin));

    const dealObj = {
      tradeId: card.tradeId,
      rawEntity: card.rawEntity || null,
      defId: card.defId,
      baseId: card.baseId,
      discardValue: card.discardValue || 0,
      name: card.name,
      rating: card.rating,
      position: card.position,
      rareflag: card.rareflag,
      isHolo: Boolean(card.isHolo || card.isFoil),
      typeName: getCardTypeName(card.rareflag),
      dealType, // 'ASTA' | 'BIN' | 'RARA'
      entryPrice,
      realFloor,
      netProfit,
      discountPct,
      maxSafeBid,
      supplyCount,
      topBins: Array.isArray(topBins) && topBins.length > 0 ? topBins : [realFloor],
      expiresAt: Date.now() + card.expires * 1000,
      foundAt: Date.now()
    };

    deals.unshift(dealObj);
    if (deals.length > 35) deals.pop();

    addLog(
      `🔥 ${dealType}: ${card.name} (${card.rating}) a ${fmt(entryPrice)} vs PC ${fmt(realFloor)} -> +${fmt(netProfit)} cr!`,
      'good'
    );

    playAlertSound(dealType === 'BIN');

    const minLeft = Math.max(1, Math.ceil(card.expires / 60));
    sendDesktopNotification(
      `🔥 ${dealType} ${card.name} (${card.rating}) +${fmt(netProfit)} cr!`,
      `Prezzo: ${fmt(entryPrice)} cr | Vero PC: ${fmt(realFloor)} cr | Scade tra ~${minLeft} min`
    );

    const tgMsg =
      `${dealType === 'BIN' ? '⚡ <b>SVENDITA COMPRA ORA' : '🔨 <b>ASTA FAVOREVOLE'} (PC VERIFICATO)!</b>\n\n` +
      `👤 <b>${card.name}</b> (${card.rating} ${card.position}) — <i>${dealObj.typeName}</i>\n` +
      `💵 <b>${dealType === 'BIN' ? 'Compra Ora' : 'Offerta Attuale'}:</b> <b>${fmt(entryPrice)} cr</b>\n` +
      `📊 <b>Vero Prezzo PC Live:</b> ${fmt(realFloor)} cr (-${discountPct}%)\n` +
      `💰 <b>Guadagno Netto (Post-5%):</b> <b>+${fmt(netProfit)} crediti</b>\n` +
      (dealType === 'ASTA' ? `⏳ <b>Scadenza:</b> ~${minLeft} min (${card.expires}s)\n` : '') +
      `\n👉 <i>Apri subito la Web App e colpisci!</i>`;

    sendTelegramAlert(tgMsg);
    renderDeals();
    updatePillBadge();
  }

  // =========================================================================
  // 7. RADAR ONDATE FODDER (84-90) & TOTW (IF)
  // =========================================================================
  function evaluateFodderWaves(cards) {
    if (!cards || cards.length === 0) return;

    const ratings = [84, 85, 86, 87, 88, 89, 90];
    for (const r of ratings) {
      const cfg = settings.fodder[r];
      if (!cfg) continue;

      const rCards = cards.filter((c) => c.rating === r);
      if (rCards.length === 0) continue;

      const cheapAuctions = rCards.filter(
        (c) => c.expires >= 60 && c.expires <= 420 && c.currentBid > 0 && c.currentBid <= cfg.maxBid
      );
      const cheapBins = rCards.filter((c) => c.buyNowPrice > 0 && c.buyNowPrice <= cfg.maxBid);

      waveStatus[r] = {
        auctions: cheapAuctions.length,
        bins: cheapBins.length,
        ts: Date.now()
      };

      const now = Date.now();
      const netProfit = Math.floor(cfg.targetSell * 0.95) - cfg.maxBid;

      if (cheapAuctions.length >= 3 && now - (lastWaveAlerts[`a_${r}`] || 0) > 5 * 60 * 1000) {
        lastWaveAlerts[`a_${r}`] = now;
        addLog(`🌊 ONDATA ASTE Rating ${r}: ${cheapAuctions.length} carte ≤ ${fmt(cfg.maxBid)} cr!`, 'good');
        playAlertSound(false);
        sendDesktopNotification(
          `🌊 Ondata Aste Rating ${r}!`,
          `${cheapAuctions.length} carte in scadenza ≤ ${fmt(cfg.maxBid)} cr (+${fmt(netProfit)} netto/carta)`
        );
        sendTelegramAlert(
          `🌊 <b>ONDATA ASTE RATING ${r}!</b>\n` +
            `Trovate <b>${cheapAuctions.length} carte</b> in scadenza ≤ <b>${fmt(cfg.maxBid)} cr</b>!\n` +
            `Vendita target: ${fmt(cfg.targetSell)} cr (Netto: +${fmt(netProfit)} cr/carta)`
        );
      }

      if (cheapBins.length >= 2 && now - (lastWaveAlerts[`b_${r}`] || 0) > 5 * 60 * 1000) {
        lastWaveAlerts[`b_${r}`] = now;
        addLog(`⚡ ONDATA BIN Rating ${r}: ${cheapBins.length} carte ≤ ${fmt(cfg.maxBid)} cr!`, 'good');
        playAlertSound(true);
        sendDesktopNotification(
          `⚡ Ondata Compra Ora Rating ${r}!`,
          `${cheapBins.length} carte subito a ≤ ${fmt(cfg.maxBid)} cr!`
        );
      }
    }

    if (activeTab === 'fodder') renderFodderTab();
  }

  function evaluateTotwWaves(cards) {
    if (!cards || cards.length === 0) return;
    const cfg = settings.fodder.if;
    if (!cfg) return;

    const ifCards = cards.filter((c) => c.rareflag === 3);
    const cheapAuctions = ifCards.filter(
      (c) => c.expires >= 60 && c.expires <= 420 && c.currentBid > 0 && c.currentBid <= cfg.maxBid
    );
    const cheapBins = ifCards.filter((c) => c.buyNowPrice > 0 && c.buyNowPrice <= cfg.maxBid);
    const total = cheapAuctions.length + cheapBins.length;

    waveStatus.if = { auctions: cheapAuctions.length, bins: cheapBins.length, ts: Date.now() };

    const now = Date.now();
    if (total >= 2 && now - (lastWaveAlerts.if || 0) > 8 * 60 * 1000) {
      lastWaveAlerts.if = now;
      addLog(`🛡️ ONDATA IF A SCARTO: ${total} carte ≤ ${fmt(cfg.maxBid)} cr!`, 'good');
      playAlertSound(false);
      sendDesktopNotification(
        `🛡️ Ondata TOTW/IF a Scarto!`,
        `Trovate ${total} carte IF ≤ ${fmt(cfg.maxBid)} cr (Scarto EA ~9.900 cr)`
      );
      sendTelegramAlert(
        `🛡️ <b>ONDATA TOTW / IF A SCARTO!</b>\n` +
          `Trovate <b>${total} carte IF</b> ≤ <b>${fmt(cfg.maxBid)} cr</b>!\n` +
          `Rivendita SBC: ${fmt(cfg.targetSell)} cr`
      );
    }

    if (activeTab === 'fodder') renderFodderTab();
  }

  // =========================================================================
  // 8. LOOP PRINCIPALE DI SCANSIONE
  // =========================================================================
  async function runScanLoop() {
    while (isRunning && !abortFlag) {
      if (!isWebAppReady()) {
        setStatus('warn', 'In attesa che la Web App carichi...');
        await sleep(3000);
        continue;
      }

      setStatus('active', 'Scansione live in corso...');
      const allHighTier = [];

      // Helper multi-pagina intelligente: si ferma prima se raggiunge già scadenze > maxExpiresSec o meno di 20 risultati
      async function fetchPages(opts, maxPages) {
        const collected = [];
        for (let p = 1; p <= maxPages && !abortFlag; p++) {
          const res = await queryMarket(opts, p);
          if (!handleApiStatus(res.status)) return null;
          collected.push(...res.items);
          if (res.items.length < 20) break;
          const lastExp = res.items[res.items.length - 1]?.expires || 0;
          if (lastExp > settings.maxExpiresSec + 60) break;
          if (p < maxPages) await humanDelay();
        }
        return collected;
      }

      // 1. Icone (fino a 2 pagine = 42 aste) -> valuta SUBITO per zero ritardo!
      if (settings.scanIcons && !abortFlag) {
        const items = await fetchPages({ rarities: [12] }, 2);
        if (items === null) break;
        addLog(`Icone lette: ${items.length}`, 'info');
        if (items.length > 0) await evaluateHighTierCandidates(items);
        await humanDelay();
      }

      // 2. Eroi + Eroi Speciali (42 aste) -> valuta SUBITO!
      if (settings.scanHeroes && !abortFlag) {
        const heroItems = [];
        const res1 = await queryMarket({ rarities: [71] }, 1);
        if (!handleApiStatus(res1.status)) break;
        heroItems.push(...res1.items);
        await humanDelay();

        if (!abortFlag) {
          const res2 = await queryMarket({ rarities: [72] }, 1);
          if (!handleApiStatus(res2.status)) break;
          heroItems.push(...res2.items);
          addLog(`Eroi letti: ${heroItems.length}`, 'info');
          if (heroItems.length > 0) await evaluateHighTierCandidates(heroItems);
          await humanDelay();
        }
      }

  // Impara in automatico le rarità Promo / Icone Promo VERE che hanno carte live sul mercato PC
  function learnLivePromoRarities(items) {
    if (!Array.isArray(items) || items.length === 0) return;
    if (!Array.isArray(settings.livePromoIds)) settings.livePromoIds = [];
    let added = 0;
    for (const c of items) {
      const rf = c?.rareflag;
      if (typeof rf === 'number' && rf >= 8 && rf !== 12 && rf !== 71 && rf !== 72 && !settings.livePromoIds.includes(rf)) {
        settings.livePromoIds.unshift(rf);
        added++;
      }
    }
    if (added > 0) {
      if (settings.livePromoIds.length > 25) settings.livePromoIds = settings.livePromoIds.slice(0, 25);
      saveSettings();
      addLog(`🔥 Scoperte ${added} nuove rarità Promo LIVE (totale attive: ${settings.livePromoIds.length})!`, 'good');
    }
  }

      // 3. Carte Promo, Icone Promo & Speciali (usa le rarità Promo CONFERMATE LIVE sul mercato PC!)
      if (settings.scanSpecials && !abortFlag) {
        const promoItems = [];

        // 3A. Ricerche dirette fascia media (30k+) e alta (100k+) per catturare Promo & Icone Promo e IMPARARE i loro ID rarità live!
        const topPromo = await queryMarket({ minBuy: 100000, minBid: 15000 }, 1);
        if (!handleApiStatus(topPromo.status)) break;
        const topOnlyPromo = topPromo.items.filter((c) => c.rareflag >= 8 && c.rareflag !== 12 && c.rareflag !== 71 && c.rareflag !== 72);
        learnLivePromoRarities(topOnlyPromo);
        promoItems.push(...topOnlyPromo);
        await humanDelay();

        if (!abortFlag) {
          const midPromo = await queryMarket({ minBuy: Math.max(30000, settings.minCardValue), minBid: 10500 }, 1);
          if (!handleApiStatus(midPromo.status)) break;
          const midOnlyPromo = midPromo.items.filter((c) => c.rareflag >= 8 && c.rareflag !== 12 && c.rareflag !== 71 && c.rareflag !== 72);
          learnLivePromoRarities(midOnlyPromo);
          promoItems.push(...midOnlyPromo);
          await humanDelay();
        }

        // 3B. Scansiona 3 rarità Promo CONFERMATE LIVE (21 carte pure di ogni Promo!)
        const liveIds = Array.isArray(settings.livePromoIds) ? settings.livePromoIds : [];
        if (liveIds.length > 0 && !abortFlag) {
          const toScan = Math.min(3, liveIds.length);
          for (let i = 0; i < toScan && !abortFlag; i++) {
            const rId = liveIds[promoCursor % liveIds.length];
            promoCursor = (promoCursor + 1) % liveIds.length;
            const res = await queryMarket({ rarities: [rId] }, 1);
            if (!handleApiStatus(res.status)) break;
            promoItems.push(...res.items);
            await humanDelay();
          }
        } else if (!abortFlag) {
          // Solo se non abbiamo ancora imparato nessuna rarità live, sonda 3 rarità dal repo EA
          const allPromoIds = getPromoRarityIds();
          const now = Date.now();
          const activePromoIds = allPromoIds.filter((id) => now - (emptyPromoCache.get(id) || 0) > 60 * 60 * 1000);
          for (let i = 0; i < 3 && i < activePromoIds.length && !abortFlag; i++) {
            const rId = activePromoIds[promoCursor % activePromoIds.length];
            promoCursor = (promoCursor + 1) % Math.max(1, activePromoIds.length);
            const res = await queryMarket({ rarities: [rId] }, 1);
            if (!handleApiStatus(res.status)) break;
            if (res.items.length === 0) {
              emptyPromoCache.set(rId, Date.now());
            } else {
              learnLivePromoRarities(res.items);
              promoItems.push(...res.items);
            }
            await humanDelay();
          }
        }

        const uniquePromo = Array.from(new Map(promoItems.map((c) => [c.tradeId, c])).values());
        addLog(`Promo/Icone Promo lette: ${uniquePromo.length} (${liveIds.length} rarità live)`, 'info');
        if (uniquePromo.length > 0) await evaluateHighTierCandidates(uniquePromo);
        await humanDelay();
      }

      // 4. Meta Gold (fino a 2 pagine = 42 aste) -> valuta SUBITO!
      if (settings.scanMetaGold && !abortFlag) {
        const items = await fetchPages({ level: 'gold', minBuy: Math.max(15000, settings.minCardValue) }, 2);
        if (items === null) break;
        addLog(`Meta Gold lette: ${items.length}`, 'info');
        if (items.length > 0) await evaluateHighTierCandidates(items);
        await humanDelay();
      }

      // 4B. Scan Mirato "Sottoprezzo 59° Minuto" (1 ricerca rapida a rotazione con maxBuy per pescare BIN freschi!)
      if (settings.enableBinSnipes && !abortFlag) {
        const budgetCap = getMaxAffordablePrice();
        const capIcon = roundToEaStep(Math.min(budgetCap, 160000));
        const capHero = roundToEaStep(Math.min(budgetCap, 95000));
        const capPromo = roundToEaStep(Math.min(budgetCap, 110000));
        const liveIds = Array.isArray(settings.livePromoIds) ? settings.livePromoIds : [];
        const targets = [
          { label: 'Icone BIN', opts: { rarities: [12], maxBuy: capIcon } },
          { label: 'Eroi BIN', opts: { rarities: [71], maxBuy: capHero } },
          { label: 'Eroi Spec BIN', opts: { rarities: [72], maxBuy: capHero } }
        ];
        if (liveIds.length > 0) {
          const pId = liveIds[bin59Cursor % liveIds.length];
          targets.push({ label: `${getCardTypeName(pId)} BIN`, opts: { rarities: [pId], maxBuy: capPromo } });
        }
        const pick = targets[bin59Cursor % targets.length];
        bin59Cursor++;

        if (pick.opts.maxBuy >= 15000) {
          const res59 = await queryMarket(pick.opts, 1);
          if (!handleApiStatus(res59.status)) break;
          const freshBins = res59.items.filter((c) => c.buyNowPrice > 0 && isFreshlyListed(c.expires, 600));
          if (freshBins.length > 0) {
            addLog(`⚡ 59° min (${pick.label} ≤${fmt(pick.opts.maxBuy)}): ${freshBins.length} fresche`, 'info');
            await evaluateHighTierCandidates(freshBins);
          }
          await humanDelay();
        }
      }

      // 5. Radar Fodder (86-87 e 88-90) - Usa level: 'gold' (rarities: [1] restituisce 0 su EA FC 27!)
      if (settings.scanFodder && !abortFlag) {
        const max86_87 = Math.max(settings.fodder[86].maxBid, settings.fodder[87].maxBid);
        const r2 = await queryMarket({ level: 'gold', minBid: 2500, maxBid: max86_87 });
        if (!handleApiStatus(r2.status)) break;
        evaluateFodderWaves(r2.items);
        await humanDelay();

        if (!abortFlag) {
          const max88_90 = Math.max(
            settings.fodder[88].maxBid,
            settings.fodder[89].maxBid,
            settings.fodder[90].maxBid
          );
          const r3 = await queryMarket({ level: 'gold', minBid: 6500, maxBid: max88_90 });
          if (!handleApiStatus(r3.status)) break;
          evaluateFodderWaves(r3.items);
          await humanDelay();
        }
      }

      // 6. Radar TOTW / IF a scarto
      if (settings.scanTotw && !abortFlag) {
        const ifMax = settings.fodder.if.maxBid;
        const rif = await queryMarket({ rarities: [3], maxBid: ifMax });
        if (!handleApiStatus(rif.status)) break;
        evaluateTotwWaves(rif.items);
        await humanDelay();
      }

      if (!abortFlag) {
        const pauseSec = Math.max(3, Number(settings.cyclePauseSec) || 8);
        setStatus('active', `Pausa ciclo (${pauseSec}s)...`);
        for (let i = 0; i < pauseSec && isRunning && !abortFlag; i++) {
          await sleep(1000);
        }
      }
    }
  }

  // =========================================================================
  // 8B. TRACKER AUTOMATICO ACQUISTI, VENDITE & PROFITTI REALI
  // =========================================================================
  function mapRawItemName(it) {
    const sd = it._staticData || window.repositories?.Item?.getStaticDataByDefId?.(it.definitionId);
    return (
      sd?.name ||
      sd?.commonName ||
      (sd?.firstName || sd?.lastName ? `${sd.firstName || ''} ${sd.lastName || ''}`.trim() : `Carta #${it.definitionId}`)
    );
  }

  async function syncTradeHistory(manual = false) {
    if (!isWebAppReady()) return;
    let changed = false;

    if (manual && typeof window.repositories?.Item?.setDirty === 'function') {
      [5, 6, 7, 8].forEach((p) => {
        try { window.repositories.Item.setDirty(p); } catch (e) {}
      });
    }

    const readPile = (methodName, repoFallback) =>
      new Promise((resolve) => {
        const fn = window.services?.Item?.[methodName];
        if (typeof fn !== 'function') {
          const fallback = typeof window.repositories?.Item?.[repoFallback] === 'function'
            ? window.repositories.Item[repoFallback]()
            : [];
          resolve(Array.isArray(fallback) ? fallback : []);
          return;
        }
        const timer = setTimeout(() => resolve(null), 5000);
        try {
          fn.call(window.services.Item).observe(undefined, (obs, ev) => {
            clearTimeout(timer);
            const items =
              ev?.response?.items ||
              ev?.data?.items ||
              (Array.isArray(ev?.response) ? ev.response : null) ||
              (Array.isArray(ev?.data) ? ev.data : null);
            if (Array.isArray(items)) {
              resolve(items);
            } else {
              const fallback = typeof window.repositories?.Item?.[repoFallback] === 'function'
                ? window.repositories.Item[repoFallback]()
                : [];
              resolve(Array.isArray(fallback) ? fallback : []);
            }
          });
        } catch (e) {
          clearTimeout(timer);
          resolve(null);
        }
      });

    // 1. Legge Lista Trasferimenti (carte in vendita + carte vendute)
    const transferItemsRaw = await readPile('requestTransferItems', 'getTransferItems');
    const transferItems = Array.isArray(transferItemsRaw) ? transferItemsRaw : [];
    for (const it of transferItems) {
      if (!it || !it.id || !(it.rating > 0)) continue;
      const bought = it.lastSalePrice || it._lastSalePrice || 0;
      const auction = it._auction || {};
      const isSold = auction.tradeState === 'closed' && (auction.currentBid || 0) > 0;
      const soldPrice = isSold ? auction.currentBid : 0;
      const listedBin = auction.buyNowPrice || auction.startingBid || 0;

      if (bought <= 0 && !isSold && listedBin <= 0) continue;

      let rec = tradeHistory.find((h) => h.itemId === it.id);
      if (!rec) {
        rec = {
          itemId: it.id,
          name: mapRawItemName(it),
          rating: it.rating || 0,
          typeName: getCardTypeName(it.rareflag ?? 0),
          boughtPrice: bought,
          listedPrice: listedBin,
          soldPrice: 0,
          netProfit: 0,
          status: 'IN_LISTA',
          boughtAt: Date.now(),
          soldAt: 0
        };
        tradeHistory.unshift(rec);
        changed = true;
      } else {
        if (bought > 0 && rec.boughtPrice === 0) {
          rec.boughtPrice = bought;
          changed = true;
        }
        if (listedBin > 0 && rec.listedPrice !== listedBin) {
          rec.listedPrice = listedBin;
          changed = true;
        }
      }

      if (isSold && rec.status !== 'VENDUTO') {
        rec.soldPrice = soldPrice;
        rec.status = 'VENDUTO';
        rec.soldAt = Date.now();
        rec.netProfit = rec.boughtPrice > 0 ? Math.floor(soldPrice * 0.95) - rec.boughtPrice : 0;
        changed = true;
        addLog(`💰 SOLD ${rec.name} (${rec.rating}) @ ${fmt(soldPrice)} (Net: ${rec.netProfit >= 0 ? '+' : ''}${fmt(rec.netProfit)})!`, 'good');
      }
    }

    // 1B. Reconcile cards that were "IN_LISTA" but are no longer on Transfer List (sold & cleared or sent to club)
    if (Array.isArray(transferItemsRaw)) {
      const liveTransferIds = new Set(transferItems.map((it) => it && it.id).filter(Boolean));
      tradeHistory = tradeHistory.filter((rec) => {
        if (rec.status !== 'IN_LISTA') return true;
        if (liveTransferIds.has(rec.itemId)) return true;
        if (rec.listedPrice > 0) {
          rec.soldPrice = rec.listedPrice;
          rec.status = 'VENDUTO';
          rec.soldAt = Date.now();
          rec.netProfit = rec.boughtPrice > 0 ? Math.floor(rec.listedPrice * 0.95) - rec.boughtPrice : 0;
          changed = true;
          return true;
        }
        changed = true;
        return false;
      });
    }

    // 2. Legge Oggetti Osservati/Vinti (cattura subito il prezzo esatto di vittoria asta!)
    const watchedItemsRaw = await readPile('requestWatchedItems', 'getWatchedItems');
    const watchedItems = Array.isArray(watchedItemsRaw) ? watchedItemsRaw : [];
    for (const it of watchedItems) {
      if (!it || !it.id || !(it.rating > 0)) continue;
      const auction = it._auction || {};
      const wonAuction = auction.tradeState === 'closed' && auction.bidState === 'highest' && (auction.currentBid || 0) > 0;
      if (!wonAuction) continue;

      const realPaid = auction.currentBid;
      let rec = tradeHistory.find((h) => h.itemId === it.id);
      if (!rec) {
        rec = {
          itemId: it.id,
          name: mapRawItemName(it),
          rating: it.rating || 0,
          typeName: getCardTypeName(it.rareflag ?? 0),
          boughtPrice: realPaid,
          listedPrice: 0,
          soldPrice: 0,
          netProfit: 0,
          status: 'VINTA',
          boughtAt: Date.now(),
          soldAt: 0
        };
        tradeHistory.unshift(rec);
        changed = true;
        addLog(`🏆 Asta vinta registrata: ${rec.name} (${rec.rating}) pagato ${fmt(realPaid)} cr`, 'good');
      } else if (rec.boughtPrice !== realPaid && rec.status !== 'VENDUTO') {
        rec.boughtPrice = realPaid;
        changed = true;
      }
    }

    if (changed) {
      await saveHistory();
    }
    if (activeTab === 'history') renderHistoryTab();
    if (manual) addLog(`📈 Storico sync: ${transferItems.length} in lista, ${watchedItems.length} oss., ${tradeHistory.length} salvate.`, 'info');
  }

  function startScanner() {
    if (isRunning) return;
    if (!isWebAppReady()) {
      addLog('⚠️ Log into the Web App first, then click Start!', 'warn');
      setStatus('warn', t('statusReady'));
      return;
    }
    isRunning = true;
    abortFlag = false;
    try { sessionStorage.setItem('fcrAutoResume', '1'); } catch (e) {}
    setStatus('active', t('statusScanning'));
    addLog(`🚀 Radar started (${getPlatformBadge()})!`, 'good');
    updateControlButton();
    runScanLoop();
  }

  function stopScanner(newState = 'idle', label = '') {
    isRunning = false;
    abortFlag = true;
    try { sessionStorage.removeItem('fcrAutoResume'); } catch (e) {}
    setStatus(newState, label || t('statusStopped'));
    updateControlButton();
  }

  // =========================================================================
  // 9. NAVIGAZIONE 1-CLICK & OSSERVA RAPIDO (DIRETTO IN OBIETTIVI DI MERCATO!)
  // =========================================================================
  async function watchTradeOnWebApp(deal, btnEl) {
    if (!deal || !deal.tradeId) return;

    const markSuccess = () => {
      if (btnEl) {
        btnEl.textContent = '⭐ Osservata!';
        btnEl.style.borderColor = '#00f5a0';
        btnEl.style.color = '#00f5a0';
      }
      addLog(`⭐ "${deal.name}" aggiunta in Obiettivi di mercato!`, 'good');
      // Forza EA a invalidare TUTTE le cache locali delle pile (Watchlist può essere 5, 6, 7 o 8 a seconda della versione FC) e rileggere dal server!
      try {
        if (typeof window.repositories?.Item?.setDirty === 'function') {
          [5, 6, 7, 8].forEach((p) => {
            try { window.repositories.Item.setDirty(p); } catch (e) {}
          });
          if (window.ItemPile) {
            Object.values(window.ItemPile).forEach((p) => {
              try { window.repositories.Item.setDirty(p); } catch (e) {}
            });
          }
        }
        window.services?.Item?.requestWatchedItems?.().observe(undefined, () => {
          try {
            const appMain = window.getAppMain?.();
            const tabBar = appMain?.getRootViewController?.()?.getPresentedViewController?.()?.getCurrentViewController?.();
            const currentCtrl = tabBar?.getCurrentController?.();
            const nav = (currentCtrl && typeof currentCtrl.getCurrentController === 'function')
              ? currentCtrl
              : currentCtrl?.getNavigationController?.();
            const top = nav?.getCurrentController?.();
            if (top) {
              if (typeof top._requestItems === 'function') top._requestItems();
              else if (typeof top.viewWillAppear === 'function') top.viewWillAppear();
              if (typeof top.viewDidAppear === 'function') top.viewDidAppear();
            }
          } catch (e) {}
        });
      } catch (e) {}
    };

    // Tentativo 1: metodi nativi di services.Item (senza mai aprire la lista ricerca!)
    try {
      const itemSvc = window.services?.Item;
      const dao = itemSvc?.transfersDao || itemSvc?.itemDao;
      const tryObservable = (obs) =>
        new Promise((resolve) => {
          if (!obs || typeof obs.observe !== 'function') return resolve(false);
          const t = setTimeout(() => resolve(false), 4000);
          obs.observe(undefined, (o, ev) => {
            clearTimeout(t);
            resolve(Boolean(ev && (ev.status === 200 || ev.status === 204 || ev.success)));
          });
        });

      if (itemSvc && typeof itemSvc.watch === 'function') {
        const ok = await tryObservable(itemSvc.watch(deal.rawEntity || deal.tradeId));
        if (ok) return markSuccess();
      }
      if (itemSvc && typeof itemSvc.addToWatchlist === 'function') {
        const ok = await tryObservable(itemSvc.addToWatchlist(deal.rawEntity || deal.tradeId));
        if (ok) return markSuccess();
      }
      if (dao && typeof dao.watch === 'function') {
        const ok = await tryObservable(dao.watch(deal.tradeId));
        if (ok) return markSuccess();
      }
    } catch (e) {}

    // Tentativo 2: chiamata diretta PUT /watchlist ufficiale EA usando il vero X-UT-SID & host intercettati!
    try {
      const token =
        capturedUtSid ||
        window.services?.Authentication?.sessionUtas?.token ||
        window.services?.Authentication?.getAuthToken?.() ||
        window.services?.User?.getUser?.()?.sessionId ||
        '';

      if (token) {
        const resp = await fetch(`${capturedUtasBase}/watchlist`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-UT-SID': token
          },
          body: JSON.stringify({ auctionInfo: [{ id: deal.tradeId }] })
        });
        if (resp.ok) {
          return markSuccess();
        }
        let errTxt = '';
        try {
          errTxt = (await resp.text()).replace(/\s+/g, ' ').slice(0, 90);
        } catch (e) {}
        addLog(`⚠️ Watchlist EA ${resp.status} (${deal.name})${errTxt ? ` ${errTxt}` : ''} — opening card!`, 'warn');
        openCardInTransferMarket(deal);
        return;
      }
    } catch (e) {}

    addLog(`⚠️ Impossibile aggiungere "${deal.name}" in Obiettivi (token non pronto, attendi 2s e riprova).`, 'warn');
  }

  async function scanFodderThermometer() {
    if (!isWebAppReady()) {
      addLog('⚠️ Log into the Web App first to measure live fodder prices.', 'warn');
      return;
    }
    addLog(`📊 Live Fodder Index (${getPlatformBadge()}): scanning 86–90 & IF...`, 'info');
    const foundByKey = { 86: [], 87: [], 88: [], 89: [], 90: [], if: [] };

    const queries = [
      { opts: { rarities: [3], maxBuy: 25000 }, isIf: true },
      { opts: { level: 'gold', minBid: 2000, maxBuy: 9500 } },
      { opts: { level: 'gold', minBid: 4500, maxBuy: 15000 } },
      { opts: { level: 'gold', minBid: 7500, maxBuy: 23000 } },
      { opts: { level: 'gold', minBid: 12000, maxBuy: 35000 } },
      { opts: { level: 'gold', minBid: 18000, maxBuy: 55000 } }
    ];

    for (const q of queries) {
      const res = await queryMarket(q.opts, 1);
      if (!handleApiStatus(res.status)) break;
      for (const c of res.items) {
        if (!(c.buyNowPrice > 0)) continue;
        if (q.isIf && c.rareflag === 3) {
          foundByKey.if.push(c.buyNowPrice);
        } else if (!q.isIf && c.rating >= 86 && c.rating <= 90) {
          foundByKey[c.rating].push(c.buyNowPrice);
        }
      }
      await sleep(1400);
    }

    for (const k of [86, 87, 88, 89, 90, 'if']) {
      const bins = foundByKey[k].sort((a, b) => a - b);
      if (bins.length > 0) {
        const minBin = bins[0];
        const prev = liveFodderPulse[k];
        const baseBin = prev && Date.now() - prev.ts < 90 * 60 * 1000 ? prev.baseBin : minBin;
        const pct = baseBin > 0 ? Math.round(((minBin - baseBin) / baseBin) * 100) : 0;
        liveFodderPulse[k] = { minBin, baseBin, pct, ts: Date.now() };
      }
    }

    addLog(`✅ Live Fodder Index (${getPlatformBadge()}) updated!`, 'good');
    if (activeTab === 'fodder') renderFodderTab();
  }

  function openCardInTransferMarket(deal) {
    // Copia il nome negli appunti come fallback istantaneo
    try {
      navigator.clipboard.writeText(deal.name);
    } catch (e) {}

    // Pulisce la cache di ricerca EA per evitare che mostri i risultati del giocatore precedente!
    try {
      window.services?.Item?.clearTransferMarketCache?.();
    } catch (e) {}

    // 1. Assicuriamoci di essere nel tab Trasferimenti
    const transferTab = document.querySelector('button.icon-transfer');
    const needSwitchTab = transferTab && !transferTab.classList.contains('selected');
    if (needSwitchTab) {
      transferTab.click();
    }

    setTimeout(() => {
      try {
        const appMain = window.getAppMain?.();
        const tabBar = appMain?.getRootViewController?.()?.getPresentedViewController?.()?.getCurrentViewController?.();
        const currentCtrl = tabBar?.getCurrentController?.();
        const nav = (currentCtrl && typeof currentCtrl.pushViewController === 'function')
          ? currentCtrl
          : currentCtrl?.getNavigationController?.();

        const SplitVC = window.UTMarketSearchResultsSplitViewController || window.UTMarketSearchResultsViewController;

        if (typeof SplitVC === 'function' && nav) {
          // Se siamo già dentro una schermata di risultati (es. Kohler), usciamo prima pulitamente!
          let needPopDelay = false;
          try {
            const topCtrl = nav.getCurrentController?.();
            if (topCtrl && topCtrl instanceof SplitVC) {
              needPopDelay = true;
              if (typeof nav.popViewController === 'function') {
                nav.popViewController();
              } else {
                const backBtn = document.querySelector('button.ut-navigation-button-control');
                if (backBtn) backBtn.click();
              }
            }
          } catch (e) {}

          const criteria = new window.UTSearchCriteriaDTO();
          criteria.type = 'player';
          criteria.maskedDefId = deal.baseId || deal.defId;
          if (deal.rareflag) criteria.rarities = [deal.rareflag];
          // Per BIN/RARA filtra sul Compra Ora esatto; per ASTA NON mettere maxBid (altrimenti se qualcuno rilancia di +1k l'asta sparisce dalla ricerca: EA ordina già per scadenza più vicina!)
          if ((deal.dealType === 'BIN' || deal.dealType === 'RARA') && deal.entryPrice > 0) {
            criteria.minBuy = deal.entryPrice;
            criteria.maxBuy = deal.entryPrice;
          }

          setTimeout(() => {
            try {
              window.services?.Item?.clearTransferMarketCache?.();
              const vc = new SplitVC();
              if (typeof vc.initWithSearchCriteria === 'function') {
                vc.initWithSearchCriteria(criteria);
              } else if (vc._leftController && typeof vc._leftController.initWithSearchCriteria === 'function') {
                vc._leftController.initWithSearchCriteria(criteria);
              }
              nav.pushViewController(vc);
              addLog(`🔍 Aperto "${deal.name}" (${deal.typeName}) con pannello offerte!`, 'good');
            } catch (err) {
              addLog(`⚠️ Riprova click su "${deal.name}"`, 'warn');
            }
          }, needPopDelay ? 350 : 60);

          return;
        }
      } catch (e) {}

      addLog(`📋 Nome "${deal.name}" copiato! Incollalo nella ricerca Trasferimenti.`, 'warn');
    }, needSwitchTab ? 250 : 20);
  }

  // =========================================================================
  // 10. INTERFACCIA GRAFICA (OVERLAY FLOTTANTE & DRAGGABLE)
  // =========================================================================
  let els = {};

  function setStatus(state, label) {
    statusState = state;
    statusLabel = label;
    if (els.pillDot) els.pillDot.className = `fcr-dot ${state}`;
    if (els.panelDot) els.panelDot.className = `fcr-dot ${state}`;
    if (els.statStatus) els.statStatus.textContent = label;
  }

  function updateStatsUI() {
    if (els.statRpm) els.statRpm.textContent = `${getRpm()} req/min`;
  }

  function updatePillBadge() {
    const activeDeals = deals.filter((d) => d.dealType === 'BIN' || d.expiresAt > Date.now()).length;
    if (els.pillBadge) {
      els.pillBadge.textContent = String(activeDeals);
      els.pillBadge.style.display = activeDeals > 0 ? 'inline-block' : 'none';
    }
    const dealsTab = els.tabs && els.tabs.find((tEl) => tEl.getAttribute('data-tab') === 'deals');
    if (dealsTab) {
      dealsTab.textContent = activeDeals > 0 ? `${t('tabDeals')} (${activeDeals})` : t('tabDeals');
    }
  }

  function updateControlButton() {
    if (!els.toggleBtn) return;
    if (isRunning) {
      els.toggleBtn.textContent = t('stopBtn');
      els.toggleBtn.classList.add('stop');
    } else {
      els.toggleBtn.textContent = t('startBtn');
      els.toggleBtn.classList.remove('stop');
    }
  }

  function refreshStaticLabels() {
    const plat = getPlatformBadge();
    const pillTitle = els.root?.querySelector('#fcr-pill-title');
    if (pillTitle) pillTitle.textContent = `${t('pillLabel')} ${plat}`;
    const panelTitle = els.root?.querySelector('#fcr-panel-title');
    if (panelTitle) panelTitle.textContent = `${t('appTitle')} • ${plat}`;
    const tabMap = { deals: 'tabDeals', history: 'tabHistory', fodder: 'tabFodder', settings: 'tabSettings' };
    (els.tabs || []).forEach((tabEl) => {
      const key = tabEl.getAttribute('data-tab');
      if (key && tabMap[key]) tabEl.textContent = t(tabMap[key]);
    });
    updateControlButton();
    updatePillBadge();
  }

  function renderLog() {
    if (!els.logBox) return;
    els.logBox.innerHTML = logs
      .slice(0, 12)
      .map((l) => `<div class="fcr-log-line ${l.level}">[${l.time}] ${l.text}</div>`)
      .join('');
  }

  function saveDealsToSession() {
    try {
      const slim = deals.slice(0, 30).map((d) => {
        const copy = { ...d };
        delete copy.rawEntity;
        return copy;
      });
      sessionStorage.setItem('fcrSavedDeals', JSON.stringify(slim));
    } catch (e) {}
  }

  function restoreDealsFromSession() {
    try {
      const raw = sessionStorage.getItem('fcrSavedDeals');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const now = Date.now();
      deals = parsed.filter((d) => {
        if (!d || !d.tradeId) return false;
        if (d.dealType === 'BIN') return now - (d.foundAt || 0) < 90 * 1000;
        if (d.dealType === 'RARA') return now - (d.foundAt || 0) < 180 * 1000;
        return (d.expiresAt || 0) > now;
      });
      deals.forEach((d) => alertedTradeIds.add(d.tradeId));
    } catch (e) {}
  }

  function renderDeals() {
    if (!els.body || activeTab !== 'deals') return;

    const prevScroll = els.body.scrollTop;

    // Rimuovi subito aste scadute, BIN vecchi di oltre 90s e Rare vecchie di oltre 3 min
    const now = Date.now();
    deals = deals.filter((d) => {
      if (d.dealType === 'BIN') return now - d.foundAt < 90 * 1000;
      if (d.dealType === 'RARA') return now - d.foundAt < 180 * 1000;
      return d.expiresAt > now;
    });
    saveDealsToSession();

    if (deals.length === 0) {
      els.body.innerHTML = `
        <div class="fcr-empty">
          📡 <b>${t('emptyDealsTitle')}</b><br><br>
          ${t('emptyDealsDesc')}
        </div>
      `;
      return;
    }

    const plat = getPlatformBadge();
    els.body.innerHTML = `<div class="fcr-deals-wrap">${deals
      .map((d, idx) => {
        const secLeft = Math.max(0, Math.floor((d.expiresAt - now) / 1000));
        const isBin = d.dealType === 'BIN';
        const isRare = d.dealType === 'RARA';
        const timeStr =
          isBin
            ? t('nowBadge')
            : isRare
            ? t('rareBadge')
            : secLeft > 0
            ? `${Math.floor(secLeft / 60)}m ${String(secLeft % 60).padStart(2, '0')}s`
            : t('expired');

        const liqBadge =
          d.supplyCount >= 8
            ? `${t('liqHigh')} (${d.supplyCount})`
            : d.supplyCount >= 4
            ? `${t('liqMed')} (${d.supplyCount})`
            : d.supplyCount > 0
            ? `${t('liqLow')} (${d.supplyCount})`
            : '';

        const isStable = d.topBins && d.topBins.length >= 2 && d.topBins[1] <= d.topBins[0] * 1.15;
        const stabBadge =
          d.topBins && d.topBins.length >= 2
            ? isStable
              ? `<span style="color:#00f5a0;font-weight:700;">${t('stableOk')}</span>`
              : `<span style="color:#f59e0b;font-weight:700;">${t('stableWarn')}</span>`
            : '';

        const cardClass = isBin ? 'bin-deal' : isRare ? 'rare-deal' : '';
        const tagLabel = isBin ? `${t('tagBin')} -${d.discountPct}%` : isRare ? `${t('tagRare')} -${d.discountPct}%` : `${t('tagAuction')} -${d.discountPct}%`;
        const entryLabel = isBin || isRare ? t('entryBin') : t('entryBid');
        const refLabel = isRare ? `${t('refRare')} ${plat}` : `${t('refLive')} ${plat}`;

        const holoBadge = d.isHolo
          ? `<span style="background:linear-gradient(135deg,#f59e0b,#ec4899);color:#fff;font-size:10px;font-weight:800;padding:1px 6px;border-radius:4px;margin-left:5px;">${t('holoBadge')}</span>`
          : `<span style="background:rgba(148,163,184,0.18);color:#cbd5e1;font-size:10px;font-weight:700;padding:1px 5px;border-radius:4px;margin-left:5px;">${t('normalBadge')}</span>`;

        return `
          <div class="fcr-deal ${cardClass}">
            <div class="fcr-deal-top">
              <div class="fcr-deal-name">${d.name} (${d.rating})${holoBadge}</div>
              <div class="fcr-deal-tag">${tagLabel}</div>
            </div>
            <div class="fcr-deal-meta">${d.typeName}${liqBadge ? ` • ${liqBadge}` : ''}${stabBadge ? ` • ${stabBadge}` : ''} • <b class="fcr-countdown" data-exp="${d.expiresAt}" data-type="${d.dealType}">${timeStr}</b></div>
            <div class="fcr-deal-grid">
              <div>
                <div class="fcr-metric-label">${entryLabel}</div>
                <div class="fcr-metric-val">${fmt(d.entryPrice)}</div>
              </div>
              <div>
                <div class="fcr-metric-label">${refLabel}</div>
                <div class="fcr-metric-val">${fmt(d.realFloor)}</div>
              </div>
              <div>
                <div class="fcr-metric-label">${t('netLabel')}</div>
                <div class="fcr-metric-val profit">+${fmt(d.netProfit)}</div>
              </div>
            </div>
            ${
              d.topBins && d.topBins.length > 1
                ? `<div style="font-size:10.5px;color:#cbd5e1;margin:-3px 0 6px;text-align:center;">📊 ${t('topBins')} ${plat}: <b>${d.topBins.map(fmt).join(' • ')}</b></div>`
                : ''
            }
            ${
              d.dealType === 'ASTA' && d.maxSafeBid > 0
                ? `<div style="font-size:11px;color:#fbbf24;font-weight:800;margin:-2px 0 7px;text-align:center;background:rgba(251,191,36,0.1);padding:3px 6px;border-radius:6px;">${t('maxBidWarn')}: ≤ ${fmt(d.maxSafeBid)}</div>`
                : ''
            }
            <div class="fcr-deal-actions">
              <button class="fcr-btn-sm" data-open-idx="${idx}">${t('btnOpen')}</button>
              ${d.dealType === 'ASTA' ? `<button class="fcr-btn-sm" data-watch-idx="${idx}">${t('btnWatch')}</button>` : ''}
              <button class="fcr-btn-sm dismiss" data-ban-idx="${idx}" title="24h">🚫</button>
              <button class="fcr-btn-sm dismiss" data-dismiss-idx="${idx}">✕</button>
            </div>
          </div>
        `;
      })
      .join('')}</div>`;

    els.body.querySelectorAll('[data-open-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const deal = deals[Number(btn.getAttribute('data-open-idx'))];
        if (deal) openCardInTransferMarket(deal);
      });
    });

    els.body.querySelectorAll('[data-watch-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const deal = deals[Number(btn.getAttribute('data-watch-idx'))];
        if (deal) watchTradeOnWebApp(deal, btn);
      });
    });

    els.body.querySelectorAll('[data-ban-idx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const deal = deals[Number(btn.getAttribute('data-ban-idx'))];
        if (!deal) return;
        if (!settings.blacklist) settings.blacklist = {};
        settings.blacklist[String(deal.defId)] = Date.now() + 24 * 60 * 60 * 1000;
        await saveSettings();
        deals = deals.filter((x) => x.defId !== deal.defId);
        addLog(`🚫 "${deal.name}" ignorato per 24 ore.`, 'warn');
        renderDeals();
        updatePillBadge();
      });
    });

    els.body.querySelectorAll('[data-dismiss-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        deals.splice(Number(btn.getAttribute('data-dismiss-idx')), 1);
        renderDeals();
        updatePillBadge();
      });
    });

    // Mantieni la posizione dello scroll quando arriva un aggiornamento
    if (prevScroll > 0) {
      els.body.scrollTop = prevScroll;
    }
  }

  function renderHistoryTab() {
    if (!els.body || activeTab !== 'history') return;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayTs = todayStart.getTime();

    const soldAll = tradeHistory.filter((h) => h.status === 'VENDUTO');
    const soldToday = soldAll.filter((h) => h.soldAt >= todayTs);
    const totalProfit = soldAll.reduce((s, h) => s + (h.netProfit || 0), 0);
    const todayProfit = soldToday.reduce((s, h) => s + (h.netProfit || 0), 0);
    const activeCount = tradeHistory.filter((h) => h.status !== 'VENDUTO').length;

    let html = `
      <div class="fcr-deal-grid" style="margin-bottom:10px;">
        <div>
          <div class="fcr-metric-label">${t('histToday')}</div>
          <div class="fcr-metric-val ${todayProfit >= 0 ? 'profit' : ''}" style="${todayProfit < 0 ? 'color:#f87171' : ''}">${todayProfit >= 0 ? '+' : ''}${fmt(todayProfit)}</div>
        </div>
        <div>
          <div class="fcr-metric-label">${t('histTotal')}</div>
          <div class="fcr-metric-val ${totalProfit >= 0 ? 'profit' : ''}" style="${totalProfit < 0 ? 'color:#f87171' : ''}">${totalProfit >= 0 ? '+' : ''}${fmt(totalProfit)}</div>
        </div>
        <div>
          <div class="fcr-metric-label">${t('histSoldActive')}</div>
          <div class="fcr-metric-val">${soldAll.length} / ${activeCount}</div>
        </div>
      </div>

      <div style="display:flex;gap:6px;margin-bottom:10px;">
        <button class="fcr-btn-sm" id="fcr-sync-hist">${t('histSyncBtn')}</button>
        <button class="fcr-btn-sm dismiss" id="fcr-clear-hist">${t('histResetBtn')}</button>
      </div>
    `;

    if (tradeHistory.length === 0) {
      html += `
        <div class="fcr-empty">
          📈 <b>${t('histEmptyTitle')}</b><br><br>
          ${t('histEmptyDesc')}
        </div>
      `;
    } else {
      html += tradeHistory
        .slice(0, 30)
        .map((h) => {
          const isSold = h.status === 'VENDUTO';
          const estNet = !isSold && h.listedPrice > 0 && h.boughtPrice > 0 ? Math.floor(h.listedPrice * 0.95) - h.boughtPrice : 0;
          const timeStr = new Date(isSold ? h.soldAt : h.boughtAt).toLocaleTimeString(getActiveLang(), { hour: '2-digit', minute: '2-digit' });
          return `
            <div class="fcr-deal" style="border-left-color:${isSold ? '#00f5a0' : '#38bdf8'};padding:8px 10px;">
              <div class="fcr-deal-top" style="margin-bottom:4px;">
                <div class="fcr-deal-name" style="font-size:12.5px;">${h.name} (${h.rating})</div>
                <div class="fcr-deal-tag" style="${!isSold ? 'background:rgba(56,189,248,0.18);color:#7dd3fc;' : ''}">${isSold ? t('histSold') : t('histListed')} • ${timeStr}</div>
              </div>
              <div class="fcr-deal-grid" style="margin-bottom:0;padding:5px 7px;">
                <div>
                  <div class="fcr-metric-label">${t('histPaid')}</div>
                  <div class="fcr-metric-val">${fmt(h.boughtPrice)}</div>
                </div>
                <div>
                  <div class="fcr-metric-label">${isSold ? t('histSoldAt') : t('histListedAt')}</div>
                  <div class="fcr-metric-val">${fmt(isSold ? h.soldPrice : h.listedPrice)}</div>
                </div>
                <div>
                  <div class="fcr-metric-label">${isSold ? t('histRealNet') : t('histEstNet')}</div>
                  <div class="fcr-metric-val ${(isSold ? h.netProfit : estNet) >= 0 ? 'profit' : ''}" style="${(isSold ? h.netProfit : estNet) < 0 ? 'color:#f87171' : ''}">
                    ${(isSold ? h.netProfit : estNet) >= 0 ? '+' : ''}${fmt(isSold ? h.netProfit : estNet)}
                  </div>
                </div>
              </div>
            </div>
          `;
        })
        .join('');
    }

    els.body.innerHTML = html;

    els.body.querySelector('#fcr-sync-hist').addEventListener('click', () => syncTradeHistory(true));
    els.body.querySelector('#fcr-clear-hist').addEventListener('click', async () => {
      tradeHistory = [];
      await saveHistory();
      renderHistoryTab();
      addLog('Storico acquisti resettato.', 'info');
    });
  }

  function renderFodderTab() {
    if (!els.body || activeTab !== 'fodder') return;
    const keys = [84, 85, 86, 87, 88, 89, 90, 'if'];

    const pulseKeys = [86, 87, 88, 89, 90, 'if'];
    const pulseBadges = pulseKeys
      .map((pk) => {
        const p = liveFodderPulse[pk];
        if (!p) return `<span style="background:rgba(255,255,255,0.06);padding:2px 6px;border-radius:4px;margin:2px;"><b>${String(pk).toUpperCase()}</b>: —</span>`;
        const trend = p.pct <= -5 ? ` <span style="color:#00f5a0;">📉${p.pct}%</span>` : p.pct >= 5 ? ` <span style="color:#f87171;">📈+${p.pct}%</span>` : '';
        return `<span style="background:rgba(56,189,248,0.14);color:#e2e8f0;padding:2px 6px;border-radius:4px;margin:2px;"><b>${String(pk).toUpperCase()}</b>: ${fmt(p.minBin)}${trend}</span>`;
      })
      .join('');

    const plat = getPlatformBadge();
    let html = `
      <div class="fcr-section-title" style="display:flex;justify-content:space-between;align-items:center;">
        <span>${t('fodderThermo')} (${plat})</span>
        <button class="fcr-icon-btn" id="fcr-scan-pulse" style="font-size:10.5px;padding:3px 7px;color:#00f5a0;border-color:rgba(0,245,160,0.4);">${t('fodderMeasureBtn')}</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;font-size:11px;background:rgba(0,0,0,0.32);padding:6px;border-radius:7px;margin-bottom:10px;">
        ${pulseBadges}
      </div>

      <div class="fcr-section-title" style="display:flex;justify-content:space-between;align-items:center;">
        <span>${t('fodderTitle')} (${plat})</span>
        <button class="fcr-icon-btn" id="fcr-apply-preset" style="font-size:10px;padding:2px 6px;">${t('fodderPresetBtn')}</button>
      </div>
      <div class="fcr-fodder-grid" style="color:#94a3b8;font-weight:700;margin-bottom:8px;">
        <div>OVR</div>
        <div style="text-align:right">${t('fodderMaxBuy')}</div>
        <div style="text-align:right">${t('fodderSell')}</div>
        <div style="text-align:right">${t('fodderNet')}</div>
      </div>
    `;

    for (const k of keys) {
      const cfg = settings.fodder[k];
      const net = Math.floor(cfg.targetSell * 0.95) - cfg.maxBid;
      const w = waveStatus[k];
      const waveBadge = w && (w.auctions >= 3 || w.bins >= 2) ? ' 🔥' : '';

      html += `
        <div class="fcr-fodder-grid">
          <div style="font-weight:800;color:#f8fafc">${String(k).toUpperCase()}${waveBadge}</div>
          <input type="number" data-fodder-key="${k}" data-fodder-field="maxBid" value="${cfg.maxBid}" step="100" />
          <input type="number" data-fodder-key="${k}" data-fodder-field="targetSell" value="${cfg.targetSell}" step="100" />
          <div style="text-align:right;font-weight:800;color:${net > 0 ? '#00f5a0' : '#f87171'}">+${fmt(net)}</div>
        </div>
      `;
    }

    html += `
      <div style="margin-top:10px;">
        <button class="fcr-btn-primary" id="fcr-save-fodder">${t('fodderSaveBtn')}</button>
      </div>
    `;

    els.body.innerHTML = html;

    els.body.querySelector('#fcr-scan-pulse')?.addEventListener('click', () => scanFodderThermometer());
    els.body.querySelector('#fcr-apply-preset')?.addEventListener('click', async () => {
      const p = getActivePlatform();
      settings.fodder = JSON.parse(JSON.stringify(FODDER_PRESETS[p] || FODDER_PRESETS.console));
      await saveSettings();
      addLog(`⚡ Preset Fodder ${p.toUpperCase()} applied!`, 'good');
      renderFodderTab();
    });

    els.body.querySelector('#fcr-save-fodder').addEventListener('click', async () => {
      els.body.querySelectorAll('[data-fodder-key]').forEach((inp) => {
        const k = inp.getAttribute('data-fodder-key');
        const field = inp.getAttribute('data-fodder-field');
        const val = parseInt(inp.value, 10);
        if (!isNaN(val) && val > 0) {
          settings.fodder[k][field] = val;
        }
      });
      await saveSettings();
      addLog(t('msgFodderSaved'), 'good');
      renderFodderTab();
    });
  }

  function renderSettingsTab() {
    if (!els.body || activeTab !== 'settings') return;

    els.body.innerHTML = `
      <div class="fcr-section-title">${t('secPlatformLang')}</div>
      <div class="fcr-row">
        <span>${t('lblLanguage')}</span>
        <select class="fcr-input wide" style="width:180px" id="s-lang">
          <option value="auto" ${(!settings.language || settings.language === 'auto') ? 'selected' : ''}>🌐 Auto (${getActiveLang().toUpperCase()})</option>
          <option value="en" ${settings.language === 'en' ? 'selected' : ''}>🇬🇧 English</option>
          <option value="it" ${settings.language === 'it' ? 'selected' : ''}>🇮🇹 Italiano</option>
          <option value="es" ${settings.language === 'es' ? 'selected' : ''}>🇪🇸 Español</option>
          <option value="fr" ${settings.language === 'fr' ? 'selected' : ''}>🇫🇷 Français</option>
          <option value="de" ${settings.language === 'de' ? 'selected' : ''}>🇩🇪 Deutsch</option>
        </select>
      </div>
      <div class="fcr-row">
        <span>${t('lblPlatform')}</span>
        <select class="fcr-input wide" style="width:180px" id="s-platform">
          <option value="auto" ${(!settings.platform || settings.platform === 'auto') ? 'selected' : ''}>${t('platAuto')}</option>
          <option value="pc" ${settings.platform === 'pc' ? 'selected' : ''}>${t('platPc')}</option>
          <option value="console" ${settings.platform === 'console' ? 'selected' : ''}>${t('platConsole')}</option>
        </select>
      </div>

      <div class="fcr-section-title">${t('secCategories')}</div>
      <div class="fcr-row">
        <label class="fcr-check"><input type="checkbox" id="s-icons" ${settings.scanIcons ? 'checked' : ''}/> ${t('catIcons')}</label>
        <label class="fcr-check"><input type="checkbox" id="s-heroes" ${settings.scanHeroes ? 'checked' : ''}/> ${t('catHeroes')}</label>
        <label class="fcr-check"><input type="checkbox" id="s-specials" ${settings.scanSpecials ? 'checked' : ''}/> ${t('catSpecials')}</label>
      </div>
      <div class="fcr-row">
        <label class="fcr-check"><input type="checkbox" id="s-meta" ${settings.scanMetaGold ? 'checked' : ''}/> ${t('catMeta')}</label>
        <label class="fcr-check"><input type="checkbox" id="s-fodder" ${settings.scanFodder ? 'checked' : ''}/> ${t('catFodder')}</label>
        <label class="fcr-check"><input type="checkbox" id="s-totw" ${settings.scanTotw ? 'checked' : ''}/> ${t('catTotw')}</label>
      </div>

      <div class="fcr-section-title">${t('secFilters')} (${getPlatformBadge()})</div>
      <div class="fcr-row">
        <label class="fcr-check"><input type="checkbox" id="s-autoBudget" ${settings.autoBudget ? 'checked' : ''}/> ${t('lblAutoBudget')}</label>
        <span style="font-size:11px;color:#00f5a0;font-weight:700;">💰 ${fmt(getUserCoins())}</span>
      </div>
      <div class="fcr-row">
        <span>${t('lblMaxBudgetPct')}</span>
        <input class="fcr-input" type="number" id="s-maxBudgetPct" value="${settings.maxBudgetPct || 100}" min="10" max="100" step="5" />
      </div>
      <div class="fcr-row">
        <span>${t('lblMinVal')}</span>
        <input class="fcr-input" type="number" id="s-minVal" value="${settings.minCardValue}" step="5000" />
      </div>
      <div class="fcr-row">
        <span>${t('lblMinProf')}</span>
        <input class="fcr-input" type="number" id="s-minProf" value="${settings.minNetProfit}" step="1000" />
      </div>
      <div class="fcr-row">
        <span>${t('lblMinDisc')}</span>
        <input class="fcr-input" type="number" id="s-minDisc" value="${settings.minDiscountPct}" step="1" />
      </div>
      <div class="fcr-row">
        <span>${t('lblMinSupply')}</span>
        <input class="fcr-input" type="number" id="s-minSupply" value="${settings.minSupply ?? 2}" min="1" max="20" step="1" />
      </div>
      <div class="fcr-row">
        <label class="fcr-check"><input type="checkbox" id="s-bin59" ${settings.enableBinSnipes ? 'checked' : ''}/> ${t('lblBin59')}</label>
        <label class="fcr-check"><input type="checkbox" id="s-rare" ${settings.enableRareCards ? 'checked' : ''}/> ${t('lblRare')}</label>
      </div>
      <div class="fcr-row">
        <label class="fcr-check"><input type="checkbox" id="s-onlyStable" ${settings.onlyStablePrices ? 'checked' : ''}/> ${t('lblOnlyStable')}</label>
        <button class="fcr-icon-btn" id="fcr-clear-ban" style="font-size:10px;padding:2px 6px;">${t('lblIgnored')} (${Object.keys(settings.blacklist || {}).length})</button>
      </div>
      <div class="fcr-row">
        <label class="fcr-check"><input type="checkbox" id="s-ignoreHolo" ${settings.ignoreHolo !== false ? 'checked' : ''}/> ${t('lblIgnoreHolo')}</label>
      </div>
      <div class="fcr-row">
        <span>${t('lblExpires')}</span>
        <div style="display:flex;gap:4px;">
          <input class="fcr-input" style="width:60px" type="number" id="s-minExp" value="${settings.minExpiresSec}" />
          <input class="fcr-input" style="width:60px" type="number" id="s-maxExp" value="${settings.maxExpiresSec}" />
        </div>
      </div>

      <div class="fcr-section-title">${t('secAlerts')}</div>
      <div class="fcr-row">
        <label class="fcr-check"><input type="checkbox" id="s-sound" ${settings.soundEnabled ? 'checked' : ''}/> ${t('lblSound')}</label>
        <label class="fcr-check"><input type="checkbox" id="s-desk" ${settings.desktopNotify ? 'checked' : ''}/> ${t('lblDesktop')}</label>
        <label class="fcr-check"><input type="checkbox" id="s-tg" ${settings.telegramEnabled ? 'checked' : ''}/> ${t('lblTelegram')}</label>
      </div>
      <div class="fcr-row">
        <span>${t('lblSpeed')}</span>
        <select class="fcr-input wide" style="width:170px" id="s-speed">
          <option value="safe" ${settings.speedMode === 'safe' ? 'selected' : ''}>${t('speedSafe')}</option>
          <option value="balanced" ${(!settings.speedMode || settings.speedMode === 'balanced') ? 'selected' : ''}>${t('speedBalanced')}</option>
          <option value="turbo" ${settings.speedMode === 'turbo' ? 'selected' : ''}>${t('speedTurbo')}</option>
        </select>
      </div>
      <div class="fcr-row">
        <span>${t('lblPause')}</span>
        <input class="fcr-input" type="number" id="s-pause" value="${settings.cyclePauseSec}" step="1" />
      </div>
      <div class="fcr-row">
        <span>${t('lblTgToken')}</span>
        <input class="fcr-input wide" type="password" id="s-tgToken" placeholder="123456:ABC-DEF..." value="${settings.telegramToken || ''}" />
      </div>
      <div class="fcr-row">
        <span>${t('lblTgChat')}</span>
        <input class="fcr-input wide" type="text" id="s-tgChat" placeholder="123456789" value="${settings.telegramChatId || ''}" />
      </div>

      <div class="fcr-section-title" style="display:flex;justify-content:space-between;align-items:center;">
        <span>${t('secPromos')} (${(settings.livePromoIds || []).length})</span>
        <button class="fcr-icon-btn" id="fcr-reset-promos" style="font-size:10px;padding:2px 6px;">Reset</button>
      </div>
      <div style="font-size:11px;color:#94a3b8;background:rgba(0,0,0,0.3);padding:6px 8px;border-radius:6px;line-height:1.45;max-height:60px;overflow-y:auto;">
        ${
          (settings.livePromoIds || []).length > 0
            ? settings.livePromoIds.map((id) => `<span style="display:inline-block;background:rgba(0,245,160,0.14);color:#00f5a0;padding:1px 6px;border-radius:4px;margin:2px 3px 2px 0;font-weight:700;">${getCardTypeName(id)}</span>`).join('')
            : t('promosEmpty')
        }
      </div>

      <div style="margin-top:10px;display:flex;gap:6px;">
        <button class="fcr-btn-primary" id="fcr-save-settings">${t('btnSaveSettings')}</button>
        <button class="fcr-btn-sm dismiss" id="fcr-test-sound">${t('btnTest')}</button>
      </div>
    `;

    els.body.querySelector('#fcr-clear-ban')?.addEventListener('click', async () => {
      settings.blacklist = {};
      await saveSettings();
      addLog('✅ Lista giocatori ignorati svuotata.', 'info');
      renderSettingsTab();
    });

    els.body.querySelector('#fcr-reset-promos')?.addEventListener('click', async () => {
      settings.livePromoIds = [];
      emptyPromoCache.clear();
      await saveSettings();
      addLog('🔄 Lista Promo LIVE resettata: le riscoprirà da zero.', 'info');
      renderSettingsTab();
    });

    els.body.querySelector('#fcr-test-sound').addEventListener('click', () => {
      playAlertSound(true);
      if (settings.telegramEnabled) {
        sendTelegramAlert('✅ <b>Test FC 27 Chrome Radar Pro</b>: collegamento Telegram attivo!');
      }
    });

    els.body.querySelector('#fcr-save-settings').addEventListener('click', async () => {
      settings.language = els.body.querySelector('#s-lang')?.value || 'auto';
      settings.platform = els.body.querySelector('#s-platform')?.value || 'auto';
      settings.scanIcons = els.body.querySelector('#s-icons').checked;
      settings.scanHeroes = els.body.querySelector('#s-heroes').checked;
      settings.scanSpecials = els.body.querySelector('#s-specials').checked;
      settings.scanMetaGold = els.body.querySelector('#s-meta').checked;
      settings.scanFodder = els.body.querySelector('#s-fodder').checked;
      settings.scanTotw = els.body.querySelector('#s-totw').checked;

      settings.autoBudget = els.body.querySelector('#s-autoBudget').checked;
      settings.maxBudgetPct = Math.max(10, Math.min(100, parseInt(els.body.querySelector('#s-maxBudgetPct').value, 10) || 100));
      const parsedMinVal = parseInt(els.body.querySelector('#s-minVal').value, 10);
      settings.minCardValue = isNaN(parsedMinVal) ? 0 : Math.max(0, parsedMinVal);
      settings.minNetProfit = Math.max(2000, parseInt(els.body.querySelector('#s-minProf').value, 10) || 12000);
      settings.minDiscountPct = Math.max(5, parseInt(els.body.querySelector('#s-minDisc').value, 10) || 15);
      settings.minSupply = Math.max(1, parseInt(els.body.querySelector('#s-minSupply').value, 10) || 1);
      settings.enableBinSnipes = Boolean(els.body.querySelector('#s-bin59')?.checked);
      settings.enableRareCards = Boolean(els.body.querySelector('#s-rare')?.checked);
      settings.onlyStablePrices = Boolean(els.body.querySelector('#s-onlyStable')?.checked);
      settings.ignoreHolo = Boolean(els.body.querySelector('#s-ignoreHolo')?.checked);
      settings.minExpiresSec = Math.max(20, parseInt(els.body.querySelector('#s-minExp').value, 10) || 60);
      settings.maxExpiresSec = Math.max(120, parseInt(els.body.querySelector('#s-maxExp').value, 10) || 420);

      settings.soundEnabled = els.body.querySelector('#s-sound').checked;
      settings.desktopNotify = els.body.querySelector('#s-desk').checked;
      settings.telegramEnabled = els.body.querySelector('#s-tg').checked;
      settings.speedMode = els.body.querySelector('#s-speed').value || 'balanced';
      settings.cyclePauseSec = Math.max(3, parseInt(els.body.querySelector('#s-pause').value, 10) || 8);
      settings.telegramToken = (els.body.querySelector('#s-tgToken')?.value || '').trim();
      settings.telegramChatId = els.body.querySelector('#s-tgChat').value.trim();

      await saveSettings();
      refreshStaticLabels();
      renderSettingsTab();
      addLog(t('msgSettingsSaved'), 'good');
    });
  }

  function switchTab(tab) {
    activeTab = tab;
    els.tabs.forEach((t) => {
      t.classList.toggle('active', t.getAttribute('data-tab') === tab);
    });
    if (tab === 'deals') renderDeals();
    else if (tab === 'history') renderHistoryTab();
    else if (tab === 'fodder') renderFodderTab();
    else renderSettingsTab();
  }

  function clampToViewport(rootEl) {
    const rect = rootEl.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 12);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 12);
    if (rect.right > window.innerWidth - 8 || rect.left < 8 || rect.bottom > window.innerHeight - 8 || rect.top < 8) {
      rootEl.style.right = 'auto';
      rootEl.style.bottom = 'auto';
      rootEl.style.left = `${Math.max(8, Math.min(maxLeft, rect.left))}px`;
      rootEl.style.top = `${Math.max(8, Math.min(maxTop, rect.top))}px`;
    }
  }

  function makeDraggable(rootEl, handleEl) {
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    handleEl.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      dragging = true;
      const rect = rootEl.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      rootEl.style.right = 'auto';
      rootEl.style.bottom = 'auto';
      rootEl.style.left = `${rect.left}px`;
      rootEl.style.top = `${rect.top}px`;
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const rect = rootEl.getBoundingClientRect();
      const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
      const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
      rootEl.style.left = `${Math.max(8, Math.min(maxLeft, e.clientX - offsetX))}px`;
      rootEl.style.top = `${Math.max(8, Math.min(maxTop, e.clientY - offsetY))}px`;
    });

    window.addEventListener('mouseup', () => {
      dragging = false;
    });

    window.addEventListener('resize', () => clampToViewport(rootEl));
  }

  function mountUI() {
    if (document.getElementById('fcr-root')) return;

    const root = document.createElement('div');
    root.id = 'fcr-root';
    const plat = getPlatformBadge();
    root.innerHTML = `
      <div id="fcr-pill" title="${t('appTitle')}">
        <span class="fcr-dot" id="fcr-pill-dot"></span>
        <span id="fcr-pill-title">${t('pillLabel')} ${plat}</span>
        <span class="fcr-badge-count" id="fcr-pill-badge" style="display:none">0</span>
      </div>

      <div id="fcr-panel">
        <div class="fcr-header" id="fcr-drag-handle">
          <div class="fcr-title">
            <span class="fcr-dot" id="fcr-panel-dot"></span>
            <span id="fcr-panel-title">${t('appTitle')} • ${plat}</span>
          </div>
          <div class="fcr-header-actions">
            <button class="fcr-icon-btn" id="fcr-expand-btn" title="Expand / Collapse">⤢</button>
            <button class="fcr-icon-btn" id="fcr-clear-btn" title="Clear">🗑</button>
            <button class="fcr-icon-btn" id="fcr-close-btn" title="Minimize">—</button>
          </div>
        </div>

        <div class="fcr-controls">
          <button class="fcr-btn-primary" id="fcr-toggle-btn">${t('startBtn')}</button>
          <div class="fcr-stat-box">
            <div id="fcr-stat-status">${t('statusReady')}</div>
            <div id="fcr-stat-rpm">0 req/min</div>
          </div>
        </div>

        <div class="fcr-tabs">
          <div class="fcr-tab active" data-tab="deals">${t('tabDeals')}</div>
          <div class="fcr-tab" data-tab="history">${t('tabHistory')}</div>
          <div class="fcr-tab" data-tab="fodder">${t('tabFodder')}</div>
          <div class="fcr-tab" data-tab="settings">${t('tabSettings')}</div>
        </div>

        <div class="fcr-body" id="fcr-body"></div>
        <div class="fcr-log" id="fcr-log"></div>
      </div>
    `;

    document.body.appendChild(root);

    els = {
      root,
      pill: root.querySelector('#fcr-pill'),
      pillDot: root.querySelector('#fcr-pill-dot'),
      pillBadge: root.querySelector('#fcr-pill-badge'),
      panel: root.querySelector('#fcr-panel'),
      panelDot: root.querySelector('#fcr-panel-dot'),
      toggleBtn: root.querySelector('#fcr-toggle-btn'),
      expandBtn: root.querySelector('#fcr-expand-btn'),
      closeBtn: root.querySelector('#fcr-close-btn'),
      clearBtn: root.querySelector('#fcr-clear-btn'),
      statStatus: root.querySelector('#fcr-stat-status'),
      statRpm: root.querySelector('#fcr-stat-rpm'),
      body: root.querySelector('#fcr-body'),
      logBox: root.querySelector('#fcr-log'),
      tabs: Array.from(root.querySelectorAll('.fcr-tab')),
      dragHandle: root.querySelector('#fcr-drag-handle')
    };

    els.pill.addEventListener('click', () => {
      els.pill.style.display = 'none';
      els.panel.classList.add('open');
      switchTab(activeTab);
      requestAnimationFrame(() => clampToViewport(root));
    });

    els.expandBtn.addEventListener('click', () => {
      const expanded = els.panel.classList.toggle('expanded');
      els.expandBtn.textContent = expanded ? '⤡' : '⤢';
      // Riancora sempre in basso a destra così non sborda mai fuori dallo schermo
      root.style.left = 'auto';
      root.style.top = 'auto';
      root.style.right = '18px';
      root.style.bottom = '18px';
    });

    els.closeBtn.addEventListener('click', () => {
      els.panel.classList.remove('open');
      els.pill.style.display = 'flex';
    });

    els.clearBtn.addEventListener('click', () => {
      deals = [];
      renderDeals();
      updatePillBadge();
      addLog('Lista occasioni pulita.', 'info');
    });

    els.toggleBtn.addEventListener('click', () => {
      if (isRunning) stopScanner('idle', 'Fermato');
      else startScanner();
    });

    els.tabs.forEach((t) => {
      t.addEventListener('click', () => switchTab(t.getAttribute('data-tab')));
    });

    // Forza lo scorrimento fluido con rotellina mouse anche se la Web App EA intercetta l'evento wheel
    [els.body, els.logBox].forEach((scroller) => {
      scroller.addEventListener(
        'wheel',
        (e) => {
          e.stopPropagation();
          if (scroller.scrollHeight > scroller.clientHeight) {
            scroller.scrollTop += e.deltaY;
            e.preventDefault();
          }
        },
        { passive: false }
      );
    });

    window.addEventListener('resize', () => {
      if (els.panel.classList.contains('open')) clampToViewport(root);
    });

    makeDraggable(root, els.dragHandle);
    renderDeals();
    addLog('Estensione pronta. Accedi alla Web App e premi Avvia!', 'info');

    // Aggiorna i countdown ogni secondo e RIMUOVE SUBITO le aste scadute e i BIN scaduti!
    setInterval(() => {
      updateStatsUI();
      const now = Date.now();
      const before = deals.length;
      deals = deals.filter((d) => {
        if (d.dealType === 'BIN') return now - d.foundAt < 90 * 1000;
        if (d.dealType === 'RARA') return now - d.foundAt < 180 * 1000;
        return d.expiresAt > now;
      });
      if (deals.length !== before) {
        if (activeTab === 'deals' && els.panel.classList.contains('open')) renderDeals();
        updatePillBadge();
        return;
      }

      if (activeTab === 'deals' && deals.length > 0 && els.panel.classList.contains('open')) {
        els.body.querySelectorAll('.fcr-countdown').forEach((el) => {
          const type = el.getAttribute('data-type');
          if (type === 'BIN' || type === 'RARA') return;
          const exp = Number(el.getAttribute('data-exp') || 0);
          const secLeft = Math.max(0, Math.floor((exp - now) / 1000));
          el.textContent = `${Math.floor(secLeft / 60)}m ${String(secLeft % 60).padStart(2, '0')}s`;
        });
      }
      updatePillBadge();
    }, 1000);
  }

  // Avvio
  (async function init() {
    await loadSettings();
    await loadHistory();
    restoreDealsFromSession();
    if (document.body) mountUI();
    else window.addEventListener('DOMContentLoaded', mountUI);

    // Verifica LIVE ogni 15s lo stato reale di TUTTE le carte in lista con 1 sola chiamata batch EA (/trade/status)!
    // Rimuove istantaneamente carte comprate col Compra Ora, aste scadute o aste rilanciate oltre la soglia di profitto!
    async function verifyActiveDealsLive() {
      if (deals.length === 0 || !isWebAppReady()) return;
      const token =
        capturedUtSid ||
        window.services?.Authentication?.sessionUtas?.token ||
        window.services?.User?.getUser?.()?.sessionId ||
        '';
      if (!token) return;

      const ids = deals.map((d) => d.tradeId).filter(Boolean).slice(0, 20);
      if (ids.length === 0) return;

      try {
        const resp = await fetch(`${capturedUtasBase}/trade/status?tradeIds=${ids.join(',')}`, {
          method: 'GET',
          headers: { 'X-UT-SID': token }
        });
        if (!resp.ok) return;
        const data = await resp.json();
        const infos = Array.isArray(data?.auctionInfo) ? data.auctionInfo : [];
        if (infos.length === 0) return;

        const infoMap = new Map(infos.map((a) => [String(a.tradeIdStr || a.tradeId), a]));
        const now = Date.now();
        let changed = false;

        deals = deals.filter((d) => {
          const info = infoMap.get(String(d.tradeId));
          if (!info) {
            changed = true;
            addLog(`💨 "${d.name}" non più sul mercato (rimossa).`, 'info');
            return false;
          }
          // Carta già venduta (Compra Ora bruciato) o asta chiusa/scaduta -> RIMUOVI SUBITO!
          if (info.tradeState === 'closed' || (info.tradeState && info.tradeState !== 'active') || info.expires <= 0) {
            changed = true;
            addLog(`💨 "${d.name}" venduta o scaduta (rimossa).`, 'info');
            return false;
          }
          // Aggiorna scadenza e offerta corrente in tempo reale!
          d.expiresAt = now + info.expires * 1000;
          if (d.dealType === 'ASTA') {
            const liveBid = info.currentBid || info.startingBid || d.entryPrice;
            if (liveBid !== d.entryPrice) {
              d.entryPrice = liveBid;
              d.netProfit = Math.floor(d.realFloor * 0.95) - liveBid;
              d.discountPct = Math.round(((d.realFloor - liveBid) / d.realFloor) * 100);
              changed = true;
              // Se qualcuno l'ha rilanciata oltre il guadagno minimo configurato -> RIMUOVI SUBITO!
              if (d.netProfit < settings.minNetProfit) {
                addLog(`📈 "${d.name}" rilanciata a ${fmt(liveBid)} cr (fuori profitto, rimossa).`, 'info');
                return false;
              }
            }
          }
          return true;
        });

        if (changed) {
          if (activeTab === 'deals' && els.panel.classList.contains('open')) renderDeals();
          updatePillBadge();
        }
      } catch (e) {}
    }

    // Sincronizza automaticamente Lista Trasferimenti e Aste Vinte dopo 8s e poi ogni 60s
    setTimeout(() => syncTradeHistory(false), 8000);
    setInterval(() => syncTradeHistory(false), 60000);
    setInterval(() => verifyActiveDealsLive(), 8000);

    // Auto-resume after F5 page reload if the radar was actively running in this tab
    try {
      if (sessionStorage.getItem('fcrAutoResume') === '1') {
        let tries = 0;
        const waitTimer = setInterval(() => {
          tries++;
          if (tries > 40 || sessionStorage.getItem('fcrAutoResume') !== '1') {
            clearInterval(waitTimer);
            return;
          }
          if (isWebAppReady() && !isRunning) {
            clearInterval(waitTimer);
            if (els.pill && els.panel && !els.panel.classList.contains('open')) {
              els.pill.style.display = 'none';
              els.panel.classList.add('open');
              switchTab(activeTab);
            }
            addLog('🔄 Auto-resumed after page reload!', 'good');
            startScanner();
          }
        }, 1500);
      }
    } catch (e) {}
  })();
})();
