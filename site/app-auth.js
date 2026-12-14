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
        if (openButton) openButton.textContent = user ? "Konto" : "Zaloguj";
    }

    async function refreshAccount() {
        if (!apiBaseUrl) {
            setStatus("accountStatus", "Gemini działa bez logowania po skonfigurowaniu serwera. Konto służy wyłącznie do synchronizacji Pro.");
            renderAccount();
            window.dispatchEvent(new Event("chronomatryca:authchange"));
            return false;
        }
        const token = getToken();
        if (!token) {
            user = null;
            hasPro = false;
            setStatus("accountStatus", "Gemini jest dostępne bez logowania. Zaloguj się tylko wtedy, gdy chcesz używać synchronizacji Pro.");
            renderAccount();
            window.dispatchEvent(new Event("chronomatryca:authchange"));
            return false;
        }
        try {
            const result = await readJson(await apiFetch("/api/auth/me", { cache: "no-store" }));
            user = result.user;
            hasPro = result.isPro === true;
            setStatus("accountStatus", hasPro
                ? "Konto połączone. Synchronizacja Pro jest aktywna; Gemini działa dla wszystkich."
                : "Konto połączone. Gemini działa dla wszystkich; synchronizacja Pro jest opcjonalna.");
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
            setStatus("accountStatus", "Logowanie wymaga skonfigurowania publicznego identyfikatora OAuth.");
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
            setStatus("proAccessStatus", "Zaloguj się przed zgłoszeniem synchronizacji Pro.");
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

    async function startStripeCheckout() {
        if (!user || !getToken()) {
            openAccountModal();
            setStatus("proAccessStatus", "Zaloguj się, aby rozpocząć bezpieczną płatność Stripe.");
            return;
        }
        const button = document.getElementById("stripeProPaymentBtn");
        if (button) button.disabled = true;
        try {
            const result = await readJson(await apiFetch("/api/pro/stripe-checkout", {
                method: "POST",
                body: JSON.stringify({})
            }));
            const checkoutUrl = new URL(result.url);
            if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "checkout.stripe.com") {
                throw new Error("Serwer zwrócił nieprawidłowy adres płatności Stripe.");
            }
            window.location.assign(checkoutUrl.href);
        } catch (error) {
            setStatus("proAccessStatus", error.message);
            if (button) button.disabled = false;
        }
    }

    async function redeemCode() {
        if (!user) {
            openAccountModal();
            setStatus("proAccessStatus", "Zaloguj się na konto, dla którego ma być aktywowana synchronizacja Pro.");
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
        startStripeCheckout,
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
        document.getElementById("stripeProPaymentBtn")?.addEventListener("click", startStripeCheckout);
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
        const paymentReturn = new URLSearchParams(window.location.search).get("pro_payment");
        if (paymentReturn === "success" || paymentReturn === "cancel") {
            const returnUrl = new URL(window.location.href);
            returnUrl.searchParams.delete("pro_payment");
            window.history.replaceState(null, "", returnUrl);
            openProModal();
            if (paymentReturn === "cancel") {
                setStatus("proAccessStatus", "Płatność Stripe została anulowana. Możesz spróbować ponownie.");
            } else {
                setStatus("proAccessStatus", "Płatność zakończona. Oczekuję na bezpieczne potwierdzenie Stripe…");
                (async () => {
                    for (let attempt = 0; attempt < 8; attempt += 1) {
                        await refreshAccount();
                        if (hasPro) {
                            setStatus("proAccessStatus", "Płatność potwierdzona. Synchronizacja Pro jest aktywna.");
                            return;
                        }
                        await new Promise(resolve => setTimeout(resolve, 1500));
                    }
                    setStatus("proAccessStatus", "Płatność oczekuje na potwierdzenie. Odśwież konto za chwilę; nie ponawiaj płatności.");
                })();
            }
        }
    });
})();
