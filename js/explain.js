/*
 * "Why this answer?" Turns a search into numbers a person can check, and
 * compares an answer before and after some passages are left out.
 * Nothing here changes the notes: a left-out passage is only skipped.
 */
(function (root) {
    "use strict";

    /**
     * For each cited passage: its score and what every matching word added.
     * `share` is the word's part of that passage's score. `width` is relative
     * to the largest single contribution, so bars compare across passages.
     */
    function explainAnswer(engine, question, exclude = new Set()) {
        const { terms, results, needed } = engine.search(question, exclude);
        const largest = Math.max(0, ...results.flatMap((r) => r.contributions.map((c) => c.value)));
        return {
            question,
            needed,
            found: terms.filter((t) => t.passages > 0),
            notFound: terms.filter((t) => t.passages === 0),
            passages: results.map((result) => ({
                id: result.passage.id,
                noteTitle: result.passage.noteTitle,
                section: result.passage.section,
                text: result.passage.text,
                score: result.score,
                terms: result.contributions.slice().sort((a, b) => b.value - a.value).map((c) => ({
                    word: c.word,
                    count: c.count,
                    titleOnly: !c.inText,
                    value: c.value,
                    share: c.value / result.score,
                    width: c.value / largest
                }))
            }))
        };
    }

    /** The answer with all passages, and the answer with some left out. */
    function compareAnswers(engine, question, exclude) {
        const before = engine.answer(question);
        const after = engine.answer(question, { exclude });
        const ids = (answer) => answer.citations.map((c) => c.passageId).join(" ");
        return { before, after, changed: ids(before) !== ids(after) };
    }

    const api = { explainAnswer, compareAnswers };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.ChatMate = Object.assign(root.ChatMate || {}, api);
})(globalThis);
