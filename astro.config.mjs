// @ts-check
import { defineConfig } from 'astro/config';

// Static output, deployed to a custom subdomain.
// If you host at instagram.example.com the site root is "/", so no `base` needed.
// If you ever deploy to https://<user>.github.io/<repo>/ instead, set `base: '/<repo>'`.
export default defineConfig({
  site: 'https://instagram.example.com',
  output: 'static',
  build: {
    format: 'directory',
  },
});
