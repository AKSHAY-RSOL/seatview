// Where share links point. Set at build time:
//   SEATVIEW_VIEWER_URL=https://<you>.github.io/seatview/ npm run build
// Unset, the extension links to its own bundled copy of the viewer, which opens only in a
// browser with this same extension installed.
declare const __SEATVIEW_VIEWER_URL__: string | undefined;

/** The configured https viewer URL, or "" if none (or not https). */
export function configuredViewerUrl(): string {
  const url = typeof __SEATVIEW_VIEWER_URL__ === 'string' ? __SEATVIEW_VIEWER_URL__ : '';
  return /^https:\/\/[^\s#]+$/.test(url) ? url : '';
}
