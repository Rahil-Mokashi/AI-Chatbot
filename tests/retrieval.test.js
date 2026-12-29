"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { NotesIndex, TopK, splitPassages, stem, tokenize } = require("../js/retrieval.js");
const { NotesEngine } = require("../js/engine-notes.js");
const { DEMO_NOTES, DEMO_QUESTIONS } = require("../js/demo-notes.js");
const { withIds } = require("./helpers.js");

const note = (text, id = "a", title = "") => ({ id, title, text });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-4, `${actual} is not ${expected}`);

test("BM25 matches values worked out by hand", () => {
    // Three one-passage notes, no titles, no stop words:
    //   p0 "red apple red"           length 3
    //   p1 "green apple"             length 2
    //   p2 "blue sky blue sea wind"  length 5     average length = 10/3
    //
    // idf(t) = ln(1 + (N - n + 0.5) / (n + 0.5)), N = 3
    //   red:   n = 1  ->  ln(1 + 2.5/1.5) = ln(2.666667) = 0.980829
    //   apple: n = 2  ->  ln(1 + 1.5/2.5) = ln(1.6)      = 0.470004
    //
    // value = idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / average))
    //   p0: 1.2 * (0.25 + 0.75 * 0.9) = 1.11
    //       red   0.980829 * 4.4 / 3.11 = 1.387668
    //       apple 0.470004 * 2.2 / 2.11 = 0.490051     total 1.877719
    //   p1: 1.2 * (0.25 + 0.75 * 0.6) = 0.84
    //       apple 0.470004 * 2.2 / 1.84 = 0.561961
    const index = new NotesIndex([note("red apple red", "a"), note("green apple", "b"), note("blue sky blue sea wind", "c")]);
    const { results } = index.search("red apple");
    assert.deepEqual(results.map((r) => r.passage.noteId), ["a", "b"]);
    near(results[0].contributions[0].value, 1.387668);
    near(results[0].contributions[1].value, 0.490051);
    near(results[0].score, 1.877719);
    near(results[1].score, 0.561961);
});

test("words: plurals fold, other scripts work, stop words go", () => {
    assert.deepEqual(["indexes", "queries", "locks", "process", "processes", "status", "basis"].map(stem),
        ["index", "query", "lock", "process", "process", "status", "basis"]);
    assert.deepEqual(tokenize("What is the CPU’s कार्य?").map((t) => t.term), ["cpu", "कार्य"]);
});

test("top-k keeps the best, best first, earlier one first on a tie", () => {
    const top = new TopK(3);
    [["a", 1], ["b", 5], ["c", 3], ["d", 5], ["e", 4]].forEach(([id, score]) => top.add({ id, score }));
    assert.deepEqual(top.items.map((i) => i.id), ["b", "d", "e"]);
});

test("passages are exact slices of the note and cover every sentence once", () => {
    const awkward = "Intro e.g. this one. Dr. Rao agrees! Next\nline of the same sentence.\n\n# Heading\n- item one\n- item two\n\n" +
        "word ".repeat(500) + "\n\n" + "x".repeat(5000) + "\n\n" + "a" + "😀".repeat(2000);
    for (const text of [...DEMO_NOTES.map((n) => n.text), awkward]) {
        const passages = splitPassages(note(text));
        let last = 0;
        for (const passage of passages) {
            assert.equal(passage.text, text.slice(passage.start, passage.end));
            assert.ok(passage.start >= last);
            assert.ok(passage.text.isWellFormed());
            last = passage.end;
        }
        const kept = passages.flatMap((p) => p.sentences.map((s) => text.slice(s.start, s.end))).join("").replace(/\s/g, "");
        assert.equal(kept, text.replace(/^#+ |^- /gm, "").replace(/\s/g, ""));
    }
});

test("long runs of dots, spaces or letters do not hang the splitter", { timeout: 5000 }, () => {
    for (const piece of [".", " ", "x", "a.", ". ", "#", "- ", "*"]) {
        new NotesIndex([note(piece.repeat(100000) + "a")]);
    }
});

test("abbreviations do not end a sentence", () => {
    const [passage] = splitPassages(note("Use a tree, e.g. a heap. Dr. Rao agrees."));
    assert.equal(passage.sentences.length, 2);
});

test("five sample questions cite the expected passage first", () => {
    const engine = new NotesEngine(withIds(DEMO_NOTES));
    const expected = [
        [DEMO_QUESTIONS[0], "Operating systems", "Deadlock", "Four conditions"],
        [DEMO_QUESTIONS[1], "Operating systems", "Paging", "A page fault happens"],
        [DEMO_QUESTIONS[2], "Database systems", "Indexes", "Every index has a cost"],
        [DEMO_QUESTIONS[3], "Robotics club open day (fictional)", "Budget", "18,500 rupees"],
        ["How does a write-ahead log help after a crash?", "Database systems", "Transactions", "flushed to disk"]
    ];
    for (const [question, title, section, words] of expected) {
        const [first] = engine.answer(question).citations;
        assert.deepEqual([first.noteTitle, first.section], [title, section], question);
        assert.ok(first.quotes.join(" ").includes(words), question);
    }
});

test("unrelated questions are refused with no citation", () => {
    const engine = new NotesEngine(withIds(DEMO_NOTES));
    for (const question of ["What is the capital of France?", "How do I bake sourdough bread?", "Robotics club membership fees"]) {
        const answer = engine.answer(question);
        assert.equal(answer.kind, "not-found", question);
        assert.equal(answer.text, "I couldn't find that in your notes.");
        assert.deepEqual(answer.citations, []);
    }
});

test("every quote is an exact piece of its note", () => {
    const notes = withIds(DEMO_NOTES);
    const engine = new NotesEngine(notes);
    const questions = [...DEMO_QUESTIONS, "robot arm socket", "lock order threads", "Wi-Fi laptop videos", "repeated facts column key"];
    let checked = 0;
    for (const question of questions) {
        for (const citation of engine.answer(question).citations) {
            const source = notes.find((n) => n.id === citation.noteId).text;
            for (const quote of citation.quotes) {
                assert.ok(source.slice(citation.start, citation.end).includes(quote), quote);
                checked += 1;
            }
        }
    }
    assert.ok(checked >= questions.length);
});

test("removing a note removes it from answers", () => {
    const notes = withIds(DEMO_NOTES);
    const engine = new NotesEngine(notes);
    assert.equal(engine.answer("robot arm socket").kind, "quote");
    engine.setNotes(notes.slice(0, 2));
    assert.equal(engine.answer("robot arm socket").kind, "not-found");
    engine.setNotes([]);
    assert.equal(engine.answer("robot arm socket").kind, "no-notes");
});

test("greetings and help are fixed replies; words the notes lack are listed", async () => {
    const engine = new NotesEngine(withIds(DEMO_NOTES));
    assert.equal(engine.answer("Hello!").kind, "fixed");
    assert.equal(engine.answer("What can you do?").kind, "fixed");
    assert.equal(engine.answer("why is it so?").kind, "not-found");
    assert.deepEqual((await engine.reply("write-ahead log crash volcano")).missing, ["volcano"]);
});
