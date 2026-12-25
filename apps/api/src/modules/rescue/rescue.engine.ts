/**
 * Pure rescue-plan ranking/selection logic (BR-23 to BR-32, BR-51 to BR-55).
 * No database access here — mirrors `booking.selection.ts`'s shape so it is
 * independently unit-testable.
 */

/** Where a candidate truck is right now, for BR-24/BR-52's drive-time estimate. */
export type CandidatePosition =
  | { kind: "hub"; hubId: string }
  | {
      kind: "in_transit";
      originHubId: string;
      destinationHubId: string;
      departsAt: Date;
      arrivesAt: Date;
    };

/**
 * The fraction of a leg already elapsed (BR-24): time since departure over
 * scheduled leg duration, clamped to [0, 1]. A zero-or-negative-duration leg
 * (shouldn't occur in real data) is treated as fully elapsed once `now` has
 * reached `departsAt`, not elapsed before.
 */
export function elapsedFraction(now: Date, departsAt: Date, arrivesAt: Date): number {
  const durationMs = arrivesAt.getTime() - departsAt.getTime();
  if (durationMs <= 0) {
    return now.getTime() >= departsAt.getTime() ? 1 : 0;
  }
  const fraction = (now.getTime() - departsAt.getTime()) / durationMs;
  return Math.min(1, Math.max(0, fraction));
}

/**
 * A candidate's drive time (minutes) from its current position to
 * `targetHubId`. A standby truck or a not-yet-departed scheduled trip is at
 * its hub. An in-transit candidate is treated as finishing its own leg to
 * its destination first, then driving on from there (BR-52's method,
 * applied symmetrically to the one case the owner's literal answer didn't
 * spell out byte-for-byte).
 */
function candidateDistanceToHub(
  position: CandidatePosition,
  targetHubId: string,
  now: Date,
  driveTime: (fromHubId: string, toHubId: string) => number,
): number {
  if (position.kind === "hub") {
    return driveTime(position.hubId, targetHubId);
  }
  const elapsed = elapsedFraction(now, position.departsAt, position.arrivesAt);
  const ownLegMinutes = driveTime(position.originHubId, position.destinationHubId);
  return (1 - elapsed) * ownLegMinutes + driveTime(position.destinationHubId, targetHubId);
}

/** One candidate truck, before the BR-26/BR-27 checks are applied. */
export interface RawRescueCandidate {
  truckId: string;
  /** Null for a type-(b) standby candidate (BR-25(b)), which has no trip yet. */
  tripId: string | null;
  zoneId: string;
  freeSlots: number;
  position: CandidatePosition;
  /**
   * The candidate's own existing bookings' latest acceptable arrivals on
   * this trip (BR-26, BR-53) — empty for a type-(b) standby candidate, which
   * has none to protect.
   */
  ownBookingDeadlines: Date[];
}

/** Everything about the stranded cargo's situation, computed once per zone alert. */
export interface RescueContext {
  now: Date;
  /** BR-23: minutes a transfer at the stranded truck takes. */
  transferMinutes: number;
  driveTime: (fromHubId: string, toHubId: string) => number;
  strandedOriginHubId: string;
  /** BR-24: the stranded trip's own elapsed fraction. */
  strandedElapsed: number;
  /** BR-24: the stranded trip's own origin-to-destination drive time. */
  strandedLegMinutes: number;
  /** (1 - strandedElapsed) * strandedLegMinutes — the cargo's remaining journey after transfer. */
  remainingLegMinutes: number;
  /** BR-27: minutes left before the zone's spoilage deadline, from `now`. */
  remainingSpoilageMinutes: number;
  /** BR-29: the stranded cargo's own earliest latest-acceptable-arrival, for the late flag. */
  earliestStrandedLatestArrivalAt: Date;
}

export interface EvaluatedRescueCandidate {
  truckId: string;
  tripId: string | null;
  zoneId: string;
  freeSlots: number;
  /** BR-52: drive time to the cargo (not including transfer or remaining leg). */
  driveTimeMinutes: number;
  deliversAt: Date;
  late: boolean;
}

export interface CandidateAssessment extends EvaluatedRescueCandidate {
  /** BR-23, BR-27: the transfer would not finish before spoilage. */
  breaksSpoilageLimit: boolean;
  /** BR-26, BR-53: one of the candidate's own bookings would arrive too late. */
  breaksOwnDeadline: boolean;
}

/** A candidate's times and which time limits it would break, without excluding it. */
export function assessCandidate(
  candidate: RawRescueCandidate,
  context: RescueContext,
): CandidateAssessment {
  const distanceToStrandedOrigin = candidateDistanceToHub(
    candidate.position,
    context.strandedOriginHubId,
    context.now,
    context.driveTime,
  );
  const driveTimeMinutes =
    distanceToStrandedOrigin + context.strandedElapsed * context.strandedLegMinutes;
  const deliversAt = new Date(
    context.now.getTime() +
      (driveTimeMinutes + context.transferMinutes + context.remainingLegMinutes) * 60_000,
  );

  return {
    truckId: candidate.truckId,
    tripId: candidate.tripId,
    zoneId: candidate.zoneId,
    freeSlots: candidate.freeSlots,
    driveTimeMinutes,
    deliversAt,
    // BR-29: late is produced, not excluded.
    late: deliversAt.getTime() > context.earliestStrandedLatestArrivalAt.getTime(),
    breaksSpoilageLimit:
      driveTimeMinutes + context.transferMinutes >= context.remainingSpoilageMinutes,
    breaksOwnDeadline: candidate.ownBookingDeadlines.some(
      (deadline) => deadline.getTime() < deliversAt.getTime(),
    ),
  };
}

/**
 * Applies BR-26/BR-53's safety check and BR-23/BR-27's fit check to one raw
 * candidate. Returns null when either excludes it.
 */
export function evaluateCandidate(
  candidate: RawRescueCandidate,
  context: RescueContext,
): EvaluatedRescueCandidate | null {
  const { breaksSpoilageLimit, breaksOwnDeadline, ...assessed } = assessCandidate(
    candidate,
    context,
  );
  return breaksSpoilageLimit || breaksOwnDeadline ? null : assessed;
}

/** BR-30, BR-54: soonest to reach the cargo, then on-time over late, then lower truck ID. */
function rankCandidates(candidates: EvaluatedRescueCandidate[]): EvaluatedRescueCandidate[] {
  return [...candidates].sort(
    (a, b) =>
      a.driveTimeMinutes - b.driveTimeMinutes ||
      Number(a.late) - Number(b.late) ||
      (a.truckId < b.truckId ? -1 : a.truckId > b.truckId ? 1 : 0),
  );
}

export interface RescuePlanLegResult {
  truckId: string;
  tripId: string | null;
  zoneId: string;
  palletCount: number;
  driveTimeMinutes: number;
  deliversAt: Date;
  late: boolean;
}

export interface RescuePlanResult {
  /** BR-28, BR-32: false marks the best-effort partial plan. */
  fullyCovered: boolean;
  /** BR-30: the plan's slowest leg — it isn't complete until every truck involved has arrived. */
  reachMinutes: number;
  truckCount: number;
  /** BR-29: true if any leg delivers after the cargo's own original deadline. */
  late: boolean;
  legs: RescuePlanLegResult[];
}

function toLeg(candidate: EvaluatedRescueCandidate): Omit<RescuePlanLegResult, "palletCount"> {
  return {
    truckId: candidate.truckId,
    tripId: candidate.tripId,
    zoneId: candidate.zoneId,
    driveTimeMinutes: candidate.driveTimeMinutes,
    deliversAt: candidate.deliversAt,
    late: candidate.late,
  };
}

/**
 * Picks the rescue plan for `strandedPalletCount` pallets (BR-28, BR-32),
 * mirroring `selectAllocation`'s structure exactly. Returns null only when
 * `candidates` is empty (no qualifying candidate at all) or there is nothing
 * to rescue — the caller must not create a plan row in that case (BR-32).
 */
export function selectRescuePlan(
  candidates: EvaluatedRescueCandidate[],
  strandedPalletCount: number,
): RescuePlanResult | null {
  if (candidates.length === 0 || strandedPalletCount <= 0) {
    return null;
  }
  const ranked = rankCandidates(candidates);

  // BR-28: split only when no single candidate's free matching slots cover
  // the whole stranded pallet count alone.
  const sufficient = ranked.filter((candidate) => candidate.freeSlots >= strandedPalletCount);
  const singleChoice = sufficient[0];
  const legs: RescuePlanLegResult[] = [];
  if (singleChoice) {
    legs.push({ ...toLeg(singleChoice), palletCount: strandedPalletCount });
  } else {
    // BR-28: split across the fewest trucks needed, taken in rank order,
    // each contributing up to its own free capacity. This also covers the
    // most pallets reachable when it can't fully cover (BR-32's best
    // partial plan), since using every qualifying candidate always
    // maximizes coverage regardless of order.
    let remaining = strandedPalletCount;
    for (const candidate of ranked) {
      if (remaining <= 0) {
        break;
      }
      if (candidate.freeSlots <= 0) {
        continue;
      }
      const take = Math.min(candidate.freeSlots, remaining);
      legs.push({ ...toLeg(candidate), palletCount: take });
      remaining -= take;
    }
  }

  const covered = legs.reduce((sum, leg) => sum + leg.palletCount, 0);

  return {
    fullyCovered: covered >= strandedPalletCount,
    reachMinutes: Math.max(...legs.map((leg) => leg.driveTimeMinutes)),
    truckCount: legs.length,
    late: legs.some((leg) => leg.late),
    legs,
  };
}
