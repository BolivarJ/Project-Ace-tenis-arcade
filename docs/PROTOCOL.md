# Protocol v1

Defined in `shared/protocol.ts` (binary) and `shared/room.ts` (JSON). Those files are the source of truth for field order.

## Real-time messages

| Message | Direction | Size | Carries |
| --- | --- | --- | --- |
| SWING | phone to host | 13 bytes | sequence, swing type, power, direction, confidence, age since the swing's peak, timestamp |
| POSE | phone to host | 13 bytes | sequence, racket orientation, angular speed |
| PING / PONG | both | 11 bytes | sequence, sender clock |
| FEEDBACK | host to phone | 2 bytes | result of the last swing |

Phone and host clocks are not synchronised. `timestamp` is for diagnostics; the game uses `age`.

## Channels

- `rt`: unordered, no retransmission. Poses, pings, and copies of each swing at 0, 20 and 45 ms.
- `ev`: unordered, reliable. One copy of each swing.

The first copy to arrive wins; the host discards the rest by sequence number. This hides a lost packet without waiting for a retransmission timeout. Poses that arrive late are dropped.

When the direct link is unhealthy for 2.5 s, the same binary messages go through the room server over WebSocket until it recovers.

### When a direct link fails

Browsers hide local addresses behind `.local` names, which some networks and firewalls do not resolve. *Try a direct link* asks for microphone permission, releases the microphone at once, and redials: with that permission the browser shares the phone's real local address, so the computer can open the connection outwards.

## Rooms

One Durable Object per room handles signalling, seats and the relay. Codes have 5 characters from a 32-symbol alphabet. Creating rooms is limited to 20 per minute. Each phone has a private session id that lets it recover its seat; a different device cannot take it. A room seats 2 by default and accepts up to 4.

Refusals send a JSON error before closing the socket, because Chromium can report a close code about 2 s late.
