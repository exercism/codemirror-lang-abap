// Writes src/syntax.grammar.terms.d.ts, so that TypeScript knows the term
// names that src/tokens.ts imports from the grammar.
import { buildParserFile } from "@lezer/generator";
import fs from "node:fs";

const grammar = fs.readFileSync("src/syntax.grammar", "utf8");
const { terms } = buildParserFile(grammar, { moduleStyle: "es" });
const names = [...terms.matchAll(/^\s*(\w+) = \d+/gm)].map((m) => m[1]);
const lines = names.map((name) => `export declare const ${name}: number;`);
fs.writeFileSync("src/syntax.grammar.terms.d.ts", lines.join("\n") + "\n");
