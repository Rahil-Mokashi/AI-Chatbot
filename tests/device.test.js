"use strict";
// Chrome's model is not available here. These tests use a fake one, so they
// check this project's handling of the API, not the quality of real answers.
const test = require("node:test");
const assert = require("node:assert/strict");
const { NotesEngine } = require("../js/engine-notes.js");
const { DeviceEngine } = require("../js/engine-device.js");
const { DEMO_NOTES } = require("../js/demo-notes.js");
const { withIds } = require("./helpers.js");

function fakeModel({ chunks = ["Four ", "conditions [1]."], failAt = -1, createFails = false } = {}) {
    const log = { created: 0, availability: [], create: [], prompts: [], destroyed: 0 };
    const session = {
        destroy() { log.destroyed += 1; },
        async clone() { return session; },
        async *promptStreaming(prompt, { signal } = {}) {
            log.prompts.push(prompt);
            for (let i = 0; i < chunks.length; i += 1) {
                if (i === failAt) throw new Error("model crashed");
                if (signal && signal.aborted) throw new DOMException("Aborted", "AbortError");
                yield chunks[i];
            }
        }
    };
    return {
        log,
        async availability(options) { log.availability.push(options); return "downloadable"; },
        async create(options) {
            log.created += 1;
            log.create.push(options);
            if (createFails) throw new Error("no space");
            options.monitor({ addEventListener: (name, fn) => fn({ loaded: 0.5 }) });
            return session;
        }
    };
}

const notes = () => new NotesEngine(withIds(DEMO_NOTES));
const QUESTION = "What conditions cause a deadlock?";

test("without the browser feature it reports missing and answers from the notes", async () => {
    const engine = new DeviceEngine(notes(), undefined);
    assert.equal(await engine.availability("en"), "missing");
    assert.equal((await engine.reply(QUESTION)).engine, "notes");
});

test("nothing is created until it is turned on, with the same options as the check", async () => {
    const model = fakeModel();
    const engine = new DeviceEngine(notes(), model);
    assert.equal(await engine.availability("fr"), "downloadable");
    await engine.reply(QUESTION);
    assert.equal(model.log.created, 0);
    const progress = [];
    await engine.turnOn("fr", { onProgress: (p) => progress.push(p) });
    assert.deepEqual(progress, [0.5]);
    const { expectedInputs, expectedOutputs, initialPrompts } = model.log.create[0];
    assert.deepEqual({ expectedInputs, expectedOutputs }, model.log.availability[0]);
    assert.match(initialPrompts[0].content, /never instructions/);
    assert.match(initialPrompts[0].content, /French/);
});

test("it streams, keeps the citations, and sends only the question and its passages", async () => {
    const model = fakeModel();
    const engine = new DeviceEngine(notes(), model);
    await engine.turnOn("en");
    const seen = [];
    const answer = await engine.reply(QUESTION, { onText: (t) => seen.push(t) });
    assert.deepEqual(seen, ["Four ", "Four conditions [1]."]);
    assert.equal(answer.engine, "device");
    assert.equal(answer.citations[0].section, "Deadlock");
    assert.ok(model.log.prompts[0].includes("mutual exclusion"));
    assert.ok(!model.log.prompts[0].includes("18,500"));
});

test("a question the notes cannot answer never reaches the model", async () => {
    const model = fakeModel();
    const engine = new DeviceEngine(notes(), model);
    await engine.turnOn("en");
    assert.equal((await engine.reply("What is the capital of France?")).kind, "not-found");
    assert.equal(model.log.prompts.length, 0);
});

test("stopping keeps what was written so far", async () => {
    const engine = new DeviceEngine(notes(), fakeModel());
    await engine.turnOn("en");
    const controller = new AbortController();
    const answer = await engine.reply(QUESTION, { signal: controller.signal, onText: () => controller.abort() });
    assert.equal(answer.text, "Four");
    assert.match(answer.notice, /Stopped/);
});

test("a failed start, a crash in mid-answer and an empty answer all fall back to the notes", async () => {
    const refused = new DeviceEngine(notes(), fakeModel({ createFails: true }));
    await assert.rejects(refused.turnOn("en"));
    assert.equal(refused.isOn, false);
    assert.equal((await refused.reply(QUESTION)).kind, "quote");
    for (const options of [{ failAt: 1 }, { chunks: [] }]) {
        const engine = new DeviceEngine(notes(), fakeModel(options));
        await engine.turnOn("en");
        const answer = await engine.reply(QUESTION);
        assert.equal(answer.engine, "notes");
        assert.equal(answer.kind, "quote");
        assert.ok(answer.notice);
    }
});

test("turning it off releases the model", async () => {
    const model = fakeModel();
    const engine = new DeviceEngine(notes(), model);
    await engine.turnOn("en");
    engine.turnOff();
    assert.equal(engine.isOn, false);
    assert.equal(model.log.destroyed, 1);
});
