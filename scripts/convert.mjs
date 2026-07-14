#!/usr/bin/env node
/**
 * Convert an official Instagram data export into this site's content format.
 *
 * Usage:
 *   node scripts/convert.mjs                       # looks in ./instagram-export
 *   node scripts/convert.mjs ./path/to/export.zip  # a .zip (no need to unzip)
 *   node scripts/convert.mjs ./unzipped-export     # an already-unzipped folder
 *
 * Accepts EITHER format Instagram offers at download time — HTML or JSON — and
 * reads straight from the .zip, so you can just drop the download in
 * ./instagram-export/ and run `npm run convert`.
 *
 * What it does (all locally — the export never leaves your machine):
 *   1. Finds the posts data (media/posts_*.html or posts_*.json).
 *   2. Copies every photo into public/images/<year>/.
 *   3. Generates a 400px square thumbnail of each post's first photo (needs sharp).
 *   4. Writes src/data/posts.json, with an `images` array for carousels.
 *
 * Notes:
 *   - Instagram exports don't include reliable like counts, so likes default to 0.
 *     Set follower/following in src/data/site.json by hand.
 *   - Video items (reels/videos) are skipped; photos are kept.
 */

import { promises as fs } from 'node:fs';
import fss from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const INPUT = path.resolve(process.argv[2] ?? './instagram-export');
const IMAGES_DIR = path.join(ROOT, 'public', 'images');
const THUMBS_DIR = path.join(IMAGES_DIR, 'thumbs');
const OUT_JSON = path.join(ROOT, 'src', 'data', 'posts.json');
const THUMB_SIZE = 400;

// ---- Optional: fold in real like/comment counts -------------------------
async function mergeLikeCounts(posts) {
  // Look for a likes JSON (from the browser console snippet) next to the input.
  const stat = await fs.stat(INPUT).catch(() => null);
  const dir = stat && stat.isDirectory() ? INPUT : path.dirname(INPUT);
  let files = [];
  try { files = (await fs.readdir(dir)).filter((f) => f.toLowerCase().endsWith('.json')); } catch {}
  for (const f of files) {
    let arr;
    try { arr = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8')); } catch { continue; }
    if (!Array.isArray(arr) || !arr.length || !('likes' in arr[0]) || !('caption' in arr[0])) continue;
    const norm = (x) => (x || '').trim();
    const byCap = new Map();
    for (const l of arr) { const c = norm(l.caption); (byCap.get(c) || byCap.set(c, []).get(c)).push(l); }
    let n = 0;
    for (const post of posts) {
      const cands = byCap.get(norm(post.caption));
      if (!cands || !cands.length) continue;
      let best = cands[0];
      if (cands.length > 1) {
        const t = new Date(post.date).getTime();
        best = cands.reduce((a, b) => Math.abs(new Date(b.date) - t) < Math.abs(new Date(a.date) - t) ? b : a);
      }
      post.likes = best.likes ?? post.likes;
      if (best.comments != null) post.comments = best.comments;
      n++;
    }
    console.log(`  ✓ merged like counts from ${f} into ${n} posts`);
    return;
  }
}

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic']);
const ext = (n) => path.extname(n).toLowerCase();
const slugify = (s) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

let sharp = null;
try {
  sharp = (await import('sharp')).default;
} catch {
  console.warn('⚠  sharp not installed — skipping thumbnails (grid will use full images).');
}

// ---- Source reader: unify .zip and unzipped-folder access -----------------
async function makeReader(input) {
  const stat = await fs.stat(input).catch(() => null);
  if (!stat) throw new Error(`Not found: ${input}`);

  let zipPath = null;
  if (stat.isFile() && ext(input) === '.zip') {
    zipPath = input;
  } else if (stat.isDirectory()) {
    const zips = (await fs.readdir(input)).filter((f) => ext(f) === '.zip');
    if (zips.length === 1) zipPath = path.join(input, zips[0]);
    else if (zips.length > 1)
      throw new Error(`Multiple .zip files in ${input}; pass the one you want explicitly.`);
  }

  if (zipPath) {
    let AdmZip;
    try {
      AdmZip = (await import('adm-zip')).default;
    } catch {
      throw new Error("Reading a .zip needs the 'adm-zip' package. Run: npm install");
    }
    const zip = new AdmZip(zipPath);
    const entries = zip.getEntries().filter((e) => !e.isDirectory);
    const names = entries.map((e) => e.entryName);
    console.log(`Reading zip: ${zipPath}`);
    return { names, read: (n) => zip.getEntry(n).getData() };
  }

  // Unzipped folder: walk recursively, entry names use forward slashes.
  const names = [];
  const walk = (dir, base) => {
    for (const d of fss.readdirSync(dir, { withFileTypes: true })) {
      const rel = base ? `${base}/${d.name}` : d.name;
      if (d.isDirectory()) walk(path.join(dir, d.name), rel);
      else names.push(rel);
    }
  };
  walk(input, '');
  console.log(`Reading folder: ${input}`);
  return { names, read: (n) => fss.readFileSync(path.join(input, n)) };
}

// ---- HTML parsing ---------------------------------------------------------
const MONTHS = { jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11 };
function parseHtmlDate(s) {
  const m = s && s.match(/([A-Za-z]{3}) (\d{1,2}), (\d{4}) (\d{1,2}):(\d{2})\s*([ap])m/i);
  if (!m) return null;
  let hh = Number(m[4]) % 12;
  if (m[6].toLowerCase() === 'p') hh += 12;
  return new Date(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2]), hh, Number(m[5]));
}
function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
const stripTags = (s) => s.replace(/<[^>]+>/g, '');

function parseHtmlPosts(htmlStr) {
  const blocks = htmlStr.split('uiBoxWhite noborder').slice(1);
  const out = [];
  for (const b of blocks) {
    const hrefs = [...b.matchAll(/href="(media\/[^"]+)"/g)].map((m) => m[1]);
    const images = [...new Set(hrefs.filter((h) => IMAGE_EXT.has(ext(h))))];
    if (images.length === 0) continue; // video-only / no photos
    const capM = b.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
    const caption = capM ? decodeEntities(stripTags(capM[1])).trim() : '';
    const dates = [...b.matchAll(/([A-Za-z]{3} \d{1,2}, \d{4} \d{1,2}:\d{2}\s*[ap]m)/gi)];
    const date = parseHtmlDate(dates.length ? dates[dates.length - 1][1] : '');
    out.push({ caption, uris: images, date });
  }
  return out;
}

// ---- JSON parsing (alternative export format) -----------------------------
function parseJsonPosts(buffers) {
  const out = [];
  for (const buf of buffers) {
    const raw = JSON.parse(buf.toString('utf8'));
    const arr = Array.isArray(raw) ? raw : raw.media ?? [];
    for (const entry of arr) {
      const media = (entry.media ?? [entry]).filter((m) => m?.uri && IMAGE_EXT.has(ext(m.uri)));
      if (media.length === 0) continue;
      const ts = (entry.creation_timestamp ?? media[0].creation_timestamp ?? 0) * 1000;
      out.push({
        caption: entry.title ?? media[0].title ?? '',
        uris: media.map((m) => m.uri),
        date: ts ? new Date(ts) : new Date(),
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
async function run() {
  const reader = await makeReader(INPUT);
  await fs.mkdir(THUMBS_DIR, { recursive: true });

  const htmlFiles = reader.names.filter((n) => /media\/posts_\d+\.html$/i.test(n)).sort();
  const jsonFiles = reader.names
    .filter((n) => /posts_\d+\.json$/i.test(n) && !/comments|liked|saved/i.test(n))
    .sort();

  let parsed;
  if (jsonFiles.length) {
    console.log(`Found JSON export: ${jsonFiles.join(', ')}`);
    parsed = parseJsonPosts(jsonFiles.map((n) => reader.read(n)));
  } else if (htmlFiles.length) {
    console.log(`Found HTML export: ${htmlFiles.join(', ')}`);
    parsed = htmlFiles.flatMap((n) => parseHtmlPosts(reader.read(n).toString('utf8')));
  } else {
    throw new Error('No posts_*.html or posts_*.json found in the export.');
  }

  const posts = [];
  let videoItems = 0;
  for (const p of parsed) {
    const date = p.date ?? new Date();
    const year = String(date.getFullYear());
    const base = `${date.toISOString().slice(0, 10)}-${slugify(p.caption) || 'post'}`;
    const yearDir = path.join(IMAGES_DIR, year);
    await fs.mkdir(yearDir, { recursive: true });

    const images = [];
    let firstBuf = null;
    for (let i = 0; i < p.uris.length; i++) {
      let buf;
      try {
        buf = reader.read(p.uris[i]);
      } catch {
        console.warn(`⚠  Missing image in export: ${p.uris[i]}`);
        continue;
      }
      const filename = `${base}${p.uris.length > 1 ? `-${i + 1}` : ''}${ext(p.uris[i])}`;
      await fs.writeFile(path.join(yearDir, filename), buf);
      images.push(`/images/${year}/${filename}`);
      if (!firstBuf) firstBuf = buf;
    }
    if (images.length === 0) continue;

    let thumb = images[0];
    if (sharp && firstBuf) {
      const thumbName = `${base}.jpg`;
      try {
        await sharp(firstBuf)
          .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'cover' })
          .jpeg({ quality: 80 })
          .toFile(path.join(THUMBS_DIR, thumbName));
        thumb = `/images/thumbs/${thumbName}`;
      } catch {
        /* keep full image as thumb */
      }
    }

    const post = {
      id: base,
      image: images[0],
      thumb,
      caption: p.caption,
      date: date.toISOString(),
      likes: 0,
    };
    if (images.length > 1) post.images = images;
    posts.push(post);
  }

  // De-duplicate ids, newest first.
  const seen = new Set();
  for (const p of posts) {
    let id = p.id, n = 1;
    while (seen.has(id)) id = `${p.id}-${++n}`;
    p.id = id;
    seen.add(id);
  }
  posts.sort((a, b) => new Date(b.date) - new Date(a.date));

  await mergeLikeCounts(posts);

  await fs.writeFile(OUT_JSON, JSON.stringify(posts, null, 2) + '\n');
  console.log(`✓ Wrote ${posts.length} posts to ${path.relative(ROOT, OUT_JSON)}`);
  console.log('  Next: set followers/following in src/data/site.json, then `npm run build`.');
}

run().catch((err) => {
  console.error('✗ ' + err.message);
  process.exit(1);
});
