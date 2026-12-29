# ChatMate

Ask questions about your own notes and get the exact sentences that answer them, with the source one click away.

ChatMate is a static website: plain HTML, CSS and JavaScript, with no server, no account and no API key. Your notes and chats stay in your browser.

By default it is **a search tool, not AI**. It finds matching sentences and quotes them word for word. Chrome's on-device AI can be turned on as an extra (see below).

![An answer quoting two passages, each with a numbered source](assets/screenshots/chat-dark.png)

## What it does

- **Answers from your notes.** Paste text or add `.txt` and `.md` files, up to 200 KB each and 1 MB in total. Sample notes are included.
- **Cites every quote.** Click a source to open the note at the quoted passage.
- **Says when it finds nothing.** You get "I couldn't find that in your notes" and no citation.
- **Explains itself.** "Why this answer?" shows how much each word added to a passage's score. You can leave a passage out and compare the answers before and after.
- **Keeps your chats.** Create, rename, search and delete them. Your name and the dark or light theme are saved too.

| Why this answer? | The cited note |
|---|---|
| ![Score breakdown with a bar for each word](assets/screenshots/why.png) | ![The note open at the highlighted passage](assets/screenshots/source.png) |

| Home page | Demo login | Light theme on a phone |
|---|---|---|
| ![Home page](assets/screenshots/home.png) | ![Demo login page](assets/screenshots/login.png) | ![Chat in the light theme on a phone](assets/screenshots/chat-light-phone.png) |

## How it finds an answer

1. **Split.** Each note is cut into passages of roughly 40 to 120 words. A heading starts a new passage. Each passage keeps its position in the note.
2. **Index.** An inverted index maps each word to the passages that contain it. Common words such as "the" are dropped, and simple English plurals are joined ("indexes" matches "index").
3. **Rank.** BM25 scores each passage. Rare words count for more, repeats add less each time, and long passages are marked down.
4. **Filter.** A passage needs at least two of the question's words, or one if the question has only one or two. Up to three passages are kept, and any scoring under 35% of the best is dropped.
5. **Quote.** The best sentences are copied from each passage.

**Example, with the sample notes:** "Why not index every column?" becomes `index`, `every`, `column`.

| Passage | index | column | every | Score |
|---|---|---|---|---|
| Database systems, Indexes | 3.37 | 1.87 | 1.44 | 6.68 |
| Database systems, Normalisation | none | 2.12 | 1.22 | 3.34 |

"Indexes" wins because "index" appears in it five times and in no other passage. A score measures word overlap, not the chance of being right.

## Optional on-device AI

Some desktop versions of Chrome have a [built-in language model](https://developer.chrome.com/docs/ai/prompt-api). If yours does, you can turn it on in the settings. The search still picks the passages. The model gets only your question and those passages, and phrases an answer in English, Spanish, French or German.

It is off by default, needs a large download, and can be wrong, so the quotes stay visible. If it fails, you get the normal quoted answer.

**This part has been tested only with a fake model**, not with Chrome's real one. The tests cover how the page handles the model, not how good its answers are.

## Limits

- It matches words, not meaning. It misses synonyms, and it cannot reason or summarise.
- It works for languages that put spaces between words. Plural matching is English only.
- Notes and chats are stored unencrypted in this browser. Clearing the site's data deletes them.
- On GitHub Pages, sites under the same `github.io` address share browser storage, so another site there could read them.
- The login is a demonstration. It protects nothing, and the password is never checked, saved or sent.

## Run it

Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server
```

Then go to `http://localhost:8000`. There is nothing to install or build.

Run the tests with Node 20 or newer:

```
npm test
```

They cover storage, search, the score breakdown and both reply engines. One test checks BM25 against values worked out by hand in its comments.

## Where things are

| File | Purpose |
|---|---|
| `index.html`, `login.html`, `chat.html` | The three pages |
| `script.js` | Chat page behaviour |
| `js/store.js` | Saved chats, notes and settings |
| `js/retrieval.js` | Splitting, index and BM25 |
| `js/engine-notes.js`, `js/engine-device.js` | The two reply engines, with the same `reply()` method |
| `js/explain.js` | Score breakdown and before/after comparison |
| `css/tokens.css` | Shared colours, type and spacing |
| `tests/` | Tests, run on every push by GitHub Actions |

## Credits

From the git history:

- **prathamgupta26** wrote the original front end: the home, login and chat pages, their styles and the first chat script (pull request #1).
- **Rahil-Mokashi** owns the repository, merged that work, and added the original README and screenshots.
- The December 2026 rebuild (notes search, citations, "Why this answer?", saved chats, tests and the new design) was written by Claude, an AI assistant, for Rahil-Mokashi.

The Poppins font is used under the [SIL Open Font License](assets/fonts/OFL.txt).
