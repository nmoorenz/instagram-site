// Content model for the site. Everything the UI renders comes from these types.
// Keep this in sync with scripts/convert.mjs and src/data/*.json.

export interface Highlight {
  label: string;
  cover: string; // path under /public
}

export interface Profile {
  username: string;
  displayName: string;
  bio: string;
  avatar: string;      // path under /public, e.g. "/images/profile.jpg"
  followers: number;   // display-only, from config
  following: number;   // display-only, from config
  postsCount?: number; // optional override; defaults to posts.length
  verified?: boolean;  // show the blue check next to the username
  highlights?: Highlight[];
}

export interface SiteConfig {
  profile: Profile;
}

export interface Post {
  id: string;          // stable slug, used as the /p/[id] URL
  image: string;       // grid image + first image if it's a carousel
  images?: string[];   // optional: full list for multi-image (carousel) posts
  thumb?: string;      // optional thumbnail path for the grid
  caption: string;
  date: string;        // ISO 8601, e.g. "2022-01-01T14:30:00Z"
  likes: number;
  comments?: number;   // optional: real comment count (from ig-likes merge)
  commentList?: { user: string; text: string }[]; // optional: anonymised comment threads
  width?: number;
  height?: number;
}
