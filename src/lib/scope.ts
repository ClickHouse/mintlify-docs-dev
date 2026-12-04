/**
 * Build scope for Vercel's English, translations, and legacy combined artifacts.
 *
 * `DOCS_DEPLOY_TARGET` chooses the artifact. `DOCS_LOCALES` selects the locale
 * set for a translations or combined artifact, while `DOCS_LOCALE` selects one
 * internal child build. `bin/vercel-build.ts` runs locale children sequentially
 * and merges their outputs.
 *
 *   {
 *     "locale": "en",
 *     "remotes": true,
 *     "reference": false,
 *     "remotePreview": {
 *       "name": "clickhouse-private",
 *       "repository": "ClickHouse/airgap-docs",
 *       "sourceRepository": "contributor/airgap-docs",
 *       "ref": "<40-character approved commit SHA>",
 *       "pullRequestRef": "refs/pull/123/head"
 *     }
 *   }
 */
import fs from "node:fs";
import path from "node:path";

export const ALL_LOCALES = [
  "ar",
  "es",
  "fr",
  "ja",
  "ko",
  "pt-BR",
  "ru",
  "zh",
] as const;
export type Locale = (typeof ALL_LOCALES)[number];
export type BuildLocale = "en" | Locale;
export type DeployTarget = "combined" | "english" | "translations";

export interface RemotePreview {
  name: string;
  /** Registered upstream repository from remotes.json. */
  repository: string;
  /** Repository that owns the immutable preview SHA; differs for fork PRs. */
  sourceRepository: string;
  /** Base-repository PR ref to fetch before checking it matches ref. */
  pullRequestRef?: string;
  /** Immutable commit SHA approved by the triggering GitHub event. */
  ref: string;
}

export interface BuildScope {
  /** Vercel artifact assembled by the top-level build orchestrator. */
  deployTarget: DeployTarget;
  /** Primary locale; non-English only inside a locale build shard. */
  locale: BuildLocale;
  /** Non-English collections included in this artifact. */
  locales: Locale[];
  /** Locales linked by the shared chrome, even when built in another shard. */
  availableLocales: Locale[];
  /** Whether this shard emits the English routes and English-only surfaces. */
  emitEnglish: boolean;
  /** Whether the English collection is loaded, including for locale fallbacks. */
  loadEnglish: boolean;
  /** Whether this shard emits English pages missing from its locale collection. */
  emitLocaleFallbacks: boolean;
  /** Whether `reference/**` is part of the build. */
  reference: boolean;
  /** Whether registered remote sources participate in this build. */
  remotes: boolean;
  /** Build only this registered remote at an immutable preview revision. */
  remotePreview?: RemotePreview;
  source: "env" | "file" | "default";
}

interface ScopeFile {
  locale?: unknown;
  remotes?: unknown;
  reference?: unknown;
  remotePreview?: unknown;
}

function parseLocale(value: unknown, source: string): BuildLocale {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${source} must name exactly one locale`);
  }
  const requested = value.trim().toLowerCase();
  if (requested === "en") return "en";
  const locale = ALL_LOCALES.find(
    (candidate) => candidate.toLowerCase() === requested,
  );
  if (!locale) {
    throw new Error(`${source} must be one of: en, ${ALL_LOCALES.join(", ")}`);
  }
  return locale;
}

function parseLocales(value: unknown, source: string): Locale[] {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(
      `${source} must be none, all, or a comma-separated locale list`,
    );
  }

  const requested = value.trim().toLowerCase();
  if (requested === "none" || requested === "en") return [];
  if (requested === "all") return [...ALL_LOCALES];

  const selected = new Set<Locale>();
  for (const entry of value.split(",")) {
    const normalized = entry.trim().toLowerCase();
    const locale = ALL_LOCALES.find(
      (candidate) => candidate.toLowerCase() === normalized,
    );
    if (!locale) {
      throw new Error(`${source} must contain only: ${ALL_LOCALES.join(", ")}`);
    }
    selected.add(locale);
  }
  return ALL_LOCALES.filter((locale) => selected.has(locale));
}

function parseRemotePreview(
  value: unknown,
  source: string,
): RemotePreview | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${source} must contain name, repository and ref`);
  }
  const candidate = value as Record<string, unknown>;
  const name = typeof candidate.name === "string" ? candidate.name.trim() : "";
  const repository =
    typeof candidate.repository === "string" ? candidate.repository.trim() : "";
  const sourceRepository =
    typeof candidate.sourceRepository === "string"
      ? candidate.sourceRepository.trim()
      : repository;
  const pullRequestRef =
    typeof candidate.pullRequestRef === "string"
      ? candidate.pullRequestRef.trim()
      : "";
  const ref =
    typeof candidate.ref === "string" ? candidate.ref.trim().toLowerCase() : "";
  if (!name || !repository || !sourceRepository || !ref) {
    throw new Error(
      `${source} must contain non-empty name, repository and ref values`,
    );
  }
  const repositoryPattern = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
  if (
    !repositoryPattern.test(repository) ||
    !repositoryPattern.test(sourceRepository)
  ) {
    throw new Error(`${source} repositories must use the owner/name form`);
  }
  if (!/^[0-9a-f]{40}$/.test(ref)) {
    throw new Error(
      `${source}.ref must be an immutable 40-character commit SHA`,
    );
  }
  if (
    pullRequestRef &&
    !/^refs\/pull\/[1-9][0-9]*\/head$/.test(pullRequestRef)
  ) {
    throw new Error(
      `${source}.pullRequestRef must use the refs/pull/<number>/head form`,
    );
  }
  return {
    name,
    repository,
    sourceRepository,
    pullRequestRef: pullRequestRef || undefined,
    ref,
  };
}

function assertRegisteredRemote(
  root: string,
  remotePreview: RemotePreview | undefined,
): void {
  if (!remotePreview) return;
  const manifestPath = path.join(root, "remotes.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    remotes?: Array<{ name?: unknown; repo?: unknown }>;
  };
  const registered = manifest.remotes?.find(
    (remote) => remote.name === remotePreview.name,
  );
  if (!registered || typeof registered.repo !== "string") {
    throw new Error(
      `remote preview names unknown remote "${remotePreview.name}"`,
    );
  }
  if (registered.repo !== remotePreview.repository) {
    throw new Error(
      `remote preview repository "${remotePreview.repository}" is not registered for remote "${remotePreview.name}"`,
    );
  }
}

function parseReference(value: unknown, source: string): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") {
    throw new Error(`${source} must be on, off, true or false`);
  }
  switch (value.trim().toLowerCase()) {
    case "on":
    case "true":
      return true;
    case "off":
    case "false":
      return false;
    default:
      throw new Error(`${source} must be on, off, true or false`);
  }
}

function parseRemotes(value: unknown, source: string): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") {
    throw new Error(`${source} must be all or none`);
  }
  switch (value.trim().toLowerCase()) {
    case "all":
      return true;
    case "none":
      return false;
    default:
      throw new Error(`${source} must be all or none`);
  }
}

function parseDeployTarget(value: unknown, source: string): DeployTarget {
  if (typeof value !== "string") {
    throw new Error(`${source} must be combined, english or translations`);
  }
  switch (value.trim().toLowerCase()) {
    case "combined":
    case "english":
    case "translations":
      return value.trim().toLowerCase() as DeployTarget;
    default:
      throw new Error(`${source} must be combined, english or translations`);
  }
}

export function readScope(root = process.cwd()): BuildScope {
  const envDeployTarget = (process.env.DOCS_DEPLOY_TARGET ?? "").trim();
  const envLocale = (process.env.DOCS_LOCALE ?? "").trim();
  const envLocales = (process.env.DOCS_LOCALES ?? "").trim();
  const envAvailableLocales = (process.env.DOCS_AVAILABLE_LOCALES ?? "").trim();
  const envEmitEnglish = (process.env.DOCS_EMIT_ENGLISH ?? "").trim();
  const envLoadEnglish = (process.env.DOCS_LOAD_ENGLISH ?? "").trim();
  const envEmitLocaleFallbacks = (
    process.env.DOCS_EMIT_LOCALE_FALLBACKS ?? ""
  ).trim();
  const envRemotes = (process.env.DOCS_REMOTES ?? "").trim();
  const envReference = (process.env.DOCS_REFERENCE ?? "").trim().toLowerCase();
  const envRemoteName = (process.env.DOCS_REMOTE_NAME ?? "").trim();
  const envRemoteRepository = (process.env.DOCS_REMOTE_REPOSITORY ?? "").trim();
  const envRemoteSourceRepository = (
    process.env.DOCS_REMOTE_SOURCE_REPOSITORY ?? ""
  ).trim();
  const envRemotePullRequestRef = (
    process.env.DOCS_REMOTE_PULL_REQUEST_REF ?? ""
  ).trim();
  const envRemoteRef = (process.env.DOCS_REMOTE_REF ?? "").trim();
  const file = path.join(root, ".preview-scope.json");
  const fileScope = fs.existsSync(file)
    ? (JSON.parse(fs.readFileSync(file, "utf8")) as ScopeFile)
    : null;

  if (envLocale && envLocales) {
    throw new Error("DOCS_LOCALE and DOCS_LOCALES are mutually exclusive");
  }

  const remoteEnvironmentValues = [
    envRemoteName,
    envRemoteRepository,
    envRemoteRef,
  ];
  const hasRemoteEnvironment = remoteEnvironmentValues.some(Boolean);
  if (hasRemoteEnvironment && !remoteEnvironmentValues.every(Boolean)) {
    throw new Error(
      "DOCS_REMOTE_NAME, DOCS_REMOTE_REPOSITORY and DOCS_REMOTE_REF must be set together",
    );
  }
  if (envRemoteSourceRepository && !hasRemoteEnvironment) {
    throw new Error(
      "DOCS_REMOTE_SOURCE_REPOSITORY requires DOCS_REMOTE_NAME, DOCS_REMOTE_REPOSITORY and DOCS_REMOTE_REF",
    );
  }
  if (envRemotePullRequestRef && !hasRemoteEnvironment) {
    throw new Error(
      "DOCS_REMOTE_PULL_REQUEST_REF requires DOCS_REMOTE_NAME, DOCS_REMOTE_REPOSITORY and DOCS_REMOTE_REF",
    );
  }

  let source: BuildScope["source"] = fileScope ? "file" : "default";
  const vercelTarget = (
    process.env.VERCEL_TARGET_ENV ??
    process.env.VERCEL_ENV ??
    ""
  )
    .trim()
    .toLowerCase();
  const isVercelProduction =
    process.env.VERCEL === "1" && vercelTarget === "production";
  const isBuildShard = process.env.DOCS_BUILD_SHARD === "1";
  const deployTarget = envDeployTarget
    ? parseDeployTarget(envDeployTarget, "DOCS_DEPLOY_TARGET")
    : "combined";

  const locale = envLocales
    ? "en"
    : envLocale
      ? parseLocale(envLocale, "DOCS_LOCALE")
      : fileScope?.locale !== undefined
        ? parseLocale(fileScope.locale, ".preview-scope.json locale")
        : "en";
  let locales: Locale[] = envLocales
    ? parseLocales(envLocales, "DOCS_LOCALES")
    : locale === "en"
      ? []
      : [locale];

  if (isVercelProduction && !isBuildShard && deployTarget === "combined") {
    if (locale !== "en") {
      throw new Error(
        "Vercel production builds use DOCS_LOCALES=all, not DOCS_LOCALE",
      );
    }
    if (envLocales && locales.length !== ALL_LOCALES.length) {
      throw new Error(
        "Vercel production builds must include every translation with DOCS_LOCALES=all",
      );
    }
    locales = [...ALL_LOCALES];
  }
  const availableLocales = envAvailableLocales
    ? parseLocales(envAvailableLocales, "DOCS_AVAILABLE_LOCALES")
    : [...locales];
  const emitEnglish = envEmitEnglish
    ? parseReference(envEmitEnglish, "DOCS_EMIT_ENGLISH")
    : locale === "en";
  if (!emitEnglish && locale === "en") {
    throw new Error(
      "DOCS_EMIT_ENGLISH=false requires a non-English DOCS_LOCALE shard",
    );
  }
  const loadEnglish = envLoadEnglish
    ? parseReference(envLoadEnglish, "DOCS_LOAD_ENGLISH")
    : emitEnglish;
  const emitLocaleFallbacks = envEmitLocaleFallbacks
    ? parseReference(envEmitLocaleFallbacks, "DOCS_EMIT_LOCALE_FALLBACKS")
    : emitEnglish && availableLocales.length > 0;
  if (emitEnglish && !loadEnglish) {
    throw new Error("DOCS_EMIT_ENGLISH=true requires DOCS_LOAD_ENGLISH=true");
  }
  if (emitLocaleFallbacks && !loadEnglish) {
    throw new Error(
      "DOCS_EMIT_LOCALE_FALLBACKS=true requires DOCS_LOAD_ENGLISH=true",
    );
  }
  const reference = envReference
    ? parseReference(envReference, "DOCS_REFERENCE")
    : fileScope?.reference !== undefined
      ? parseReference(fileScope.reference, ".preview-scope.json reference")
      : true;
  const remotes = envRemotes
    ? parseRemotes(envRemotes, "DOCS_REMOTES")
    : fileScope?.remotes !== undefined
      ? parseRemotes(fileScope.remotes, ".preview-scope.json remotes")
      : true;
  const remotePreview = hasRemoteEnvironment
    ? parseRemotePreview(
        {
          name: envRemoteName,
          repository: envRemoteRepository,
          sourceRepository: envRemoteSourceRepository || envRemoteRepository,
          pullRequestRef: envRemotePullRequestRef || undefined,
          ref: envRemoteRef,
        },
        "remote preview environment",
      )
    : parseRemotePreview(
        fileScope?.remotePreview,
        ".preview-scope.json remotePreview",
      );
  assertRegisteredRemote(root, remotePreview);

  // connect-preview has two trusted modes: a source-PR preview with one
  // immutable remote tuple, or a base-repository preview that explicitly
  // requests every registered remote through its workflow-controlled scope.
  const showAllRemotesPreview =
    !hasRemoteEnvironment && envRemotes.toLowerCase() === "all";
  if (
    vercelTarget === "connect-preview" &&
    !remotePreview &&
    !showAllRemotesPreview
  ) {
    throw new Error(
      "Vercel connect-preview builds require DOCS_REMOTE_NAME, DOCS_REMOTE_REPOSITORY and DOCS_REMOTE_REF, or DOCS_REMOTES=all",
    );
  }
  if (remotePreview && (locale !== "en" || locales.length > 0)) {
    throw new Error(
      "Remote pull-request previews are English-only; omit DOCS_LOCALES",
    );
  }
  if (remotePreview && !remotes) {
    throw new Error("Remote pull-request previews require DOCS_REMOTES=all");
  }
  if (isVercelProduction && !remotes) {
    throw new Error("Vercel production builds require DOCS_REMOTES=all");
  }
  if (!isBuildShard && deployTarget === "english" && locales.length > 0) {
    throw new Error("DOCS_DEPLOY_TARGET=english requires DOCS_LOCALES=none");
  }
  if (
    !isBuildShard &&
    deployTarget === "translations" &&
    locales.length === 0
  ) {
    throw new Error("DOCS_DEPLOY_TARGET=translations requires DOCS_LOCALES");
  }
  if (remotePreview && deployTarget === "translations") {
    throw new Error("Remote pull-request previews cannot target translations");
  }
  if (
    envDeployTarget ||
    envLocale ||
    envLocales ||
    envAvailableLocales ||
    envEmitEnglish ||
    envLoadEnglish ||
    envEmitLocaleFallbacks ||
    envRemotes ||
    envReference ||
    hasRemoteEnvironment
  )
    source = "env";
  return {
    deployTarget,
    locale,
    locales,
    availableLocales,
    emitEnglish,
    loadEnglish,
    emitLocaleFallbacks,
    reference,
    remotes,
    remotePreview,
    source,
  };
}
