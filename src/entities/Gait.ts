// Walking legs without foot sliding, for legs that are one straight piece swinging from the hip.
//
// The walk cycle is driven by the distance travelled, not by time: one cycle (a left and a right step) per
// `stride` meters. During the first half of its cycle a leg is planted: its foot moves backward relative to the
// hip exactly as fast as the body moves forward, so it stays put on the ground. During the second half it lifts
// and swings forward to the next foothold. The other leg is half a cycle behind.

export interface LegPose {
  angle: number; // rotation.x of the leg pivot (positive swings the foot backward)
  lift: number; // how far the leg is raised (meters), while swinging
  stance: boolean; // true while the foot is planted
  drop: number; // how far the hip must sink so a planted foot stays on the ground (meters)
}

const pose: LegPose = { angle: 0, lift: 0, stance: false, drop: 0 };

// The pose of a leg at cycle position `q` (any number; only the fraction counts). `stride` is meters per cycle.
// Returns a shared object: read it before calling again.
export function legPose(q: number, stride: number, legLength: number, liftHeight: number): LegPose {
  q -= Math.floor(q);
  const step = stride * 0.5; // the body travels one step per half cycle
  let foot: number; // how far in front of the hip the foot is
  if (q < 0.5) {
    foot = step * (0.5 - 2 * q);
    pose.lift = 0;
    pose.stance = true;
  } else {
    const u = (q - 0.5) * 2;
    foot = -step * 0.5 + step * u * u * (3 - 2 * u);
    pose.lift = liftHeight * Math.sin(Math.PI * u);
    pose.stance = false;
  }
  const s = Math.max(-0.95, Math.min(0.95, foot / legLength));
  pose.angle = -Math.asin(s);
  pose.drop = pose.stance ? legLength * (1 - Math.sqrt(1 - s * s)) : 0;
  return pose;
}

// Smoothstep: 0 at 0, 1 at 1, gentle at both ends.
export function smooth01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}
