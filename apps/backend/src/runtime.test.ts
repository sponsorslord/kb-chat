import { describe, expect, it } from "vitest";
import { FixedWindowLimiter, PresenceRegistry } from "./common/runtime";
describe("estado efímero de una sola instancia", () => {
  it("limita por clave y permite nuevamente al vencer la ventana", () => {
    let now = 0;
    const limiter = new FixedWindowLimiter(100, () => now);
    expect(limiter.take("a", 2, 10)).toBe(true);
    expect(limiter.take("a", 2, 10)).toBe(true);
    expect(limiter.take("a", 2, 10)).toBe(false);
    expect(limiter.take("b", 2, 10)).toBe(true);
    now = 10_000;
    expect(limiter.take("a", 2, 10)).toBe(true);
  });
  it("acota memoria y libera ventanas vencidas", () => {
    let now = 0;
    const limiter = new FixedWindowLimiter(1, () => now);
    expect(limiter.take("a", 2, 1)).toBe(true);
    expect(limiter.take("b", 2, 1)).toBe(false);
    now = 1001;
    expect(limiter.take("b", 2, 1)).toBe(true);
  });
  it("aísla tenants y mantiene presencia con varias pestañas", () => {
    const p = new PresenceRegistry();
    expect(p.connect("s1", "a", "u")).toBe(true);
    expect(p.connect("s2", "a", "u")).toBe(false);
    expect(p.isOnline("a", "u")).toBe(true);
    expect(p.isOnline("b", "u")).toBe(false);
    p.view("s2", "c");
    expect(p.isViewing("a", "u", "c")).toBe(true);
    expect(p.isViewing("b", "u", "c")).toBe(false);
    expect(p.disconnect("s1")).toBe(false);
    expect(p.isOnline("a", "u")).toBe(true);
    expect(p.disconnect("s2")).toBe(true);
    expect(p.isOnline("a", "u")).toBe(false);
    expect(p.isViewing("a", "u", "c")).toBe(false);
  });
});
