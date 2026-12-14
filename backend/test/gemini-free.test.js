const test = require("node:test");
const assert = require("node:assert/strict");
const { createGeminiFreeApp } = require("../gemini-free-server");

const allowedOrigin = "https://wokthyu.github.io";

async function withServer(t, app) {
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    return `http://127.0.0.1:${server.address().port}`;
}

test("standalone Gemini API health works without a database or API key", async t => {
    const baseUrl = await withServer(t, createGeminiFreeApp());
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });

    const status = await fetch(`${baseUrl}/api/status`);
    assert.deepEqual(await status.json(), { configured: false, gemini: false });
});

test("Gemini API returns a clear configuration error when its server key is missing", async t => {
    const baseUrl = await withServer(t, createGeminiFreeApp());
    const response = await fetch(`${baseUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Napisz krótką sugestię." })
    });

    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /nie jest skonfigurowane/i);
});

test("anonymous Gemini generation keeps the API key server-side and allows the configured origin", async t => {
    let geminiRequests = 0;
    const app = createGeminiFreeApp({
        allowedOrigins: [allowedOrigin],
        geminiApiKey: "server-only-test-key",
        geminiFetch: async (url, options) => {
            geminiRequests += 1;
            assert.match(url, /models\/gemini-2\.5-flash:generateContent$/);
            assert.equal(options.headers["x-goog-api-key"], "server-only-test-key");
            assert.match(options.body, /Wskazówki z matrycy/);
            return {
                ok: true,
                json: async () => ({
                    candidates: [{ content: { parts: [{ text: "Zaplanuj dzień spokojnie." }] } }]
                })
            };
        }
    });
    const baseUrl = await withServer(t, app);
    const response = await fetch(`${baseUrl}/api/generate`, {
        method: "POST",
        headers: {
            Origin: allowedOrigin,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ prompt: "Wskazówki z matrycy" })
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), allowedOrigin);
    assert.deepEqual(await response.json(), { text: "Zaplanuj dzień spokojnie." });
    assert.equal(geminiRequests, 1);
});

test("Gemini-only API applies an hourly in-memory limit to anonymous requests", async t => {
    let geminiRequests = 0;
    const baseUrl = await withServer(t, createGeminiFreeApp({
        allowedOrigins: [allowedOrigin],
        geminiApiKey: "server-only-test-key",
        now: () => 60 * 60 * 1000,
        geminiFetch: async () => {
            geminiRequests += 1;
            return {
                ok: true,
                json: async () => ({
                    candidates: [{ content: { parts: [{ text: "Odpowiedź." }] } }]
                })
            };
        }
    }));

    for (let request = 0; request < 10; request += 1) {
        const response = await fetch(`${baseUrl}/api/generate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt: "Zapytanie." })
        });
        assert.equal(response.status, 200);
    }

    const limited = await fetch(`${baseUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "Jeszcze jedno zapytanie." })
    });
    assert.equal(limited.status, 429);
    assert.equal(geminiRequests, 10);
});

test("Gemini-only API rejects unknown origins", async t => {
    const baseUrl = await withServer(t, createGeminiFreeApp({
        allowedOrigins: [allowedOrigin],
        geminiApiKey: "server-only-test-key"
    }));
    const response = await fetch(`${baseUrl}/api/status`, {
        headers: { Origin: "https://untrusted.example" }
    });
    assert.equal(response.status, 403);
});
