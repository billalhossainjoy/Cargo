import { describe, expect, it } from "vitest";
import { selectAllocation } from "../../src/modules/booking/booking.selection";

const soon = (minutes: number) => new Date(Date.now() + minutes * 60_000);

describe("selectAllocation", () => {
  it("picks the single candidate with room when one exists (BR-10)", () => {
    const result = selectAllocation(
      [
        { tripId: "a", zoneId: "za", arrivesAt: soon(60), freeSlots: 10 },
        { tripId: "b", zoneId: "zb", arrivesAt: soon(30), freeSlots: 4 },
      ],
      5,
    );
    expect(result).toEqual({
      ok: true,
      allocations: [{ tripId: "a", zoneId: "za", palletCount: 5 }],
    });
  });

  it("prefers the earliest arrival among sufficient candidates (BR-9)", () => {
    const result = selectAllocation(
      [
        { tripId: "late", zoneId: "z1", arrivesAt: soon(120), freeSlots: 10 },
        { tripId: "early", zoneId: "z2", arrivesAt: soon(30), freeSlots: 10 },
      ],
      5,
    );
    expect(result).toEqual({
      ok: true,
      allocations: [{ tripId: "early", zoneId: "z2", palletCount: 5 }],
    });
  });

  it("breaks an arrival tie by fewest free slots remaining, not percentage (BR-9, Q-51)", () => {
    const sameArrival = soon(60);
    const result = selectAllocation(
      [
        { tripId: "roomy", zoneId: "z1", arrivesAt: sameArrival, freeSlots: 20 },
        { tripId: "tight", zoneId: "z2", arrivesAt: sameArrival, freeSlots: 5 },
      ],
      5,
    );
    expect(result).toEqual({
      ok: true,
      allocations: [{ tripId: "tight", zoneId: "z2", palletCount: 5 }],
    });
  });

  it("breaks a full tie (arrival and free slots) by the lower trip id (Q-51)", () => {
    const sameArrival = soon(60);
    const result = selectAllocation(
      [
        { tripId: "b-trip", zoneId: "z1", arrivesAt: sameArrival, freeSlots: 5 },
        { tripId: "a-trip", zoneId: "z2", arrivesAt: sameArrival, freeSlots: 5 },
      ],
      5,
    );
    expect(result).toEqual({
      ok: true,
      allocations: [{ tripId: "a-trip", zoneId: "z2", palletCount: 5 }],
    });
  });

  it("splits across the fewest trips, in rank order, only when no single trip has room (BR-10)", () => {
    const result = selectAllocation(
      [
        { tripId: "first", zoneId: "z1", arrivesAt: soon(30), freeSlots: 4 },
        { tripId: "second", zoneId: "z2", arrivesAt: soon(60), freeSlots: 4 },
      ],
      6,
    );
    expect(result).toEqual({
      ok: true,
      allocations: [
        { tripId: "first", zoneId: "z1", palletCount: 4 },
        { tripId: "second", zoneId: "z2", palletCount: 2 },
      ],
    });
  });

  it("prefers a single sufficient trip over splitting, even if a better-ranked trip alone is not enough (BR-10)", () => {
    const result = selectAllocation(
      [
        { tripId: "early-but-tight", zoneId: "z1", arrivesAt: soon(30), freeSlots: 4 },
        { tripId: "later-but-roomy", zoneId: "z2", arrivesAt: soon(90), freeSlots: 10 },
      ],
      6,
    );
    expect(result).toEqual({
      ok: true,
      allocations: [{ tripId: "later-but-roomy", zoneId: "z2", palletCount: 6 }],
    });
  });

  it("rejects with a reason when no combination covers the request", () => {
    const result = selectAllocation(
      [{ tripId: "only", zoneId: "z1", arrivesAt: soon(30), freeSlots: 3 }],
      10,
    );
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("capacity") });
  });

  it("rejects when there are no candidates at all", () => {
    const result = selectAllocation([], 1);
    expect(result.ok).toBe(false);
  });
});
