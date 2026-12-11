export type InlineCodePart = {
  kind: "text" | "code";
  value: string;
};

/**
 * Split Markdown-style code spans without turning the rest of the string into
 * HTML. Frontmatter titles are rendered outside the MDX body, so Astro would
 * otherwise display their backtick delimiters as literal text.
 */
export function parseInlineCode(value: string): InlineCodePart[] {
  const parts: InlineCodePart[] = [];
  let cursor = 0;

  while (cursor < value.length) {
    const opener = value.indexOf("`", cursor);
    if (opener === -1) break;

    let delimiterLength = 1;
    while (value[opener + delimiterLength] === "`") delimiterLength += 1;

    let closer = opener + delimiterLength;
    while (closer < value.length) {
      closer = value.indexOf("`", closer);
      if (closer === -1) break;

      let candidateLength = 1;
      while (value[closer + candidateLength] === "`") candidateLength += 1;
      if (candidateLength === delimiterLength) break;
      closer += candidateLength;
    }

    if (closer === -1) break;

    if (opener > cursor) {
      parts.push({ kind: "text", value: value.slice(cursor, opener) });
    }

    let code = value
      .slice(opener + delimiterLength, closer)
      .replace(/\r\n?|\n/g, " ");
    if (code.startsWith(" ") && code.endsWith(" ") && /[^ ]/.test(code)) {
      code = code.slice(1, -1);
    }
    parts.push({ kind: "code", value: code });
    cursor = closer + delimiterLength;
  }

  if (cursor < value.length) {
    parts.push({ kind: "text", value: value.slice(cursor) });
  }

  return parts.length > 0 ? parts : [{ kind: "text", value }];
}
