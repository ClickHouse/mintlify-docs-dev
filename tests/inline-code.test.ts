import assert from "node:assert/strict";
import test from "node:test";
import { parseInlineCode } from "../src/lib/inline-code.ts";

test("parses inline code in a frontmatter title", () => {
  assert.deepEqual(parseInlineCode("Avoid `OPTIMIZE FINAL`"), [
    { kind: "text", value: "Avoid " },
    { kind: "code", value: "OPTIMIZE FINAL" },
  ]);
});

test("supports Markdown code-span delimiters and whitespace normalization", () => {
  assert.deepEqual(parseInlineCode("Use `` `literal` `` here"), [
    { kind: "text", value: "Use " },
    { kind: "code", value: "`literal`" },
    { kind: "text", value: " here" },
  ]);
});

test("leaves unmatched backticks as text", () => {
  assert.deepEqual(parseInlineCode("Avoid `OPTIMIZE FINAL"), [
    { kind: "text", value: "Avoid `OPTIMIZE FINAL" },
  ]);
});

test("continues parsing after an unmatched delimiter run", () => {
  assert.deepEqual(parseInlineCode("Use ``unterminated and `valid`"), [
    { kind: "text", value: "Use ``unterminated and " },
    { kind: "code", value: "valid" },
  ]);
});
