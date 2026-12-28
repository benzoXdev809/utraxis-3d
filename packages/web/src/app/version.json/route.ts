import { APP_VERSION } from "@/lib/updates";

/** The version that is online: pages that were opened before it was compare themselves with it. */
export const dynamic = "force-static";
export const GET = () => Response.json({ version: APP_VERSION });
