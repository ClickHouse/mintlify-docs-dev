/** Lazy, page-aware bootstrap for the ClickHouse Kapa Ask AI widget. */

export {};

type KapaOptions = { mode: "ai"; query?: string; submit?: boolean };

declare global {
  interface Window {
    kapaSettings?: { user: { uniqueClientId?: string } };
    Kapa?: {
      open: (options: KapaOptions) => void;
      updateConfig?: (config: Record<string, string>) => void;
    };
    chLoadKapa?: () => void;
    galaxy?: { track: (event: string, properties: Record<string, string>) => void };
  }
}

const WIDGET_SCRIPT_ID = "kapa-widget-script";
const WIDGET_CONTAINER_ID = "kapa-widget-container";
const OPEN_RETRY_INTERVAL_MS = 50;
const OPEN_RETRY_LIMIT = 200;
const OPENERS = "[data-kapa-trigger], #home-assistant-entry, [data-docs-ai-entry]";

let bodyObserver: MutationObserver | undefined;
let themeObserver: MutationObserver | undefined;
let bodyObserverFrame: number | undefined;

function cookie(name: string): string | undefined {
  const prefix = `${name}=`;
  for (const value of decodeURIComponent(document.cookie).split(";")) {
    const trimmed = value.trim();
    if (trimmed.startsWith(prefix)) return trimmed.slice(prefix.length);
  }
  return undefined;
}

function googleAnalyticsUserId(): string | undefined {
  const parts = cookie("_ga")?.split(".").slice(-2);
  return parts?.length === 2 ? parts.join("-") : undefined;
}

function isUnsupportedIos(): boolean {
  if (!/iPad|iPhone/.test(navigator.userAgent)) return false;
  const match = navigator.userAgent.match(/OS (\d+)(?:_(\d+))?/);
  if (!match) return true;
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2] ?? "0", 10);
  return major < 16 || (major === 16 && minor <= 4);
}

function boot(): void {
  if (!isUnsupportedIos())
    window.kapaSettings = { user: { uniqueClientId: googleAnalyticsUserId() } };
}

function reasoningModeColor(): string {
  return document.documentElement.classList.contains("dark") ? "#FAFF69" : "#161517";
}

function syncReasoningModeColor(): void {
  const script = document.getElementById(WIDGET_SCRIPT_ID);
  if (!script) return;
  const color = reasoningModeColor();
  script.setAttribute("data-deep-thinking-button-text-color", color);
  window.Kapa?.updateConfig?.({ "data-deep-thinking-button-text-color": color });
}

function observeDocsTheme(): void {
  if (themeObserver) return;
  let queued = false;
  themeObserver = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(() => {
      queued = false;
      syncReasoningModeColor();
    });
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
}

function preserveWidgetContainer(): void {
  const runtime = document.getElementById("kapa-runtime");
  const container = document.getElementById(WIDGET_CONTAINER_ID);
  if (runtime && container && container.parentElement !== runtime) runtime.append(container);
}

function schedulePreserveWidgetContainer(): void {
  if (bodyObserverFrame !== undefined) return;
  bodyObserverFrame = requestAnimationFrame(() => {
    bodyObserverFrame = undefined;
    preserveWidgetContainer();
  });
}

function watchWidgetContainer(): void {
  if (bodyObserver) return;
  preserveWidgetContainer();
  bodyObserver = new MutationObserver(schedulePreserveWidgetContainer);
  bodyObserver.observe(document.body, { childList: true });
}

function insertKapaWidget(): void {
  if (document.getElementById(WIDGET_SCRIPT_ID) || isUnsupportedIos()) return;

  const script = document.createElement("script");
  script.id = WIDGET_SCRIPT_ID;
  script.src = "https://widget.kapa.ai/kapa-widget.bundle.js";
  script.async = true;
  script.defer = true;

  const attrs: Record<string, string> = {
    "data-website-id": "5df6cc2b-732e-44e4-b789-aec81b70fe46",
    "data-project-name": "ClickHouse",
    "data-project-color": "#161517",
    "data-project-color-dark": "#FAFF69",
    "data-project-logo": "https://avatars.githubusercontent.com/u/54801242?s=200&v=4",
    "data-color-scheme-selector": ".dark",
    "data-surface-color": "#FFFFFF",
    "data-surface-elevated-color": "#F6F7FA",
    "data-surface-hover-color": "#F0F1F3",
    "data-text-color": "#161517",
    "data-text-muted-color": "#696E79",
    "data-border-color": "#E6E7E9",
    "data-anchor-color": "#161517",
    "data-surface-color-dark": "#1C1C1C",
    "data-surface-elevated-color-dark": "#121212",
    "data-surface-hover-color-dark": "#282828",
    "data-text-color-dark": "#E6E6E6",
    "data-text-muted-color-dark": "#8C8C8C",
    "data-border-color-dark": "#2E2E2E",
    "data-anchor-color-dark": "#FAFF69",
    "data-font-family": "Inter, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif",
    "data-modal-size": "782px",
    "data-modal-content-border-radius": "16px",
    "data-modal-content-border": "1px solid #E6E7E9",
    "data-modal-content-border-dark": "1px solid #2E2E2E",
    "data-modal-header-background-color": "#FFFFFF",
    "data-modal-header-background-color-dark": "#1C1C1C",
    "data-modal-header-border-bottom": "1px solid #E6E7E9",
    "data-modal-header-border-bottom-dark": "1px solid #2E2E2E",
    "data-query-input-background-color": "#FFFFFF",
    "data-query-input-background-color-dark": "#151515",
    "data-query-input-border-color": "#D9DADE",
    "data-query-input-border-color-dark": "#383838",
    "data-query-input-focus-border-color": "#161517",
    "data-query-input-focus-border-color-dark": "#FAFF69",
    "data-submit-button-background-color": "#161517",
    "data-submit-button-color": "#FAFF69",
    "data-submit-button-hover-background-color": "#2B2B2E",
    "data-submit-button-background-color-dark": "#FAFF69",
    "data-submit-button-color-dark": "#151515",
    "data-submit-button-hover-background-color-dark": "#FCFF9E",
    "data-submit-button-hover-color-dark": "#151515",
    "data-deep-thinking-button-text-color": reasoningModeColor(),
    "data-example-question-button-border": "1px solid #E0E1E4",
    "data-example-question-button-border-dark": "1px solid #383838",
    "data-conversation-item-question-background-color": "#F3F4F6",
    "data-conversation-item-question-background-color-dark": "#262626",
    "data-modal-title-ask-ai": "Ask AI",
    "data-modal-disclaimer": "This is a custom LLM for ClickHouse with access to all developer documentation, open GitHub Issues, YouTube videos, and resolved StackOverflow posts. Please note that answers are generated by AI and may not be fully accurate, so please use your best judgement.",
    "data-modal-example-questions": "How to speed up queries?,How to use materialized views?",
    "data-mcp-enabled": "false",
    "data-launcher-button-hidden": "true",
  };
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  document.head.append(script);
  observeDocsTheme();
  watchWidgetContainer();
}

function loadKapa(): void {
  try {
    boot();
    insertKapaWidget();
  } catch (error) {
    console.warn("Unable to load the Ask AI widget", error);
  }
}

function input(): HTMLTextAreaElement | null {
  return document.getElementById(WIDGET_CONTAINER_ID)?.shadowRoot?.getElementById(
    "kapa-ask-ai-input",
  ) as HTMLTextAreaElement | null;
}

function prepareInput(query?: string): boolean {
  const field = input();
  if (!field) return false;
  if (!query) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    setter?.call(field, "");
    field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  }
  field.focus({ preventScroll: true });
  field.setSelectionRange(field.value.length, field.value.length);
  return true;
}

function openKapa(query?: string): void {
  loadKapa();
  let attempts = 0;
  const opener = window.setInterval(() => {
    attempts += 1;
    if (window.Kapa?.open) {
      window.clearInterval(opener);
      window.Kapa.open({ mode: "ai", ...(query ? { query, submit: false } : {}) });
      let inputAttempts = 0;
      const inputPreparer = window.setInterval(() => {
        inputAttempts += 1;
        if (prepareInput(query) || inputAttempts >= 20) window.clearInterval(inputPreparer);
      }, OPEN_RETRY_INTERVAL_MS);
    } else if (attempts >= OPEN_RETRY_LIMIT) window.clearInterval(opener);
  }, OPEN_RETRY_INTERVAL_MS);
}

const eventNames: Record<string, string> = {
  home: "docs.home.ask-ai",
  sidebar: "docs.docsai.sidebar",
  "page-title": "docs.docsai.page",
  troubleshooting: "docs.docsai.troubleshooting",
  "mobile-header": "docs.docsai.mobile",
  "keyboard-shortcut": "docs.docsai.keyboard",
};

function trackDocsAi(entryPoint: string, pageContext: boolean): void {
  const properties: Record<string, string> = {
    entry_point: entryPoint,
    page_context: String(pageContext),
    interaction: "click",
  };
  if (pageContext) properties.page_path = window.location.pathname;
  const track = () => window.galaxy?.track(eventNames[entryPoint] ?? "docs.docsai.open", properties);
  if (window.galaxy?.track) track();
  else window.addEventListener("galaxy:ready", track, { once: true });
}

function pageContextQuery(title: string): string {
  return `I am reading “${title}” (${window.location.href}). Use this page as context for my question:\n\n`;
}

function openDocsAi(entryPoint: string, pageTitle?: string): void {
  trackDocsAi(entryPoint, Boolean(pageTitle));
  openKapa(pageTitle ? pageContextQuery(pageTitle) : undefined);
}

function handleTrigger(event: Event): void {
  const target = event.target instanceof Element ? event.target.closest(OPENERS) : null;
  if (!target) return;
  event.preventDefault();
  event.stopImmediatePropagation();

  if (target.id === "home-assistant-entry") return openDocsAi("home");
  if (target.hasAttribute("data-docs-ai-entry"))
    return openDocsAi(target.getAttribute("data-docs-ai-entry") || "troubleshooting");
  const entry = target.getAttribute("data-kapa-entry") || "sidebar";
  openDocsAi(entry, target.getAttribute("data-kapa-page-title") || undefined);
}

function bindShortcut(): void {
  if (document.documentElement.dataset.chAskAiShortcutBound) return;
  document.documentElement.dataset.chAskAiShortcutBound = "true";
  document.addEventListener("keydown", (event) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const typing = Boolean(target?.closest("input, textarea, select, [contenteditable='true']"));
    const modified = (event.metaKey || event.ctrlKey) && !(event.metaKey && event.ctrlKey);
    if (event.defaultPrevented || event.altKey || event.shiftKey || !modified || typing || event.key.toLowerCase() !== "i") return;
    event.preventDefault();
    openDocsAi("keyboard-shortcut");
  });
}

function bindIntent(): void {
  const preload = (event: Event) => {
    const target = event.target instanceof Element ? event.target.closest(OPENERS) : null;
    if (!target) return;
    for (const type of ["pointerover", "focusin", "touchstart"])
      document.removeEventListener(type, preload, true);
    loadKapa();
  };
  for (const type of ["pointerover", "focusin", "touchstart"])
    document.addEventListener(type, preload, { capture: true, passive: true });
}

function init(): void {
  boot();
  if (document.documentElement.dataset.chAskAiBound) return;
  document.documentElement.dataset.chAskAiBound = "true";
  window.chLoadKapa = loadKapa;
  document.addEventListener("click", handleTrigger, true);
  bindShortcut();
  bindIntent();
}

if (document.readyState === "loading")
  document.addEventListener("DOMContentLoaded", init, { once: true });
else init();
document.addEventListener("astro:page-load", init);
