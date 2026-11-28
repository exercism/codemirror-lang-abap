import { CompletionContext, CompletionResult, CompletionSource } from "@codemirror/autocomplete";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { describe, expect, test } from "bun:test";
import { abap, keywordCompletionSource, localCompletionSource } from "../dist/index.js";

// `|` marks the cursor, or `§` in code with string templates.
function stateFor(doc: string) {
  let pos = doc.includes("§") ? doc.indexOf("§") : doc.indexOf("|");
  doc = doc.slice(0, pos) + doc.slice(pos + 1);
  let state = EditorState.create({ doc, extensions: [abap()] });
  // Under load, creating the state may leave the tree half parsed.
  ensureSyntaxTree(state, doc.length, 5000);
  return { state: state.update({}).state, pos };
}

function complete(source: CompletionSource, doc: string, explicit = false) {
  let { state, pos } = stateFor(doc);
  return source(new CompletionContext(state, pos, explicit)) as CompletionResult | null;
}

function labels(result: CompletionResult | null) {
  return result ? result.options.map((o) => o.label) : [];
}

const program = `CLASS zcl_counter DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    TYPES: BEGIN OF ty_entry,
             word  TYPE string,
             count TYPE i,
           END OF ty_entry,
           tt_entries TYPE STANDARD TABLE OF ty_entry WITH EMPTY KEY.
    METHODS count_words
      IMPORTING phrase        TYPE string
      RETURNING VALUE(result) TYPE tt_entries.
    METHODS reset.
  PRIVATE SECTION.
    DATA total TYPE i.
    CONSTANTS max_words TYPE i VALUE 100.
ENDCLASS.

CLASS zcl_counter IMPLEMENTATION.
  METHOD count_words.
    DATA entry TYPE ty_entry.
    SPLIT phrase AT space INTO TABLE DATA(words).
    LOOP AT words INTO DATA(word).
      @@
    ENDLOOP.
    DATA(later) = 1.
  ENDMETHOD.

  METHOD reset.
    CLEAR total.
    @@
  ENDMETHOD.
ENDCLASS.`;

function at(marker: number, text: string) {
  let parts = program.split("@@");
  return parts.map((p, i) => (i < parts.length - 1 ? p + (i == marker ? text : "") : p)).join("");
}

describe("local names", () => {
  test("offers parameters, locals, attributes, methods and types in a method", () => {
    let found = labels(complete(localCompletionSource, at(0, "w|")));
    for (let name of ["phrase", "result", "entry", "words", "word", "total", "max_words", "count_words", "reset", "ty_entry", "tt_entries", "zcl_counter"])
      expect(found).toContain(name);
  });

  test("leaves out names declared after the cursor", () => {
    expect(labels(complete(localCompletionSource, at(0, "w|")))).not.toContain("later");
  });

  test("offers only the current method's parameters and locals", () => {
    let found = labels(complete(localCompletionSource, at(1, "t|")));
    expect(found).toContain("total");
    expect(found).not.toContain("phrase");
    expect(found).not.toContain("entry");
  });

  test("marks each kind of name", () => {
    let options = complete(localCompletionSource, at(0, "w|"))!.options;
    let type = (label: string) => options.find((o) => o.label == label)!.type;
    expect(type("count_words")).toBe("method");
    expect(type("ty_entry")).toBe("type");
    expect(type("max_words")).toBe("constant");
    expect(type("total")).toBe("variable");
    expect(type("zcl_counter")).toBe("class");
  });

  test("starts the completion at the start of the word", () => {
    let doc = at(0, "wor|");
    let result = complete(localCompletionSource, doc)!;
    expect(result.from).toBe(doc.indexOf("wor|"));
  });

  test("offers the members of the class after me->", () => {
    let found = labels(complete(localCompletionSource, at(1, "me->|")));
    expect(found).toContain("total");
    expect(found).toContain("count_words");
    expect(found).not.toContain("phrase");
  });

  test("offers the members of a class after its name and =>", () => {
    let found = labels(complete(localCompletionSource, at(1, "zcl_counter=>m|")));
    expect(found).toContain("max_words");
  });

  test("offers the fields of a structure after a dash", () => {
    let found = labels(complete(localCompletionSource, at(0, "entry-|")));
    expect(found).toEqual(expect.arrayContaining(["word", "count"]));
    expect(found).not.toContain("total");
  });

  test("offers nothing after the dash of an unknown structure", () => {
    expect(complete(localCompletionSource, at(0, "word-|"))).toBeNull();
  });

  test("offers field symbols after <", () => {
    let doc = `CLASS c IMPLEMENTATION.
  METHOD m.
    FIELD-SYMBOLS <row> TYPE string.
    LOOP AT t ASSIGNING FIELD-SYMBOL(<cell>).
      <|
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.`;
    let found = labels(complete(localCompletionSource, doc));
    expect(found).toEqual(expect.arrayContaining(["<row>", "<cell>"]));
  });

  test("offers inherited members", () => {
    let doc = `CLASS base DEFINITION.
  PUBLIC SECTION.
    DATA name TYPE string.
ENDCLASS.
CLASS child DEFINITION INHERITING FROM base.
  PUBLIC SECTION.
    METHODS run.
ENDCLASS.
CLASS child IMPLEMENTATION.
  METHOD run.
    n|
  ENDMETHOD.
ENDCLASS.`;
    expect(labels(complete(localCompletionSource, doc))).toContain("name");
  });

  test("offers nothing inside strings, templates or comments", () => {
    expect(complete(localCompletionSource, at(0, "x = 'w|'."))).toBeNull();
    expect(complete(localCompletionSource, at(0, "x = |w§|."))).toBeNull();
    expect(complete(localCompletionSource, at(0, '" w|'))).toBeNull();
  });

  test("offers names inside a template's braces", () => {
    expect(labels(complete(localCompletionSource, at(0, "x = |{ wo§ }|.")))).toContain("word");
  });

  test("offers nothing while naming a new variable", () => {
    expect(complete(localCompletionSource, at(0, "DATA wor|"))).toBeNull();
  });
});

describe("keywords and built-ins", () => {
  test("offers statement keywords, functions and types", () => {
    let found = labels(complete(keywordCompletionSource, at(0, "L|")));
    for (let name of ["LOOP", "APPEND", "CONDENSE", "strlen", "lines", "to_upper", "string", "abap_bool"])
      expect(found).toContain(name);
  });

  test("offers keywords in lower case to a student typing in lower case", () => {
    let found = labels(complete(keywordCompletionSource, at(0, "lo|")));
    expect(found).toContain("loop");
    expect(found).not.toContain("LOOP");
  });

  test("offers keywords with a dash", () => {
    let result = complete(keywordCompletionSource, at(0, "CLASS-|"))!;
    expect(labels(result)).toContain("CLASS-DATA");
    expect(result.from).toBe(at(0, "CLASS-|").indexOf("CLASS-|"));
  });

  test("offers the snippets", () => {
    let options = complete(keywordCompletionSource, at(0, "LOOP|"))!.options;
    let loops = options.filter((o) => o.label == "LOOP AT");
    expect(loops.map((o) => o.detail)).toEqual(["INTO DATA", "ASSIGNING FIELD-SYMBOL"]);
    let labels = options.map((o) => o.label);
    for (let name of ["CLASS", "METHOD", "IF", "CASE", "DATA", "TRY", "DO", "WHILE"]) expect(labels).toContain(name);
  });

  test("offers no keywords after -> or a component dash", () => {
    expect(complete(keywordCompletionSource, at(0, "me->|"))).toBeNull();
    expect(complete(keywordCompletionSource, at(0, "entry-w|"))).toBeNull();
  });

  test("offers nothing inside strings or comments", () => {
    expect(complete(keywordCompletionSource, at(0, "x = `LO|`."))).toBeNull();
    expect(complete(keywordCompletionSource, "* LO|")).toBeNull();
  });

  test("waits for a word unless asked", () => {
    expect(complete(keywordCompletionSource, at(0, "|"))).toBeNull();
    expect(complete(keywordCompletionSource, at(0, "|"), true)).not.toBeNull();
  });
});
