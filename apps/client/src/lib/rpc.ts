import type { AppType } from "@cargo/api/app";
import { hc } from "hono/client";

// Same origin: the Vite dev server forwards /api to the API.
export const rpc = hc<AppType>(window.location.origin);
