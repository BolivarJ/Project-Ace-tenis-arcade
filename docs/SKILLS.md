# Agent skills

Installed for this project in `.claude/skills` with `npx skills add <repo> --skill <name>`. Exact commits are in `skills-lock.json`.

| Skill | Source | Licence | Use it when |
| --- | --- | --- | --- |
| frontend-design | anthropics/skills | see its `LICENSE.txt` | designing any screen |
| gsap-core, gsap-timeline, gsap-react | greensock/gsap-skills | MIT | menu or transition animation |
| threejs-react-three-fiber, threejs-performance, threejs-animation, threejs-lighting | CloudAI-X/threejs-skills | MIT | scene, rig, draw calls, lights |
| durable-objects, wrangler | cloudflare/skills | Apache-2.0 | anything in `worker/` or deployment |
| optimize-threejs-games, test-playable-web-games, build-game-audio-feedback, create-game-vfx | MengTo/Skills | MIT | profiling, play-testing, sound, effects |

## Reviewed and not installed

- **zafmy/threejs-Skills** and **mitechell/Three.js-Skills**: outdated forks of MengTo/Skills. Installed from the original instead.
- **wilwaldon/Claude-Code-Frontend-Design-Toolkit**: a catalogue, not skills.
- Skills for rigid-body physics, postprocessing and scroll animation: the project does not use those techniques.
- No trustworthy skill for real-time multiplayer was found; [PROTOCOL.md](PROTOCOL.md) records that design.
