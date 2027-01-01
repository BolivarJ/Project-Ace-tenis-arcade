# Testing

Three levels of evidence. Never report one as another.

| Level | What it is | Status |
| --- | --- | --- |
| Synthetic | Generated sensor data and simulated matches | Automated |
| Emulated | Real browsers acting as phones, with generated sensor data, on one computer | Automated |
| Physical | Real phones, hands and Wi-Fi | **Not done yet** |

## Automated

`npm test` covers ball physics, scoring, match rules, motion recognition, the protocol, character animation, and rooms running in the real Workers runtime.

`npm run test:e2e` covers:

- `match`: two emulated phones join by link, play a whole match and a rematch. With `RELAY=1`, both go through the server.
- `resilience`: forced relay, a refused third phone, reload, dropped connection, closed room, and swipe mode in WebKit.
- `direct`: a network where only real local addresses connect, before and after the player grants permission.
- `screens`: every menu, both languages, keyboard play, pause, training, phone layouts and multitouch.

The latency it prints is between processes on one computer. It measures the game's own overhead and says nothing about Wi-Fi.

## Physical checklist

Use a wrist strap and keep two metres clear. Record phone model, system version, browser and network for every run. Press `F2` on the computer for round trip, jitter and lost packets.

Do this on at least one Android phone (Chrome) and one iPhone (Safari):

- [ ] The QR code opens the controller
- [ ] Motion permission: accept it; then refuse it on another try and check the explanation and swipe mode
- [ ] Calibration completes when still, and restarts when moving
- [ ] 20 forehands, 20 backhands, 10 lobs, 10 smashes, 10 serves: note how many are recognised correctly
- [ ] The same with the left-handed setting
- [ ] One minute of walking, gesturing and passing the phone between hands: note false swings
- [ ] Soft and hard swings produce visibly different shots
- [ ] Screen facing up, facing sideways, and rotated landscape both ways
- [ ] Lock the phone for 10 seconds, then unlock: the seat is recovered
- [ ] Turn Wi-Fi off and on during a rally: the match pauses and resumes

With both phones together:

- [ ] A complete match, then a rematch
- [ ] One phone on mobile data and the other on Wi-Fi
- [ ] The phone says "Direct", or does after *Try a direct link*
- [ ] Round trip, jitter and losses noted for each network
- [ ] A modest laptop keeps a steady frame rate

Save motion-lab recordings of anything recognised wrongly; see [MOTION.md](MOTION.md).
