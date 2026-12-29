import { diffLineClassName } from "../../lib/utils";

type Span = readonly [start: number, end: number];

// Compare a single replacement by whole identifiers, numbers and Unicode
// characters. Offsets refer to the original UTF-16 text, without the +/-.
function tokens(text: string) {
  return text.match(/[a-zA-Z0-9_$]+|\s+|./gu) ?? [];
}

export function inlineChanges(lines: string[]) {
  const marks = new Map<number, Span>();
  let i = 0;
  while (i < lines.length) {
    if (diffLineClassName(lines[i]) !== "deleted") {
      i++;
      continue;
    }
    const start = i;
    while (i < lines.length && diffLineClassName(lines[i]) === "deleted") i++;
    const added = i;
    while (i < lines.length && diffLineClassName(lines[i]) === "added") i++;

    // Avoid guessing alignment for insertions, deleted blocks or minified files.
    if (added - start !== i - added) continue;
    for (let n = 0; n < added - start; n++) {
      const left = lines[start + n].slice(1);
      const right = lines[added + n].slice(1);
      if (left === right || Math.max(left.length, right.length) > 2048) continue;
      const a = tokens(left);
      const b = tokens(right);
      const limit = Math.min(a.length, b.length);
      let first = 0, prefix = 0, suffix = 0;
      while (first < limit && a[first] === b[first]) prefix += a[first++].length;
      for (let k = 1; k <= limit - first && a[a.length - k] === b[b.length - k]; k++) {
        suffix += a[a.length - k].length;
      }
      if (!(left.slice(0, prefix) + left.slice(left.length - suffix)).trim()) continue;
      if (prefix + suffix < left.length) marks.set(start + n, [prefix, left.length - suffix]);
      if (prefix + suffix < right.length) marks.set(added + n, [prefix, right.length - suffix]);
    }
  }
  return marks;
}
