# Project Ace: project rules

Motion-controlled tennis. The computer hosts and displays the match; each phone is a racket. Priorities, in order: gameplay, latency, multiplayer stability, visuals, animation, performance, scalability.

## Map

| Folder | Owns | Must not |
| --- | --- | --- |
| `shared/` | binary protocol, room messages | depend on the rest of the project |
| `src/engine/` | ball, scoring, match, CPU | touch the DOM, three.js, React or the network |
| `src/motion/` | sensors, fusion, swing detector, simulator | know about the game or the network |
| `src/net/` | sockets, WebRTC, link stats | know game rules |
| `src/game/` | session and stores | render |
| `src/render/` | scene, character rig, cameras | change game state |
| `src/ui/`, `src/controller/`, `src/lab/` | menus and HUD, phone UI, motion lab | the phone UI must not load three.js or GSAP |
| `worker/` | rooms, signalling, relay | simulate the game |

## Invariants

- Phones, keyboard and CPU all hit the ball through the same match code.
- Nothing may delay sensor event > detector > send: no debounce, animation or React render in that path.
- Per-frame data goes through refs. React state changes only on coarse events.
- Physics never comes from GSAP.
- Change `shared/protocol.ts` and `docs/PROTOCOL.md` together, and bump the version if the format changes.
- The server sends an error message before closing a refused socket.
- Do not assume sensor signs or axes; `src/motion/normalize.ts` infers them.
- Latency figures are measured or absent. Say whether a result is synthetic, emulated or physical (`docs/TESTING.md`).
- No secrets in the repository.

## Design

The identity is the painted court. Court blue `#2f6fd0`, lagoon `#0f8f8b`, ink `#14224a`, chalk `#fbfaf4`, ball yellow `#e2f24b`. Player 1 is coral `#f2553d`, player 2 teal `#12a5a0`. One typeface, Saira, using its width and weight axes. Interface text always has English and Spanish: `tr(en, es)`.

## Working

- Develop with `npm run dev`. Before a commit: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`.
- On Windows, run tools from a path with a capital drive letter (`C:\`); Vitest fails under `c:\`.
- After changing timing, reach or shots, check rally lengths and error rates, not only that tests pass.
- Justify any new dependency in `docs/ARCHITECTURE.md`. Skills and when to use each: `docs/SKILLS.md`.
