/*
 * Saved data: chats, notes and settings, kept in this browser's localStorage.
 *
 * Every value is stored under a "chatmate." key as { version, ... }. Reading
 * never throws: unreadable data is set aside under "<key>.unreadable" and
 * reported, so the page still opens. Writing never throws either: if the
 * browser refuses, the data stays in memory and the problem is reported.
 */
(function (root) {
    "use strict";

    const VERSION = 1;
    const MAX_NOTE_BYTES = 200 * 1024;
    const MAX_TOTAL_BYTES = 1024 * 1024;
    const TITLE_LENGTH = 48;
    const THEMES = ["dark", "light"];
    const LANGUAGES = ["en", "es", "fr", "de"];

    let counter = 0;
    function newId() {
        counter += 1;
        return Date.now().toString(36) + "-" + counter.toString(36) +
            Math.random().toString(36).slice(2, 7);
    }

    const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
    const byteLength = (text) => new TextEncoder().encode(text).length;
    const oneLine = (text) => String(text).replace(/\s+/g, " ").trim();

    /** One versioned value in localStorage. */
    class SavedValue {
        constructor(storage, key, onProblem) {
            this.storage = storage;
            this.key = key;
            this.onProblem = onProblem;
        }

        /** Returns the saved object, or null when there is none or it cannot be read. */
        read(isValid) {
            let raw = null;
            try {
                raw = this.storage.getItem(this.key);
            } catch (error) {
                this.onProblem("blocked");
                return null;
            }
            if (raw === null) return null;
            try {
                const value = JSON.parse(raw);
                if (isObject(value) && value.version === VERSION && isValid(value)) return value;
            } catch (error) {
                // Falls through: handled as unreadable below.
            }
            try {
                this.storage.setItem(this.key + ".unreadable", raw);
            } catch (error) {
                // No room for a copy. The page must still open.
            }
            this.onProblem("unreadable");
            return null;
        }

        write(value) {
            try {
                this.storage.setItem(this.key, JSON.stringify({ version: VERSION, ...value }));
                return true;
            } catch (error) {
                this.onProblem("full");
                return false;
            }
        }
    }

    const isTextList = (value) => Array.isArray(value) && value.every((item) => typeof item === "string");

    function isMessage(message) {
        return isObject(message) && typeof message.text === "string" &&
            (message.role === "user" || message.role === "bot") &&
            (message.missing === undefined || isTextList(message.missing)) &&
            (message.citations === undefined || (Array.isArray(message.citations) &&
                message.citations.every((c) => isObject(c) && isTextList(c.quotes)) &&
                // "Why this answer?" asks the question again, so a cited answer must keep it.
                (message.citations.length === 0 || typeof message.question === "string")));
    }

    function isChat(chat) {
        return isObject(chat) && typeof chat.id === "string" && typeof chat.title === "string" &&
            Array.isArray(chat.messages) && chat.messages.every(isMessage);
    }

    /** Creates, renames, deletes, switches and searches conversations. */
    class ChatStore {
        constructor(storage, onProblem = () => {}) {
            this.saved = new SavedValue(storage, "chatmate.chats", onProblem);
            this.load();
        }

        load() {
            const value = this.saved.read((v) => Array.isArray(v.chats) && v.chats.every(isChat));
            this.chats = value ? value.chats : [];
            this.activeId = value ? value.activeId : null;
            if (!this.active) {
                if (this.chats.length) this.activeId = this.chats[0].id;
                else this.addEmpty();
            }
        }

        save() {
            return this.saved.write({ activeId: this.activeId, chats: this.chats });
        }

        get active() {
            return this.find(this.activeId);
        }

        find(id) {
            return this.chats.find((chat) => chat.id === id);
        }

        addEmpty() {
            const chat = { id: newId(), title: "New chat", named: false, updatedAt: Date.now(), messages: [] };
            this.chats.unshift(chat);
            this.activeId = chat.id;
            return chat;
        }

        /** Starts an empty chat, reusing one that is still empty instead of piling them up. */
        create() {
            const empty = this.chats.find((chat) => chat.messages.length === 0 && !chat.named);
            if (empty) this.activeId = empty.id;
            const chat = empty || this.addEmpty();
            this.save();
            return chat;
        }

        switchTo(id) {
            if (!this.find(id)) return false;
            this.activeId = id;
            this.save();
            return true;
        }

        rename(id, title) {
            const chat = this.find(id);
            const clean = oneLine(title).slice(0, 80);
            if (!chat || !clean) return false;
            chat.title = clean;
            chat.named = true;
            this.save();
            return true;
        }

        remove(id) {
            const index = this.chats.findIndex((chat) => chat.id === id);
            if (index === -1) return false;
            this.chats.splice(index, 1);
            if (this.activeId === id) {
                if (this.chats.length) this.activeId = this.chats[Math.min(index, this.chats.length - 1)].id;
                else this.addEmpty();
            }
            this.save();
            return true;
        }

        /** Adds a message. The first question names the chat unless it was renamed. */
        append(id, message) {
            const chat = this.find(id);
            if (!chat) return false;
            if (message.role === "user" && !chat.named && !chat.messages.some((m) => m.role === "user")) {
                const title = oneLine(message.text);
                chat.title = title.length > TITLE_LENGTH ? title.slice(0, TITLE_LENGTH - 1) + "…" : title;
            }
            chat.messages.push(message);
            chat.updatedAt = Date.now();
            this.chats.splice(this.chats.indexOf(chat), 1);
            this.chats.unshift(chat);
            this.save();
            return true;
        }

        /** Chats whose title or messages contain the text, newest first. */
        search(text) {
            const wanted = oneLine(text).toLowerCase();
            if (!wanted) return this.chats.slice();
            return this.chats.filter((chat) =>
                chat.title.toLowerCase().includes(wanted) ||
                chat.messages.some((message) =>
                    [message.text, ...(message.citations || []).flatMap((c) => c.quotes)]
                        .some((part) => String(part).toLowerCase().includes(wanted))));
        }
    }

    /** The user's notes. A note never changes after it is added, so positions in it stay valid. */
    class NoteStore {
        constructor(storage, onProblem = () => {}) {
            this.saved = new SavedValue(storage, "chatmate.notes", onProblem);
            this.load();
        }

        load() {
            const value = this.saved.read((v) => Array.isArray(v.notes) && v.notes.every((n) =>
                isObject(n) && typeof n.id === "string" && typeof n.title === "string" && typeof n.text === "string"));
            this.notes = value ? value.notes : [];
        }

        get totalBytes() {
            return this.notes.reduce((sum, note) => sum + byteLength(note.text), 0);
        }

        find(id) {
            return this.notes.find((note) => note.id === id);
        }

        /** Returns { note } or { error } with a sentence that can be shown as it is. */
        add({ title, text, sample }) {
            const body = String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
            const name = oneLine(title || "").slice(0, 80) || oneLine(body.replace(/^[#\s]+/, "").split("\n")[0]).slice(0, 48);
            if (!body.trim()) return { error: `“${name || "This note"}” is empty, so there is nothing to search.` };
            const size = byteLength(body);
            if (size > MAX_NOTE_BYTES) {
                return { error: `“${name}” is ${Math.ceil(size / 1024)} KB. The limit is 200 KB for one note.` };
            }
            if (this.totalBytes + size > MAX_TOTAL_BYTES) {
                return { error: `“${name}” does not fit. All notes together can be 1 MB. Delete a note first.` };
            }
            const note = { id: newId(), title: name || "Untitled note", text: body, addedAt: Date.now() };
            if (sample) note.sample = true;
            this.notes.push(note);
            const kept = this.saved.write({ notes: this.notes });
            return { note, kept };
        }

        remove(id) {
            const index = this.notes.findIndex((note) => note.id === id);
            if (index === -1) return false;
            this.notes.splice(index, 1);
            this.saved.write({ notes: this.notes });
            return true;
        }
    }

    /** Checks a chosen file before its text is read. Returns an error sentence or null. */
    function checkFile({ name, size }) {
        if (!/\.(txt|md)$/i.test(name)) return `“${name}” is not a .txt or .md file.`;
        if (size === 0) return `“${name}” is empty, so there is nothing to search.`;
        if (size > MAX_NOTE_BYTES) return `“${name}” is ${Math.ceil(size / 1024)} KB. The limit is 200 KB for one note.`;
        return null;
    }

    /** Decodes file bytes as UTF-8 text, or returns null when they are not text. */
    function decodeText(bytes) {
        try {
            const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
            return text.includes("\u0000") ? null : text;
        } catch (error) {
            return null;
        }
    }

    /** Name, theme and AI reply language. */
    class SettingsStore {
        constructor(storage, onProblem = () => {}) {
            this.saved = new SavedValue(storage, "chatmate.settings", onProblem);
            this.load();
        }

        load() {
            const value = this.saved.read(() => true) || {};
            this.name = typeof value.name === "string" && value.name.trim() ? value.name.slice(0, 40) : "User";
            this.theme = THEMES.includes(value.theme) ? value.theme : "dark";
            this.language = LANGUAGES.includes(value.language) ? value.language : "en";
        }

        update({ name, theme, language }) {
            if (name !== undefined) this.name = oneLine(name).slice(0, 40) || "User";
            if (THEMES.includes(theme)) this.theme = theme;
            if (LANGUAGES.includes(language)) this.language = language;
            return this.saved.write({ name: this.name, theme: this.theme, language: this.language });
        }
    }

    const api = { ChatStore, NoteStore, SettingsStore, checkFile, decodeText };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.ChatMate = Object.assign(root.ChatMate || {}, api);
})(globalThis);
