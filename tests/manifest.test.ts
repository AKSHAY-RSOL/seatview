// docs/RULES.md rule 5: BookMyShow host only, and no permissions beyond sidePanel + storage.
import { describe, expect, it } from 'vitest';
import manifest from '../manifest.config.ts';

const ALLOWED_PERMISSIONS = new Set(['sidePanel', 'storage']);
const BMS = 'https://in.bookmyshow.com/*';

describe('manifest permissions', async () => {
  const m = typeof manifest === 'function' ? await manifest({ command: 'build', mode: 'production' }) : await manifest;
  it('only asks for the BookMyShow host', () => {
    expect(m.host_permissions ?? []).toEqual([BMS]);
    for (const cs of m.content_scripts ?? []) expect(cs.matches).toEqual([BMS]);
  });
  it('asks for no permissions beyond sidePanel and storage', () => {
    for (const p of m.permissions ?? []) expect(ALLOWED_PERMISSIONS.has(p)).toBe(true);
    expect(m.optional_permissions ?? []).toEqual([]);
    expect(m.externally_connectable).toBeUndefined();
  });
  it('declares exactly the Phase 4 permissions and pieces', () => {
    expect([...(m.permissions ?? [])].sort()).toEqual(['sidePanel', 'storage']);
    expect(m.web_accessible_resources ?? []).toEqual([]);
    expect((m as { side_panel?: { default_path?: string } }).side_panel?.default_path).toBe('src/extension/sidepanel/index.html');
    expect(m.background).toMatchObject({ service_worker: 'src/extension/background.ts' });
  });
});
