(() => {
    const config = window.CHRONOMATRYCA_CONFIG || {};
    const apiBaseUrl = String(config.apiBaseUrl || "").trim().replace(/\/+$/, "");
    const googleClientId = String(config.googleClientId || "").trim();
    const sessionKey = "chronomatryca_session_v1";
    let user = null;
    let hasPro = false;
    let googleScriptLoading = false;

    const getToken = () => sessionStorage.getItem(sessionKey) || "";

    function setStatus(elementId, message) {
        const element = document.getElementById(elementId);
        if (element) element.textContent = message;
    }

    async function readJson(response) {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
            const error = new Error(body.error || `Błąd serwera (${response.status}).`);
            error.status = response.status;
            throw error;
        }
        return body;
    }

    async function apiFetch(path, options = {}) {
        if (!apiBaseUrl) {
            throw new Error("Serwer aplikacji nie jest jeszcze skonfigurowany.");
        }
        const headers = new Headers(options.headers || {});
        const token = getToken();
        if (token) headers.set("Authorization", `Bearer ${token}`);
        if (options.body && !headers.has("Content-Type")) {
            headers.set("Content-Type", "application/json");
        }
        return fetch(`${apiBaseUrl}${path}`, { ...options, headers });
    }

    function renderAccount() {
        const signedInPanel = document.getElementById("signedInPanel");
        const signInButton = document.getElementById("googleSignInButton");
        const email = document.getElementById("signedInEmail");
        const openButton = document.getElementById("openAccountModalBtn");
        if (signedInPanel) signedInPanel.classList.toggle("hidden", !user);
        if (signInButton) signInButton.classList.toggle("hidden", Boolean(user));
        if (email) email.textContent = user ? user.email : "";
        if (openButton) openButton.textContent = user ? "Konto Google" : "Zaloguj Google";
    }

    async function refreshAccount() {
        if (!apiBaseUrl) {
            setStatus("accountStatus", "Logowanie i Gemini będą dostępne po skonfigurowaniu serwera.");
            renderAccount();
            window.dispatchEvent(new Event("chronomatryca:authchange"));
            return false;
        }
        const token = getToken();
        if (!token) {
            user = null;
            hasPro = false;
            setStatus("accountStatus", "Zaloguj się przez Google, aby korzystać z Gemini.");
            renderAccount();
            window.dispatchEvent(new Event("chronomatryca:authchange"));
            return false;
        }
        try {
            const result = await readJson(await apiFetch("/api/auth/me", { cache: "no-store" }));
            user = result.user;
            hasPro = result.isPro === true;
            setStatus("accountStatus", hasPro
                ? "Konto Google połączone. Dostęp Pro jest aktywny."
                : "Konto Google połączone. Gemini jest dostępne; własne dane wymagają dostępu Pro.");
            renderAccount();
            window.dispatchEvent(new Event("chronomatryca:authchange"));
            return true;
        } catch (error) {
            if (error.status === 401 || error.status === 403) {
                sessionStorage.removeItem(sessionKey);
                user = null;
                hasPro = false;
            }
            setStatus("accountStatus", error.message);
            renderAccount();
            window.dispatchEvent(new Event("chronomatryca:authchange"));
            return false;
        }
    }

    async function onGoogleCredential(response) {
        try {
            setStatus("accountStatus", "Weryfikuję konto Google…");
            const result = await readJson(await apiFetch("/api/auth/google", {
                method: "POST",
                body: JSON.stringify({ credential: response.credential })
            }));
            if (!result.token || !result.user) {
                throw new Error("Serwer nie zwrócił sesji logowania.");
            }
            sessionStorage.setItem(sessionKey, result.token);
            user = result.user;
            hasPro = result.isPro === true;
            renderAccount();
            await refreshAccount();
        } catch (error) {
            setStatus("accountStatus", `Nie udało się zalogować: ${error.message}`);
        }
    }

    function renderGoogleButton() {
        if (!googleClientId) {
            setStatus("accountStatus", "Logowanie Google wymaga skonfigurowania publicznego identyfikatora OAuth.");
            return;
        }
        if (!window.google?.accounts?.id || !document.getElementById("googleSignInButton")) return;
        window.google.accounts.id.initialize({
            client_id: googleClientId,
            callback: onGoogleCredential,
            auto_select: false
        });
        window.google.accounts.id.renderButton(
            document.getElementById("googleSignInButton"),
            { theme: "outline", size: "large", text: "continue_with", shape: "rectangular", locale: "pl" }
        );
    }

    function loadGoogleIdentity() {
        if (!googleClientId) {
            renderGoogleButton();
            return;
        }
        if (window.google?.accounts?.id) {
            renderGoogleButton();
            return;
        }
        if (googleScriptLoading) return;
        googleScriptLoading = true;
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.onload = renderGoogleButton;
        script.onerror = () => setStatus("accountStatus", "Nie udało się załadować logowania Google.");
        document.head.appendChild(script);
    }

    function openAccountModal() {
        const modal = document.getElementById("accountModal");
        if (modal) modal.classList.remove("hidden");
        loadGoogleIdentity();
        refreshAccount();
    }

    function openProModal(message = "") {
        const modal = document.getElementById("proAccessModal");
        if (modal) modal.classList.remove("hidden");
        setStatus("proAccessStatus", message);
    }

    async function requirePro() {
        if (hasPro && getToken()) return true;
        openProModal(user
            ? "Własne dane wymagają jednorazowego dostępu Pro i potwierdzonego kodu."
            : "Najpierw zaloguj się przez Google. Po opłaceniu właściciel ręcznie potwierdzi przelew i przekaże kod.");
        return false;
    }

    async function loadUserData() {
        const result = await readJson(await apiFetch("/api/pro/data", { cache: "no-store" }));
        return result.matrixData;
    }

    async function saveUserData(matrixData) {
        await readJson(await apiFetch("/api/pro/data", {
            method: "PUT",
            body: JSON.stringify({ matrixData })
        }));
    }

    async function requestPayment() {
        if (!user) {
            openAccountModal();
            setStatus("proAccessStatus", "Zaloguj się przez Google przed zgłoszeniem przelewu.");
            return;
        }
        try {
            const result = await readJson(await apiFetch("/api/pro/requests", {
                method: "POST",
                body: JSON.stringify({})
            }));
            setStatus("proAccessStatus", `Zgłoszenie ${result.requestId} zapisane. Właściciel ręcznie sprawdzi przelew.`);
        } catch (error) {
            setStatus("proAccessStatus", error.message);
        }
    }

    async function redeemCode() {
        if (!user) {
            openAccountModal();
            setStatus("proAccessStatus", "Zaloguj się na konto Google, dla którego ma być aktywowany dostęp.");
            return;
        }
        const input = document.getElementById("proUnlockCodeInput");
        const code = input ? input.value.trim() : "";
        if (!code) {
            setStatus("proAccessStatus", "Wpisz kod otrzymany od właściciela.");
            return;
        }
        try {
            await readJson(await apiFetch("/api/pro/redeem", {
                method: "POST",
                body: JSON.stringify({ code })
            }));
            await refreshAccount();
            if (input) input.value = "";
            setStatus("proAccessStatus", hasPro ? "Dostęp Pro został aktywowany na tym koncie Google." : "Nie udało się potwierdzić dostępu Pro.");
        } catch (error) {
            setStatus("proAccessStatus", error.message);
        }
    }

    async function signOut() {
        let logoutError = null;
        if (getToken() && apiBaseUrl) {
            try {
                await readJson(await apiFetch("/api/auth/logout", { method: "POST" }));
            } catch (error) {
                logoutError = error;
            }
        }
        sessionStorage.removeItem(sessionKey);
        user = null;
        hasPro = false;
        if (window.google?.accounts?.id) window.google.accounts.id.disableAutoSelect();
        await refreshAccount();
        if (logoutError) {
            setStatus("accountStatus", `Wylogowano z tej przeglądarki, ale serwer nie potwierdził unieważnienia sesji: ${logoutError.message}`);
        }
    }

    window.CHRONOMATRYCA_AUTH = {
        apiFetch,
        getToken,
        hasPro: () => hasPro,
        isSignedIn: () => Boolean(user && getToken()),
        loadUserData,
        openAccountModal,
        openProModal,
        refreshAccount,
        redeemCode,
        renderGoogleButton,
        requestPayment,
        requirePro,
        saveUserData,
        signOut
    };

    document.addEventListener("DOMContentLoaded", () => {
        document.getElementById("openAccountModalBtn")?.addEventListener("click", openAccountModal);
        document.getElementById("openAccountModalFromStartBtn")?.addEventListener("click", openAccountModal);
        document.getElementById("closeAccountModalBtn")?.addEventListener("click", () => {
            document.getElementById("accountModal")?.classList.add("hidden");
        });
        document.getElementById("closeProModalBtn")?.addEventListener("click", () => {
            document.getElementById("proAccessModal")?.classList.add("hidden");
        });
        document.getElementById("requestProPaymentBtn")?.addEventListener("click", requestPayment);
        document.getElementById("redeemProCodeBtn")?.addEventListener("click", redeemCode);
        document.getElementById("signOutGoogleBtn")?.addEventListener("click", signOut);
        document.getElementById("openAccountFromProBtn")?.addEventListener("click", openAccountModal);
        document.getElementById("accountModal")?.addEventListener("click", event => {
            if (event.target.id === "accountModal") event.currentTarget.classList.add("hidden");
        });
        document.getElementById("proAccessModal")?.addEventListener("click", event => {
            if (event.target.id === "proAccessModal") event.currentTarget.classList.add("hidden");
        });
        loadGoogleIdentity();
        refreshAccount();
    });
})();
