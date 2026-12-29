"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { ChatStore, NoteStore, SettingsStore, checkFile, decodeText } = require("../js/store.js");
const { FakeStorage } = require("./helpers.js");

const user = (text) => ({ role: "user", text });

test("chats survive a reload, newest first, named after the first question", () => {
    const storage = new FakeStorage();
    const store = new ChatStore(storage);
    store.append(store.activeId, user("First   question"));
    store.create();
    assert.equal(store.active.messages.length, 0);
    store.append(store.activeId, user("Second question"));
    store.append(store.activeId, user("A later message does not rename it"));

    const again = new ChatStore(storage);
    assert.deepEqual(again.chats.map((c) => c.title), ["Second question", "First question"]);
    assert.equal(again.active.title, "Second question");
});

test("a new chat reuses an empty one instead of adding another", () => {
    const store = new ChatStore(new FakeStorage());
    const first = store.create();
    assert.equal(store.create().id, first.id);
    assert.equal(store.chats.length, 1);
});

test("rename keeps the given title and refuses a blank one", () => {
    const store = new ChatStore(new FakeStorage());
    assert.equal(store.rename(store.activeId, "   "), false);
    assert.equal(store.rename(store.activeId, " Exam prep "), true);
    store.append(store.activeId, user("Does this rename it?"));
    assert.equal(store.active.title, "Exam prep");
});

test("delete removes only that chat, and there is always one chat left", () => {
    const store = new ChatStore(new FakeStorage());
    store.append(store.activeId, user("one"));
    const one = store.activeId;
    store.create();
    store.append(store.activeId, user("two"));
    store.remove(store.activeId);
    assert.deepEqual(store.chats.map((c) => c.title), ["one"]);
    assert.equal(store.activeId, one);
    store.remove(one);
    assert.equal(store.active.messages.length, 0);
});

test("search looks in titles, messages and quoted text", () => {
    const store = new ChatStore(new FakeStorage());
    store.append(store.activeId, user("alpha"));
    store.append(store.activeId, { role: "bot", text: "", citations: [{ quotes: ["Paging uses frames."] }] });
    store.create();
    store.append(store.activeId, user("beta"));
    assert.deepEqual(store.search("FRAMES").map((c) => c.title), ["alpha"]);
    assert.equal(store.search("").length, 2);
    assert.equal(store.search("nothing like this").length, 0);
});

test("unreadable data is reported, set aside and does not stop the page", () => {
    for (const bad of ["{bad", "[]", "null", '{"version":99}', '{"version":1,"chats":[{"id":1}]}',
        '{"version":1,"chats":[{"id":"a","title":"t","messages":[{"role":"bot","text":"x","citations":[{}]}]}]}']) {
        const problems = [];
        const storage = new FakeStorage({ "chatmate.chats": bad });
        const store = new ChatStore(storage, (p) => problems.push(p));
        assert.deepEqual(problems, ["unreadable"], bad);
        assert.equal(store.chats.length, 1);
        assert.equal(storage.getItem("chatmate.chats.unreadable"), bad);
    }
});

test("full storage is reported and the chat goes on in memory", () => {
    const problems = [];
    const storage = new FakeStorage();
    const store = new ChatStore(storage, (p) => problems.push(p));
    storage.full = true;
    store.append(store.activeId, user("still here"));
    assert.deepEqual(problems, ["full"]);
    assert.equal(store.active.messages[0].text, "still here");
});

test("notes: added, reloaded and deleted", () => {
    const storage = new FakeStorage();
    const notes = new NoteStore(storage);
    const { note } = notes.add({ title: "", text: "\uFEFF# My title\r\nLine two" });
    assert.equal(note.title, "My title");
    assert.equal(note.text, "# My title\nLine two");
    const again = new NoteStore(storage);
    assert.equal(again.find(note.id).text, note.text);
    again.remove(note.id);
    assert.equal(new NoteStore(storage).notes.length, 0);
});

test("notes: empty and oversized text is refused with a reason", () => {
    const notes = new NoteStore(new FakeStorage());
    assert.match(notes.add({ title: "Blank", text: " \n " }).error, /empty/);
    assert.match(notes.add({ title: "Big", text: "é".repeat(103 * 1024) }).error, /200 KB/);
    for (let i = 0; i < 5; i += 1) assert.ok(notes.add({ title: "n" + i, text: "a".repeat(200 * 1024) }).note);
    assert.match(notes.add({ title: "Last", text: "a".repeat(100 * 1024) }).error, /1 MB/);
    assert.equal(notes.notes.length, 5);
});

test("files: type, size and encoding are checked", () => {
    assert.equal(checkFile({ name: "A.MD", size: 10 }), null);
    assert.match(checkFile({ name: "cv.pdf", size: 10 }), /not a \.txt or \.md/);
    assert.match(checkFile({ name: "a.txt", size: 0 }), /empty/);
    assert.match(checkFile({ name: "a.txt", size: 300 * 1024 }), /200 KB/);
    assert.equal(decodeText(new TextEncoder().encode("नमस्ते")), "नमस्ते");
    assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0x00])), null);
    assert.equal(decodeText(new Uint8Array([0x41, 0x00])), null);
});

test("settings: saved, and unknown values are ignored", () => {
    const storage = new FakeStorage();
    new SettingsStore(storage).update({ name: "  Asha ", theme: "light", language: "fr" });
    const again = new SettingsStore(storage);
    assert.deepEqual([again.name, again.theme, again.language], ["Asha", "light", "fr"]);
    again.update({ name: " ", theme: "neon", language: "xx" });
    assert.deepEqual([again.name, again.theme, again.language], ["User", "light", "fr"]);
});

test("chats: damaged answer details are treated as unreadable, not shown", () => {
    const citation = { number: 1, quotes: ["Zebra."] };
    const damaged = [
        { missing: "abc" },
        { missing: [1] },
        { question: "zebra", citations: [{ ...citation, quotes: [{}] }] },
        { citations: [citation] }
    ];
    for (const extra of damaged) {
        const storage = new FakeStorage();
        const messages = [{ role: "bot", text: "hi", ...extra }];
        storage.setItem("chatmate.chats", JSON.stringify({ version: 1, activeId: "a", chats: [{ id: "a", title: "t", messages }] }));
        const problems = [];
        const store = new ChatStore(storage, (p) => problems.push(p));
        assert.deepEqual(problems, ["unreadable"]);
        assert.equal(store.active.messages.length, 0);
    }
});
