const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { createApp } = require("../server");

const allowedOrigin = "https://www.ahmed24.com";
const adminToken = "test-admin-token";

function createTestApp({ pool: poolOverrides = {}, ...appOverrides } = {}) {
    const pool = {
        async query() {
            return { rows: [], rowCount: 0 };
        },
        ...poolOverrides
    };
    return createApp({
        pool,
        googleClient: null,
        googleClientId: "",
        allowedOrigins: [allowedOrigin],
        geminiApiKey: "",
        geminiModel: "gemini-2.5-flash",
        adminApiToken: adminToken,
        stripeSecretKey: "",
        stripeWebhookSecret: "",
        publicAppUrl: "",
        ...appOverrides
    });
}

async function withServer(t, app) {
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    return `http://127.0.0.1:${server.address().port}`;
}

test("status exposes feature availability without returning credentials", async t => {
    const baseUrl = await withServer(t, createTestApp());
    const response = await fetch(`${baseUrl}/api/status`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        configured: false,
        googleSignIn: false,
        gemini: false
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
});

test("Google sign-in fails closed when OAuth is not configured", async t => {
    const baseUrl = await withServer(t, createTestApp());
    const response = await fetch(`${baseUrl}/api/auth/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential: "valid-looking-token" })
    });
    assert.equal(response.status, 503);
});

test("Gemini can be used without sign-in and keeps the anonymous IP limit in PostgreSQL", async t => {
    let geminiRequests = 0;
    let clientKey;
    const app = createTestApp({
        geminiApiKey: "server-only-test-key",
        pool: {
            async query(sql, values) {
                if (sql.includes("INSERT INTO gemini_public_usage")) {
                    clientKey = values[0];
                    return { rows: [{ request_count: 1 }], rowCount: 1 };
                }
                return { rows: [], rowCount: 0 };
            }
        },
        geminiFetch: async (_url, options) => {
            geminiRequests += 1;
            assert.equal(options.headers["x-goog-api-key"], "server-only-test-key");
            return {
                ok: true,
                json: async () => ({
                    candidates: [{ content: { parts: [{ text: "Odpowiedź Gemini." }] } }]
                })
            };
        }
    });
    const baseUrl = await withServer(t, app);
    const response = await fetch(`${baseUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Pomóż mi zaplanować dzień." })
    });

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: "Odpowiedź Gemini." });
    assert.equal(geminiRequests, 1);
    assert.match(clientKey, /^[a-f0-9]{64}$/);
    assert.notEqual(clientKey, "127.0.0.1");
});

test("Gemini rejects anonymous requests after the hourly IP limit without calling Gemini", async t => {
    let geminiRequests = 0;
    const app = createTestApp({
        geminiApiKey: "server-only-test-key",
        pool: {
            async query(sql) {
                if (sql.includes("INSERT INTO gemini_public_usage")) {
                    return { rows: [], rowCount: 0 };
                }
                return { rows: [], rowCount: 0 };
            }
        },
        geminiFetch: async () => {
            geminiRequests += 1;
            throw new Error("Should not call Gemini after limit");
        }
    });
    const baseUrl = await withServer(t, app);
    const response = await fetch(`${baseUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Prośba o odpowiedź." })
    });

    assert.equal(response.status, 429);
    assert.equal(geminiRequests, 0);
});

test("Stripe Checkout requires sign-in and creates a fixed-amount session for the authenticated account", async t => {
    let checkoutForm;
    let storedSessionId;
    const app = createTestApp({
        allowedOrigins: [allowedOrigin, "https://wokthyu.github.io"],
        pool: {
            async query(sql) {
                if (sql.includes("FROM app_sessions s")) {
                    return {
                        rows: [{
                            token_hash: "test-session-hash",
                            id: "42",
                            email: "member@example.test",
                            display_name: "Member",
                            is_pro: false
                        }],
                        rowCount: 1
                    };
                }
                return { rows: [], rowCount: 0 };
            },
            async connect() {
                return {
                    async query(sql, values = []) {
                        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
                            return { rows: [], rowCount: 0 };
                        }
                        if (sql.includes("SELECT id, payment_method, stripe_checkout_session_id")) {
                            return { rows: [], rowCount: 0 };
                        }
                        if (sql.includes("INSERT INTO pro_requests")) {
                            return {
                                rows: [{
                                    id: values[0],
                                    payment_method: "stripe",
                                    stripe_checkout_session_id: null,
                                    stripe_checkout_attempt: 0
                                }],
                                rowCount: 1
                            };
                        }
                        if (sql.includes("UPDATE pro_requests") && sql.includes("stripe_checkout_session_id")) {
                            storedSessionId = values[1];
                            return { rows: [], rowCount: 1 };
                        }
                        throw new Error(`Unexpected test SQL: ${sql}`);
                    },
                    release() {}
                };
            }
        },
        stripeSecretKey: "sk_test_server_only",
        stripeWebhookSecret: "whsec_test",
        publicAppUrl: "https://wokthyu.github.io/7/",
        stripeFetch: async (url, options) => {
            assert.equal(url, "https://api.stripe.com/v1/checkout/sessions");
            assert.equal(options.headers.Authorization, "Bearer sk_test_server_only");
            checkoutForm = options.body;
            return {
                ok: true,
                json: async () => ({
                    id: "cs_test_checkout",
                    url: "https://checkout.stripe.com/c/pay/cs_test_checkout",
                    mode: "payment",
                    amount_total: 2500,
                    currency: "pln"
                })
            };
        }
    });
    const baseUrl = await withServer(t, app);
    const unauthorized = await fetch(`${baseUrl}/api/pro/stripe-checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
    });
    assert.equal(unauthorized.status, 401);

    const response = await fetch(`${baseUrl}/api/pro/stripe-checkout`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${"test-user-session-token-".repeat(3)}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({})
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        url: "https://checkout.stripe.com/c/pay/cs_test_checkout"
    });
    assert.equal(storedSessionId, "cs_test_checkout");
    assert.equal(checkoutForm.get("line_items[0][price_data][unit_amount]"), "2500");
    assert.equal(checkoutForm.get("line_items[0][price_data][currency]"), "pln");
    assert.equal(checkoutForm.get("customer_email"), "member@example.test");
    assert.equal(checkoutForm.get("success_url"), "https://wokthyu.github.io/7/?pro_payment=success");
});

test("Stripe webhook verifies its signature and activates Pro only once for a matching paid session", async t => {
    const webhookSecret = "whsec_test_only";
    const event = {
        id: "evt_test_paid",
        type: "checkout.session.completed",
        data: {
            object: {
                id: "cs_test_checkout",
                object: "checkout.session",
                mode: "payment",
                payment_status: "paid",
                amount_total: 2500,
                currency: "pln",
                client_reference_id: "request-1",
                metadata: { request_id: "request-1", user_id: "42" }
            }
        }
    };
    const rawBody = JSON.stringify(event);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = crypto.createHmac("sha256", webhookSecret)
        .update(`${timestamp}.${rawBody}`)
        .digest("hex");
    let proActivationCount = 0;
    let processedEvent = false;
    const app = createTestApp({
        stripeWebhookSecret: webhookSecret,
        pool: {
            async connect() {
                return {
                    async query(sql) {
                        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
                            return { rows: [], rowCount: 0 };
                        }
                        if (sql.includes("INSERT INTO stripe_webhook_events")) {
                            if (processedEvent) return { rows: [], rowCount: 0 };
                            processedEvent = true;
                            return { rows: [{ event_id: event.id }], rowCount: 1 };
                        }
                        if (sql.includes("FROM pro_requests") && sql.includes("stripe_checkout_session_id")) {
                            return { rows: [{ id: "request-1", user_id: "42", status: "pending" }], rowCount: 1 };
                        }
                        if (sql.includes("UPDATE app_users SET is_pro")) {
                            proActivationCount += 1;
                            return { rows: [], rowCount: 1 };
                        }
                        return { rows: [], rowCount: 1 };
                    },
                    release() {}
                };
            }
        }
    });
    const baseUrl = await withServer(t, app);
    const sendWebhook = () => fetch(`${baseUrl}/api/stripe/webhook`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Stripe-Signature": `t=${timestamp},v1=${signature}`
        },
        body: rawBody
    });

    const first = await sendWebhook();
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { received: true });
    const replay = await sendWebhook();
    assert.equal(replay.status, 200);
    assert.equal(proActivationCount, 1);
});

test("Stripe webhook rejects an invalid signature without touching payment records", async t => {
    let databaseCalls = 0;
    const app = createTestApp({
        stripeWebhookSecret: "whsec_test_only",
        pool: {
            async connect() {
                databaseCalls += 1;
                throw new Error("Invalid signature reached database");
            }
        }
    });
    const baseUrl = await withServer(t, app);
    const response = await fetch(`${baseUrl}/api/stripe/webhook`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Stripe-Signature": `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}`
        },
        body: JSON.stringify({ id: "evt_invalid", type: "checkout.session.completed" })
    });
    assert.equal(response.status, 400);
    assert.equal(databaseCalls, 0);
});

test("CORS accepts the configured custom domain and rejects other origins", async t => {
    const baseUrl = await withServer(t, createTestApp());
    const accepted = await fetch(`${baseUrl}/api/status`, {
        method: "OPTIONS",
        headers: {
            Origin: allowedOrigin,
            "Access-Control-Request-Method": "POST"
        }
    });
    assert.equal(accepted.status, 204);
    assert.equal(accepted.headers.get("access-control-allow-origin"), allowedOrigin);

    const rejected = await fetch(`${baseUrl}/api/status`, {
        method: "OPTIONS",
        headers: { Origin: "https://not-allowed.example" }
    });
    assert.equal(rejected.status, 403);
});

test("admin routes require the configured bearer token", async t => {
    const baseUrl = await withServer(t, createTestApp());
    const denied = await fetch(`${baseUrl}/api/admin/pro-requests`);
    assert.equal(denied.status, 401);

    const allowed = await fetch(`${baseUrl}/api/admin/pro-requests`, {
        headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(allowed.status, 200);
    assert.deepEqual(await allowed.json(), { requests: [] });
});

test("malformed JSON receives a client error with CORS headers", async t => {
    const baseUrl = await withServer(t, createTestApp());
    const response = await fetch(`${baseUrl}/api/auth/google`, {
        method: "POST",
        headers: {
            Origin: allowedOrigin,
            "Content-Type": "application/json"
        },
        body: "{"
    });
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("access-control-allow-origin"), allowedOrigin);
    assert.match((await response.json()).error, /JSON/);
});
