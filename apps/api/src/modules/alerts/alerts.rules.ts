/** A reading is out of range only against the bounds the class actually states (BR-2, BR-18). */
export function isTemperatureInRange(
  temperature: number,
  minTemp: number | null,
  maxTemp: number | null,
): boolean {
  if (minTemp !== null && temperature < minTemp) {
    return false;
  }
  if (maxTemp !== null && temperature > maxTemp) {
    return false;
  }
  return true;
}

/**
 * Whether a warning open since `openedAt` has now been continuously out of
 * range for `thresholdMinutes` (BR-18). Safe to call on every out-of-range
 * reading: any in-range reading in between would already have cleared the
 * warning (BR-42), so an open warning has necessarily stayed out of range
 * the whole time since it opened.
 */
export function hasBeenContinuouslyOutOfRangeLongEnough(
  openedAt: Date,
  now: Date,
  thresholdMinutes: number,
): boolean {
  return now.getTime() - openedAt.getTime() >= thresholdMinutes * 60_000;
}
