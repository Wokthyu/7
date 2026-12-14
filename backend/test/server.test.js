const test = require("node:test");
const assert = require("node:assert/strict");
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
