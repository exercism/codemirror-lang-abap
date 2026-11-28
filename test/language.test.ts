import { ensureSyntaxTree, foldable, getIndentation, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { highlightTree, tagHighlighter, tags as t } from "@lezer/highlight";
import { describe, expect, test } from "bun:test";
import { abap } from "../dist/index.js";

function stateFor(doc: string) {
  let state = EditorState.create({ doc, extensions: [abap()] });
  // Under load, creating the state may leave the tree half parsed.
  ensureSyntaxTree(state, doc.length, 5000);
  return state.update({}).state;
}

const program = `CLASS zcl_demo DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    METHODS run IMPORTING input TYPE string RETURNING VALUE(result) TYPE i.
ENDCLASS.

CLASS zcl_demo IMPLEMENTATION.
  METHOD run.
    IF strlen( input ) > 3.
      result = 1. " long
    ELSE.
      result = 0.
    ENDIF.
  ENDMETHOD.
ENDCLASS.`;

const highlighter = tagHighlighter([
  { tag: t.keyword, class: "keyword" },
  { tag: t.variableName, class: "variable" },
  { tag: t.definition(t.variableName), class: "variable definition" },
  { tag: t.function(t.variableName), class: "function" },
  { tag: t.function(t.definition(t.variableName)), class: "function definition" },
  { tag: t.className, class: "class" },
  { tag: t.definition(t.className), class: "class definition" },
  { tag: t.typeName, class: "type" },
  { tag: t.string, class: "string" },
  { tag: t.number, class: "number" },
  { tag: t.comment, class: "comment" },
]);

// The highlight class given to each piece of text, such as "keyword".
function classesOf(doc: string) {
  let state = stateFor(doc);
  let found: { [text: string]: string } = {};
  highlightTree(syntaxTree(state), highlighter, (from, to, cls) => {
    found[doc.slice(from, to)] = cls;
  });
  return found;
}

describe("highlighting", () => {
  test("highlights keywords, names, calls, types, strings and comments", () => {
    let classes = classesOf(program + `\nDATA(x) = |a{ 1 }| && 'b' && \`c\`.\n* note`);
    expect(classes["IF"]).toBe("keyword");
    expect(classes["METHOD"]).toBe("keyword");
    expect(classes["strlen"]).toBe("function");
    expect(classes["zcl_demo"]).toBe("class");
    expect(classes["run"]).toBe("function definition");
    expect(classes["string"]).toBe("type");
    expect(classes["input"]).toBe("variable");
    expect(classes["result"]).toBe("variable");
    expect(classes["3"]).toBe("number");
    expect(classes["'b'"]).toBe("string");
    expect(classes["`c`"]).toBe("string");
    expect(classes['" long']).toBe("comment");
    expect(classes["* note"]).toBe("comment");
    expect(classes["x"]).toBe("variable definition");
  });
});

describe("folding", () => {
  let state = stateFor(program);
  let line = (n: number) => state.doc.line(n);

  test("folds a class up to ENDCLASS", () => {
    let range = foldable(state, line(1).from, line(1).to)!;
    expect(state.sliceDoc(range.to, range.to + 10)).toBe("\nENDCLASS.");
  });

  test("folds a method up to ENDMETHOD", () => {
    let range = foldable(state, line(7).from, line(7).to)!;
    expect(range.from).toBe(line(7).to);
    expect(state.doc.lineAt(range.to).number).toBe(12);
  });

  test("folds an IF up to ENDIF", () => {
    let range = foldable(state, line(8).from, line(8).to)!;
    expect(state.doc.lineAt(range.to).number).toBe(11);
  });
});

describe("indentation", () => {
  function indentAfter(doc: string) {
    let state = stateFor(doc);
    return getIndentation(state, doc.length);
  }

  test("indents the body of a method and of an IF", () => {
    expect(indentAfter("CLASS c IMPLEMENTATION.\n  METHOD m.\n")).toBe(4);
    expect(indentAfter("CLASS c IMPLEMENTATION.\n  METHOD m.\n    IF a = 1.\n")).toBe(6);
  });

  test("puts ELSE, ENDIF and ENDMETHOD back at the start of the block", () => {
    let doc = "CLASS c IMPLEMENTATION.\n  METHOD m.\n    IF a = 1.\n      x = 1.\n    ELSE.\n      x = 2.\n    ENDIF.\n  ENDMETHOD.\nENDCLASS.";
    let state = stateFor(doc);
    let at = (text: string) => getIndentation(state, doc.indexOf(text));
    expect(at("ELSE")).toBe(4);
    expect(at("ENDIF")).toBe(4);
    expect(at("ENDMETHOD")).toBe(2);
  });

  test("indents the body of a WHEN that has no statements yet", () => {
    let doc = "CASE x.\n  WHEN 1.\n\n  WHEN OTHERS.\nENDCASE.";
    let state = stateFor(doc);
    expect(getIndentation(state, doc.indexOf("\n\n") + 1)).toBe(4);
    expect(getIndentation(state, doc.indexOf("WHEN OTHERS"))).toBe(2);
    expect(getIndentation(state, doc.indexOf("ENDCASE"))).toBe(0);
  });

  test("indents declarations inside a section", () => {
    let doc = "CLASS c DEFINITION.\n  PUBLIC SECTION.\n\n  PRIVATE SECTION.\nENDCLASS.";
    let state = stateFor(doc);
    expect(getIndentation(state, doc.indexOf("\n\n") + 1)).toBe(4);
    expect(getIndentation(state, doc.indexOf("PRIVATE"))).toBe(2);
  });
});
