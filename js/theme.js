/* Runs before the page is drawn, so a saved light theme does not flash dark first. */
(function () {
    "use strict";
    let theme = "dark";
    try {
        const saved = JSON.parse(localStorage.getItem("chatmate.settings"));
        if (saved && saved.theme === "light") theme = "light";
    } catch (error) {
        // Blocked or unreadable storage: keep the default. The chat page reports it.
    }
    document.documentElement.dataset.theme = theme;
})();
