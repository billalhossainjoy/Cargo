/** One candidate trip's matching zone, with its current free capacity, locked by the caller before ranking. */
export interface BookingCandidate {
  tripId: string;
  zoneId: string;
  arrivesAt: Date;
  freeSlots: number;
}

export interface BookingAllocationPlan {
  tripId: string;
  zoneId: string;
  palletCount: number;
}

export type SelectionResult =
  { ok: true; allocations: BookingAllocationPlan[] } | { ok: false; reason: string };

// BR-9: earliest arrival within the deadline, then fewest free slots
// remaining (the "fullest"), then the lower trip id as the deterministic
// final tie-break.
function rank(candidates: BookingCandidate[]): BookingCandidate[] {
  return [...candidates].sort(
    (a, b) =>
      a.arrivesAt.getTime() - b.arrivesAt.getTime() ||
      a.freeSlots - b.freeSlots ||
      (a.tripId < b.tripId ? -1 : a.tripId > b.tripId ? 1 : 0),
  );
}

/**
 * Picks the trip(s) to allocate `palletCount` pallets to (BR-9, BR-10).
 * Candidates must already be filtered to ones matching the route and
 * temperature class, not yet departed, and arriving within the deadline;
 * `freeSlots` must reflect a row-locked read (decision 002).
 */
export function selectAllocation(
  candidates: BookingCandidate[],
  palletCount: number,
): SelectionResult {
  const ranked = rank(candidates);

  // BR-10: split only when no single trip's matching zone has room alone.
  const sufficient = ranked.filter((candidate) => candidate.freeSlots >= palletCount);
  const singleChoice = sufficient[0];
  if (singleChoice) {
    return {
      ok: true,
      allocations: [{ tripId: singleChoice.tripId, zoneId: singleChoice.zoneId, palletCount }],
    };
  }

  // BR-10: split across the fewest trips, taken in the same rank order,
  // each contributing up to its own free capacity.
  const allocations: BookingAllocationPlan[] = [];
  let remaining = palletCount;
  for (const candidate of ranked) {
    if (remaining <= 0) {
      break;
    }
    if (candidate.freeSlots <= 0) {
      continue;
    }
    const take = Math.min(candidate.freeSlots, remaining);
    allocations.push({ tripId: candidate.tripId, zoneId: candidate.zoneId, palletCount: take });
    remaining -= take;
  }

  if (remaining > 0) {
    return {
      ok: false,
      reason:
        "No trip, or combination of trips, has enough free capacity within the deadline for this temperature class",
    };
  }
  return { ok: true, allocations };
}
