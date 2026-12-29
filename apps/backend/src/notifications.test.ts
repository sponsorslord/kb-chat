import { describe, expect, it } from "vitest";
import { deliverBatch, endpointHash, notificationEventKey, pendingSubscriptions } from "./modules/notifications/delivery";

describe("deduplicación del Web Push", () => {
  it("usa el mismo identificador por mensaje persistido, no por conversación", () => {
    expect(notificationEventKey("message", "abc")).toBe("message:abc");
    expect(notificationEventKey("message", "def")).not.toBe(notificationEventKey("message", "abc"));
    expect(notificationEventKey("assigned", "abc")).toBeUndefined();
  });
  it("envía una sola vez a un endpoint aunque existan registros duplicados y conserva otros dispositivos", () => {
    const a = { endpoint: "https://push.example/a" };
    const b = { endpoint: "https://push.example/b" };
    expect(pendingSubscriptions([a, {...a}, b, { endpoint: null }], [])).toEqual([a,b]);
    expect(pendingSubscriptions([a, {...a}, b], [endpointHash(a.endpoint)])).toEqual([b]);
  });
  it("espera a que terminen los envíos y solo reintenta el dispositivo que falló", async () => {
    const a = { endpoint: "https://push.example/a" };
    const b = { endpoint: "https://push.example/b" };
    const sent: string[] = [];
    await expect(deliverBatch([a,b], async (sub) => {
      if (sub === b) throw new Error("provider unavailable");
      await new Promise((resolve) => setTimeout(resolve, 1));
      sent.push(endpointHash(sub.endpoint));
    })).rejects.toThrow("provider unavailable");
    expect(sent).toEqual([endpointHash(a.endpoint)]);
    expect(pendingSubscriptions([a,b], sent)).toEqual([b]);
  });
});
