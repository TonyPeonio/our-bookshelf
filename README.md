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

## Try it on this computer

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm run dev
```

Open http://localhost:5178. To look around with 70 sample books first, run `npm run demo` in a second terminal before you set up a shelf of your own. To start over, stop the site and delete the `.wrangler` folder.

## Put it online

The camera only works on a secure (https) address, and both of you need to reach the same shelf, so it wants a home on the internet. It is built for [Cloudflare's free plan](https://developers.cloudflare.com/workers/platform/pricing/).

1. Make a free account at [cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Sign in from this folder:
   ```
   npx wrangler login
   ```
3. Put it up. This also makes the database:
   ```
   npm run deploy
   ```

It prints an address ending in `workers.dev`. **Open it straight away and set up the shelf**, because the first person to arrive is the one who gets to. After that, nobody gets in without the house key.

If Wrangler says it can't make the database for you, run `npx wrangler d1 create our-bookshelf`, then `npm run deploy` again.

To let the other person in, open **Settings** and have them point their phone at the square code. On a phone, choose **Add to Home Screen** from the browser's menu to install it.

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

- Book details and covers come from [Open Library](https://openlibrary.org). If it misses a lot of your books, a free Google Books key helps fill gaps: `npx wrangler secret put GOOGLE_BOOKS_KEY`.
- If a phone is lost, press **Make a new key** in Settings. Every other device is signed out.
- One site is one shelf, for two people.

## For developers

| Command | What it does |
| --- | --- |
| `npm run dev` | The site, with a local database |
| `npm test` | Matching, imports and the server, against a real local D1 |
| `npm run test:browser` | Whole journeys in Chrome or Edge: scanning, imports, two devices, offline |
| `npm run typecheck` | Types |
| `npm run art` | Redraws the pixel art |
| `npm run deploy` | Builds and publishes |

React and Vite in `src`, a Hono API on a Cloudflare Worker in `worker`, and the code they share in `shared`. An import is planned by the same function in the preview and on the server, so what you see is what happens.
