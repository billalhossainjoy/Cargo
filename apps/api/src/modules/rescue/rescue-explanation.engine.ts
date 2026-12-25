/**
 * Pure logic for phase 6's explanations (BR-57 to BR-59) — no database
 * access, mirrors `rescue.engine.ts`'s shape.
 */

/** The comparable fields of a zone alert's current rescue-plan result (BR-59). */
export interface RescuePlanOutcome {
  outcome: "full" | "partial" | "none";
  fullyCovered: boolean | null;
  truckCount: number | null;
  late: boolean | null;
  legs: { truckId: string; palletCount: number }[];
}

/**
 * BR-59's comparison key: "none" for the no-feasible-plan outcome, otherwise
 * the figures an explanation states, with legs sorted so their order never
 * causes a regeneration.
 */
export function computeResultFingerprint(outcome: RescuePlanOutcome): string {
  if (outcome.outcome === "none") {
    return "none";
  }
  const legs = outcome.legs
    .map((leg) => `${leg.truckId}=${leg.palletCount}`)
    .sort()
    .join(",");
  return `${outcome.outcome}:${outcome.fullyCovered}:${outcome.truckCount}:${outcome.late}:${legs}`;
}

/** One leg of a full/partial plan, as needed by the prompt (BR-58). */
export interface ExplanationPromptLeg {
  truckName: string;
  palletCount: number;
  driveTimeMinutes: number;
  late: boolean;
}

/**
 * Exactly what's available to ground an explanation in real, persisted
 * figures (BR-58) — never an invented comparison to specific candidates that
 * weren't selected, since phase 5's engine doesn't persist losing
 * candidates (only the winning legs are ever written to
 * `rescue_plan_legs`).
 */
export interface ExplanationPromptData {
  outcome: "full" | "partial" | "none";
  zoneTruckName: string;
  temperatureClassName: string;
  strandedPalletCount: number;
  remainingSpoilageMinutes: number;
  /** Present for a full/partial outcome; absent for "none". */
  plan: {
    fullyCovered: boolean;
    reachMinutes: number;
    truckCount: number;
    late: boolean;
    legs: ExplanationPromptLeg[];
  } | null;
}

/**
 * Builds the prompt text sent to Ollama. Grounded only in real, persisted
 * numbers (see {@link ExplanationPromptData}'s own note): for a full/partial
 * plan, the plan's own figures plus BR-30's ranking rule stated generically
 * (never a comparison against specific unlisted alternatives, since those
 * aren't persisted); for "none", the stranded pallet count, remaining
 * spoilage minutes, and the fact that no candidate passed the BR-26/BR-53
 * safety check or the BR-23/BR-27 fit check in time.
 */
export function buildExplanationPrompt(data: ExplanationPromptData): string {
  const instructions =
    'Reply ONLY with JSON matching {"summary": string, "reason": string}, each under 300 characters, in plain factual English. Use only the numbers given below — do not invent or assume any other figures.';

  if (data.outcome === "none") {
    return [
      `A cold-chain truck (${data.zoneTruckName}, temperature class ${data.temperatureClassName}) has a cooling failure.`,
      `${data.strandedPalletCount} pallet(s) are stranded with ${Math.round(data.remainingSpoilageMinutes)} minute(s) left before spoilage.`,
      "No candidate rescue truck qualified: none had free slots of the same temperature class and could also reach the cargo and complete the transfer within the time remaining without delaying one of its own existing bookings past its own deadline.",
      "Write a short summary of the situation and a reason explaining that no feasible rescue plan exists, grounded only in the figures above.",
      instructions,
    ].join(" ");
  }

  const plan = data.plan;
  if (!plan) {
    throw new Error(`Explanation prompt for outcome "${data.outcome}" requires plan data`);
  }

  const legsDescription = plan.legs
    .map(
      (leg) =>
        `${leg.truckName} carrying ${leg.palletCount} pallet(s), ${Math.round(leg.driveTimeMinutes)} minute(s) drive time, ${leg.late ? "arriving late" : "arriving on time"}`,
    )
    .join("; ");

  const coveredPalletCount = plan.legs.reduce((sum, leg) => sum + leg.palletCount, 0);
  const task =
    data.outcome === "full"
      ? [
          "This plan fully covers the stranded cargo.",
          "Rescue plans are ranked by: soonest to reach the cargo, then fewest trucks needed, then on-time delivery over late.",
          "Write a short summary of this plan and a reason explaining why it was selected under that ranking rule, grounded only in the figures above — do not compare it to other specific trucks, since no other candidates' details are available here.",
        ]
      : [
          `This plan covers only ${coveredPalletCount} of the ${data.strandedPalletCount} stranded pallet(s), leaving ${data.strandedPalletCount - coveredPalletCount} not covered, because the trucks that passed the safety and time checks have no more free slots of this temperature class.`,
          "Write a short summary of this partial plan and a reason explaining the shortfall, grounded only in the figures above.",
        ];

  return [
    `A cold-chain truck (${data.zoneTruckName}, temperature class ${data.temperatureClassName}) has a cooling failure.`,
    `${data.strandedPalletCount} pallet(s) are stranded with ${Math.round(data.remainingSpoilageMinutes)} minute(s) left before spoilage.`,
    `A rescue plan was generated using ${plan.truckCount} truck(s), reaching the cargo in ${Math.round(plan.reachMinutes)} minute(s), delivering ${plan.late ? "late" : "on time"}.`,
    `Its leg(s): ${legsDescription}.`,
    ...task,
    instructions,
  ].join(" ");
}
