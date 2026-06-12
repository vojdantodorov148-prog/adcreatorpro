/**
 * Shared ad styles, stored in Firestore (collection: adStyles).
 * Any signed-in team member can read; only the admin can write (enforced in firestore.rules).
 *
 * The UI is NEVER empty: if Firestore is empty, locked, or unreachable, we fall back to the
 * 10 bundled defaults so you can work immediately. Admin login persists them and unlocks editing.
 */
import {
  collection, doc, getDocs, setDoc, deleteDoc, query, orderBy, writeBatch, Timestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import { AdStyle, DEFAULT_AD_STYLES } from '../constants';

const COL = 'adStyles';

/** Load all styles. Seeds defaults once if empty (admin only). Always returns something usable. */
export async function loadAdStyles(canSeed: boolean): Promise<AdStyle[]> {
  try {
    const snap = await getDocs(query(collection(db, COL), orderBy('order', 'asc')));
    if (!snap.empty) return snap.docs.map((d) => d.data() as AdStyle);

    // Collection is empty. If we're the admin, try to seed the defaults into Firestore.
    if (canSeed) {
      try {
        await seedDefaults();
        const seeded = await getDocs(query(collection(db, COL), orderBy('order', 'asc')));
        if (!seeded.empty) return seeded.docs.map((d) => d.data() as AdStyle);
      } catch (e) {
        console.error('Seeding default styles failed (rules not deployed yet?):', e);
      }
    }
    // Empty and either not admin or seeding failed -> show bundled defaults so the UI works.
    return DEFAULT_AD_STYLES;
  } catch (e) {
    // Read denied (rules not deployed) or offline -> still show bundled defaults.
    console.error('Loading styles failed, using bundled defaults:', e);
    return DEFAULT_AD_STYLES;
  }
}

async function seedDefaults() {
  const batch = writeBatch(db);
  DEFAULT_AD_STYLES.forEach((s, i) => {
    batch.set(doc(db, COL, s.id), { ...s, order: i, createdAt: Timestamp.now() });
  });
  await batch.commit();
}

/** Create or update a style. */
export async function saveAdStyle(style: AdStyle): Promise<void> {
  await setDoc(doc(db, COL, style.id), {
    id: style.id,
    name: style.name,
    description: style.description,
    promptSuffix: style.promptSuffix,
    order: style.order ?? Date.now(),
    updatedAt: Timestamp.now(),
  }, { merge: true });
}

export async function deleteAdStyle(id: string): Promise<void> {
  await deleteDoc(doc(db, COL, id));
}

/** Turn a display name into a stable, unique-ish id. */
export function slugify(name: string): string {
  const base = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${base || 'style'}-${Math.random().toString(36).slice(2, 6)}`;
}
