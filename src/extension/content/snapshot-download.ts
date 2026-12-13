// "Save debug snapshot": what this page shows about the seat map, downloaded as JSON
// through a local blob: URL (our own anchor in our own shadow root). For building fixtures.
import { captureSnapshot } from '../../adapters/bms/probe/capture.ts';

export function saveSnapshot(host: HTMLElement, root: ShadowRoot): string {
  const snap = captureSnapshot(document, { excludeRoot: host, extensionVersion: chrome.runtime.getManifest().version });
  const name = `bms-snapshot-${snap.capturedAt.replace(/[:.]/g, '-')}.json`;
  const url = URL.createObjectURL(new Blob([JSON.stringify(snap, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  root.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  return name;
}
