/*
 * Instagram comment re-pull — run in the browser console while logged in to
 * instagram.com (any tab on your own profile). Pulls EVERY comment on every
 * post, including threaded replies, then downloads ig-comments.json.
 *
 * Drop the downloaded file into ./instagram-export/ (replace the old one),
 * then run:  npm run merge-comments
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

  // 1. Walk the feed to collect every media (pk + shortcode + comment count).
  const media = [];
  let maxId = '';
  for (;;) {
    const url = `/api/v1/feed/user/${UID}/?count=33` + (maxId ? `&max_id=${maxId}` : '');
    const j = await get(url);
    for (const it of j.items || []) {
      media.push({ pk: it.pk, code: it.code, count: it.comment_count || 0 });
    }
    if (!j.more_available) break;
    maxId = j.next_max_id;
  }
  console.log('media found:', media.length);

  // 2. Page all top-level comments for one media.
  const topComments = async (pk) => {
    const out = [];
    let minId = '';
    for (;;) {
      const url = `/api/v1/media/${pk}/comments/?can_support_threading=true&permalink_enabled=false` +
        (minId ? `&min_id=${encodeURIComponent(minId)}` : '');
      const j = await get(url);
      for (const c of j.comments || []) out.push(c);
      if (!j.next_min_id) break;
      minId = j.next_min_id;
    }
    return out;
  };

  // 3. Page all child replies for one comment.
  const childComments = async (pk, commentId) => {
    const out = [];
    let maxId = '';
    for (;;) {
      const url = `/api/v1/media/${pk}/comments/${commentId}/child_comments/?max_id=${encodeURIComponent(maxId)}`;
      const j = await get(url);
      for (const c of j.child_comments || []) out.push(c);
      if (!j.next_max_id) break;
      maxId = j.next_max_id;
    }
    return out;
  };

  // 4. For every media that has comments, pull the full thread in order.
  const result = [];
  let done = 0;
  for (const m of media) {
    done++;
    if (!m.count) continue;
    try {
      const tops = await topComments(m.pk);
      const flat = [];
      for (const c of tops) {
        flat.push({ user: c.user?.username || '', text: c.text || '' });
        if ((c.child_comment_count || 0) > 0) {
          const kids = await childComments(m.pk, c.pk);
          for (const k of kids) flat.push({ user: k.user?.username || '', text: k.text || '' });
        }
      }
      result.push({ code: m.code, comments: flat });
      console.log(`[${done}/${media.length}] ${m.code}: ${flat.length}/${m.count}`);
    } catch (e) {
      console.warn('failed', m.code, e.message);
    }
  }

  // 5. Download.
  const blob = new Blob([JSON.stringify(result, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'ig-comments.json';
  a.click();
  console.log('DONE — downloaded ig-comments.json with', result.length, 'posts');
})();
