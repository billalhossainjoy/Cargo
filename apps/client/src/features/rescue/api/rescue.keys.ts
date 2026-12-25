// Parameterized by case ID: GET /api/emergency-cases/:id/rescue-plans (spec
// 005, "API and events") lists plans for one case at a time.
export const rescueKeys = {
  plans: (caseId: string) => ["rescue-plans", caseId] as const,
  candidates: (zoneAlertId: string) => ["override-candidates", zoneAlertId] as const,
  conflicts: ["dispatcher-conflicts"] as const,
};
