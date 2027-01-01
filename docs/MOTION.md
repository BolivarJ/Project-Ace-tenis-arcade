# Motion recognition

Pipeline in `src/motion/`: `sensors` > `normalize` > `fusion` > `detector`. Live phones, recordings and synthetic gestures run through the same code.

1. **Normalise.** Browsers can differ in accelerometer sign and gyroscope axis naming, so both are inferred at run time.
2. **Calibrate.** Holding still captures gyroscope bias, sensor noise and the neutral pose.
3. **Fuse.** A complementary filter integrates the gyroscope and corrects tilt with gravity.
4. **Detect.** Features come from the racket tip's motion in the world frame, so phone roll, screen rotation and compass heading do not change the result.

Shots are classified mainly by rotation axis: around the vertical for forehand and backhand (mirrored for left-handers), around a horizontal axis for lob (up) and smash (down). A serve is a toss, then a swing. The toss is the phone tilting up 25 degrees from its lowest point, or the whole hand being lifted, or a tap on the screen. The game tells the phone when a serve starts, when the ball is in the air, and when the rally begins. The event fires on the first sample after peak angular speed.

## Tuning with a real phone

The thresholds were set with synthetic gestures. To tune them:

1. Deploy the game ([DEPLOYMENT.md](DEPLOYMENT.md)) and open `/motion-lab/` on the phone.
2. Record several takes of each gesture, and of ordinary handling that should not count as a swing.
3. Download the recordings and replay them while adjusting thresholds.
4. Put the agreed values in the detector's default configuration and run `npm test`.

Players can also adjust sensitivity on the phone. Without usable sensors, the phone offers swipes instead.

Heading has no compass correction, so it can drift slowly. That affects aim, not the type of shot. Recalibrating resets it.
