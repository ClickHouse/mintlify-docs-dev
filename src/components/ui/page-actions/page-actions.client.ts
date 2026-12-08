import { mount } from "@cloudflare/nimbus-docs/client";

function initPageActions(root: HTMLElement): () => void {
  const copyBtn = root.querySelector<HTMLButtonElement>("[data-nb-page-actions-copy]");
  const downloadPdfBtn = root.querySelector<HTMLButtonElement>("[data-nb-page-actions-download-pdf]");
  const copyIcon = root.querySelector<SVGElement>("[data-nb-page-actions-copy-icon]");
  const checkIcon = root.querySelector<SVGElement>("[data-nb-page-actions-check-icon]");
  const label = root.querySelector<HTMLSpanElement>("[data-nb-page-actions-label]");
  const mdUrl = root.dataset.mdUrl;
  const copyLabel = root.dataset.copyLabel ?? "Copy page";
  const copiedLabel = root.dataset.copiedLabel ?? "Copied";
  const copyFailedLabel = root.dataset.copyFailedLabel ?? "Couldn't copy";

  let resetTimer: number | undefined;

  function showState(state: "copied" | "error") {
    if (!copyIcon || !checkIcon || !label) return;
    if (state === "copied") {
      copyIcon.classList.add("hidden");
      checkIcon.classList.remove("hidden");
      label.textContent = copiedLabel;
    } else {
      label.textContent = copyFailedLabel;
    }
    if (resetTimer) window.clearTimeout(resetTimer);
    resetTimer = window.setTimeout(() => {
      copyIcon.classList.remove("hidden");
      checkIcon.classList.add("hidden");
      label.textContent = copyLabel;
    }, 1500);
  }

  async function handleCopyPage() {
    try {
      const res = await fetch(mdUrl!);
      if (!res.ok) {
        showState("error");
        return;
      }
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      showState("copied");
    } catch {
      showState("error");
    }
  }

  if (copyBtn && mdUrl) copyBtn.addEventListener("click", handleCopyPage);
  if (downloadPdfBtn) downloadPdfBtn.addEventListener("click", window.print);

  return () => {
    if (resetTimer) window.clearTimeout(resetTimer);
    if (copyBtn && mdUrl) copyBtn.removeEventListener("click", handleCopyPage);
    if (downloadPdfBtn) downloadPdfBtn.removeEventListener("click", window.print);
  };
}

mount("[data-nb-page-actions]", initPageActions);
