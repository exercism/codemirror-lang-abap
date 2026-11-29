# ABAP language support for CodeMirror

![NPM Version](https://img.shields.io/npm/v/@exercism/codemirror-lang-abap)

This repo contains a Lezer grammar for ABAP, with highlighting, indentation, folding and autocompletion for CodeMirror 6.

The grammar reads ABAP Objects code: class and interface definitions, class implementations and their methods, and the statements inside them. It knows the blocks (`IF`, `CASE`, `LOOP`, `DO`, `WHILE`, `TRY` and `AT`), the declarations (`DATA`, `TYPES`, `CONSTANTS`, `METHODS`, `FIELD-SYMBOLS` and inline `DATA(x)`), and expressions such as `VALUE #( )`, `NEW`, `->`, `=>`, table expressions, substrings (`text+2(3)`) and string templates.

ABAP is case-insensitive and has no reserved words, so a structure can have a field called `key` or `index`. The tokenizer reads each word and asks the parser which kind of word fits at that point. Where both a keyword and a name would fit, it looks at the words around it. For example, a word followed by `=` is a name, and so is `index` in `x < index`.

Comments start with `*` in the first column, or with `"` anywhere on a line.

## Usage

```js
import { EditorView, basicSetup } from "codemirror";
import { abap } from "@exercism/codemirror-lang-abap";

new EditorView({ extensions: [basicSetup, abap()] });
```

The completion offers:

- the ABAP keywords, in upper or lower case, to match what the user is typing, and the built-in functions (such as `strlen`, `lines`, `condense` and `to_upper`), types and constants.
- snippets for a class definition and implementation, `METHOD`, `METHODS`, `LOOP AT`, `IF`, `CASE`, `DO`, `WHILE`, `TRY`, `DATA`, `TYPES` structures, `VALUE #( )` and `COND #( )`.
- the names declared in the file that are in scope. Inside a method, these are the method's parameters, the class's attributes, constants, types and methods (with those of a parent class defined in the same file), and the data declared earlier in the method. The class and interface names are offered everywhere.
- the members of the class after `me->` or `zcl_x=>`, and after `ref->` when `ref` is declared `TYPE REF TO` a class in the file.
- the fields of a structure after `ls_line-`, when its type is defined in the file.

It offers nothing inside strings, string templates or comments, and nothing while a new name is being typed.

To keep the package working on the Exercism website, don't change the versions of these packages:

```json
"@codemirror/language": "^6.10.1",
"@lezer/highlight": "^1.2.0",
"@lezer/lr": "^1.4.0"
```

## Install

- NPM: `npm install @exercism/codemirror-lang-abap`
- Yarn: `yarn add @exercism/codemirror-lang-abap`
- Bun: `bun add @exercism/codemirror-lang-abap`

## Prerequisites

- [Bun](https://bun.sh/)

## Resources

- [CodeMirror](https://codemirror.net/docs/)
- [Lezer](https://lezer.codemirror.net/docs/guide/)
  - [Writing a Grammar](https://lezer.codemirror.net/docs/guide/#writing-a-grammar)
  - [Examples](https://lezer.codemirror.net/examples/)
  - [Existing grammar files](https://github.com/search?q=org%3Alezer-parser+path%3A%2F.grammar%24%2F&type=code)

## Structure

The source is written in [TypeScript](https://www.typescriptlang.org/).

The repo is structured as follows:

```text
.
├── src
│   ├── index.ts (the main plugin, with highlighting, indentation and folding)
│   ├── complete.ts (the completion sources)
│   ├── tokens.ts (the tokenizers for words, comments and the punctuation written straight after a name)
│   ├── words.ts (the keywords and built-in names)
│   ├── syntax.grammar (the Lezer grammar)
│   ├── syntax.grammar.d.ts (the grammar typings)
│   └── syntax.grammar.terms.d.ts (the term typings, written by scripts/terms-dts.mjs)
├── scripts
│   └── terms-dts.mjs (writes the term typings before each build)
├── test
│   ├── cases (grammar test cases)
│   │   └ *.txt (test case)
│   ├── grammar.test.ts (runs the grammar test cases)
│   ├── complete.test.ts (tests the completion)
│   └── language.test.ts (tests highlighting, folding and indentation)
├── index.html (dev server file)
├── rollup.config.js (bundling config)
├── tsconfig.json (typescript config)
└── vite.config.js (vite dev server config)
```

## Setup

Run `bun install` to install all dependencies.

## Developing

To help with development, run `bun run dev`.
This will start a [Vite](https://vite.dev/) dev server (usually at http://localhost:5173/) that renders the `index.html` file.
The `#editor` element shows some sample code, highlighted by the grammar in `src/syntax.grammar`.
When you change the grammar, the page refreshes.

## Building

Run `bun run prepare` to build the package into `dist`.
`bun install` also runs this script.

## Testing

The `test/cases` directory contains the grammar test cases, in Lezer's test format.
Run `bun run test` to build the package and run all the tests.
The grammar needs the tokenizers in `src/tokens.ts`, so the tests run against the built package.

Keep each test case file small and focused on one aspect of the grammar.

## Publishing

To publish a new version, set `version` in `package.json` and commit it.
Then push a git tag named `v` followed by that version, such as `v1.0.1` for version 1.0.1.
The publish workflow builds and tests the package, then publishes it to npm.
