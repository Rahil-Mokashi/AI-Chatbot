/*
 * The chat page. Text from the user, a note or a model is only ever added as
 * text (textContent or text nodes), never as HTML.
 */
(function () {
    "use strict";

    const {
        ChatStore, NoteStore, SettingsStore, checkFile, decodeText, tokenize,
        NotesEngine, DeviceEngine, explainAnswer, compareAnswers, DEMO_NOTES, DEMO_QUESTIONS
    } = window.ChatMate;

    const $ = (id) => document.getElementById(id);

    /** Builds an element. Strings become text nodes. */
    function el(tag, props = {}, ...children) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(props)) {
            if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
            else if (key in node) node[key] = value;
            else node.setAttribute(key, value);
        }
        node.append(...children.filter((child) => child !== null && child !== undefined));
        return node;
    }

    function icon(name) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
        use.setAttribute("href", "#i-" + name);
        svg.setAttribute("aria-hidden", "true");
        svg.append(use);
        return svg;
    }

    const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
    const place = (item) => (item.section && item.section !== item.noteTitle ? `${item.noteTitle}, ${item.section}` : item.noteTitle);

    // ---- Saved data ----

    const PROBLEMS = {
        unreadable: "Some saved data could not be read, so that part starts fresh. A copy of the old data was kept in this browser.",
        full: "This browser's storage is full. New changes will be lost when you close the page. Delete some notes or chats to make room.",
        blocked: "This browser is blocking storage. Chats and notes will be lost when you close the page."
    };

    function showNotice(text) {
        $("noticeText").textContent = text;
        $("notice").hidden = false;
    }

    const onProblem = (problem) => showNotice(PROBLEMS[problem]);
    $("noticeClose").addEventListener("click", () => {
        $("notice").hidden = true;
        $("userInput").focus();
    });

    let storage;
    try {
        storage = window.localStorage;
    } catch (error) {
        const refuse = () => { throw error; };
        storage = { getItem: refuse, setItem: refuse };
    }

    const settings = new SettingsStore(storage, onProblem);
    const notes = new NoteStore(storage, onProblem);
    const chats = new ChatStore(storage, onProblem);
    const notesEngine = new NotesEngine(notes.notes);
    const deviceEngine = new DeviceEngine(notesEngine, window.LanguageModel);

    // ---- Dialogs. The browser handles Escape, keeping focus inside, and giving it back. ----

    for (const dialog of document.querySelectorAll("dialog")) {
        dialog.addEventListener("click", (event) => {
            if (event.target.closest("[data-close]")) dialog.close();
        });
        // A press that starts on the dialog's own backdrop closes it. Dragging a text selection out does not.
        dialog.addEventListener("pointerdown", (event) => {
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            const inside = event.clientX >= box.left && event.clientX <= box.right &&
                event.clientY >= box.top && event.clientY <= box.bottom;
            if (!inside) {
                event.preventDefault();
                dialog.close();
            }
        });
    }

    /** Asks for confirmation, or for a line of text when `value` is given. Resolves to null when cancelled. */
    function ask({ title, text = "", confirm, value }) {
        const dialog = $("askDialog");
        const input = $("askInput");
        $("askTitle").textContent = title;
        $("askText").textContent = text;
        $("askConfirm").textContent = confirm;
        input.hidden = value === undefined;
        input.value = value || "";
        return new Promise((resolve) => {
            let answer = null;
            $("askForm").onsubmit = (event) => {
                event.preventDefault();
                answer = value === undefined ? true : input.value;
                dialog.close();
            };
            dialog.addEventListener("close", () => resolve(answer), { once: true });
            dialog.showModal();
            if (value !== undefined) input.select();
        });
    }

    // ---- Chat list ----

    const isPhone = window.matchMedia("(max-width: 860px)");

    function setSidebar(open) {
        $("sidebar").classList.toggle("open", open);
        $("scrim").hidden = !open;
        $("menuBtn").setAttribute("aria-expanded", String(open));
        $("main").inert = open;
        if (open) $("sidebarClose").focus();
    }

    function closeSidebar() {
        if (!$("sidebar").classList.contains("open")) return;
        setSidebar(false);
        $("menuBtn").focus();
    }

    $("menuBtn").addEventListener("click", () => setSidebar(true));
    $("sidebarClose").addEventListener("click", closeSidebar);
    $("scrim").addEventListener("click", closeSidebar);
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !document.querySelector("dialog[open]")) closeSidebar();
    });
    isPhone.addEventListener("change", () => setSidebar(false));

    function renderChatList() {
        const found = chats.search($("chatSearch").value);
        $("chatList").replaceChildren(...found.map((chat) => {
            const active = chat.id === chats.activeId;
            const open = el("button", { type: "button", className: "chat-item", onclick: () => openChat(chat.id) }, chat.title);
            if (active) open.setAttribute("aria-current", "true");
            return el("li", { className: active ? "active" : "", "data-id": chat.id }, open,
                el("button", { type: "button", className: "icon-btn", "aria-label": `Rename ${chat.title}`, onclick: () => renameChat(chat) }, icon("pen")),
                el("button", { type: "button", className: "icon-btn", "aria-label": `Delete ${chat.title}`, onclick: () => deleteChat(chat) }, icon("bin")));
        }));
        $("noChats").hidden = found.length > 0;
    }

    function openChat(id) {
        stopReply();
        chats.switchTo(id);
        closeSidebar();
        render();
        $("userInput").focus();
    }

    async function renameChat(chat) {
        const title = await ask({ title: "Rename chat", confirm: "Rename", value: chat.title });
        if (title !== null && chats.rename(chat.id, title)) render();
        const row = document.querySelector(`[data-id="${CSS.escape(chat.id)}"] .chat-item`);
        if (row) row.focus();
    }

    async function deleteChat(chat) {
        const sure = await ask({ title: "Delete this chat?", text: `“${chat.title}” will be removed from this browser. Your notes stay.`, confirm: "Delete chat" });
        if (!sure) return;
        if (chat.id === chats.activeId) stopReply();
        chats.remove(chat.id);
        render();
        $("newChat").focus();
    }

    $("chatSearch").addEventListener("input", renderChatList);
    $("newChat").addEventListener("click", () => {
        stopReply();
        chats.create();
        $("chatSearch").value = "";
        closeSidebar();
        render();
        $("userInput").focus();
    });

    // ---- Messages ----

    function citationBlock(citation) {
        return el("li", { className: "citation" },
            el("button", {
                type: "button", className: "source", onclick: () => openSource(citation),
                "aria-label": `Source ${citation.number}: ${place(citation)}. Open the note.`
            }, el("span", { className: "number" }, String(citation.number)), el("span", { className: "place" }, place(citation))),
            el("blockquote", {}, ...citation.quotes.map((quote) => el("p", {}, el("mark", {}, quote)))));
    }

    function messageBlock(message) {
        if (message.role === "user") {
            return el("div", { className: "message user-message" }, el("p", {}, el("span", { className: "sr-only" }, "You: "), message.text));
        }
        const citations = message.citations || [];
        const body = el("div", { className: "answer" });
        if (message.engine === "device") {
            body.append(el("p", { className: "tag" }, "On-device AI, can be wrong"),
                el("p", { className: "written" }, message.text),
                el("p", { className: "lead" }, "The AI was given these passages. Check its answer against them:"));
        } else {
            body.append(el("p", { className: citations.length ? "lead" : "written" }, message.text));
        }
        if (citations.length) body.append(el("ol", { className: "citations" }, ...citations.map(citationBlock)));
        if (message.missing && message.missing.length) {
            body.append(el("p", { className: "lead" }, `Not in these passages: ${message.missing.map((w) => `“${w}”`).join(", ")}. The match may be partial.`));
        }
        if (message.notice) body.append(el("p", { className: "lead" }, message.notice));
        if (citations.length) {
            body.append(el("button", { type: "button", className: "why-btn", onclick: () => openWhy(message) }, icon("why"),
                message.engine === "device" ? "Why these passages?" : "Why this answer?"));
        }
        if (message.kind === "no-notes") body.append(startButtons());
        return el("div", { className: "message ai-message" },
            el("img", { src: "logo.jpg", alt: "", width: 36, height: 36, className: "ai-avatar" }), body);
    }

    function startButtons() {
        return el("div", { className: "row" },
            el("button", { type: "button", className: "main-btn", onclick: loadSamples }, "Load sample notes"),
            el("button", { type: "button", className: "soft-btn", onclick: openNotes }, "Add my own notes"));
    }

    function emptyState() {
        const ready = notes.notes.length > 0;
        return el("div", { className: "empty" },
            el("img", { src: "logo.jpg", alt: "", width: 88, height: 88 }),
            el("h2", {}, ready ? "What do you want to find?" : "Ask your own notes"),
            el("p", {}, ready
                ? `Ask in your own words. The answer is quoted from your ${notes.notes.length === 1 ? "note" : plural(notes.notes.length, "note")}, with the source beside it.`
                : "Add your notes, then ask a question. You get the exact sentences that match, and one click shows where they came from."),
            ready ? null : startButtons());
    }

    /** Sample questions while the sample notes are loaded, otherwise headings from the user's own notes. */
    function suggestions() {
        const pick = notes.notes.some((n) => n.sample) ? DEMO_QUESTIONS
            : [...new Set(notesEngine.index.passages.map((p) => p.section))].filter((s) => s && s.length < 60 && tokenize(s).length);
        const asked = new Set(chats.active.messages.map((m) => m.text));
        const chosen = [];
        for (const question of pick) {
            if (chosen.length === 4) break;
            if (!asked.has(question) && notesEngine.answer(question).kind === "quote") chosen.push(question);
        }
        return chosen;
    }

    function renderSuggestions() {
        const items = suggestions();
        $("suggestions").hidden = items.length === 0;
        $("suggestions").replaceChildren(...items.map((question) =>
            el("button", { type: "button", className: "suggestion-btn", onclick: () => send(question) }, question)));
    }

    function render() {
        const chat = chats.active;
        $("chatTitle").textContent = chat.title;
        $("mode").textContent = deviceEngine.isOn ? "On-device AI, can be wrong" : "Notes search, not AI";
        $("noteCount").textContent = notes.notes.length;
        $("openNotes").setAttribute("aria-label", `Notes, ${notes.notes.length} saved`);
        $("userName").textContent = settings.name;
        $("avatar").textContent = [...settings.name][0].toUpperCase();
        document.documentElement.dataset.theme = settings.theme;
        $("chatBox").replaceChildren(...(chat.messages.length ? chat.messages.map(messageBlock) : [emptyState()]));
        $("chatBox").scrollTop = $("chatBox").scrollHeight;
        renderSuggestions();
        renderChatList();
    }

    // ---- Asking ----

    let running = null; // AbortController while a reply is being written

    function stopReply() {
        if (running) running.abort();
    }

    function setRunning(controller) {
        running = controller;
        $("sendBtn").setAttribute("aria-label", controller ? "Stop" : "Send");
        $("sendIcon").setAttribute("href", controller ? "#i-stop" : "#i-send");
        $("suggestions").inert = Boolean(controller);
    }

    function announce(message) {
        const quotes = (message.citations || []).flatMap((c) => c.quotes.map((q) => `${q} Source ${c.number}, ${place(c)}.`));
        $("announcer").textContent = [message.text, ...quotes, message.notice || ""].join(" ");
    }

    async function send(text) {
        const question = text.trim();
        if (!question || running) return;
        const chatId = chats.activeId;
        const controller = new AbortController();
        setRunning(controller);
        chats.append(chatId, { role: "user", text: question });
        render();

        const engine = deviceEngine.isOn ? deviceEngine : notesEngine;
        let draft = null;
        if (engine === deviceEngine) {
            draft = messageBlock({ role: "bot", text: "Reading the passages…" });
            $("chatBox").append(draft);
            $("chatBox").scrollTop = $("chatBox").scrollHeight;
        }
        let answer;
        try {
            answer = await engine.reply(question, {
                signal: controller.signal,
                onText: (soFar) => {
                    draft.querySelector(".written").textContent = soFar;
                    $("chatBox").scrollTop = $("chatBox").scrollHeight;
                }
            });
        } finally {
            setRunning(null);
        }
        chats.append(chatId, answer); // Does nothing if the chat was deleted meanwhile.
        if (chatId === chats.activeId) {
            render();
            // Long answers start at the question, not at their last line.
            const asked = [...document.querySelectorAll(".user-message")].pop();
            if (asked) $("chatBox").scrollTop = asked.offsetTop - $("chatBox").offsetTop - 16;
            announce(answer);
        } else {
            renderChatList();
        }
    }

    $("composer").addEventListener("submit", (event) => {
        event.preventDefault();
        if (running) {
            stopReply();
            return;
        }
        const text = $("userInput").value;
        $("userInput").value = "";
        send(text);
    });
    $("userInput").addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
        event.preventDefault();
        if (!running) $("composer").requestSubmit();
    });

    // ---- Notes ----

    function notesChanged() {
        notesEngine.setNotes(notes.notes);
        renderNotes();
        render();
    }

    function renderNotes() {
        $("noteList").replaceChildren(...notes.notes.map((note) => el("li", {},
            el("button", { type: "button", className: "note-open", onclick: () => openSource({ noteId: note.id }) },
                el("strong", {}, note.title), el("small", {}, plural((note.text.match(/\S+/g) || []).length, "word"))),
            el("button", { type: "button", className: "icon-btn", "aria-label": `Delete ${note.title}`, onclick: () => deleteNote(note) }, icon("bin")))));
        $("loadSamples").hidden = notes.notes.some((note) => note.sample);
    }

    function openNotes() {
        $("noteErrors").replaceChildren();
        renderNotes();
        $("notesDialog").showModal();
    }

    function showNoteErrors(errors) {
        $("noteErrors").replaceChildren(...errors.map((text) => el("p", {}, text)));
    }

    function loadSamples() {
        const results = DEMO_NOTES.map((note) => notes.add({ ...note, sample: true }));
        const errors = results.filter((r) => r.error).map((r) => r.error);
        notesChanged();
        if ($("notesDialog").open) {
            showNoteErrors(errors);
            $("noteList").querySelector("button").focus();
        } else {
            if (errors.length) showNotice(errors.join(" "));
            $("userInput").focus();
        }
        $("announcer").textContent = `${plural(results.length - errors.length, "sample note")} loaded.`;
    }

    async function deleteNote(note) {
        const sure = await ask({ title: "Delete this note?", text: `“${note.title}” will be removed from this browser. Later answers will not use it.`, confirm: "Delete note" });
        if (!sure) return;
        notes.remove(note.id);
        notesChanged();
        ($("noteList").querySelector("button") || $("noteTitle")).focus();
    }

    $("openNotes").addEventListener("click", openNotes);
    $("loadSamples").addEventListener("click", loadSamples);

    $("noteForm").addEventListener("submit", (event) => {
        event.preventDefault();
        const { error, note } = notes.add({ title: $("noteTitle").value, text: $("noteText").value });
        showNoteErrors(error ? [error] : []);
        if (error) {
            $("noteText").focus();
            return;
        }
        $("noteForm").reset();
        notesChanged();
        $("announcer").textContent = `“${note.title}” added.`;
    });

    $("noteFiles").addEventListener("change", async () => {
        const errors = [];
        for (const file of [...$("noteFiles").files]) {
            let error = checkFile(file);
            if (!error) {
                try {
                    const text = decodeText(await file.arrayBuffer());
                    error = text === null ? `“${file.name}” is not plain UTF-8 text.`
                        : notes.add({ title: file.name.replace(/\.(txt|md)$/i, ""), text }).error;
                } catch (problem) {
                    error = `“${file.name}” could not be read.`;
                }
            }
            if (error) errors.push(error);
        }
        $("noteFiles").value = "";
        showNoteErrors(errors);
        notesChanged();
    });

    /** Shows a whole note with the cited passage marked and the quoted sentences marked more strongly. */
    function openSource(citation) {
        const note = notes.find(citation.noteId);
        const body = $("sourceText");
        $("sourceTitle").textContent = note ? note.title : citation.noteTitle;
        if (!note) {
            body.replaceChildren(el("p", { className: "quiet" }, "This note was deleted. The sentences quoted in the chat are all that is left of it."));
            $("sourceDialog").showModal();
            return;
        }
        if (citation.start === undefined) {
            body.replaceChildren(note.text);
            $("sourceDialog").showModal();
            body.scrollTop = 0;
            return;
        }
        // The marked block starts at the beginning of the line, so "# " or "- " stays inside it.
        const lineStart = note.text.lastIndexOf("\n", citation.start - 1) + 1;
        const start = note.text.slice(lineStart, citation.start).match(/^[\s#>*+\d.)-]*$/) ? lineStart : citation.start;
        const passage = el("span", { className: "passage" });
        let at = start;
        for (const quote of citation.quotes) {
            const from = note.text.indexOf(quote, at);
            if (from < 0 || from + quote.length > citation.end) continue;
            passage.append(note.text.slice(at, from), el("mark", {}, quote));
            at = from + quote.length;
        }
        passage.append(note.text.slice(at, citation.end));
        body.replaceChildren(note.text.slice(0, start), passage, note.text.slice(citation.end));
        $("sourceDialog").showModal();
        body.scrollTop = passage.offsetTop - body.clientHeight / 4;
    }

    // ---- Why this answer? ----

    function openWhy(message) {
        const leftOut = new Map(); // passage id -> place, for this panel only
        $("whyTitle").textContent = message.engine === "device" ? "Why these passages?" : "Why this answer?";

        const passageIds = (citations) => citations.map((c) => c.passageId).join(" ");
        const stale = passageIds(notesEngine.answer(message.question).citations) !== passageIds(message.citations);

        const answerColumn = (title, answer) => el("div", { className: "column" }, el("h4", {}, title),
            ...(answer.citations.length
                ? answer.citations.map((c) => el("div", {}, el("p", { className: "lead" }, place(c)), ...c.quotes.map((q) => el("p", {}, el("mark", {}, q)))))
                : [el("p", {}, answer.text)]));

        const termBar = (term) => {
            const fill = el("span", { className: "fill" });
            fill.style.width = `${Math.max(1, term.width * 100)}%`;
            return el("li", {},
                el("span", { className: "term" }, term.word, term.titleOnly ? el("small", {}, " in title") : null),
                el("span", { className: "bar", "aria-hidden": "true" }, fill),
                el("span", { className: "value" }, `${term.value.toFixed(2)} (${Math.round(term.share * 100)}%)`));
        };

        const draw = (focusId) => {
            const exclude = new Set(leftOut.keys());
            const why = explainAnswer(notesEngine, message.question, exclude);
            const { before, after, changed } = compareAnswers(notesEngine, message.question, exclude);
            const toggle = (id, name, out) => el("button", {
                type: "button", className: "soft-btn", "data-passage": id, "aria-label": `${out ? "Put back" : "Leave out"}: ${name}`,
                onclick: () => {
                    if (out) leftOut.delete(id);
                    else leftOut.set(id, name);
                    draw(id);
                }
            }, out ? "Put back" : "Leave this passage out");
            const words = (list) => list.map((t) => el("li", {}, t.word));

            const parts = [el("p", { className: "asked" }, message.question)];
            if (stale) parts.push(el("p", { className: "callout" }, "Your notes have changed since this answer. This panel shows how it would be answered now."));
            parts.push(el("h3", {}, "Words searched for"),
                why.found.length ? el("ul", { className: "words" }, ...words(why.found)) : el("p", { className: "quiet" }, "None of the question's words are in your notes."));
            if (why.notFound.length) parts.push(el("p", { className: "lead" }, "Not anywhere in your notes:"), el("ul", { className: "words absent" }, ...words(why.notFound)));

            if (leftOut.size) {
                parts.push(el("section", { className: "compare" },
                    el("h3", {}, "What changed"),
                    el("p", { role: "status" }, after.kind === "not-found" ? "Without it, nothing in your notes matches well enough."
                        : changed ? "The answer now rests on different passages." : "The answer is the same without it."),
                    el("ul", { className: "left-out" }, ...[...leftOut].map(([id, name]) => el("li", {}, el("span", {}, `Left out: ${name}`), toggle(id, name, true)))),
                    el("button", { type: "button", className: "soft-btn", onclick: () => { leftOut.clear(); draw(); } }, "Reset"),
                    el("div", { className: "columns" }, answerColumn("With every passage", before), answerColumn(`With ${leftOut.size} left out`, after)),
                    el("p", { className: "quiet" }, "This is only a test. Your notes and the chat are not changed.")));
            }

            parts.push(el("h3", {}, "Passages it used"));
            if (!why.passages.length) parts.push(el("p", { className: "quiet" }, "None match well enough."));
            why.passages.forEach((passage, i) => parts.push(el("article", { className: "evidence" },
                el("header", {}, el("span", { className: "number" }, String(i + 1)), el("h4", {}, place(passage)),
                    el("span", { className: "score" }, `score ${passage.score.toFixed(2)}`)),
                el("ul", { className: "bars" }, ...passage.terms.map(termBar)),
                el("details", {}, el("summary", {}, "Read the passage"), el("p", { className: "passage-text" }, passage.text)),
                toggle(passage.id, place(passage), false))));
            parts.push(el("p", { className: "quiet method" },
                "A score measures word overlap, not the chance of being right. Rarer words add more, repeats add less each time, and long passages are marked down. " +
                `A passage needs at least ${plural(why.needed, "word")} from this question, and a score of at least 35% of the best one.`));

            const body = $("whyBody");
            body.replaceChildren(...parts);
            if (focusId) {
                body.scrollTop = 0;
                const again = [...body.querySelectorAll("[data-passage]")].find((b) => b.dataset.passage === focusId);
                if (again) {
                    again.focus();
                    again.closest("section, article").scrollIntoView({ block: "nearest" });
                }
            } else if ($("whyDialog").open) {
                const first = body.querySelector("[data-passage]");
                if (first) first.focus();
            }
        };

        draw();
        $("whyDialog").showModal();
        $("whyBody").scrollTop = 0;
    }

    // ---- Settings and on-device AI ----

    const DEVICE_STATES = {
        missing: "Not available: this browser has no built-in model. Notes search works as usual.",
        unavailable: "Not available: Chrome says this computer or language is not supported. Notes search works as usual.",
        downloadable: "Off. The model is not on this computer yet, so turning it on starts the download.",
        downloading: "Off. Chrome is already downloading the model.",
        available: "Off. The model is already on this computer."
    };
    let starting = null; // AbortController while the model is being prepared

    async function showDevice() {
        const button = $("deviceToggle");
        const state = $("deviceState");
        $("deviceProgress").hidden = !starting;
        $("mode").textContent = deviceEngine.isOn ? "On-device AI, can be wrong" : "Notes search, not AI";
        if (starting) {
            button.disabled = false;
            button.textContent = "Cancel";
            state.textContent = "Preparing the model. You can close this window and keep using notes search.";
            return;
        }
        $("languageSelect").disabled = !deviceEngine.isOn;
        if (deviceEngine.isOn) {
            button.disabled = false;
            button.textContent = "Turn off on-device AI";
            state.textContent = "On until you turn it off or close this page.";
            return;
        }
        button.textContent = "Turn on on-device AI";
        const found = await deviceEngine.availability(settings.language);
        if (starting || deviceEngine.isOn) return;
        state.textContent = DEVICE_STATES[found] || DEVICE_STATES.unavailable;
        button.disabled = !["downloadable", "downloading", "available"].includes(found);
    }

    async function startDevice(language) {
        const controller = new AbortController();
        starting = controller;
        $("deviceProgress").value = 0;
        showDevice();
        let problem = "";
        try {
            await deviceEngine.turnOn(language, {
                signal: controller.signal,
                onProgress: (loaded) => { $("deviceProgress").value = loaded; }
            });
        } catch (error) {
            problem = controller.signal.aborted ? "Cancelled. Notes search is still on." : "On-device AI could not start. Notes search is still on.";
        }
        starting = null;
        await showDevice();
        if (problem) $("deviceState").textContent = problem;
        return !problem;
    }

    $("deviceToggle").addEventListener("click", () => {
        if (starting) {
            starting.abort();
        } else if (deviceEngine.isOn) {
            stopReply();
            deviceEngine.turnOff();
            showDevice();
        } else {
            startDevice(settings.language);
        }
    });

    $("openSettings").addEventListener("click", () => {
        $("nameInput").value = settings.name === "User" ? "" : settings.name;
        $("nameInput").placeholder = "Enter your name";
        $("themeSelect").value = settings.theme;
        $("languageSelect").value = settings.language;
        showDevice();
        $("profileModal").showModal();
    });

    $("settingsForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const language = $("languageSelect").value;
        settings.update({ name: $("nameInput").value, theme: $("themeSelect").value, language });
        $("profileModal").close();
        render();
        if (deviceEngine.isOn && deviceEngine.language !== language) {
            stopReply();
            deviceEngine.turnOff();
            if (!await startDevice(language)) showNotice("On-device AI could not start in that language, so notes search is on.");
        }
    });

    // Another tab saved something: show it, so this tab does not overwrite it later.
    window.addEventListener("storage", (event) => {
        if (running || (event.key && !event.key.startsWith("chatmate."))) return;
        const activeId = chats.activeId;
        settings.load();
        notes.load();
        chats.load();
        if (chats.find(activeId)) chats.activeId = activeId;
        notesEngine.setNotes(notes.notes);
        renderNotes();
        render();
    });

    render();
})();
