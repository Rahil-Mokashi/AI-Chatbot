"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { NotesEngine } = require("../js/engine-notes.js");
const { explainAnswer, compareAnswers } = require("../js/explain.js");
const { DEMO_NOTES, DEMO_QUESTIONS } = require("../js/demo-notes.js");
const { withIds } = require("./helpers.js");

const engine = () => new NotesEngine(withIds(DEMO_NOTES));

test("the word contributions of a passage add up to its score", () => {
    for (const question of [...DEMO_QUESTIONS, "robot arm socket projector"]) {
        const { passages } = explainAnswer(engine(), question);
        assert.ok(passages.length > 0);
        for (const passage of passages) {
            const sum = passage.terms.reduce((total, term) => total + term.value, 0);
            assert.ok(Math.abs(sum - passage.score) < 1e-9);
            assert.ok(Math.abs(passage.terms.reduce((total, term) => total + term.share, 0) - 1) < 1e-9);
            assert.ok(passage.terms.every((term) => term.width > 0 && term.width <= 1));
        }
    }
});

test("question words the notes lack are listed as not found", () => {
    const { found, notFound } = explainAnswer(engine(), "deadlock circular wait volcano");
    assert.deepEqual(notFound.map((t) => t.word), ["volcano"]);
    assert.deepEqual(found.map((t) => t.word), ["deadlock", "circular", "wait"]);
});

test("leaving out the top passage changes the answer, and resetting restores it", () => {
    for (const question of DEMO_QUESTIONS) {
        const e = engine();
        const original = e.answer(question);
        const top = original.citations[0].passageId;
        const { before, after, changed } = compareAnswers(e, question, new Set([top]));
        assert.equal(changed, true);
        assert.deepEqual(before, original);
        assert.ok(after.kind === "not-found" || after.citations[0].passageId !== top);
        assert.deepEqual(compareAnswers(e, question, new Set()).after, original);
    }
});

test("leaving a passage out does not change the score of the others", () => {
    const e = engine();
    const question = "Who runs the robot arm?";
    const [first, second] = explainAnswer(e, question).passages;
    const [next] = explainAnswer(e, question, new Set([first.id])).passages;
    assert.equal(next.id, second.id);
    assert.equal(next.score, second.score);
});
