/*
 * Search over the user's notes. This is word matching, not AI.
 *
 *   split     note -> sentences -> passages, each keeping its exact position
 *   index     word -> list of passages that contain it (an inverted index)
 *   rank      BM25, the standard word-overlap score
 *   select    only the best few passages are kept while scanning (bounded top-k)
 */
(function (root) {
    "use strict";

    // Usual BM25 constants: K1 limits how much repeating a word helps,
    // B sets how strongly long passages are marked down.
    const K1 = 1.2;
    const B = 0.75;
    const TARGET_WORDS = 40;
    const MAX_WORDS = 120;
    const MAX_CHARS = 1200;

    const STOP_WORDS = new Set((
        "a about am an and any are as at be been being but by can could did do does doing for from had has have " +
        "having he her him his how i if in into is it its just let me my no nor not of on or our she should so " +
        "some such than that the their them then there these they this those to too us was we were what when " +
        "where which while who whom whose why will with would you your " +
        "explain tell give describe define mean means meaning say says note notes please s t re ve ll d m"
    ).split(" "));

    /** Folds English plurals only: "indexes" and "index" match, "ran" and "run" do not. */
    function stem(word) {
        if (word.length < 4 || !/^[a-z]+$/.test(word)) return word;
        if (/[^ae]ies$/.test(word)) return word.slice(0, -3) + "y";
        if (/(ss|x|sh)es$/.test(word)) return word.slice(0, -2);
        if (/[^us]s$/.test(word) && !word.endsWith("is")) return word.slice(0, -1);
        return word;
    }

    /** Words of a text in order, lower-cased, without stop words. Works for any script that uses spaces. */
    function tokenize(text) {
        const words = text.normalize("NFKC").toLowerCase().replace(/[’']/g, "'")
            .match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) || [];
        return words.filter((word) => !STOP_WORDS.has(word)).map((word) => ({ word, term: stem(word) }));
    }

    const countWords = (text) => (text.match(/\S+/g) || []).length;
    const HEADING = /^\s{0,3}#{1,6}\s/;
    const LIST_ITEM = /^\s*(?:[-*+•]|\d{1,3}[.)])\s+/;
    const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|dr|mr|mrs|ms|prof|fig|no|approx|\p{Lu})\.$/iu;

    /** Cuts [start, end) into sentences, returned as exact positions with outer spaces trimmed. */
    function sentencesIn(text, start, end) {
        const found = [];
        const push = (from, to) => {
            while (from < to && /\s/.test(text[from])) from += 1;
            while (to > from && /\s/.test(text[to - 1])) to -= 1;
            // Text without sentence ends (tables, logs) is cut at a space so no passage grows without limit.
            while (to - from > MAX_CHARS) {
                let cut = text.lastIndexOf(" ", from + MAX_CHARS);
                if (cut <= from) {
                    cut = from + MAX_CHARS;
                    // Never cut a surrogate pair (one emoji, for example) in half.
                    if (/[\uDC00-\uDFFF]/.test(text[cut])) cut -= 1;
                }
                found.push({ start: from, end: cut });
                from = cut;
                while (from < to && /\s/.test(text[from])) from += 1;
            }
            if (to > from) found.push({ start: from, end: to });
        };
        // The look-behind stops a long run such as "........" from being rescanned at every dot.
        const boundary = /(?<![.!?।])[.!?।]+["'”’)\]*_]*(?=\s)/g;
        boundary.lastIndex = start;
        let from = start;
        let match;
        while ((match = boundary.exec(text)) && match.index < end) {
            const stop = match.index + match[0].length;
            const next = text.slice(stop, stop + 40).trimStart()[0] || "";
            if (match[0] === "." && ABBREVIATION.test(text.slice(Math.max(from, stop - 12), stop))) continue;
            if (/\p{Ll}/u.test(next)) continue;
            push(from, Math.min(stop, end));
            from = stop;
        }
        if (from < end) push(from, end);
        return found;
    }

    /** Sentences of a whole note, marked with the paragraph they belong to and whether they are headings. */
    function splitSentences(text) {
        const sentences = [];
        let paragraph = 0;
        let blockStart = -1;
        const flush = (end) => {
            if (blockStart >= 0) {
                for (const s of sentencesIn(text, blockStart, end)) sentences.push({ ...s, paragraph, heading: false });
            }
            blockStart = -1;
        };
        let position = 0;
        for (const line of text.split("\n")) {
            const end = position + line.length;
            if (!line.trim()) {
                flush(position);
                paragraph += 1;
            } else if (HEADING.test(line)) {
                flush(position);
                paragraph += 1;
                const from = position + line.match(/^[\s#]*/)[0].length;
                if (from < end) sentences.push({ start: from, end: position + line.trimEnd().length, paragraph, heading: true });
                paragraph += 1;
            } else {
                const item = line.match(LIST_ITEM);
                if (item) {
                    flush(position);
                    blockStart = position + item[0].length;
                } else if (blockStart < 0) {
                    blockStart = position;
                }
            }
            position = end + 1;
        }
        flush(text.length);
        return sentences;
    }

    /** Groups sentences into passages of roughly 40 to 120 words. A heading always opens a new passage. */
    function splitPassages(note) {
        const passages = [];
        let current = null;
        let section = "";
        const close = () => {
            if (current) {
                current.text = note.text.slice(current.start, current.end);
                passages.push(current);
            }
            current = null;
        };
        for (const sentence of splitSentences(note.text)) {
            const words = countWords(note.text.slice(sentence.start, sentence.end));
            const last = current && current.sentences[current.sentences.length - 1];
            if (current && (
                (sentence.heading && !last.heading) ||
                (sentence.paragraph !== last.paragraph && !last.heading && current.words >= TARGET_WORDS) ||
                (!last.heading && current.words + words > MAX_WORDS)
            )) close();
            if (sentence.heading) section = note.text.slice(sentence.start, sentence.end);
            if (!current) {
                current = {
                    id: note.id + ":" + passages.length, noteId: note.id, noteTitle: note.title,
                    section, start: sentence.start, end: sentence.end, words: 0, sentences: []
                };
            }
            if (sentence.heading) current.section = section;
            current.sentences.push(sentence);
            current.words += words;
            current.end = sentence.end;
        }
        close();
        return passages;
    }

    /** Keeps the k best items seen so far, best first. Equal scores keep the order they arrived in. */
    class TopK {
        constructor(k) {
            this.k = k;
            this.items = [];
        }

        add(item) {
            const { items, k } = this;
            if (items.length === k && item.score <= items[k - 1].score) return;
            let at = items.length;
            while (at > 0 && items[at - 1].score < item.score) at -= 1;
            items.splice(at, 0, item);
            if (items.length > k) items.pop();
        }
    }

    class NotesIndex {
        constructor(notes = []) {
            this.passages = [];
            this.postings = new Map(); // term -> [{ passage: position in this.passages, count, inText }]
            this.lengths = [];
            for (const note of notes) this.addNote(note);
        }

        /** A note's title words count once in each of its passages, so "open day budget" finds "Budget". */
        addNote(note) {
            const titleTerms = new Set(tokenize(note.title || "").map((t) => t.term));
            for (const passage of splitPassages(note)) {
                const position = this.passages.length;
                const counts = new Map();
                const tokens = tokenize(passage.text);
                for (const { term } of tokens) counts.set(term, (counts.get(term) || 0) + 1);
                const inText = new Set(counts.keys());
                for (const term of titleTerms) if (!inText.has(term)) counts.set(term, 1);
                for (const [term, count] of counts) {
                    if (!this.postings.has(term)) this.postings.set(term, []);
                    this.postings.get(term).push({ passage: position, count, inText: inText.has(term) });
                }
                this.passages.push(passage);
                this.lengths.push([...counts.values()].reduce((a, b) => a + b, 0));
            }
            this.averageLength = this.lengths.reduce((a, b) => a + b, 0) / (this.lengths.length || 1);
        }

        /** How rare a term is: high when few passages contain it. */
        idf(term) {
            const containing = (this.postings.get(term) || []).length;
            return Math.log(1 + (this.passages.length - containing + 0.5) / (containing + 0.5));
        }

        /**
         * Ranks passages for a question.
         *
         * A passage must contain at least two of the question's words, or one
         * when the question has only one or two. Otherwise a single shared word
         * would be enough to "answer" an unrelated question. At least one of
         * them must be in the passage itself, not only in the note's title.
         *
         * Passages in `exclude` are skipped but still counted for word rarity,
         * so leaving one out never changes another passage's score.
         */
        search(question, { exclude = new Set(), k = 3 } = {}) {
            const words = new Map(); // term -> the word as asked
            for (const { term, word } of tokenize(question)) if (!words.has(term)) words.set(term, word);

            const matches = new Map(); // passage position -> contributions
            for (const [term, word] of words) {
                const idf = this.idf(term);
                for (const { passage, count, inText } of this.postings.get(term) || []) {
                    if (exclude.has(this.passages[passage].id)) continue;
                    const lengthFactor = 1 - B + B * (this.lengths[passage] / this.averageLength);
                    const value = idf * (count * (K1 + 1)) / (count + K1 * lengthFactor);
                    if (!matches.has(passage)) matches.set(passage, []);
                    matches.get(passage).push({ term, word, count, inText, value });
                }
            }

            const needed = words.size > 2 ? 2 : 1;
            const best = new TopK(k);
            for (const [position, contributions] of [...matches].sort((a, b) => a[0] - b[0])) {
                if (contributions.length < needed || !contributions.some((c) => c.inText)) continue;
                const score = contributions.reduce((sum, c) => sum + c.value, 0);
                best.add({ passage: this.passages[position], score, contributions });
            }
            const terms = [...words].map(([term, word]) => ({ term, word, passages: (this.postings.get(term) || []).length }));
            return { question, terms, needed, results: best.items };
        }

        /**
         * The sentences of a passage that share the rarest words with the
         * question, in reading order. Extra ones must be at least half as good as the best.
         */
        bestSentences(result, limit) {
            const wanted = new Set(result.contributions.map((c) => c.term));
            const source = result.passage;
            const offset = source.start;
            const scored = source.sentences.filter((s) => !s.heading).map((s, order) => {
                const text = source.text.slice(s.start - offset, s.end - offset);
                const hits = new Set(tokenize(text).map((t) => t.term).filter((term) => wanted.has(term)));
                return { ...s, text, order, value: [...hits].reduce((sum, term) => sum + this.idf(term), 0) };
            });
            if (!scored.length) {
                const { start, end } = source.sentences[0];
                return [{ start, end, text: source.text.slice(start - offset, end - offset) }];
            }
            const ranked = scored.slice().sort((a, b) => b.value - a.value || a.order - b.order);
            return ranked.filter((s, i) => i === 0 || s.value >= ranked[0].value / 2 && s.value > 0).slice(0, limit)
                .sort((a, b) => a.order - b.order)
                .map(({ start, end, text }) => ({ start, end, text }));
        }
    }

    const api = { K1, B, stem, tokenize, splitSentences, splitPassages, TopK, NotesIndex };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.ChatMate = Object.assign(root.ChatMate || {}, api);
})(globalThis);
