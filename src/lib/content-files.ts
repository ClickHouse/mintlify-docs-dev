/** Repository guidance files are not documentation pages. */
export const housekeepingPatterns = ["!**/README.{md,mdx}", "!**/AGENTS.{md,mdx}"];

export function isHousekeepingPage(filename: string): boolean {
  return /^(README|AGENTS)\.mdx?$/.test(filename);
}

/** Directory indexes and their parent path identify the same public route. */
export function canonicalPagePath(page: string): string {
  return page.replace(/\/index$/, "");
}
