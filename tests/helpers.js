"use strict";

/** A stand-in for localStorage. Set `full` to make writes fail as a full browser would. */
class FakeStorage {
    constructor(values = {}) {
        this.values = new Map(Object.entries(values));
        this.full = false;
    }
    getItem(key) { return this.values.has(key) ? this.values.get(key) : null; }
    setItem(key, value) {
        if (this.full) throw new Error("QuotaExceededError");
        this.values.set(key, String(value));
    }
    removeItem(key) { this.values.delete(key); }
}

const withIds = (notes) => notes.map((note, i) => ({ ...note, id: "n" + i }));

module.exports = { FakeStorage, withIds };
