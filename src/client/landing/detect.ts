// Guesses whether a paste is a single source file rather than markdown. It is
// deliberately conservative: a wrong "markdown" costs one menu pick, a wrong
// language would mangle someone's notes.
const SHEBANGS: [RegExp, string][] = [
  [/python/, "py"],
  [/\b(?:node|bun|deno)\b/, "js"],
  [/\b(?:ba|z|fi)?sh\b/, "sh"],
];

const RULES: [string, RegExp[]][] = [
  ["html", [/^\s*(?:<!doctype html|<html[\s>])/i]],
  ["cpp", [/^#include\s*[<"]/m, /\bstd::|^\s*(?:class|namespace)\s+\w+/m]],
  ["c", [/^#include\s*[<"]/m]],
  ["go", [/^package \w+\s*$/m, /^func /m]],
  ["rs", [/^\s*(?:pub )?fn \w+.*\{/m, /\blet (?:mut )?\w+|\buse \w+::|->/]],
  [
    "py",
    [
      /^\s*(?:(?:async )?def \w+\(.*\).*:|class \w+.*:)\s*$|^from [\w.]+ import |^if __name__ ==/m,
      /^(?: {4}|\t)\S/m,
    ],
  ],
  [
    "ts",
    [
      /^\s*(?:export )?(?:interface|type) \w+.*[={]/m,
      /:\s*(?:string|number|boolean)\b/,
    ],
  ],
  [
    "js",
    [
      /^\s*(?:import .+ from ['"]|export (?:default |const |function )|(?:const|let) [\w{}, ]+ = |(?:async )?function \w*\()/m,
      /[;{}]\s*$/m,
    ],
  ],
  [
    "sql",
    [
      /^\s*(?:select|insert into|update|create table)\b/i,
      /\b(?:from|values|set|table)\b/i,
    ],
  ],
  ["css", [/^[^\n{}]*[.#:\w][^\n{}]*\{\s*$/m, /^\s+[\w-]+:\s*[^;\n]+;\s*$/m]],
];

export function detectLanguage(text: string): string {
  const sample = text.slice(0, 4000);
  const trimmed = sample.trim();
  if (!trimmed) return "md";

  if (trimmed.startsWith("#!")) {
    const line = trimmed.split("\n", 1)[0];
    return SHEBANGS.find(([pattern]) => pattern.test(line))?.[1] ?? "sh";
  }
  if (/^[[{]/.test(trimmed) && text.length < 200_000) {
    try {
      JSON.parse(text);
      return "json";
    } catch {}
  }
  // Fences, markdown links and quotes mean this is a document.
  if (/^ {0,3}(?:```|~~~)|!?\[[^\]\n]+\]\(|!\[[^\]\n]*\]\[|^> /m.test(sample))
    return "md";
  if (!trimmed.includes("\n")) return "md";

  const match = RULES.find(([, patterns]) =>
    patterns.every((pattern) => pattern.test(sample)),
  );
  return match?.[0] ?? "md";
}
