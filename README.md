# Fable connector for Figma agents

**Unofficial.** Not affiliated with or endorsed by Anthropic or Figma.

A small remote MCP server that gives Figma's agent (Figma Make / the Figma agent chat) access to **Claude Fable 5.2** through a **custom connector**. You run it with your own model key and pay only for what you use.

Figma's built-in model still runs the chat. It hands work to Fable through two tools:

- **`ask_fable`** sends a task, plus optional context and up to 4 images, to Fable. If the answer takes more than about 25 seconds, it returns a job id instead of blocking.
- **`get_fable_result`** fetches the answer for that job id, so no tool call hits Figma's time limit.

Identical requests reuse the running or recent job, so an agent that retries never pays twice.

## Output formats

`ask_fable` takes an `output` setting so Fable writes in the same stack Figma's own tools use, and the agent can use the result as-is instead of rewriting it:

| `output` | What Fable returns |
|---|---|
| `advice` (default) | Brief, spec, critique or copy, no code |
| `plugin` | A Figma Plugin API script the agent runs as-is to create native, editable layers: auto layout, loaded fonts, library instances by key, bound variables |
| `make` | Figma Make / web code: React + TypeScript + Tailwind, Motion or GSAP for animation |
| `component` | A reusable React + TS component with Storybook stories |
| `svg` | Clean SVG icons or illustrations |
| `motion` | A timing table plus Motion / GSAP code |
| `three` | Three.js scene or GLSL shader |
| `video` | Remotion composition |
| `tests` | Playwright visual tests at 1440, 768 and 375 px |

Code formats return complete files with their paths and use only the components and tokens passed in `context`; anything missing is marked `// MISSING:`.

**New here?** Set it up with this README, then read the [usage guide](GUIDE.md) for prompting tips, examples, costs and troubleshooting.

> **Provider:** this version calls Fable through **DigitalOcean Serverless Inference** (OpenAI-compatible `/v1/chat/completions`). You need a DigitalOcean model access key with access to a Fable model.

## Files

| File | Purpose |
|---|---|
| `formats.js` | Output formats and the stack rules for each (see below) |
| `server.js` | Stateless Streamable-HTTP MCP server at `/mcp`, with `/health` for checks |
| `images.js` | Validates images and downloads image URLs safely (https only, no internal addresses, 5 MB cap, 20 s limit) |
| `.do/app.yaml` | DigitalOcean App Platform spec |
| `GUIDE.md` | How to use it day to day: what to ask Fable, examples, images, costs, troubleshooting |
| `skills/use-fable/SKILL.md` | A Figma custom skill that teaches Figma's agent to use Fable efficiently |
| `test/smoke.mjs` | `npm test` runs the server against a fake inference API |

## Settings

Copy `.env.example` for local runs. On a host, set these as encrypted environment variables.

| Variable | Required | Notes |
|---|---|---|
| `MODEL_ACCESS_KEY` | yes | DigitalOcean model access key |
| `CONNECTOR_TOKEN` | yes | Random string of 24+ characters. Figma sends it on every request; requests without it get a 401. |
| `FABLE_MODEL` | no | Model id. If unset, the newest id containing "fable" from `/v1/models` is used. |
| `FABLE_MAX_TOKENS` | no | Answer length limit for every request. Defaults to 32000; you're billed only for tokens written. |
| `FABLE_SYSTEM_PROMPT` | no | Replaces the built-in default instructions (short, buildable answers, no drawing). Set to `off` to send none. |
| `FABLE_WAIT_MS` | no | How long one tool call waits before returning a job id. Defaults to 25000. |
| `DO_BASE_URL` | no | Defaults to `https://inference.do-ai.run/v1` |
| `PORT` | no | Defaults to 8080 |

Generate a connector token in PowerShell (copies it to the clipboard):

```powershell
-join ((1..48) | % { '{0:x}' -f (Get-Random -Max 16) }) | Set-Clipboard
```

or on macOS/Linux:

```sh
openssl rand -hex 24
```

## Run locally

```sh
npm ci
npm test
MODEL_ACCESS_KEY=... CONNECTOR_TOKEN=... npm start
```

Figma can't reach `localhost`, so deploy it to a public HTTPS host before connecting.

## Deploy to DigitalOcean App Platform

1. Fork this repo (or push a copy to your own GitHub account).
2. In `.do/app.yaml`, replace `YOUR_GITHUB_USER` with your GitHub user or organization.
3. App Platform → **Create App** → GitHub → pick your repo, branch `main`.
4. Add environment variables, scope **Run time**, **Encrypted**: `MODEL_ACCESS_KEY` and `CONNECTOR_TOKEN`.
5. Deploy, then check that `https://<your-app>.ondigitalocean.app/health` returns `{"ok":true}`.

Any host that runs Node 20+ behind HTTPS works the same way: `npm ci --omit=dev`, then `npm start`.

## Connect it in Figma

Custom connectors need a paid Figma plan (Professional or higher) and edit access to the file.

1. Open a Figma file and the agent chat → add context (**+**) → **Connectors** → **Manage**.
2. **Created by you** → **Create**. Name: `Fable`. URL: `https://<your-app>/mcp` (it must end in `/mcp`).
3. **Advanced settings** → **Custom headers**: `Authorization` = `Bearer <your CONNECTOR_TOKEN>`. Leave the OAuth fields empty.
4. **Create** → **Connect**. Turn on `ask_fable` and `get_fable_result` and set both to **Always run**.
5. Test it: `@Fable say hello in one sentence`. Answers end with `— answered by <model> via DigitalOcean`.

## Add the Figma skill (recommended)

`skills/use-fable/SKILL.md` tells Figma's agent when to call Fable, to ask for short formatted answers, to pass photos as images, to poll instead of retrying, and to build the result itself. In Figma, create a custom skill named `use-fable` and paste the description and instructions from that file.

## Cost and safety

- Every Fable call is billed to your model provider account. Set a budget alert there.
- Keep `CONNECTOR_TOKEN` private. Rotate it by changing the host secret and the Figma header.
- At most 4 Fable jobs run at once. Bodies are parsed only after the token check.
- Image URLs are fetched only over https to public addresses (private, loopback, link-local, metadata and IPv4-embedding IPv6 ranges are blocked at connect time), with redirects re-checked, a 5 MB cap and a 20 s total deadline.
- Request logs show request type, status, timing and the shape of the credential, never its value.

## Notes

- Figma's agent may speak a newer MCP protocol version than the SDK knows; the server maps unknown versions to the SDK's latest.
- Fable is far better at art direction, specs, critique, copy and code than at drawing raw SVG. Let Figma draw.

## License

MIT. See [LICENSE](LICENSE).
