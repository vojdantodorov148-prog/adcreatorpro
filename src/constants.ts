export interface AdStyle {
  id: string;
  name: string;
  description: string;
  promptSuffix: string;
  order?: number;
}

// Team member allowed to add/edit/delete shared ad styles.
// Must match the admin check in firestore.rules.
export const ADMIN_EMAIL = 'vojdantodorov148@gmail.com';

// kie.ai models. `nano-banana-pro` is confirmed from kie.ai docs (createTask example).
// The others are convenience options — confirm the exact slug in your kie.ai dashboard if a call 404s.
export const MODEL_OPTIONS: { id: string; label: string; note: string }[] = [
  { id: 'nano-banana-pro', label: 'Nano Banana Pro', note: 'Gemini 3 Pro · best text/Cyrillic · 4K' },
  { id: 'nano-banana-2', label: 'Nano Banana 2', note: 'Gemini 3.1 Flash · fast' },
  { id: 'nano-banana', label: 'Nano Banana', note: 'Gemini 2.5 Flash · cheapest' },
];

export const RESOLUTION_OPTIONS: { id: '1K' | '2K' | '4K'; label: string }[] = [
  { id: '1K', label: '1K' },
  { id: '2K', label: '2K' },
  { id: '4K', label: '4K' },
];

// Seeded into Firestore on first run (collection: adStyles). After that they live in the DB
// and are edited from the UI — changing this array does NOT change existing DB styles.
export const DEFAULT_AD_STYLES: AdStyle[] = [
  {
    id: 'product-offer',
    name: 'Product Offer',
    description: 'Focus on the product with a clear value proposition.',
    promptSuffix:
      'Create a high-end product offer ad. The product should be the hero, well-lit, with a professional studio background. Include a clear call to action space. Style: Commercial photography.',
  },
  {
    id: 'deal',
    name: 'Deal/Discount',
    description: 'Bold typography and urgency for a special offer.',
    promptSuffix:
      "Create a bold 'Deal' ad. Use vibrant colors, large typography for the discount, and a sense of urgency. The product should be integrated into a high-energy layout. Style: Graphic design, bold and punchy.",
  },
  {
    id: 'before-after',
    name: 'Before & After',
    description: 'Show the problem and the solution side-by-side.',
    promptSuffix:
      "Create a 'Before & After' comparison ad. Split the screen: one side shows the problem the product solves (muted colors), the other side shows the brilliant result after using the product (vibrant colors). Style: Informative and transformative.",
  },
  {
    id: 'features-benefits',
    name: 'Features & Benefits',
    description: 'Highlight key selling points with callouts.',
    promptSuffix:
      "Create a 'Features & Benefits' ad. Show the product with clean graphic callouts or labels pointing to its key parts. Style: Technical but accessible, clean infographic look.",
  },
  {
    id: 'cartoon',
    name: 'Cartoon/Illustrated',
    description: 'Playful and colorful hand-drawn style.',
    promptSuffix:
      'Create a playful cartoon/illustrated ad. Use bright colors, expressive characters, and a hand-drawn aesthetic. Style: Modern vector illustration or 3D cartoon style.',
  },
  {
    id: 'minimalist',
    name: 'Minimalist',
    description: 'Clean, elegant, and focused on simplicity.',
    promptSuffix:
      'Create a minimalist ad. Lots of negative space, elegant typography, and a single focused image of the product. Style: High-end luxury, clean and sophisticated.',
  },
  {
    id: 'lifestyle',
    name: 'Lifestyle',
    description: 'The product in a real-world context.',
    promptSuffix:
      'Create a lifestyle ad. Show the product being used by a happy person in a beautiful, real-world environment (e.g., a modern home, outdoors). Style: Candid, authentic lifestyle photography.',
  },
  {
    id: 'testimonial',
    name: 'Testimonial',
    description: 'Build trust with social proof.',
    promptSuffix:
      'Create a testimonial ad. The product is shown alongside a space for a quote or a 5-star rating. Style: Trustworthy, clean, editorial feel.',
  },
  {
    id: 'comparison',
    name: 'Comparison',
    description: 'Show why your product is better than the rest.',
    promptSuffix:
      "Create a comparison ad. Show the product next to a generic, blurred-out 'competitor' product, highlighting the superior quality or features of the main product. Style: Competitive and clear.",
  },
  {
    id: 'seasonal',
    name: 'Seasonal/Holiday',
    description: 'Themed for a specific season or event.',
    promptSuffix:
      'Create a seasonal ad. The product is styled with seasonal elements (e.g., summer vibes, winter snow, or holiday decorations) to make it feel timely. Style: Festive and atmospheric.',
  },
];
