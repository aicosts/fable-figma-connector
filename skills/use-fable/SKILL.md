---
name: use-fable
description: Use when the user mentions @Fable or Fable, or wants deep design thinking (art direction, specs, critique, copy, code, motion plans). How to delegate to the Fable connector cheaply and build the result in Figma.
---

# Using Fable (Claude Fable 5.2 connector)

Fable is a separate, slower, paid model reached through the Fable connector's
`ask_fable` and `get_fable_result` tools. It cannot see this file. You build
everything in Figma; Fable supplies thinking.

## When to call Fable
- Call it when the user mentions @Fable / Fable, or the task needs deep
  judgment: art direction, visual or UX critique, design specs, layout
  systems, copy, code (React/HTML/CSS), motion plans.
- Do NOT call it for edits you can do directly: moving, renaming, resizing,
  recoloring, simple layout fixes, finding layers.
- Never ask Fable to draw (SVG, paths, coordinates). Ask for a written brief
  and draw it yourself in Figma.

## How to call ask_fable
- `prompt`: one clear task plus the exact output format and length, e.g.
  "Art direction for the hand illustration as 8 bullets: pose, line weight,
  palette (hex), shading, style references." Always state a format.
- `context`: only what Fable needs: the selected frame's relevant node data,
  sizes, colors, text, tokens, constraints. Not the whole page.
- `images`: whenever the user attached a photo or reference, or visuals
  matter, pass it (public https URL or base64 data URL, PNG/JPEG/WebP/GIF,
  max 5 MB, about 1500 px longest side is ideal). Up to 4. Prefer one
  cropped image over several.
- `system`: leave empty unless the task needs a special role or format; the
  server already asks Fable for short, buildable answers.

## Waiting for the answer
- If ask_fable says Fable is still working, call `get_fable_result` with the
  job_id. Repeat until it returns the answer. Tell the user briefly that
  Fable is working.
- Never call ask_fable again for the same task while a job is running, and
  never retry a task that already returned an answer.
- If an answer ends with a note that Fable reached its answer limit, call
  ask_fable once more with the partial answer in `context` and ask it to
  continue exactly where it stopped.
- If a call fails, tell the user the error text; do not loop.

## After Fable answers
- Build the result in Figma yourself, following Fable's values exactly
  (sizes, spacing, hex colors, type).
- Tell the user in one line what came from Fable and what you built.
- Answers end with "— answered by [model] via DigitalOcean"; don't repeat
  that line to the user unless asked which model answered.
