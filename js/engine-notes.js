/*
 * The default reply engine: finds passages in the notes and quotes them.
 * It writes no sentences of its own about the notes. Both engines have the
 * same reply(question, options) method, so the page can use either one.
 */
(function (root) {
    "use strict";

    const { NotesIndex } = typeof module !== "undefined" && module.exports ? require("./retrieval.js") : root.ChatMate;

    // A passage scoring under this share of the best one is left out as noise.
    const KEEP_SHARE = 0.35;

    const HELP = "Add notes (paste text, or choose .txt or .md files), then ask about them. I look for passages that share " +
        "words with your question and quote them exactly, with a number you can click to see the source. " +
        "I match words, not meaning, so try the terms your notes use. Your notes stay in this browser.";

    const FIXED = [
        [/^(hi+|hello|hey|good (morning|afternoon|evening)|namaste)( there| chatmate)?$/, "Hello! Ask me something that is in your notes."],
        [/^(thanks|thank you|thank you so much|thx)$/, "You're welcome."],
        [/^(help|what can you do|how do you work|how does this work)$/, HELP]
    ];

    class NotesEngine {
        constructor(notes = []) {
            this.setNotes(notes);
        }

        setNotes(notes) {
            this.noteCount = notes.length;
            this.index = new NotesIndex(notes);
        }

        search(question, exclude) {
            const found = this.index.search(question, { exclude });
            const best = found.results.length ? found.results[0].score : 0;
            return { ...found, results: found.results.filter((r) => r.score >= best * KEEP_SHARE) };
        }

        /** Returns a message: { role, engine, kind, question, text, citations, missing }. */
        answer(question, { exclude } = {}) {
            const message = { role: "bot", engine: "notes", kind: "fixed", question, text: "", citations: [], missing: [] };
            const plain = question.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim();
            const fixed = FIXED.find(([pattern]) => pattern.test(plain));
            if (fixed) return { ...message, text: fixed[1] };
            if (this.noteCount === 0) {
                return { ...message, kind: "no-notes", text: "There are no notes to search yet. Add your own, or load the sample notes to try it." };
            }

            const { terms, results } = this.search(question, exclude);
            if (terms.length === 0) {
                return { ...message, kind: "not-found", text: "That question has only very common words. Add a word or two that your notes would use." };
            }
            if (results.length === 0) {
                return { ...message, kind: "not-found", text: "I couldn't find that in your notes." };
            }

            const used = new Set(results.flatMap((r) => r.contributions.map((c) => c.term)));
            return {
                ...message,
                kind: "quote",
                text: results.length === 1 ? "One passage in your notes matches:" : `${results.length} passages in your notes match, closest first:`,
                missing: terms.filter((t) => !used.has(t.term)).map((t) => t.word),
                citations: results.map((result, i) => ({
                    number: i + 1,
                    passageId: result.passage.id,
                    noteId: result.passage.noteId,
                    noteTitle: result.passage.noteTitle,
                    section: result.passage.section,
                    start: result.passage.start,
                    end: result.passage.end,
                    quotes: this.index.bestSentences(result, i === 0 ? 2 : 1).map((s) => s.text)
                }))
            };
        }

        async reply(question, options) {
            return this.answer(question, options);
        }
    }

    const api = { NotesEngine };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.ChatMate = Object.assign(root.ChatMate || {}, api);
})(globalThis);
