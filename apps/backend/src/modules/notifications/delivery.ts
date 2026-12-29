import { createHash } from "node:crypto";

export const endpointHash = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex");

export function notificationEventKey(kind: string, messageId?: string) {
  return kind === "message" && messageId ? "message:" + messageId : undefined;
}

// A browser endpoint is a single delivery destination, even if records from
// multiple sessions happen to refer to it. Keep separate devices independent.
export function pendingSubscriptions<T extends { endpoint?: string | null }>(subscriptions: T[], delivered: string[]) {
  const seen = new Set(delivered);
  return subscriptions.filter((subscription) => {
    if (!subscription.endpoint) return false;
    const key = endpointHash(subscription.endpoint);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Wait for all in-flight deliveries to finish recording their success before
// marking a job for retry; Promise.all would reject before the others finish.
export async function deliverBatch<T>(subscriptions: T[], send: (subscription: T) => Promise<unknown>) {
  const results = await Promise.allSettled(subscriptions.map(send));
  const failed = results.find((result) => result.status === "rejected");
  if (failed?.status === "rejected") throw failed.reason;
}
