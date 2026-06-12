/**
 * Re-host a generated image (a temporary kie.ai URL) into Firebase Storage so campaign
 * history keeps working past kie.ai's ~24h URL expiry.
 */
import { ref, uploadString, getDownloadURL } from 'firebase/storage';
import { storage } from '../firebase';
import { fetchImageAsDataUrl } from './imageProvider';

/**
 * Pulls the image bytes through the proxy (server-side fetch = no CORS), then stores them
 * under campaigns/{userId}/... and returns a permanent download URL.
 */
export async function rehostImage(kieUrl: string, userId: string): Promise<string> {
  const dataUrl = await fetchImageAsDataUrl(kieUrl);
  const path = `campaigns/${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;
  const storageRef = ref(storage, path);
  await uploadString(storageRef, dataUrl, 'data_url');
  return getDownloadURL(storageRef);
}
