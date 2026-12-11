export type InlineCodePart = {
  kind: "text" | "code";
  value: string;
};

function findClosingDelimiter(value: string, start: number, delimiterLength: number): number {
  let searchFrom = start;

  while (searchFrom < value.length) {
    const candidate = value.indexOf("`", searchFrom);
    if (candidate === -1) return -1;

    let candidateLength = 1;
    while (value[candidate + candidateLength] === "`") candidateLength += 1;
    if (candidateLength === delimiterLength) return candidate;
    searchFrom = candidate + candidateLength;
  }

  return -1;
}

/**
 * Split Markdown-style code spans without turning the rest of the string into
 * HTML. Frontmatter titles are rendered outside the MDX body, so Astro would
 * otherwise display their backtick delimiters as literal text.
 */
export function parseInlineCode(value: string): InlineCodePart[] {
  const parts: InlineCodePart[] = [];
  let textStart = 0;
  let searchFrom = 0;

  while (searchFrom < value.length) {
    const opener = value.indexOf("`", searchFrom);
    if (opener === -1) break;

    let delimiterLength = 1;
    while (value[opener + delimiterLength] === "`") delimiterLength += 1;

    const closer = findClosingDelimiter(value, opener + delimiterLength, delimiterLength);
    if (closer === -1) {
      searchFrom = opener + delimiterLength;
      continue;
    }

    if (opener > textStart) {
      parts.push({ kind: "text", value: value.slice(textStart, opener) });
    }

    let code = value
      .slice(opener + delimiterLength, closer)
      .replace(/\r\n?|\n/g, " ");
    if (code.startsWith(" ") && code.endsWith(" ") && /[^ ]/.test(code)) {
      code = code.slice(1, -1);
    }
    parts.push({ kind: "code", value: code });
    textStart = closer + delimiterLength;
    searchFrom = textStart;
  }

  if (textStart < value.length) {
    parts.push({ kind: "text", value: value.slice(textStart) });
  }

  return parts.length > 0 ? parts : [{ kind: "text", value }];
}
