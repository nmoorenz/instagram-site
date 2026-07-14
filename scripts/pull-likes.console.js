/*
 * Instagram like/comment COUNT pull — run in the browser console while logged
 * in to instagram.com (any tab on your own profile). Walks your whole feed and
 * records per-post like + comment counts, then downloads ig-likes.json.
 *
 * Drop the downloaded file into ./instagram-export/ (replace the old one),
 * then run:  npm run merge-likes
 *
 * This reads your own data, gently (it pauses between requests). One-off.
 */
(async () => {
  const UID = '53592406';
  const APP_ID = '936619743392459';
  const H = { 'X-IG-App-ID': APP_ID };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = async (url) => {
    const res = await fetch(url, { headers: H, credentials: 'include' });
    if (!res.ok) throw new Error(res.status + ' ' + url);
    await sleep(600); // be gentle
    return res.json();
  };

  const caption = (it) => (it.caption && it.caption.text) || '';

  const out = [];
  let maxId = '';
  for (;;) {
    const url = `/api/v1/feed/user/${UID}/?count=33` + (maxId ? `&max_id=${maxId}` : '');
    const j = await get(url);
    for (const it of j.items || []) {
      out.push({
        code: it.code,
        date: new Date((it.taken_at || 0) * 1000).toISOString(),
        likes: it.like_count || 0,
        comments: it.comment_count || 0,
        caption: caption(it),
      });
    }
    console.log('collected:', out.length);
    if (!j.more_available) break;
    maxId = j.next_max_id;
  }

  const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'ig-likes.json';
  a.click();
  console.log('DONE — downloaded ig-likes.json with', out.length, 'posts');
})();
