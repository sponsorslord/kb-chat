// Keep full-screen mobile shells inside the *visible* viewport, including on
// iOS where opening the keyboard can resize only the visual viewport.
export function installMobileViewport() {
  const mobile = window.matchMedia("(max-width: 760px), (hover: none) and (pointer: coarse) and (max-width: 1024px)");
  const root = document.documentElement;
  let frame = 0;
  let widestHeight = 0;
  let previousWidth = 0;
  const update = () => {
    if (!mobile.matches) {
      root.style.removeProperty("--kb-viewport-height");
      root.style.removeProperty("--kb-viewport-top");
      delete root.dataset.keyboardOpen;
      return;
    }
    const viewport = window.visualViewport;
    // Do not override intentional pinch zoom (accessibility).
    if (viewport && Math.abs(viewport.scale - 1) > 0.02) return;
    const height = viewport?.height ?? window.innerHeight;
    if (Math.abs(window.innerWidth - previousWidth) > 20) widestHeight = 0;
    previousWidth = window.innerWidth;
    widestHeight = Math.max(widestHeight, height);
    const focused = document.activeElement?.matches("input, textarea, [contenteditable=true]");
    root.dataset.keyboardOpen = focused && widestHeight - height > 110 ? "true" : "false";
    root.style.setProperty("--kb-viewport-height", `${Math.round(height)}px`);
    root.style.setProperty("--kb-viewport-top", `${Math.max(0, Math.round(viewport?.offsetTop ?? 0))}px`);
  };
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  };
  window.addEventListener("resize", schedule);
  window.visualViewport?.addEventListener("resize", schedule);
  window.visualViewport?.addEventListener("scroll", schedule);
  document.addEventListener("focusin", schedule);
  document.addEventListener("focusout", schedule);
  mobile.addEventListener("change", schedule);
  update();
}
