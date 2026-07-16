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

export interface MediaItem {
  src: string;               // path under /public (image or video file)
  type: 'image' | 'video';
  poster?: string;           // for videos: still-frame image path
}

export interface Post {
  id: string;          // stable slug, used as the /p/[id] URL
  image: string;       // grid/first frame (a video's poster if the first item is video)
  images?: string[];   // legacy: full list for multi-image (carousel) posts
  media?: MediaItem[]; // ordered carousel items (images + videos); set when >1 item or any video
  thumb?: string;      // optional thumbnail path for the grid
  caption: string;
  date: string;        // ISO 8601, e.g. "2022-01-01T14:30:00Z"
  likes: number;
  comments?: number;   // optional: real comment count (from ig-likes merge)
  commentList?: { user: string; text: string }[]; // optional: comment threads
  width?: number;
  height?: number;
}
