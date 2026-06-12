/**
 * kie.ai proxy — keeps KIE_API_KEY server-side. The browser NEVER sees the key.
 *
 * One function, four actions (POST JSON body { action, ... }):
 *   - "upload"     : { base64Data, fileName }      -> { url }            (host a product image so kie.ai can read it)
 *   - "create"     : { model, input }              -> { taskId }         (submit a generation task)
 *   - "status"     : { taskId }                    -> { state, resultUrls, progress, failMsg, creditsConsumed }
 *   - "fetchImage" : { url }                        -> { dataUrl }       (pull a result image server-side; dodges CORS for re-hosting)
 *
 * Env var required (set in Netlify dashboard, never committed): KIE_API_KEY
 */

const KIE_API = 'https://api.kie.ai/api/v1';
const KIE_UPLOAD = 'https://kieai.redpandaai.co/api/file-base64-upload';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const KEY = process.env.KIE_API_KEY;
  if (!KEY) {
    return json(500, { error: 'KIE_API_KEY is not configured on the server.' });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { error: 'Invalid JSON body.' });
  }

  const auth = { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };

  try {
    switch (payload.action) {
      // ---- 1. Upload a product image, get a temporary public URL kie.ai can read ----
      case 'upload': {
        const { base64Data, fileName } = payload;
        if (!base64Data) return json(400, { error: 'Missing base64Data.' });
        const res = await fetch(KIE_UPLOAD, {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({
            base64Data,                       // accepts a data URL e.g. "data:image/png;base64,...."
            uploadPath: 'images/ad-creator',
            fileName: fileName || `product-${Date.now()}.png`,
          }),
        });
        const data = await res.json();
        const url = data?.data?.downloadUrl || data?.data?.fileUrl;
        if (!url) return json(502, { error: 'Upload failed', detail: data });
        return json(200, { url });
      }

      // ---- 2. Create a generation task ----
      case 'create': {
        const { model, input } = payload;
        if (!model || !input) return json(400, { error: 'Missing model or input.' });
        const res = await fetch(`${KIE_API}/jobs/createTask`, {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({ model, input }),
        });
        const data = await res.json();
        const taskId = data?.data?.taskId;
        if (!taskId) return json(502, { error: 'createTask failed', detail: data });
        return json(200, { taskId });
      }

      // ---- 3. Poll task status ----
      case 'status': {
        const { taskId } = payload;
        if (!taskId) return json(400, { error: 'Missing taskId.' });
        const res = await fetch(`${KIE_API}/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`, {
          headers: { Authorization: `Bearer ${KEY}` },
        });
        const data = await res.json();
        const d = data?.data || {};
        let resultUrls = [];
        if (d.resultJson) {
          try { resultUrls = JSON.parse(d.resultJson).resultUrls || []; } catch { /* ignore */ }
        }
        return json(200, {
          state: d.state || 'unknown',          // waiting | queuing | generating | success | fail
          progress: d.progress ?? 0,
          resultUrls,
          failMsg: d.failMsg || '',
          creditsConsumed: d.creditsConsumed ?? null,
        });
      }

      // ---- 4. Fetch a result image server-side (kie URLs expire in 24h; we re-host on save) ----
      case 'fetchImage': {
        const { url } = payload;
        if (!url) return json(400, { error: 'Missing url.' });
        const res = await fetch(url);
        if (!res.ok) return json(502, { error: `Could not fetch image (${res.status}).` });
        const mime = res.headers.get('content-type') || 'image/png';
        const buf = Buffer.from(await res.arrayBuffer());
        return json(200, { dataUrl: `data:${mime};base64,${buf.toString('base64')}` });
      }

      default:
        return json(400, { error: `Unknown action: ${payload.action}` });
    }
  } catch (err) {
    return json(500, { error: 'Proxy error', detail: String(err?.message || err) });
  }
};
