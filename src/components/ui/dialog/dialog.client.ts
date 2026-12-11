import { lockScroll, mount, unlockScroll } from "@cloudflare/nimbus-docs/client";

mount("[data-dialog]", (root) => {
  if (!(root instanceof HTMLDialogElement)) return () => {};
  const dialog = root;

  const sync = () => (dialog.open ? lockScroll() : unlockScroll());
  let syncFrame = 0;
  const scheduleSync = () => {
    if (syncFrame) return;
    syncFrame = requestAnimationFrame(() => {
      syncFrame = 0;
      sync();
    });
  };
  const observer = new MutationObserver(scheduleSync);
  observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });

  const onClose = () => unlockScroll();
  const onBackdrop = (e: MouseEvent) => {
    if (e.target === dialog) dialog.close();
  };
  dialog.addEventListener("close", onClose);
  dialog.addEventListener("click", onBackdrop);

  return () => {
    observer.disconnect();
    cancelAnimationFrame(syncFrame);
    dialog.removeEventListener("close", onClose);
    dialog.removeEventListener("click", onBackdrop);
    // A swap while open never fires `close`; balance the scroll lock.
    if (dialog.open) unlockScroll();
  };
});
