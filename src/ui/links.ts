// Links out of the extension. Opening a link is the user's own navigation in a new tab;
// the extension itself still makes no network requests.
export const REPO_URL = 'https://github.com/AKSHAY-RSOL/seatview';
export const PRIVACY_URL = `${REPO_URL}/blob/main/docs/PRIVACY.md`;

/** New-issue page for a cinema SeatView couldn't read, with the cinema prefilled if known. */
export function reportCinemaUrl(cinema?: string): string {
  const q = new URLSearchParams({ template: 'cinema-not-supported.yml', ...(cinema ? { title: `Cinema not read correctly: ${cinema}`, cinema } : {}) });
  return `${REPO_URL}/issues/new?${q}`;
}

export const REPORT_BUG_URL = `${REPO_URL}/issues/new?template=bug_report.yml`;
