/*
 * Demo login. There are no accounts: nothing typed here is checked or sent.
 * The email is saved in this browser only when "Remember Me" is ticked, and
 * the password is never read beyond asking whether the box is empty.
 */
(function () {
    "use strict";

    const form = document.getElementById("loginForm");
    const email = document.getElementById("email");
    const password = document.getElementById("password");
    const rememberMe = document.getElementById("rememberMe");
    const message = document.getElementById("loginMessage");

    function openChat() {
        window.location.href = "chat.html";
    }

    function say(text) {
        message.textContent = text;
    }

    try {
        const savedEmail = localStorage.getItem("savedEmail");
        if (savedEmail) {
            email.value = savedEmail;
            rememberMe.checked = true;
        }
    } catch (error) {
        // Storage is blocked: the form still works, it just cannot remember.
    }

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!email.value.trim() || !password.value) {
            say("Enter an email and any made-up password, or continue as a guest.");
            (email.value.trim() ? password : email).focus();
            return;
        }
        try {
            if (rememberMe.checked) localStorage.setItem("savedEmail", email.value.trim());
            else localStorage.removeItem("savedEmail");
        } catch (error) {
            // Same as above.
        }
        openChat();
    });

    document.getElementById("googleBtn").addEventListener("click", openChat);

    document.getElementById("forgotPassword").addEventListener("click", () => {
        say("This is a demo login. There are no accounts, so there is no password to reset and no email is sent.");
    });
})();
