#!/usr/bin/env node
/**
 * Fold comment threads into src/data/posts.json.
 *
 * Inputs (in ./instagram-export by default):
 *   ig-comments.json  [{ code, comments: [{ user, text }] }]
 *   ig-likes.json     [{ code, caption, date, ... }]   (bridges code -> post)
 *
 * By default real commenter names are kept as-is (they're rendered as plain
 * text, never as links out to Instagram). Pass --anon (or ANON=1) to instead
 * replace every commenter except KEEP_USER — and any @mention — with a stable
 * two-word alias. Posts are matched to posts.json by caption (dates break ties
 * for shared captions).
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'instagram-export');
const KEEP_USER = 'nmoorenz';
const ANON = process.argv.includes('--anon') || process.env.ANON === '1';

const ADJ = ['amber','brisk','calm','clever','cosy','dapper','eager','fuzzy','gentle','golden','happy','hidden','jolly','keen','lively','lucky','mellow','misty','noble','plucky','quiet','rapid','rustic','shy','silver','snug','spry','sunny','swift','tidy','vivid','witty','woven','zesty','breezy','bright','frosty','humble','merry','wandering'];
const NOUN = ['acorn','badger','beacon','cedar','comet','dune','ember','falcon','fern','harbor','heron','lantern','maple','meadow','otter','pebble','pine','quill','ridge','robin','sable','sparrow','thistle','tide','vale','willow','wren','anchor','birch','cove','delta','finch','grove','koi','lark','marsh','nest','opal','reed','stone'];
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
const aliasCache = new Map();
function alias(user) {
  if (!user) return 'someone';
  if (!ANON || user === KEEP_USER) return user;      // keep real names unless --anon
  if (aliasCache.has(user)) return aliasCache.get(user);
  const h = hash(user);
  const a = `${ADJ[h % ADJ.length]} ${NOUN[Math.floor(h / ADJ.length) % NOUN.length]}`;
  aliasCache.set(user, a);
  return a;
}
// only rewrite @mentions when anonymising; otherwise leave text untouched
const scrub = (t) => (!ANON ? (t || '') : (t || '').replace(/@([A-Za-z0-9_.]+)/g, (_, h) => alias(h)));

const comments = JSON.parse(await fs.readFile(path.join(DIR, 'ig-comments.json'), 'utf8'));
const likes = JSON.parse(await fs.readFile(path.join(DIR, 'ig-likes.json'), 'utf8'));
const posts = JSON.parse(await fs.readFile(path.join(ROOT, 'src', 'data', 'posts.json'), 'utf8'));

const norm = (s) => (s || '').trim();
const metaByCode = new Map(likes.map((l) => [l.code, l]));
const postsByCaption = new Map();
for (const p of posts) { const c = norm(p.caption); (postsByCaption.get(c) || postsByCaption.set(c, []).get(c)).push(p); }

let matched = 0, attached = 0;
for (const entry of comments) {
  if (!entry.comments || !entry.comments.length) continue;
  const meta = metaByCode.get(entry.code);
  if (!meta) continue;
  const cands = postsByCaption.get(norm(meta.caption));
  if (!cands || !cands.length) continue;
  let post = cands[0];
  if (cands.length > 1) {
    const t = new Date(meta.date).getTime();
    post = cands.reduce((a, b) => Math.abs(new Date(b.date) - t) < Math.abs(new Date(a.date) - t) ? b : a);
  }
  post.commentList = entry.comments.map((c) => ({ user: alias(c.user), text: scrub(c.text) }));
  matched++; attached += post.commentList.length;
}

await fs.writeFile(path.join(ROOT, 'src', 'data', 'posts.json'), JSON.stringify(posts, null, 2) + '\n');
console.log(
  ANON
    ? `✓ attached ${attached} comments to ${matched} posts (aliased ${aliasCache.size} handles; kept "${KEEP_USER}")`
    : `✓ attached ${attached} comments to ${matched} posts (real names kept)`
);
