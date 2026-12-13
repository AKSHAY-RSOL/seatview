# SeatView 3D — Privacy Policy

_Last updated: 13 December 2026_

SeatView 3D is a browser extension that shows a BookMyShow cinema hall in 3D and suggests
seats. This page explains what it does with data. Short version: **it collects nothing and
sends nothing anywhere.**

## What SeatView reads

When you open a show's seat-selection page on `in.bookmyshow.com`, SeatView reads what that
page already shows you in your own browser tab:

- the seat map (which seats exist, their rows, numbers, classes, prices and whether they
  are free, sold or selected), by looking at the seat-map image the page has drawn;
- the cinema name, show format (e.g. "4K ATMOS") and the number of tickets you chose.

This happens only on your computer. SeatView never calls BookMyShow's servers or APIs and
never reads pages on any other website.

## What SeatView stores

Only your settings (priority, seats together, suggestion view, weights), in your browser's
extension storage (`chrome.storage.local`). They never leave your browser. Removing the
extension deletes them.

## What SeatView sends

**Nothing.** The extension makes no network requests at all: no analytics, no tracking, no
crash reports, no remote code, no fonts or images loaded from elsewhere. There are no
accounts and no servers.

## Share links

If you click **Share**, SeatView creates a link and copies it to your clipboard. The link
contains: the seat layout (rows, seats, numbers, classes, prices, free/sold status), the
cinema name, the show format, the time it was captured, and the seats and preferences you
picked. It contains nothing about you: no name, email, phone number, cookies, payment or
booking details.

All of that is in the part of the link after `#`, which browsers never send to a server.
What happens to the link after that is up to you and whoever you share it with.

## Debug snapshots

If you click **Save debug snapshot**, SeatView saves a file to your computer with what the
seat-selection page shows (seat-map image, legend, show details). Email addresses, phone
numbers and similar values are removed automatically. The file stays on your computer
unless you choose to attach it to a bug report.

## Permissions

- **Access to `in.bookmyshow.com`**: to read the seat map on the page you're viewing and
  to outline the seats you pick.
- **Side panel**: to show the 3D view next to the page.
- **Storage**: to remember your settings.

## Children

SeatView is not directed at children and collects no data from anyone.

## Changes and contact

Changes to this policy will be posted on this page. Questions: open an issue at
<https://github.com/AKSHAY-RSOL/seatview/issues>.

SeatView 3D is an independent project and is not affiliated with BookMyShow.
