import { describe, expect, test } from "bun:test";
import { mergeAttachments, parseAttachments } from "../src/client/attachments";
import { detectLanguage } from "../src/client/landing/detect";
import { listEdit } from "../src/client/landing/editor";
import { parsePastePath } from "../src/client/pastes";

const press = (value: string, at = value.length) => {
  const edit = listEdit(value, at, at);
  return edit
    ? value.slice(0, edit.from) + edit.insert + value.slice(edit.to)
    : null;
};

describe("list continuation", () => {
  test("continues bullets, numbers and task lists", () => {
    expect(press("- one")).toBe("- one\n- ");
    expect(press("9. nine")).toBe("9. nine\n10. ");
    expect(press("- [x] done")).toBe("- [x] done\n- [ ] ");
  });

  test("an empty item leaves the list", () => {
    expect(press("- one\n- ")).toBe("- one\n");
  });

  test("Enter before existing item text keeps the bullet", () => {
    expect(press("- keep", 2)).toBe("- \n- keep");
  });

  test("does nothing inside a code fence", () => {
    expect(press("```\n- not a list")).toBeNull();
  });
});

describe("attachments in ordinary text", () => {
  const url = "data:image/png;base64,AAAA";

  test("a definition inside a fence is content", () => {
    const md = `\`\`\`\n[fig-1]: ${url}\n\`\`\``;
    expect(parseAttachments(md)).toEqual({
      cleanContent: md,
      attachments: [],
    });
  });

  test("a pasted definition with a taken id is renumbered", () => {
    const existing = [{ id: "fig-1", name: "a", dataUrl: url, byteSize: 3 }];
    const merged = mergeAttachments(
      existing,
      "![a][fig-1]",
      "![b][fig-1]\n\n[fig-1]: data:image/png;base64,BBBB",
    );
    expect(merged.text).toBe("![b][fig-2]");
    expect(merged.added.map((a) => a.id)).toEqual(["fig-2"]);
  });
});

describe("language detection", () => {
  test.each([
    ["def add(a, b):\n    return a + b", "py"],
    ["#!/usr/bin/env bash\necho hi", "sh"],
    ['{"a": 1}', "json"],
    ["package main\n\nfunc main() {}", "go"],
    ["const x = 1;\nexport default x;", "js"],
  ])("%s", (source, expected) => {
    expect(detectLanguage(source)).toBe(expected);
  });

  test.each([
    "# Title\n\nSome notes about a class:",
    "Code:\n\n```py\ndef f():\n    pass\n```",
    "a single line",
    "- import the data\n- from the old system",
  ])("stays markdown: %s", (source) => {
    expect(detectLanguage(source)).toBe("md");
  });
});

test("parsePastePath splits the syntax suffix", () => {
  expect(parsePastePath("/abc123.py")).toEqual({ id: "abc123", ext: "py" });
  expect(parsePastePath("/abc123.md")).toEqual({ id: "abc123", ext: "" });
  expect(parsePastePath("/abc123")).toEqual({ id: "abc123", ext: "" });
});
