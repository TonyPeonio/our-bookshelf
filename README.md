# Our bookshelf

A quiet bookshelf that two people share. It works in a browser, and installs on a phone like an app.

![The shelf in the evening, with a lit lantern, a sleeping cat and rows of cloth-bound books](docs/shelf-evening.jpg)

- **See who has read what.** A finished book gets a small ribbon peeking out under its spine, one colour for each of you.
- **Scan barcodes** with a phone camera, one book after another. Photos and typed ISBNs work too.
- **Bring in a book log** from Excel or CSV, however its columns are laid out. Bring in the same file again later and only the changes come in.
- **Bring in Libby loans** from a Libby timeline, and **Kindle and Kindle Unlimited** books from your Kindle library.
- **Look things up without a signal.** The shelf stays on your phone, for when you're in a bookshop wondering if you already own it.
- **Take it all with you.** Save everything as a spreadsheet from Settings.

<p>
  <img src="docs/book.jpg" width="66%" alt="A book opened, with hearts, dates and notes for each reader">
  <img src="docs/phone.jpg" width="23%" alt="The shelf on a phone">
</p>

## How it works

The shelf lives on a computer you own. A small program there hands out the site and keeps the books in one file. [Tailscale](https://tailscale.com) gives it a secure address, so phones can reach it and use their cameras to scan. There is no cloud service, and nothing to sign up for if you already use Tailscale.

- **Your own devices** just open it. Being in your Tailscale network is enough.
- **Changes show straight away** and wait on the device until they are saved. The shelf opens and works while the computer is off or you have no signal.
- **If you both save at once,** each change is made again on top of the newest version, so both are kept. If you both change the very same thing, such as the title of one book, the later one stays.
- **Older versions are kept,** one for each day something changed, for the last ninety days.

### Setting up, on Windows

You need [Node.js](https://nodejs.org) 22.18 or newer, and Tailscale signed in with [HTTPS turned on](https://tailscale.com/docs/how-to/set-up-https-certificates). Then:

```powershell
npm install
npm run move-in
```

This makes a folder called `Our Bookshelf` in your user folder, starts the shelf now and whenever you sign in to Windows, and shows the address for your other devices. Run it again after changing the code. `npm run move-out` closes the shelf and leaves the books where they are.

On a phone, choose **Add to Home Screen** from the browser's menu to install it.

### Inviting someone outside your network

[Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel) can open the same address to the internet, so the other reader needs neither an account nor an app:

```powershell
tailscale funnel --bg 5280
```

Anyone can then reach the door, but only your own devices and people with the invite get past it. The invite is the square code under **Settings**. Share it only with each other. If a phone is lost, **Lost a phone?** makes a new one and shuts the old one out. If the installed app asks for an invite, paste the link there once.

## Bringing books in

### A book log

Press **Bring in**, then **A book log**, and choose the file. It guesses what each column means and shows you before anything is saved. If the log has a column named after each of you, it keeps track of who read what. Goodreads and StoryGraph exports work as well.

In Chrome or Edge on a computer you can **connect to the file** instead. The shelf then notices when the file has changed and offers to bring in the new rows.

The file is read on your own device. Only the books are sent to the shelf.

### Libby

Libby has no way for other apps to sign in, but it can export your history. In Libby: **Shelf**, **Timeline**, **Actions**, **Export Timeline**. Choose **Data** and paste the link, or choose **Spreadsheet** and drop in the file.

For newer loans, export again in Libby. The link stays the same, so then you only press **Fetch**.

### Kindle and Kindle Unlimited

Amazon has no official way to connect. This uses a small bookmark that you click while signed in to your Kindle library in a computer's browser. It copies your own list for you to paste in. Your Amazon password never comes near this site.

It relies on the way Amazon's own page works, so it could stop working if Amazon changes that page. Amazon doesn't offer or support this, so check that you are comfortable with its terms of use.

## Good to know

- Book details and covers come from [Open Library](https://openlibrary.org).
- One home is one shelf, for two people.
- Your books are only ever on that computer and your own devices. Open Library sees the titles and barcodes that are looked up.
- The books are in `Our Bookshelf\books\shelf.json`. To go back, close the shelf with `npm run move-out`, copy a file from `older` over it, and run `npm run move-in`.

## For developers

| Command | What it does |
| --- | --- |
| `npm run demo` | The site with 70 sample books, away from your own. Nothing is kept |
| `npm run dev` | The site with your real books, on http://localhost:5178 |
| `npm test` | Matching, imports, two devices in step, and who gets in |
| `npm run test:browser` | Whole journeys in Chrome or Edge: scanning, imports, two devices, offline |
| `npm run art` | Redraws the pixel art |

React and Vite. The program that keeps the books is `server/home.ts`, with nothing but Node.js itself. Everything in the page that reads and saves is in `src/home`.
