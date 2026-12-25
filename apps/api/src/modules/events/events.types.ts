export interface NewEvent {
  entityType: string;
  entityId: string;
  payload: unknown;
}

export interface EventRow {
  id: string;
  sequence: bigint;
  createdAt: Date;
  entityType: string;
  entityId: string;
  payload: unknown;
}

/** The PostgreSQL NOTIFY channel events are pushed on (decision 003). */
export const EVENTS_CHANNEL = "events";
