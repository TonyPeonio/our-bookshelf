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

The site is a set of plain files on [GitHub Pages](https://tonypeonio.github.io/our-bookshelf/). There is no server. The books are in one file, `shelf.json`, in a separate **private** GitHub repository, and the page reads and saves it directly.

- Anyone can open the site, but it's an empty doorway without the key.
- Changes show straight away and wait on the device until they are saved, so a bad signal doesn't matter.
- If you both save at once, each change is made again on top of the newest version, so both are kept. If you both change the very same thing, such as the title of one book, the later one stays.
- Every save is a commit, so the private repository keeps the whole history. To go back, open `shelf.json` there and look under **History**.

### Setting up, once

1. Open the site and choose **Make the key**. It links to a GitHub form that is mostly filled in.
2. Under **Repository access**, choose **Only select repositories** and pick the private repository with the books.
3. Press **Generate token**, copy it, and paste it on the site.

The other reader doesn't need an account. Open **Settings** and have them point their phone at the square code. On a phone, choose **Add to Home Screen** from the browser's menu to install it. If the installed one asks for a key, paste the invite link there once.

The invite has the key inside, so only share it with each other. If a phone is lost, **Settings**, then **Lost a phone?** explains how to swap the key.

## Bringing books in

### A book log

Press **Bring in**, then **A book log**, and choose the file. It guesses what each column means and shows you before anything is saved. If the log has a column named after each of you, it keeps track of who read what. Goodreads and StoryGraph exports work as well.

In Chrome or Edge on a computer you can **connect to the file** instead. The shelf then notices when the file has changed and offers to bring in the new rows.

The file is read on your own device. Only the books are sent to the shelf.

### Libby

Libby has no way for other apps to sign in, but it can export your history. In Libby: **Shelf**, **Timeline**, **Actions**, **Export Timeline**. Choose **Data** and paste the link, or choose **Spreadsheet** and drop in the file.

For newer loans, export again in Libby. The link stays the same, so then you only press **Fetch**. Fetching takes about half a minute, because Libby won't answer a web page directly: a small job in the private repository asks for it.

### Kindle and Kindle Unlimited

Amazon has no official way to connect. This uses a small bookmark that you click while signed in to your Kindle library in a computer's browser. It copies your own list for you to paste in. Your Amazon password never comes near this site.

It relies on the way Amazon's own page works, so it could stop working if Amazon changes that page. Amazon doesn't offer or support this, so check that you are comfortable with its terms of use.

## Good to know

- Book details and covers come from [Open Library](https://openlibrary.org).
- One private repository is one shelf, for two people.
- Your books are only ever in your private repository and on your own devices. Open Library sees the titles and barcodes that are looked up.

## For developers

You need [Node.js](https://nodejs.org) 22.18 or newer, then `npm install`.

| Command | What it does |
| --- | --- |
| `npm run demo` | The site with 70 sample books and a pretend GitHub. Nothing is kept |
| `npm run dev` | The site with your real books, on http://localhost:5178 |
| `npm test` | Matching, imports, and keeping two devices in step |
| `npm run test:browser` | Whole journeys in Chrome or Edge: scanning, imports, two devices, offline |
| `npm run art` | Redraws the pixel art |

React and Vite, with everything that reads and saves in `src/home`. A push to `main` runs every check and then publishes the files that passed.

**To have a shelf of your own:** fork this, make a private repository from the files in `books-repo`, put its name in `src/home/github.ts`, and set Pages to publish from GitHub Actions.
