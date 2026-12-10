// A stand-in for the Airbreed portal (app.airbreed.dog) for the self-test and screenshots: NextAuth-style
// credentials sign-in with a session cookie, and GET /api/new-breeders?date=&source= (see docs/airbreed-phone-desk-sync.md).
import express from 'express';
import type { Server } from 'node:http';

let imgBase = "";
const EMAIL = 'qa@example.com';
const PASSWORD = 'secret-pass';

const pup = (base: string, i: number, breed: string, price: number, status = 'active') => ({
  source: 'lancaster', source_id: `${base}-${i}`, listing_slug: `x${base}${i}-${breed.toLowerCase().replace(/\s+/g, '-')}-litter-of-${3 + (i % 3)}-puppies-${base}-${i}`, listing_status: status,
  pet_name: ['Daisy', 'Max', 'Bella', 'Cooper', 'Luna', 'Teddy', 'Rosie', 'Milo'][i % 8], breed_name: breed, price_amount: String(price),
  profile_image_url: i % 3 === 1 ? `${imgBase}/img/${(i % 6) + 1}.svg` : `${imgBase}/blocked/${base}-${i}.png`, call_status: null, // most photos 403, like the real asset server
});

function breedersFor(source: string, date: string) {
  const lancaster = [
    { id: 101, source: 'lancaster', display_name: 'Amos Stoltzfus', lancaster_profile_url: 'https://www.lancasterpuppies.com/breeder/amos-stoltzfus', puppies_profile_url: null, phone_number: null, is_new: true, city: 'Gap', state_code: 'PA', state: 'Pennsylvania', new_listings: 6, active_listings: 9, breeds: ['Goldendoodle', 'Cavapoo'], min_price: '850', max_price: '1495', last_call_status: null, last_call_at: null, last_caller: null, samples: [0, 1, 2, 3, 4, 5].map((i) => pup('as', i, i % 2 ? 'Cavapoo' : 'Goldendoodle', 850 + i * 120)) },
    { id: 102, source: 'newlancaster', display_name: 'Sunny Acres Kennel', lancaster_profile_url: 'https://www.lancasterpuppies.com/breeder/sunny-acres', puppies_profile_url: null, phone_number: '+17175550142', is_new: true, city: 'Millersburg', state_code: 'OH', state: 'Ohio', new_listings: 3, active_listings: 3, breeds: ['French Bulldog'], min_price: '2200', max_price: '3000', last_call_status: 'no_answer', last_call_at: new Date(Date.now() - 3 * 3600_000).toISOString(), last_caller: 'Priya', samples: [0, 1, 2].map((i) => pup('sa', i, 'French Bulldog', 2200 + i * 400)) },
    { id: 103, source: 'lancaster', display_name: 'Eli King', lancaster_profile_url: 'https://www.lancasterpuppies.com/breeder/eli-king', puppies_profile_url: null, phone_number: null, is_new: false, city: 'Shipshewana', state_code: 'IN', state: 'Indiana', new_listings: 1, active_listings: 7, breeds: ['Labrador Retriever', 'Golden Retriever', 'Bernese Mountain Dog'], min_price: '600', max_price: '1200', last_call_status: 'interested', last_call_at: new Date(Date.now() - 26 * 3600_000).toISOString(), last_caller: 'Sam', samples: [pup('ek', 0, 'Labrador Retriever', 600)] },
    { id: 104, source: 'lancaster', display_name: 'Meadow View Puppies', lancaster_profile_url: 'https://www.lancasterpuppies.com/breeder/meadow-view', puppies_profile_url: null, phone_number: '+16105550199', is_new: false, city: 'Narvon', state_code: 'PA', state: 'Pennsylvania', new_listings: 2, active_listings: 4, breeds: ['Shih Tzu', 'Maltipoo'], min_price: '700', max_price: '950', last_call_status: null, last_call_at: null, last_caller: null, samples: [pup('mv', 0, 'Shih Tzu', 700), pup('mv', 1, 'Maltipoo', 950, 'sold')] },
  ];
  const puppies = [
    { id: 201, source: 'puppies', display_name: 'Lone Star Doodles', puppies_profile_url: 'https://www.puppies.com/breeders/lone-star', lancaster_profile_url: null, phone_number: null, is_new: true, city: 'Austin', state_code: 'TX', state: 'Texas', new_listings: 4, active_listings: 4, breeds: ['Bernedoodle'], min_price: '1800', max_price: '2500', last_call_status: null, last_call_at: null, last_caller: null, samples: [0, 1].map((i) => ({ ...pup('ls', i, 'Bernedoodle', 1800 + i * 700), source: 'puppies' })) },
  ];
  const breeders = source === 'puppies' ? puppies : source === 'all' ? [...lancaster, ...puppies] : lancaster;
  const days = Array.from({ length: 30 }, (_, k) => {
    const d = new Date(Date.parse(`${date}T00:00:00Z`) - k * 86400_000).toISOString().slice(0, 10);
    return { day: d, new_breeders: k === 0 ? breeders.filter((b) => b.is_new).length : (k * 7) % 13, new_listings: k === 0 ? breeders.reduce((n, b) => n + b.new_listings, 0) : (k * 31) % 90 };
  });
  return {
    date, source,
    summary: { new_breeders: breeders.filter((b) => b.is_new).length, updated_breeders: breeders.filter((b) => !b.is_new).length, new_listings: breeders.reduce((n, b) => n + b.new_listings, 0) },
    breeders: date === days[0].day ? breeders : breeders.slice(0, 1),
    days,
  };
}

export async function startMockAirbreed(port = 4492) {
  imgBase = `http://127.0.0.1:${port}`;
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  const sessions = new Set<string>();
  const queries: Record<string, string>[] = [];
  const cookie = (req: express.Request, name: string) =>
    (req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).find(([k]) => k === name)?.slice(1).join('=');
  const today = new Date().toISOString().slice(0, 10);

  app.get('/img/:n.svg', (req, res) => {
    const hues = [28, 200, 340, 120, 45, 265];
    const h = hues[(Number(req.params.n) - 1) % hues.length];
    res.type('image/svg+xml').send(`<svg xmlns="http://www.w3.org/2000/svg" width="92" height="92"><rect width="92" height="92" fill="hsl(${h},55%,82%)"/><circle cx="46" cy="50" r="22" fill="hsl(${h},45%,62%)"/><circle cx="30" cy="30" r="9" fill="hsl(${h},45%,55%)"/><circle cx="62" cy="30" r="9" fill="hsl(${h},45%,55%)"/></svg>`);
  });
  app.get('/api/auth/csrf', (_req, res) => {
    res.setHeader('Set-Cookie', 'next-auth.csrf-token=csrf123%7Chash; Path=/; HttpOnly; SameSite=Lax');
    res.json({ csrfToken: 'csrf123' });
  });
  app.post('/api/auth/callback/credentials', (req, res) => {
    const b = req.body ?? {};
    if (b.csrfToken !== 'csrf123' || !String(cookie(req, 'next-auth.csrf-token') ?? '').startsWith('csrf123')) return void res.status(403).json({ error: 'csrf' });
    if (b.email !== EMAIL || b.password !== PASSWORD) return void res.status(401).json({ url: '/login?error=CredentialsSignin' });
    const tok = `tok${Math.random().toString(36).slice(2)}`;
    sessions.add(tok);
    res.setHeader('Set-Cookie', `next-auth.session-token=${tok}; Path=/; HttpOnly; SameSite=Lax`);
    res.json({ url: b.callbackUrl });
  });
  app.get('/api/auth/session', (req, res) => {
    const tok = cookie(req, 'next-auth.session-token');
    res.json(tok && sessions.has(tok) ? { user: { name: 'QA Tester', email: EMAIL }, expires: new Date(Date.now() + 86400_000).toISOString() } : {});
  });
  app.get('/api/new-breeders', (req, res) => {
    const tok = cookie(req, 'next-auth.session-token');
    if (!tok || !sessions.has(tok)) return void res.status(401).json({ error: 'Unauthorized' });
    const q = { date: String(req.query.date ?? ''), source: String(req.query.source ?? '') };
    queries.push(q);
    res.json(breedersFor(q.source || 'puppies', q.date || today));
  });

  // the portal's listing search (GET /api/breeds): active listings only, full details, matched on breeder name too
  app.get('/api/breeds', (req, res) => {
    const tok = cookie(req, 'next-auth.session-token');
    if (!tok || !sessions.has(tok)) return void res.status(401).json({ error: 'Unauthorized' });
    const q = String(req.query.search ?? '').toLowerCase();
    queries.push({ path: 'breeds', search: q });
    const all = breedersFor('all', today).breeders;
    // a different breeder whose name also matches "amos" - must be left out by breeder id
    const decoy = { id: 999, display_name: 'Amos Stoltzfus Jr', samples: [pup('dj', 0, 'Beagle', 500)] };
    const breeds = [...all, decoy]
      .filter((b) => b.display_name.toLowerCase().includes(q))
      .flatMap((b) =>
        b.samples
          .filter((s) => s.listing_status === 'active')
          .map((s, i) => ({
            ...s, listing_title: `${s.pet_name} - ${s.breed_name} puppy`, pet_sex: i % 2 ? 'male' : 'female',
            birthdate: new Date(Date.now() - (8 + i) * 7 * 86400_000).toISOString().slice(0, 10),
            vaccinated: true, health_guarantee: i % 2 === 0, pedigree: i % 3 === 0 ? true : null, pickup_available: true, local_delivery_available: false,
            view_count: 40 + i * 13, like_count: i * 2, is_premium: i === 0, image_count: 3 + i,
            published_at: new Date(Date.now() - (i + 1) * 3600_000).toISOString(), breeders: { id: b.id, display_name: b.display_name },
          })),
      );
    res.json({ breeds, pagination: { currentPage: 1, totalPages: 1, totalCount: breeds.length, limit: 100 } });
  });

  return new Promise<{ url: string; email: string; password: string; queries: Record<string, string>[]; expireAll: () => void; close: () => void }>((resolve) => {
    const server: Server = app.listen(port, '127.0.0.1', () =>
      resolve({ url: `http://127.0.0.1:${port}`, email: EMAIL, password: PASSWORD, queries, expireAll: () => sessions.clear(), close: () => server.close() }),
    );
  });
}
