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
 *   2. Copies every photo AND video into public/images/<year>/, preserving the
 *      order they appear in a carousel.
 *   3. Generates a 400px square thumbnail for the grid. For a post whose first
 *      item is a video, the thumbnail is a frame grabbed with ffmpeg (falls back
 *      to a plain placeholder if ffmpeg isn't installed).
 *   4. Writes src/data/posts.json, with a `media` array (image/video items) for
 *      any multi-item or video post.
 *
 * Notes:
 *   - Instagram exports don't include reliable like counts, so likes default to 0.
 *     Set follower/following in src/data/site.json by hand.
 *   - Video posters use ffmpeg if it's on your PATH; otherwise videos still play
 *     (browsers show the first frame) and only the grid cover falls back.
 */

import { promises as fs } from 'node:fs';
import fss from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const INPUT = path.resolve(process.argv[2] ?? './instagram-export');
const IMAGES_DIR = path.join(ROOT, 'public', 'images');
const THUMBS_DIR = path.join(IMAGES_DIR, 'thumbs');
const OUT_JSON = path.join(ROOT, 'src', 'data', 'posts.json');
const THUMB_SIZE = 400;

// ---- Optional: fold in real like/comment counts -------------------------
async function mergeLikeCounts(posts) {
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
const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm']);
const ext = (n) => path.extname(n).toLowerCase();
const kindOf = (n) => (VIDEO_EXT.has(ext(n)) ? 'video' : IMAGE_EXT.has(ext(n)) ? 'image' : null);
const slugify = (s) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

let sharp = null;
try {
  sharp = (await import('sharp')).default;
} catch {
  console.warn('⚠  sharp not installed — skipping thumbnails (grid will use full images).');
}

// Grab a still frame from a video buffer using ffmpeg. Returns a JPEG buffer,
// or null if ffmpeg isn't available / fails.
let ffmpegWarned = false;
function videoFrame(buf) {
  const tmp = os.tmpdir();
  const inFile = path.join(tmp, `igv-${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`);
  const outFile = inFile.replace(/\.mp4$/, '.jpg');
  try {
    fss.writeFileSync(inFile, buf);
    execFileSync('ffmpeg', ['-y', '-ss', '0.5', '-i', inFile, '-frames:v', '1', '-q:v', '3', outFile], {
      stdio: 'ignore',
    });
    return fss.readFileSync(outFile);
  } catch {
    if (!ffmpegWarned) {
      console.warn('⚠  ffmpeg not found — video posts will use a placeholder cover. Install ffmpeg for frame grabs.');
      ffmpegWarned = true;
    }
    return null;
  } finally {
    try { fss.unlinkSync(inFile); } catch {}
    try { fss.unlinkSync(outFile); } catch {}
  }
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
    // keep first occurrence, in order, only real media (image or video)
    const uris = [];
    for (const h of hrefs) if (kindOf(h) && !uris.includes(h)) uris.push(h);
    if (uris.length === 0) continue;
    const capM = b.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
    const caption = capM ? decodeEntities(stripTags(capM[1])).trim() : '';
    const dates = [...b.matchAll(/([A-Za-z]{3} \d{1,2}, \d{4} \d{1,2}:\d{2}\s*[ap]m)/gi)];
    const date = parseHtmlDate(dates.length ? dates[dates.length - 1][1] : '');
    out.push({ caption, uris, date });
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
      const media = (entry.media ?? [entry]).filter((m) => m?.uri && kindOf(m.uri));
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
  let videoCount = 0;
  for (const p of parsed) {
    const date = p.date ?? new Date();
    const year = String(date.getFullYear());
    const base = `${date.toISOString().slice(0, 10)}-${slugify(p.caption) || 'post'}`;
    const yearDir = path.join(IMAGES_DIR, year);
    await fs.mkdir(yearDir, { recursive: true });

    const media = [];          // { src, type, poster? } in carousel order
    let coverBuf = null;       // image buffer used to build the square grid thumb
    for (let i = 0; i < p.uris.length; i++) {
      const uri = p.uris[i];
      const type = kindOf(uri);
      let buf;
      try {
        buf = reader.read(uri);
      } catch {
        console.warn(`⚠  Missing media in export: ${uri}`);
        continue;
      }
      const suffix = p.uris.length > 1 ? `-${i + 1}` : '';
      const filename = `${base}${suffix}${ext(uri)}`;
      const destPath = path.join(yearDir, filename);
      if (!fss.existsSync(destPath)) await fs.writeFile(destPath, buf);
      const src = `/images/${year}/${filename}`;

      if (type === 'video') {
        videoCount++;
        const item = { src, type: 'video' };
        const posterName = `${base}${suffix}-poster.jpg`;
        const posterPath = path.join(yearDir, posterName);
        if (fss.existsSync(posterPath)) {
          item.poster = `/images/${year}/${posterName}`;
          if (!coverBuf) coverBuf = fss.readFileSync(posterPath);
        } else {
          const frame = videoFrame(buf);
          if (frame) {
            let posterBuf = frame;
            if (sharp) {
              try { posterBuf = await sharp(frame).jpeg({ quality: 82 }).toBuffer(); } catch {}
            }
            await fs.writeFile(posterPath, posterBuf);
            item.poster = `/images/${year}/${posterName}`;
            if (!coverBuf) coverBuf = frame;
          }
        }
        media.push(item);
      } else {
        media.push({ src, type: 'image' });
        if (!coverBuf) coverBuf = buf;
      }
    }
    if (media.length === 0) continue;

    // Grid thumbnail: square crop of the cover (first image, or first video's frame).
    let thumb = media[0].poster ?? media[0].src;
    const thumbName = `${base}.jpg`;
    const thumbPath = path.join(THUMBS_DIR, thumbName);
    if (sharp && fss.existsSync(thumbPath)) {
      thumb = `/images/thumbs/${thumbName}`;
    } else if (sharp && coverBuf) {
      try {
        await sharp(coverBuf)
          .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'cover' })
          .jpeg({ quality: 80 })
          .toFile(thumbPath);
        thumb = `/images/thumbs/${thumbName}`;
      } catch { /* keep full image as thumb */ }
    } else if (sharp && !coverBuf) {
      // video-only post with no ffmpeg frame: dark placeholder cover
      try {
        await sharp({ create: { width: THUMB_SIZE, height: THUMB_SIZE, channels: 3, background: '#222' } })
          .jpeg({ quality: 70 })
          .toFile(thumbPath);
        thumb = `/images/thumbs/${thumbName}`;
      } catch {}
    }

    const hasVideo = media.some((m) => m.type === 'video');
    const post = {
      id: base,
      image: media[0].poster ?? media[0].src,
      thumb,
      caption: p.caption,
      date: date.toISOString(),
      likes: 0,
    };
    if (media.length > 1 || hasVideo) post.media = media;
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
  console.log(`✓ Wrote ${posts.length} posts (${videoCount} video items) to ${path.relative(ROOT, OUT_JSON)}`);
  console.log('  Next: `npm run merge-likes`, `npm run merge-comments`, then `npm run build`.');
}

run().catch((err) => {
  console.error('✗ ' + err.message);
  process.exit(1);
});
