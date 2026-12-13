# Chrome Web Store listing (copy-paste)

## Name
SeatView 3D — Cinema seats in 3D

## Summary (max 132 characters)
See a BookMyShow cinema hall in 3D, check the view from any seat, and find the best seats. No data collected.

## Category
Tools (alternative: Entertainment)

## Description
Choosing seats on a flat seat map is guesswork. SeatView 3D turns the seat-selection page into a 3D model of the hall, right beside it.

• See the whole hall in 3D: free and sold seats, rows, aisles, classes and prices, updating live as seats sell.
• Sit in any seat before you book: click a seat to see how much of your view the screen fills, how far it is and how steeply you'll look up.
• Get suggestions you can trust: the seat map isn't drawn to scale, so SeatView tries 512 plausible hall sizes based on cinema-design standards and shows how often each seat comes out on top, never fake precision.
• Booking for friends? It follows the number of tickets you chose and finds the best seats side by side, and warns if a choice would leave a single seat stranded.
• Pick what matters to you: Balanced, Immersive, Sound, Comfort or Value.
• Share a link to the hall and your picks with friends.

You stay in control: SeatView only outlines seats on the page; you always choose and pay on BookMyShow yourself.

Private by design: no accounts, no analytics, no network requests. Everything happens in your browser.

Works on in.bookmyshow.com seat-selection pages (desktop Chrome and Edge). New cinemas are added from user reports: if yours isn't read correctly, use "Report this cinema" in the panel.

SeatView 3D is an independent project and is not affiliated with BookMyShow.

## Single purpose (for the review form)
Shows the BookMyShow seat-selection page's seat map as an interactive 3D hall and suggests seats.

## Permission justifications
- Host permission `https://in.bookmyshow.com/*`: reads the seat map the user is viewing on that page (locally) and draws an outline around seats the user picks. No other sites.
- `sidePanel`: displays the 3D view and suggestions next to the page.
- `storage`: saves the user's settings (priority, seats together, weights) locally.
- Remote code: none. All code is in the package.

## Data usage (privacy practices form)
- Collects: none of the listed categories.
- Certifications: does not sell data; does not use or transfer data for purposes unrelated to the single purpose; does not use data for creditworthiness or lending.
- Privacy policy URL: https://github.com/AKSHAY-RSOL/seatview/blob/main/docs/PRIVACY.md

## Assets to prepare
- Icon 128×128: `public/icons/icon-128.png` (already in the package).
- Screenshots 1280×800 (1–5): take them on a real seat page with the side panel open. Don't show BookMyShow's logo prominently.
- Small promo tile 440×280 (optional).

## Before submitting
- Read BookMyShow's terms of use for anything about browser extensions or automated access.
- `npm run package` builds and writes `seatview-<version>.zip` (the contents of `dist/`); upload that.
- One-time developer registration fee applies on the Chrome Web Store; the Edge Add-ons store is free and accepts the same zip.
