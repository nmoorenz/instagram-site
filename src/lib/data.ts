// Single source of truth for reading content at build time.
// Swap the JSON files (or regenerate them with `npm run convert`) and the whole
// site updates — no component changes needed.

import siteRaw from '../data/site.json';
import postsRaw from '../data/posts.json';
import type { SiteConfig, Post, MediaItem } from '../types';

export const site: SiteConfig = siteRaw as SiteConfig;

// Newest first, like Instagram.
export const posts: Post[] = (postsRaw as Post[])
  .slice()
  .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

export const postsCount = site.profile.postsCount ?? posts.length;

export function getPost(id: string): Post | undefined {
  return posts.find((p) => p.id === id);
}

/** Full ordered list of media items for a post (single-item posts return one). */
export function mediaOf(post: Post): MediaItem[] {
  if (post.media && post.media.length) return post.media;
  if (post.images && post.images.length)
    return post.images.map((src) => ({ src, type: 'image' as const }));
  return [{ src: post.image, type: 'image' as const }];
}

/** Returns the previous (newer) and next (older) posts for on-page navigation. */
export function getNeighbours(id: string): { prev?: Post; next?: Post } {
  const i = posts.findIndex((p) => p.id === id);
  if (i === -1) return {};
  return {
    prev: i > 0 ? posts[i - 1] : undefined,
    next: i < posts.length - 1 ? posts[i + 1] : undefined,
  };
}

/** "12 July 2022" */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-NZ', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatCount(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'm';
  if (n >= 1_000) return (n / 1_000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(n);
}

/** Escape a bio string and turn #hashtags / @mentions into Instagram links. */
export function linkifyBio(text = ''): string {
  const esc = (t: string) =>
    t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc(text)
    .replace(
      /(^|\s)#([A-Za-z0-9_.]+)/g,
      (_m, pre, tag) =>
        `${pre}<a class="ig-link" href="https://www.instagram.com/explore/tags/${tag.toLowerCase()}/" target="_blank" rel="noopener">#${tag}</a>`
    )
    .replace(
      /(^|\s)@([A-Za-z0-9_.]+)/g,
      (_m, pre, user) =>
        `${pre}<a class="ig-link" href="https://www.instagram.com/${user}/" target="_blank" rel="noopener">@${user}</a>`
    );
}
