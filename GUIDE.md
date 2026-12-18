# Using the Fable connector in Figma

This guide is for day-to-day use once the connector is deployed and added in Figma. For setup, see the [README](README.md).

## How it works

```
You ──► Figma's agent ──► ask_fable ──► your server ──► Claude Fable 5.2
         (builds in Figma)      ◄── answer (text) ◄──────────┘
```

- **Figma's agent** runs the chat and does all the work in the file: drawing, layout, layers, components.
- **Fable** is a consultant the agent calls for hard thinking. It returns **text only**: briefs, specs, critique, copy, code.
- **Fable can't see your file.** It only sees what the agent sends it: a prompt, some context, and up to 4 images.

## Quick start

1. Open a Figma file and the agent chat.
2. Type `@Fable` followed by your request.
3. If Fable takes a while, the agent shows that Fable is still working and checks back on its own. Big tasks can take a few minutes.
4. The answer ends with `— answered by <model> via DigitalOcean`. That line confirms Fable answered, not Figma's own model.

## What to use Fable for

| Use Fable for | Let Figma's agent do it alone |
|---|---|
| Art direction and visual style | Moving, resizing, renaming layers |
| Design critique and UX review | Recoloring, swapping fonts |
| Design specs (sizes, spacing, type, color) | Simple layout fixes |
| Layout systems and grids | Finding or selecting layers |
| Copy: headlines, microcopy, tone | Drawing and illustration |
| Code: React, HTML/CSS, SwiftUI | Building components from a spec |
| Motion plans (timing, easing, keyframes) | Applying motion in Figma |

**Don't ask Fable to draw.** It can only write shapes as code, without seeing the result, so drawings come out rough, slow and expensive. Ask Fable for a written brief and let Figma's agent draw.

## Writing good requests

Fable's answer length drives both cost and wait time. The most effective habit is to **ask for a format and a length**.

| Instead of | Try |
|---|---|
| `@Fable make this better` | `@Fable critique the selected frame: top 5 issues, one line each, most important first` |
| `@Fable design a hero section` | `@Fable art direction for a hero section as 8 bullets: layout, type scale (px), palette (hex), imagery, CTA style` |
| `@Fable write code for this` | `@Fable React + CSS for the selected card, code only, no explanation` |
| `@Fable draw a hand` | `@Fable art direction for the hand illustration (pose, line weight, palette, style) — don't draw it, build it from the brief` |

Also:

- **Point at the selection.** "The selected frame" tells the agent what to send. It sends only what Fable needs, not the whole page.
- **Attach references.** When you add a photo or screenshot, say "pass the image to Fable" so the agent includes it.
- **One task per request.** Two questions in one request give longer, vaguer answers.
- **Start a new chat per task,** so old context isn't carried along.

## Example requests

**Art direction from a photo**
> @Fable look at this photo and give art direction for an illustration of the hand: pose, line weight, palette (hex), shading. 8 bullets. Pass the image to Fable, then build it.

**Critique**
> @Fable review the selected checkout screen for clarity and accessibility. Top 5 issues with a concrete fix for each.

**Spec**
> @Fable spec the selected button in all states (default, hover, pressed, disabled, focus): sizes, padding, radius, colors (hex), type. Table only.

**Copy**
> @Fable 5 headline options for this landing page, under 8 words each, confident and plain. Then pick the best one and say why in one line.

**Code**
> @Fable React + Tailwind for the selected pricing card. Code only.

**Motion plan**
> @Fable motion plan for the selected onboarding screens: for each transition, the duration (ms), easing, and which layers move how. Then apply it in Figma.

## Images

- **Formats:** PNG, JPEG, WebP or non-animated GIF. Convert HEIC (iPhone), TIFF, PSD, RAW and SVG first.
- **Size:** about 1500 px on the longest side, at most 5 MB. Larger images cost more without adding detail.
- **Up to 4 per request.** One cropped image beats four loose ones.
- **Good references:** well lit, plain background, with the subject filling the frame.

If you host your own copy, the `ask_fable ok` log line shows `images=1` (or 2, 3, 4) when images reached Fable. `images=0` means the agent described the image in text instead of passing it.

## Costs

- Every Fable call is billed to the model key behind the server, per token Fable reads and writes.
- **Output is the expensive part.** A short brief costs a fraction of a long code file or a failed drawing.
- Retries don't double the cost: an identical request reuses the job that's running or finished in the last 30 minutes.
- Each answer can use up to 32,000 tokens, which takes about 6 minutes at full length. Most answers are far shorter.
- **Set a budget alert** with your model provider.

## Install the Figma skill

The repo includes a Figma custom skill, [`skills/use-fable/SKILL.md`](skills/use-fable/SKILL.md). It teaches Figma's agent the habits in this guide: when to call Fable, to ask for formats, to pass images, to wait instead of retrying, and to build the result itself.

1. In Figma, open the skills settings and create a custom skill.
2. Name it `use-fable`. Paste the `description` line from the file's header, then everything below the header as the instructions.
3. Save. If the agent doesn't pick it up on its own, mention `use-fable` in your request.

## Troubleshooting

If you host the server, most problems show up in its logs. Each request writes one line.

| What you see | Cause | Fix |
|---|---|---|
| Browser shows `Cannot GET /` at the app address | Normal. The server only answers at `/mcp` and `/health`. | Check `/health` instead; it should show `{"ok":true}`. |
| Figma error when connecting; log shows `POST / -> 404` | The connector URL is missing `/mcp` | Edit the connector URL so it ends in `/mcp`. |
| Log shows `-> 401` | Wrong or missing token | Header must be `Authorization` with the value `Bearer <token>`. Note the space after `Bearer`. |
| Log shows `auth=authorization(..., want 48)` | The token Figma sent has the wrong length | Re-copy the token; check for spaces or a missing character. |
| Agent says Fable timed out, or keeps calling it in a loop | `get_fable_result` is off, so the agent can't check back | Turn on `get_fable_result` and set it to **Always run**. |
| New tool or input doesn't show up in Figma | Figma cached the old tool list | Edit and save the connector, or delete and recreate it. |
| Answer cut off; log shows `finish=length` | Fable hit the answer limit | Ask for a shorter format, or have the agent ask Fable to continue. |
| Fable's drawing is rough or incomplete | Fable can't see what it draws | Ask for a brief instead and let Figma draw. |
| `ask_fable failed: DigitalOcean 4xx …` | A provider error: key, model access or quota | Check the key and that your account has a Fable model. |
| `No Fable model found` | Your provider account lists no Fable model | Enable Fable access, or set `FABLE_MODEL` to the exact model id. |
| `… jobs are already running` | 4 Fable jobs are already in progress | Wait for them to finish; the agent should poll with `get_fable_result`. |
| `Image … is not a PNG, JPEG, WebP or GIF` | Unsupported file | Convert the image, for example export as PNG. |
| `Image host … non-public address` | The image link points at a private or internal address | Use a public https link, or attach the image directly. |

## FAQ

**Does Fable replace Figma's model?**
No. Figma's model always runs the chat. Fable is a tool it calls.

**Can Fable edit my file?**
No. It only returns text, and Figma's agent applies it.

**Can Fable make videos?**
Not directly. It can write a motion plan for Figma's agent to animate, or animation code (HTML/GSAP, Remotion, HyperFrames) that you render outside Figma.

**How do I know Fable really answered?**
The answer ends with `— answered by <model> via DigitalOcean`, using the model name the provider reports. If you host the server, the log also shows `ask_fable ok … served=<model>`.

**Is my file sent anywhere?**
Only what Figma's agent puts in each request goes to your server and your model provider. The server doesn't store requests. Finished answers are kept in memory for 30 minutes so retries are free, and are lost on restart.

**Can several people share one server?**
Yes, if they share the connector token, but all usage bills to one key. For separate billing, each person runs their own copy.
