# Our bookshelf

A quiet bookshelf that two people share. It works in a browser, and installs on a phone like an app.

![The shelf in the evening, with a lit lantern, a sleeping cat and rows of cloth-bound books](docs/shelf-evening.jpg)

- **See who has read what.** A finished book gets a small ribbon peeking out under its spine, one colour for each of you.
- **Scan barcodes** with a phone camera, one book after another. Photos and typed ISBNs work too.
- **Add a whole series at once** from any one of its books, if you've read them all and don't want to scan each one.
- **Authors and series stand together.** The books of a series are a matched set, in one colour and numbered in reading order.
- **Count how often you've read a book,** and line the shelf up by it.
- **Bring in a book log** from Excel or CSV, however its columns are laid out. Bring in the same file again later and only the changes come in. Books you took off the shelf stay off.
- **Bring in your Goodreads shelves,** and send your books here to Goodreads.
- **Bring in Libby loans** from a Libby timeline, and **Kindle and Kindle Unlimited** books from your Kindle library.
- **Note which library card you used** for a borrowed book. Loans from Libby can say so themselves.
- **See where your books come from** on a map of the world, by the country of the author.
- **Go back through them on a timeline,** by when you read them or by when they were written.
- **Look things up without a signal.** The shelf stays on your phone, for when you're in a bookshop wondering if you already own it.
- **Take it all with you.** Save everything as a spreadsheet from Settings.

<p>
  <img src="docs/book.jpg" width="66%" alt="A book opened, with hearts, dates and notes for each reader">
  <img src="docs/phone.jpg" width="23%" alt="The shelf on a phone">
</p>

## How it works

The site is on [GitHub Pages](https://tonypeonio.github.io/our-bookshelf/). Pages can only show files, so a small program on [Cloudflare Workers](https://workers.cloudflare.com) saves the books. It fits in the free plan.

- **Whoever opens the site first puts up the shelf.** After that, nobody gets in without the invite.
- **To invite the other reader,** open **Settings** and have them point their phone at the square code. They don't need an account.
- **Changes show straight away** and wait on the device until they are saved. The shelf opens and works without a signal.
- **If you both save at once,** each change is made again on top of the newest version, so both are kept. If you both change the very same thing, such as the title of one book, the later one stays.
- **Older versions are kept,** one for each day something changed, for the last ninety days.

On a phone, choose **Add to Home Screen** from the browser's menu to install it. If the installed app asks for an invite, paste the link there once.

The invite has the key inside, so share it only with each other, and keep a copy somewhere safe: browsers sometimes clear what a site has saved. If a phone is lost, **Settings**, then **Lost a phone?** makes a new invite and shuts the old one out. If you have both lost the invite, `npm run new-invite` makes one, as long as you are signed in to the Cloudflare account.

## Bringing books in

### A book log

Press **Bring in**, then **A book log**, and choose the file. It guesses what each column means and shows you before anything is saved. If the log has a column named after each of you, it keeps track of who read what. Two lists side by side on one sheet, such as books read and books to read, are taken as two lists. StoryGraph exports work as well.

In Chrome or Edge on a computer you can **connect to the file** instead. The shelf then notices when the file has changed and offers to bring in the new rows.

The file is read on your own device. Only the books are sent to the shelf.

### Goodreads

Press **Bring in**, then **Goodreads**. On a computer, open **Import and export** on Goodreads, press **Export Library**, and drop the file in. It brings your shelves, stars, reviews and dates, and how often you read each book. What the shelf already knows is not written over.

It works the other way too, for each of you separately. Under **Send to Goodreads** you get a file to upload on that same page of Goodreads. Goodreads stopped letting other sites connect in 2020, so nothing can be sent there directly. The next time, the file has only what's new.

Goodreads finds books by their ISBN, so those are looked up in Open Library first. Many books that are only on Kindle have none. They go in a second file with Amazon's number instead, and Goodreads may not recognise them. Books you set aside are left out, because Goodreads would put them under **Read**.

### Libby

Libby has no way for other apps to sign in, but it can export your history. In Libby: **Shelf**, **Timeline**, **Actions**, **Export Timeline**. Choose **Data** and paste the link, or choose **Spreadsheet** and drop in the file.

For newer loans, export again in Libby. The link stays the same, so then you only press **Fetch**.

### Kindle and Kindle Unlimited

Amazon renamed Kindle Unlimited to Kindle+ in October 2026. The site knows both names.

Amazon has no official way to connect. This uses a small bookmark that you click while signed in to your Kindle books on Amazon, in a computer's browser. It copies your own list for you to paste in, with the Kindle Unlimited loans you have returned. Library books read on a Kindle are left out, because they come from Libby. Your Amazon password never comes near this site.

It relies on the way Amazon's own page works, so it could stop working if Amazon changes that page. Amazon doesn't offer or support this, so check that you are comfortable with its terms of use.

Amazon doesn't say how often you read a book. The nearest it gets is a loan you borrowed again on another day. The bookmark counts those, and you can choose to count each one as another read.

## Taking books off

A book you take off the shelf is remembered, so it stays off when you bring in Kindle, Libby or a book log again. Before anything comes in, the page says how many books stay off, and **See which** lists them. The whole list is in **Settings** under **Taken off the shelf**, with **Put back** next to each book. Scanning or adding the book yourself puts it back too.

The same goes for smaller things. A **Read** mark you took away, a book you left out of the last import and a library card you took from a book don't come back by themselves. A book log is written by hand, so when its row changes, what the row says counts again.

## Library cards

When you add a book you borrowed, pick the library card you used. The first time, press **Add a library card** and give it a name, such as the library's or whose card it is. Leave the card's number out: nothing here needs it. The card stays out for the next books, until you tap it again. A borrowed book isn't marked as being at home, unless you tick that too.

You can also pick a card on a book's own page, or for a whole series at once. A book can have several, if you each borrowed it with your own. To see everything borrowed with one card, choose it from the list that says **Every book**. Change the names and colours in **Settings**.

If a Libby timeline says which library a loan came from, its card is made and picked for you. To add the cards to loans you brought in before, press **Fetch** again, or bring in the file again.

## A whole series

Open a book and press **Add the whole series**, or press **Whole series** next to one you just scanned. You get a list of the series in order, with the books on your shelf already marked. Say who has read them, untick any you haven't, and add the rest in one go. Short stories in between and books that aren't out yet start unticked. If you have read several of them already, so do the ones after the last you read.

If you have read the second, third and fourth book of a series, you have surely read the first, though maybe not the fifth. Tick **When I've read a later book in a series, count the ones before it as read** in **Settings**, and that happens by itself for the books on your shelf. It only goes for the reader who ticked it.

The lists come from [Wikidata](https://www.wikidata.org) and [Open Library](https://openlibrary.org), which volunteers write, so now and then one is missing or has a gap. Then you can pick from the author's other books instead.

## How the books stand

An author's books stand together, and a series stands in reading order. **Newest first** works that way too: a new book brings the rest of its author's books to the front with it. Only **By title** goes strictly by title, and **By when we read it** by date.

As soon as there are two books of a series, they become a matched set: the same colour, the same height and lettering, and a number at the top of each spine. The colour comes from their covers, unless that is too much like another series. To choose one yourself, open any book of the series, press **Edit details** and pick a spine colour. Books without a number go by the year they came out.

A spine is as thick as its book is long: twice the pages, twice the thickness. Page counts come from your log, from the copy you scanned or from Open Library, and you can type one yourself under **Edit details**. If nobody knows how long a book is, it gets about the thickness of the rest of its series, or of its author's other books. Books under 200 pages are all equally thin, so that you can still read and tap them.

Most books get their series from their own title: "Ember Falls (The Lantern Road Book 2)", "The Lantern Road: Book Two" and "The Lantern Road 2" all end up as the second book of The Lantern Road. That happens by itself for every book on the shelf. The rest are looked up quietly in the same two places, first by author and then one book at a time, for as long as the page is open. The line under the shelf says how many are left. If it's wrong, change it or empty it under **Edit details**, and it stays that way.

## Genres

Pick a genre from the list under **Edit details**, or choose **Something else** and type your own, which then joins the list. For a book in a series it can count for the whole series at once. A new book takes after the rest of its series, or after its author's other books if nobody knows better.

## How often you've read a book

A book you have read says **Read once**, with buttons to change it. If you mark it as **Reading** again and finish it, that is one more. A book log counts too, if it has a column for it or the same book with different dates. To see your most read books first, arrange the shelf **By times I've read it**.

## The map and the timeline

Both are under the shelf's name.

**The map** goes by the author's country. If your log has a column for it, that is what counts. Otherwise it is looked up in [Wikidata](https://www.wikidata.org) the first time you open the map: where the author was born, if they were also a citizen there, and otherwise the country they were a citizen of. If it's wrong, or if you see it differently, open the book and change it under **Edit details**. For a book with several authors, the first one counts.

**The timeline** needs the day you finished a book, or the year it was first published. Books without one are listed at the bottom.

## Good to know

- Book details and covers come from [Open Library](https://openlibrary.org), authors' countries from [Wikidata](https://www.wikidata.org), and series from both. The shapes on the map are from [Natural Earth](https://www.naturalearthdata.com).
- One shelf, for two people.
- Your books are only ever with that small program and on your own devices. Open Library sees the titles, authors and barcodes that are looked up, and Wikidata the names of the authors.

## For developers

You need [Node.js](https://nodejs.org) 22.18 or newer, then `npm install`.

| Command | What it does |
| --- | --- |
| `npm run demo` | The site with 70 sample books, away from your own. Nothing is kept |
| `npm run dev` | The site with your real books, on http://localhost:5178 |
| `npm test` | Matching, imports, two devices in step, and who gets in |
| `npm run test:browser` | Whole journeys in Chrome or Edge: scanning, imports, two devices, offline |
| `npm run deploy-books` | Puts the program that saves the books online |
| `npm run art` | Redraws the pixel art |
| `npm run map` | Redraws the map of the world |

React and Vite. The program that saves the books is in `worker`, and everything in the page that talks to it is in `src/home`. A push to `main` runs every check and then publishes the site.

**To have a shelf of your own:** fork this, put your site's address in `wrangler.jsonc` and `scripts/books.mjs`, sign in with `npx wrangler login`, run `npm run deploy-books`, and set Pages to publish from GitHub Actions.
