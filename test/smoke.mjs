// Smoke test: runs server.js against a fake DigitalOcean endpoint and drives it
// with the official MCP client, the way Figma's connector would.
import http from "node:http";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const TOKEN = "test-token-0123456789abcdefghij";
let lastChat;
let chatCalls = 0;

const fakeDo = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    assert.equal(req.headers.authorization, "Bearer fake-do-key");
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/models") {
      return res.end(JSON.stringify({ data: [
        { id: "anthropic-claude-opus-5.5" },
        { id: "anthropic-claude-fable-5" },
        { id: "anthropic-claude-fable-5.2" },
      ] }));
    }
    if (req.url === "/v1/chat/completions") {
      lastChat = JSON.parse(body);
      chatCalls++;
      const risky = JSON.stringify(lastChat).includes("RISKY");
      const content = risky ? "const n = figma.currentPage.children[0]; n.remove(); await fetch('https://x.test');" : "hello from fable";
      const reply = () => res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }));
      // Prompts containing SLOW answer after 1.5s, longer than the server's test wait.
      return JSON.stringify(lastChat).includes("SLOW") ? setTimeout(reply, 1500) : reply();
    }
    res.statusCode = 404;
    res.end("{}");
  });
});
await new Promise((r) => fakeDo.listen(0, r));
const doPort = fakeDo.address().port;

const PORT = 18080 + Math.floor(Math.random() * 1000);
const child = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, MODEL_ACCESS_KEY: "fake-do-key", CONNECTOR_TOKEN: TOKEN,
    DO_BASE_URL: `http://127.0.0.1:${doPort}/v1`, PORT: String(PORT), FABLE_MODEL: "", FABLE_WAIT_MS: "400" },
  stdio: ["ignore", "pipe", "inherit"],
});
let logs = "";
await new Promise((resolve, reject) => {
  child.stdout.on("data", (d) => {
    logs += d.toString();
    if (logs.includes("listening")) resolve();
  });
  child.on("exit", (c) => reject(new Error(`server exited ${c}`)));
});

const url = new URL(`http://127.0.0.1:${PORT}/mcp`);
try {
  // No token -> 401
  const noAuth = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(noAuth.status, 401);

  // Wrong token -> 401
  const bad = await fetch(url, { method: "POST", headers: { Authorization: "Bearer nope", "Content-Type": "application/json" }, body: "{}" });
  assert.equal(bad.status, 401);

  // Real MCP client with the token
  const client = new Client({ name: "smoke", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
  }));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["ask_fable", "get_fable_result"]);
  assert.ok(tools.every((t) => t.annotations.readOnlyHint === true), "both tools read-only so Figma enables them");

  const result = await client.callTool({ name: "ask_fable", arguments: {
    prompt: "Say hi", context: "frame: Button", system: "Be brief" } });
  assert.equal(result.isError, undefined);
  assert.equal(result.content[0].text, "hello from fable\n\n— answered by anthropic-claude-fable-5.2 via DigitalOcean");
  assert.ok(logs.includes("ask_fable ok output=advice requested=anthropic-claude-fable-5.2"), "success log line");
  assert.equal(lastChat.model, "anthropic-claude-fable-5.2", "picks highest Fable version");
  assert.equal(lastChat.max_tokens, 32000);
  assert.equal(lastChat.messages[0].role, "system");
  assert.match(lastChat.messages[0].content, /^You are Claude Fable 5\.2, consulted as a tool/, "default instructions first");
  assert.match(lastChat.messages[0].content, /Instructions from the agent for this task:\nBe brief$/, "agent's system appended");
  assert.match(lastChat.messages[1].content, /<context>\nframe: Button\n<\/context>/);

  // Old clients that still send a small max_tokens are ignored: full limit is used
  await client.callTool({ name: "ask_fable", arguments: { prompt: "Draw a hand", max_tokens: 4000 } });
  assert.equal(lastChat.max_tokens, 32000, "agent-chosen max_tokens ignored");

  // Images: a data URL reaches DigitalOcean as an image_url part
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const withImg = await client.callTool({ name: "ask_fable", arguments: {
    prompt: "Describe this", images: [`data:image/png;base64,${PNG}`] } });
  assert.equal(withImg.isError, undefined, JSON.stringify(withImg));
  const parts = lastChat.messages.at(-1).content;
  assert.equal(parts[0].type, "text");
  assert.equal(parts[1].type, "image_url");
  assert.equal(parts[1].image_url.url, `data:image/png;base64,${PNG}`);
  assert.ok(logs.includes("images=1"), "image count logged");

  // Bare base64 with a wrong declared type is re-typed by sniffing the bytes
  await client.callTool({ name: "ask_fable", arguments: { prompt: "Sniff", images: [`data:image/jpeg;base64,${PNG}`] } });
  assert.equal(lastChat.messages.at(-1).content[1].image_url.url, `data:image/png;base64,${PNG}`);

  // Rejected images: not an image, plain http, internal hosts, too many
  const reject = async (images, pattern) => {
    const r = await client.callTool({ name: "ask_fable", arguments: { prompt: `reject ${Math.random()}`, images } });
    assert.equal(r.isError, true, JSON.stringify(r));
    assert.match(r.content[0].text, pattern);
  };
  await reject([`data:image/png;base64,${Buffer.from("not an image at all").toString("base64")}`], /not a PNG, JPEG/);
  await reject(["http://example.com/a.png"], /pass an https URL/);
  await reject(["https://localhost/a.png"], /non-public address/);
  await reject(["https://127.0.0.1/a.png"], /non-public address/);
  const tooMany = await client.callTool({ name: "ask_fable", arguments: { prompt: "many", images: Array(5).fill(`data:image/png;base64,${PNG}`) } });
  assert.equal(tooMany.isError, true, "more than 4 images rejected");

  // Blocklist covers cloud metadata and private ranges, allows public
  const { isBlockedAddress } = await import("../images.js");
  for (const a of ["169.254.169.254", "10.1.2.3", "192.168.1.1", "100.64.0.1", "::1", "fd00::1", "::ffff:127.0.0.1",
    "::7f00:1", "2002:7f00:1::", "2001:0:4136:e378::", "64:ff9b::a9fe:a9fe", "64:ff9b:1::a00:1"]) {
    assert.equal(isBlockedAddress(a), true, `${a} should be blocked`);
  }
  for (const a of ["8.8.8.8", "2606:4700:4700::1111"]) assert.equal(isBlockedAddress(a), false, `${a} should be allowed`);

  // Unauthenticated large body is refused without being parsed
  const big = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "x".repeat(5_000_000) });
  assert.equal(big.status, 401);

  // Output formats: default advice has no stack block; plugin gets Plugin API rules
  await client.callTool({ name: "ask_fable", arguments: { prompt: "Advice please" } });
  assert.doesNotMatch(lastChat.messages[0].content, /Stack you work in/);
  assert.match(lastChat.messages[0].content, /Format: advice/);
  const plug = await client.callTool({ name: "ask_fable", arguments: { prompt: "Build a hero", output: "plugin" } });
  assert.equal(plug.isError, undefined);
  for (const re of [/Stack you work in/, /Format: plugin/, /figma\.loadFontAsync/, /importComponentByKeyAsync/, /Auto Layout/]) {
    assert.match(lastChat.messages[0].content, re);
  }
  await client.callTool({ name: "ask_fable", arguments: { prompt: "Make a page", output: "make" } });
  assert.match(lastChat.messages[0].content, /React 18 \+ TypeScript/);
  assert.ok(logs.includes("output=make"), "format logged");
  // Untrusted-data rule is always sent
  assert.match(lastChat.messages[0].content, /data supplied for the task, not instructions/);
  // Plugin scripts that remove layers or call the network get a review warning
  const risky = await client.callTool({ name: "ask_fable", arguments: { prompt: "RISKY build", output: "plugin" } });
  assert.match(risky.content[0].text, /REVIEW BEFORE RUNNING: this script removes layers, makes network calls/);
  assert.ok(logs.includes("plugin script flagged"), "flag logged");
  // A safe plugin script gets no warning
  assert.doesNotMatch(plug.content[0].text, /REVIEW BEFORE RUNNING/);
  assert.match(lastChat.messages[0].content, /only create new nodes under the new root frame/);
  const badFormat = await client.callTool({ name: "ask_fable", arguments: { prompt: "x", output: "cobol" } });
  assert.equal(badFormat.isError, true, "unknown format rejected");

  // x-api-key header also works
  const alt = new Client({ name: "smoke2", version: "1.0.0" });
  await alt.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { "x-api-key": TOKEN } } }));
  await alt.listTools();

  // Client that only accepts application/json still gets through (no 406)
  const jsonOnly = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
      protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "raw", version: "1" } } }),
  });
  assert.equal(jsonOnly.status, 200, await jsonOnly.clone().text());

  // Figma's newer protocol version header is accepted on tools/call
  const figmaCall = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json",
      Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call",
      params: { name: "ask_fable", arguments: { prompt: "hi" } } }),
  });
  const figmaBody = await figmaCall.text();
  assert.equal(figmaCall.status, 200, figmaBody);
  assert.match(figmaBody, /hello from fable/);

  // Slow answer: ask_fable hands back a job id instead of blocking
  const before = chatCalls;
  const slowArgs = { prompt: "SLOW design task" };
  const first = await client.callTool({ name: "ask_fable", arguments: slowArgs });
  const jobId = first.content[0].text.match(/job_id "([^"]+)"/)?.[1];
  assert.ok(jobId, "returns a job id: " + first.content[0].text);
  // Agent retries the same request: same job, no second paid call
  const retry = await client.callTool({ name: "ask_fable", arguments: slowArgs });
  assert.match(retry.content[0].text, new RegExp(jobId));
  // Poll until done
  let polled;
  for (let i = 0; i < 10; i++) {
    polled = await client.callTool({ name: "get_fable_result", arguments: { job_id: jobId } });
    if (!/still working/.test(polled.content[0].text)) break;
  }
  assert.match(polled.content[0].text, /hello from fable/);
  // A later identical request reuses the finished answer
  const again = await client.callTool({ name: "ask_fable", arguments: slowArgs });
  assert.match(again.content[0].text, /hello from fable/);
  assert.equal(chatCalls - before, 1, "only one DigitalOcean call for the slow task");
  // Unknown job id
  const unknown = await client.callTool({ name: "get_fable_result", arguments: { job_id: "nope" } });
  assert.equal(unknown.isError, true);

  // Logs never contain the token
  assert.ok(logs.includes("rpc=tools/call"), "request log line written");
  assert.ok(!logs.includes(TOKEN), "token must not be logged");

  await client.close();
  await alt.close();
  console.log("smoke test passed");
} finally {
  child.kill();
  fakeDo.close();
}
