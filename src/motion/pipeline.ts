import type { Hand } from '../../shared/room.ts';
import { SwingDetector, type DetectedSwing, type DetectorConfig } from './detector.ts';
import { Calibrator, type CalibrationResult } from './fusion.ts';
import { Normalizer } from './normalize.ts';
import type { MotionSample, RawSample } from './types.ts';

/** raw reading -> canonical sample -> calibration or swing. Identical for live phones, recordings and the simulator. */
export class MotionPipeline {
  readonly normalizer: Normalizer;
  readonly detector: SwingDetector;
  calibrated = false;
  last: MotionSample | null = null;
  private calibrator: Calibrator | null = null;
  onCalibration: ((progress: number, result: CalibrationResult | null) => void) | null = null;
  onSwing: ((s: DetectedSwing) => void) | null = null;

  constructor(config: Partial<DetectorConfig> = {}, hand: Hand = 'right', invertedHint = false) {
    this.normalizer = new Normalizer(invertedHint);
    this.detector = new SwingDetector(config);
    this.detector.hand = hand;
  }
  startCalibration(ms = 1000) { this.calibrator = new Calibrator(ms); this.calibrated = false; }

  push(raw: RawSample): DetectedSwing | null {
    const s = this.normalizer.push(raw);
    if (!s) return null;
    this.last = s;
    if (this.calibrator) {
      const p = this.calibrator.push(s);
      if (p < 1) { this.onCalibration?.(p, null); return null; }
      const r = this.calibrator.result();
      if (r.ok) { this.detector.calibrate(r.accel, r.bias); this.calibrated = true; this.calibrator = null; }
      else this.calibrator = new Calibrator(this.calibrator.duration);
      this.onCalibration?.(1, r);
      return null;
    }
    const d = this.detector.push(s);
    if (d) this.onSwing?.(d);
    return d;
  }
}
