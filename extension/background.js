// FC 27 Market Radar Pro - Cross-browser Background Worker (Chrome, Opera, Edge, Brave, Firefox)
const extApi = typeof browser !== 'undefined' ? browser : chrome;

extApi.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'FC_RADAR_LOAD_SETTINGS') {
    extApi.storage.local.get(['fcRadarSettings'], (res) => {
      sendResponse({ ok: true, settings: (res && res.fcRadarSettings) || null });
    });
    return true;
  }

  if (msg.type === 'FC_RADAR_SAVE_SETTINGS') {
    extApi.storage.local.set({ fcRadarSettings: msg.settings }, () => {
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg.type === 'FC_RADAR_LOAD_HISTORY') {
    extApi.storage.local.get(['fcRadarHistory'], (res) => {
      sendResponse({ ok: true, history: Array.isArray(res && res.fcRadarHistory) ? res.fcRadarHistory : [] });
    });
    return true;
  }

  if (msg.type === 'FC_RADAR_SAVE_HISTORY') {
    extApi.storage.local.set({ fcRadarHistory: msg.history || [] }, () => {
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg.type === 'FC_RADAR_NOTIFY') {
    const title = msg.title || 'FC 27 Market Radar Pro';
    const message = msg.message || '';
    try {
      extApi.notifications.create({
        type: 'basic',
        iconUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        title,
        message,
        priority: 2
      });
    } catch (e) {
      // Ignore notification errors
    }
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'FC_RADAR_TELEGRAM') {
    const { token, chatId, html } = msg;
    if (!token || !chatId || !html) {
      sendResponse({ ok: false, error: 'Missing token/chatId/html' });
      return true;
    }

    fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: html,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      })
    })
      .then((r) => r.json())
      .then((data) => sendResponse({ ok: Boolean(data && data.ok), data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));

    return true;
  }
});
