import { mount } from "@cloudflare/nimbus-docs/client";

let nextImageZoomId = 0;

function expandableImages() {
  return document.querySelectorAll<HTMLImageElement>(
    ".docs-content img:not([data-image-zoomable])",
  );
}

function decorateImages() {
  for (const image of expandableImages()) {
    // Keep navigational, decorative, and card artwork behaving as it did
    // before. Documentation illustrations remain opt-out via this attribute.
    if (
      !image.src ||
      image.hasAttribute("noZoom") ||
      image.closest("a, [data-image-zoom-ignore]") ||
      image.matches("[aria-hidden='true'], .ch-card-img, .ch-card-icon, .pointer-events-none")
    ) {
      continue;
    }

    const container = image.parentElement?.closest<HTMLElement>(
      "p, figure, .ch-frame-content, [data-step] > div",
    );
    if (!container) {
      continue;
    }

    const imageZoomId = String(nextImageZoomId++);
    image.dataset.imageZoomable = "";
    image.dataset.imageZoomId = imageZoomId;
    image.tabIndex = -1;
    container.dataset.imageZoomContainer = "";

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.dataset.imageZoomTrigger = "";
    trigger.dataset.imageZoomTarget = imageZoomId;
    trigger.setAttribute("aria-label", "Expand image");
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.title = "Expand image";
    trigger.innerHTML =
      '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>';
    container.append(trigger);
  }
}

mount("[data-image-zoom]", (root) => {
  const dialog = root.querySelector<HTMLDialogElement>("[data-image-zoom-dialog]");
  const modal = root.querySelector<HTMLElement>(".ch-image-zoom-modal");
  const preview = root.querySelector<HTMLImageElement>("[data-image-zoom-preview]");
  const close = root.querySelector<HTMLButtonElement>("[data-image-zoom-close]");
  if (!dialog || !modal || !preview || !close) return () => {};
  let clickedImage: HTMLImageElement | null = null;

  const onClick = (event: MouseEvent) => {
    const trigger = (event.target as Element | null)?.closest<HTMLButtonElement>(
      "[data-image-zoom-trigger]",
    );
    const image = trigger
      ? trigger.parentElement?.querySelector<HTMLImageElement>(
          `img[data-image-zoom-id="${trigger.dataset.imageZoomTarget}"]`,
        )
      : (event.target as Element | null)?.closest<HTMLImageElement>(
          ".docs-content img[data-image-zoomable]",
        );
    if (!image) return;

    // Native dialogs return focus to the previously active element on close.
    // Focus the clicked image first so Escape cannot send focus to <main>.
    if (!trigger) {
      clickedImage = image;
      image.focus({ preventScroll: true });
    }
    preview.src = image.currentSrc || image.src;
    preview.alt = image.alt;
    if (!dialog.open) dialog.showModal();
  };

  const onClose = () => dialog.close();
  const onModalBackdropClick = (event: MouseEvent) => {
    if (event.target === modal) dialog.close();
  };
  const onDialogClose = () => {
    preview.removeAttribute("src");
    preview.alt = "";
    clickedImage?.focus({ preventScroll: true });
    clickedImage = null;
  };
  const onPageLoad = () => decorateImages();

  decorateImages();
  document.addEventListener("click", onClick);
  document.addEventListener("astro:page-load", onPageLoad);
  close.addEventListener("click", onClose);
  modal.addEventListener("click", onModalBackdropClick);
  dialog.addEventListener("close", onDialogClose);

  return () => {
    document.removeEventListener("click", onClick);
    document.removeEventListener("astro:page-load", onPageLoad);
    close.removeEventListener("click", onClose);
    modal.removeEventListener("click", onModalBackdropClick);
    dialog.removeEventListener("close", onDialogClose);
  };
});
