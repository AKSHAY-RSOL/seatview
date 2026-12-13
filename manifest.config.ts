import { defineManifest } from '@crxjs/vite-plugin';
import pkg from './package.json' with { type: 'json' };

// docs/RULES.md rule 5: BookMyShow host only, plus `sidePanel` (the 3D view) and `storage`
// (the user's settings). No other permissions, no remote code, no network requests.
const ICONS = { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png', 48: 'icons/icon-48.png', 128: 'icons/icon-128.png' };

export default defineManifest({
  manifest_version: 3,
  name: 'SeatView 3D',
  version: pkg.version,
  description: 'See a BookMyShow auditorium in 3D and find the best seats. Reads only the seat map already shown in your tab.',
  minimum_chrome_version: '116',
  homepage_url: 'https://github.com/AKSHAY-RSOL/seatview',
  icons: ICONS,
  action: { default_title: 'SeatView 3D', default_icon: ICONS },
  permissions: ['sidePanel', 'storage'],
  host_permissions: ['https://in.bookmyshow.com/*'],
  background: { service_worker: 'src/extension/background.ts', type: 'module' },
  side_panel: { default_path: 'src/extension/sidepanel/index.html' },
  content_scripts: [
    {
      matches: ['https://in.bookmyshow.com/*'],
      js: ['src/extension/content/index.ts'],
      run_at: 'document_idle',
      all_frames: false,
    },
  ],
});
