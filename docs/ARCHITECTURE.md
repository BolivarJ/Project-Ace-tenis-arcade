# Architecture

```
 phone: sensors > normalise > orientation > swing detector
                                              | 13-byte event
              WebRTC DataChannel (direct) ----+---- or WebSocket via the room server
                                              |
 computer: latency compensation > 120 Hz simulation > three.js, one view per player
```

## Decisions

| Question | Choice | Why |
| --- | --- | --- |
| Input transport | WebRTC DataChannel, phone to computer | On a shared Wi-Fi, input need not leave the local network |
| Signalling and fallback | One Durable Object per room, hibernating WebSockets | A single place orders joins, and idle rooms can sleep |
| Where swings are recognised | On the phone | No network between sensor and decision; an event instead of a raw stream |
| Simulation | Host only, fixed 120 Hz, plain TypeScript | One truth, testable without a browser, independent of frame rate |
| Physics | Own ball integrator, not Rapier | One sphere, a plane and a net. The hard part is solving for a launch that lands on a target with drag and spin |
| Characters | Procedural skinned mesh with IK | The racket can be placed on the ball, and there are no asset licences |
| Audio | Web Audio synthesis | No downloads or licences |
| Player movement | Automatic | Hands are busy swinging. Keyboard players can override it |
| UI animation | GSAP | Menus and transitions only, never physics |
| Linting | oxlint | Works with TypeScript 7 |

Runtime dependencies: React, three, React Three Fiber, zustand, GSAP, qrcode and the Saira font.

## Time and latency

The phone reports how long ago the swing peaked. The host adds half the fastest recent round trip and judges timing at that past moment, capped at 160 ms, so a slow link does not turn a good swing into a late one. A slightly early swing waits for the ball; a late one connects at once.

The match never slows down or waits. When a well timed swing arrives late, the ball is struck where it was when the player swung (`rewind` in `match.ts`), and the picture glides to it over a few frames (`warp`, visual only). The rules, the speed and the opponent's reaction time are the same on every link.

A lob that will land in is met in the air as an overhead (`smash` in the plan), aimed away from the opponent unless the player aims it. If the player lets it go, the character sprints back and the ball can be played after the bounce.

Timing windows (`WINDOW` in `src/engine/match.ts`): perfect within 65 ms, good within 150 ms, otherwise up to 340 ms early or 270 ms late. The serve window is more generous.

## Losing and recovering connections

| Event | Result |
| --- | --- |
| Direct link fails | The relay takes over after 2.5 s without a healthy link |
| Phone disconnects | The match pauses and the seat is held for 120 s |
| Phone page reloads | It recovers the same seat |
| Host disconnects | The room waits 90 s |
| Host page reloads | The match is lost: simulation state exists only in that page |
| Another device joins a full room | Refused with an explanation |

There is no TURN server. Networks that block direct links use the relay, which adds the trip to Cloudflare and back.

## Growing to four players

Room capacity, slots and the relay accept up to four. Doubles positioning, shot selection and a four-seat lobby are not built.
