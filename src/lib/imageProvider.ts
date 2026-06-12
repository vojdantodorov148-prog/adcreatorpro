/**
 * imageProvider — thin adapter over the kie.ai flow, fronted by our Netlify proxy.
 *
 * Swap providers later by implementing the same shape; the UI only calls generateAd().
 *
 * Flow per image:
 *   uploadProductImages() once  ->  createTask  ->  poll until success  ->  result URL
 * The kie.ai key lives only in the Netlify function. The browser talks to /api/kie.
 */

const PROXY = '/.netlify/functions/kie';

export type AspectRatio = '1:1' | '9:16' | '4:5';
export type Resolution = '1K' | '2K' | '4K';

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch(PROXY, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || data?.detail || `Request failed (${res.status})`);
  return data as T;
}

/** Upload product images once; returns temporary public URLs for image_input. */
export async function uploadProductImages(dataUrls: string[]): Promise<string[]> {
  const urls: string[] = [];
  for (const dataUrl of dataUrls) {
    const { url } = await call<{ url: string }>({
      action: 'upload',
      base64Data: dataUrl,
      fileName: `product-${Date.now()}-${urls.length}.png`,
    });
    urls.push(url);
  }
  return urls;
}

interface GenerateArgs {
  model: string;
  prompt: string;
  imageUrls: string[];
  aspectRatio: AspectRatio;
  resolution: Resolution;
  onProgress?: (state: string, progress: number) => void;
}

/** Create a task and poll until it finishes. Returns the result image URL (kie CDN, ~24h life). */
export async function generateAd(args: GenerateArgs): Promise<string> {
  const input: Record<string, unknown> = {
    prompt: args.prompt,
    image_input: args.imageUrls,
    aspect_ratio: args.aspectRatio,
    resolution: args.resolution,
    output_format: 'png',
  };

  const { taskId } = await call<{ taskId: string }>({ action: 'create', model: args.model, input });

  // Exponential-ish backoff: 2s -> 3s -> 4s ... capped, time out after ~5 min.
  const start = Date.now();
  let delay = 2000;
  while (Date.now() - start < 5 * 60 * 1000) {
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay + 1000, 6000);

    const s = await call<{
      state: string;
      progress: number;
      resultUrls: string[];
      failMsg: string;
    }>({ action: 'status', taskId });

    args.onProgress?.(s.state, s.progress);

    if (s.state === 'success') {
      if (!s.resultUrls?.length) throw new Error('Task finished but returned no image.');
      return s.resultUrls[0];
    }
    if (s.state === 'fail') {
      throw new Error(s.failMsg || 'Generation failed.');
    }
  }
  throw new Error('Generation timed out after 5 minutes.');
}

/** Pull a result image's bytes through the proxy (server-side fetch, no CORS) as a data URL. */
export async function fetchImageAsDataUrl(url: string): Promise<string> {
  const { dataUrl } = await call<{ dataUrl: string }>({ action: 'fetchImage', url });
  return dataUrl;
}
