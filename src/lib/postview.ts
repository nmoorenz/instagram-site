// Renders the inner markup of a single post view (photo/gallery + side panel).
// Used in TWO places so the markup stays identical:
//   1. The standalone /p/[id]/ page (server-rendered via `set:html`)
//   2. The desktop modal/lightbox (client-rendered)
// Carousel behaviour is wired separately by src/lib/carousel.ts.

import { icons } from './icons';
import { site, formatDate, formatCount, mediaOf } from './data';
import type { Post } from '../types';

const esc = (s = ''): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s = ''): string => esc(s).replace(/"/g, '&quot;');

/** Escape, then turn #hashtags and @mentions into blue spans. */
function linkify(text = ''): string {
  return esc(text).replace(
    /(^|\s)([#@][A-Za-z0-9_.]+)/g,
    '$1<span class="pv-tag">$2</span>'
  );
}

function renderGallery(post: Post): string {
  const items = mediaOf(post);
  const multi = items.length > 1;

  const slides = items
    .map((m, i) => {
      if (m.type === 'video') {
        const poster = m.poster ? ` poster="${escAttr(m.poster)}"` : '';
        return `<div class="pv-slide pv-slide-video"><video src="${escAttr(m.src)}"${poster} controls playsinline preload="metadata"></video></div>`;
      }
      const dims =
        i === 0
          ? `${post.width ? ` width="${post.width}"` : ''}${post.height ? ` height="${post.height}"` : ''}`
          : '';
      return `<div class="pv-slide"><img src="${escAttr(m.src)}" alt="${escAttr(post.caption)}"${dims} loading="${i === 0 ? 'eager' : 'lazy'}"></div>`;
    })
    .join('');

  const arrows = multi
    ? `<button class="pv-gal pv-gal-prev" type="button" aria-label="Previous item" hidden>${icons.chevronLeft}</button>` +
      `<button class="pv-gal pv-gal-next" type="button" aria-label="Next item">${icons.chevronRight}</button>`
    : '';

  const dots = multi
    ? `<div class="pv-dots">${items
        .map((_, i) => `<span class="pv-dot${i === 0 ? ' active' : ''}"></span>`)
        .join('')}</div>`
    : '';

  return `<div class="pv-gallery" data-count="${items.length}"><div class="pv-track">${slides}</div>${arrows}${dots}</div>`;
}

export function renderPostView(post: Post): string {
  const { username, avatar } = site.profile;
  const comments = (post.commentList ?? [])
    .map((c) => `<div class="pv-comment"><span class="pv-cap-user">${esc(c.user)}</span> ${linkify(c.text)}</div>`)
    .join('');
  const commentsBlock = comments ? `<div class="pv-comments">${comments}</div>` : '';
  return `
  <div class="pv-photo">${renderGallery(post)}</div>
  <div class="pv-panel">
    <header class="pv-head">
      <img class="pv-head-av" src="${escAttr(avatar)}" alt="">
      <span class="pv-head-user">${esc(username)}</span>
      <button class="pv-more" type="button" aria-label="More options">${icons.more}</button>
    </header>
    <div class="pv-scroll">
      <div class="pv-caption">
        <img class="pv-cap-av" src="${escAttr(avatar)}" alt="">
        <div class="pv-cap-text"><span class="pv-cap-user">${esc(username)}</span> ${linkify(post.caption)}
          <div class="pv-cap-time">${formatDate(post.date)}</div>
        </div>
      </div>
      ${commentsBlock}
    </div>
    <div class="pv-actions">
      <div class="pv-actions-left">
        <span class="pv-ic" aria-hidden="true">${icons.heart}</span>
        <span class="pv-ic" aria-hidden="true">${icons.comment}</span>
        <span class="pv-ic" aria-hidden="true">${icons.share}</span>
      </div>
      <span class="pv-ic pv-bookmark" aria-hidden="true">${icons.bookmark}</span>
    </div>
    <div class="pv-likes">${formatCount(post.likes)} likes</div>
    <time class="pv-date" datetime="${escAttr(post.date)}">${formatDate(post.date)}</time>
    <form class="pv-add" onsubmit="return false">
      <input type="text" placeholder="Add a comment…" disabled aria-label="Add a comment (disabled)">
      <button type="button" disabled>Post</button>
    </form>
  </div>`;
}
