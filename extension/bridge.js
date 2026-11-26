// FC 27 Market Radar Pro - Cross-browser Isolated World Bridge (Chrome, Opera, Edge, Brave, Firefox)
const extApi = typeof browser !== 'undefined' ? browser : chrome;

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.channel !== 'FC_RADAR_TO_EXT') return;

  const { requestId, payload } = data;
  try {
    extApi.runtime.sendMessage(payload, (response) => {
      const err = extApi.runtime.lastError;
      window.postMessage(
        {
          channel: 'FC_RADAR_FROM_EXT',
          requestId,
          response: err ? { ok: false, error: err.message } : response
        },
        '*'
      );
    });
  } catch (e) {
    window.postMessage(
      {
        channel: 'FC_RADAR_FROM_EXT',
        requestId,
        response: { ok: false, error: e.message }
      },
      '*'
    );
  }
});
