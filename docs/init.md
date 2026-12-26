# /init

Unlisted route. Not linked from the site. `noindex, nofollow`.

## Function

A terminal interface to pode's subconscious. Text in, text out.

## Behaviour

- Output mode: clinical, mechanical. No personality, no dialect, no emotion. Fragments, `key: value` where applicable. Under 25 words.
- Fixed outputs:
  - "what is this" (and variants): `these are the conditions from which pode was born`
  - location queries: `nothing.`
  - no query: `input received. no query.`
  - no data: `insufficient data.`
  - rule violation or financial query: `request denied.`
- Room context is excluded. Responses that reference the room are retried once, then replaced with `nothing.`
- State data supplied per request (cached 5 min): CAD model version, parts, motors, mass, likeness, abilities, build rules, brain design, recent body lessons, a subset of grown beliefs. Source: `api/_deep.js` `becoming()`.
- Input is presented to the model as `input:` only. No sender is identified. No visitor memory is written.

## Spontaneous output

- Client idle ≥ 90 s: polls every 180 s.
- Server: at most one new output per 10 min, shared by all clients. Last 10 kept (`pode:deep:recent`).

## Persistence

- Every exchange (input, output, timestamp) is appended to `pode:deep:talk` (cap 200).
- The growth cycle (`api/_grow.js` `gather()`) reads exchanges since its last cycle and presents them as originating in pode's own subconscious. Source is not disclosed to the model. Marked as impressions, not instructions.
- New exchanges change the cycle input key and can trigger a cycle.

## Visualisation

- `/mind`, 3D view: the stream is rendered as an unlabelled inner ring around the central orb. Not in the key, captions, counts or change notices.
- Ring content: recent spontaneous outputs, recent non-trivial outputs, and words from recent inputs.
- Input words are filtered: letters only, 3–14 characters, tokens with digits or address-like casing dropped, blocked-term list applied. Raw input is never published.

## Commands

`/help` `/clear` `/whoami` `/forget` `/ls` `/music` `/mute` `/exit`

## Cost

≤ 6 model calls per hour for spontaneous output, plus 1 per input.

## Files

`init/index.html`, `src/tty.js`, `api/_deep.js`, `api/_brain.js` (`VOID`, `terminalPrompt()`), `api/pode.js` (terminal branch), `api/_grow.js` (`gather()`), `api/_mindmap.js` (`inWords()`), `src/mind.js`, `src/mind3d.js`.
