#!/usr/bin/env node
/**
 * Fold real like/comment counts into src/data/posts.json.
 *
 * Usage:  node scripts/merge-likes.mjs [path-to-likes.json]
 * Default likes file: ./instagram-export/ig-likes.json
 *
 * The likes file is the JSON produced by the browser console snippet
 * (objects with { code, date, likes, comments, caption }). Posts are matched
 * to the site's posts.json by exact caption; ties (posts sharing a caption)
 * are broken by the closest date. Instagram's data export has no like counts,
 * so this is the only way to get real numbers in.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIKES = path.resolve(process.argv[2] ?? path.join(ROOT, 'instagram-export', 'ig-likes.json'));
const POSTS = path.join(ROOT, 'src', 'data', 'posts.json');

const norm = (s) => (s || '').trim();

const likes = JSON.parse(await fs.readFile(LIKES, 'utf8'));
const posts = JSON.parse(await fs.readFile(POSTS, 'utf8'));

const byCaption = new Map();
for (const l of likes) {
  const c = norm(l.caption);
  if (!byCaption.has(c)) byCaption.set(c, []);
  byCaption.get(c).push(l);
}

let matched = 0, missed = 0;
for (const p of posts) {
  const cands = byCaption.get(norm(p.caption));
  if (!cands || cands.length === 0) { missed++; continue; }
  let best = cands[0];
  if (cands.length > 1) {
    const t = new Date(p.date).getTime();
    best = cands.reduce((a, b) =>
      Math.abs(new Date(b.date) - t) < Math.abs(new Date(a.date) - t) ? b : a);
  }
  p.likes = best.likes ?? 0;
  p.comments = best.comments ?? 0;
  matched++;
}

await fs.writeFile(POSTS, JSON.stringify(posts, null, 2) + '\n');
const total = posts.reduce((s, p) => s + (p.likes || 0), 0);
console.log(`✓ merged likes into ${matched}/${posts.length} posts (${missed} unmatched) — ${total} total likes`);
