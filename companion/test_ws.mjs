import assert from "node:assert/strict";
import { test } from "node:test";
import WebSocket from "ws";

const URL = "ws://127.0.0.1:47821";

test("rejects untrusted origin with 403", async () => {
  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(URL, { headers: { Origin: "https://evil.example.com" } });
        ws.on("open", () => {
          ws.close();
          resolve();
        });
        ws.on("error", reject);
      }),
    /403|Unexpected server response/
  );
});

test("accepts trusted localhost origin, issues sessionToken, and handles active state", async () => {
  const ws = new WebSocket(URL, { headers: { Origin: "http://localhost:5173" } });

  const hello = await new Promise((resolve, reject) => {
    ws.on("message", (raw) => resolve(JSON.parse(raw.toString())));
    ws.on("error", reject);
  });

  assert.equal(hello.type, "hello");
  assert.equal(typeof hello.sessionToken, "string");
  assert.ok(hello.sessionToken.length > 10);

  ws.send(
    JSON.stringify({
      type: "state",
      sessionToken: hello.sessionToken,
      active: true,
      phase: "recording",
      elapsedText: "00:05",
      cameraEnabled: true,
      cameraVisible: true,
    })
  );

  await new Promise((r) => setTimeout(r, 150));

  ws.send(
    JSON.stringify({
      type: "state",
      sessionToken: hello.sessionToken,
      active: false,
    })
  );

  await new Promise((r) => setTimeout(r, 100));
  ws.close();
});
