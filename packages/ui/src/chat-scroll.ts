// Scroll only the conversation, never the surrounding page or keyboard-sized
// viewport. scrollIntoView can also scroll the root document on mobile Safari.
export function scrollMessagesToEnd(list: HTMLElement) {
  list.scrollTop = list.scrollHeight;
}

export function followMessageListResize(list: HTMLElement) {
  if (typeof ResizeObserver === "undefined") return () => {};
  const nearEnd = () => list.scrollHeight - list.clientHeight - list.scrollTop < 48;
  let following = nearEnd();
  const onScroll = () => { following = nearEnd(); };
  const observer = new ResizeObserver(() => {
    // When the virtual keyboard shrinks the list, keep the latest message
    // visible if the user was following it. Don't jump when reading history.
    if (following) scrollMessagesToEnd(list);
  });
  list.addEventListener("scroll", onScroll, { passive: true });
  observer.observe(list);
  return () => {
    list.removeEventListener("scroll", onScroll);
    observer.disconnect();
  };
}
