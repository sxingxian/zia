import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://zia.midnightpoetry.studio',
  // keep scripts and styles as files so the CSP can stay strict (no inline scripts)
  build: { inlineStylesheets: 'never', assets: '_assets' },
});
