import { Completion, CompletionContext, CompletionResult, CompletionSource, snippetCompletion } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { SyntaxNode, Tree } from "@lezer/common";
import {
  statementKeywords, additionKeywords, builtinFunctions, builtinTypes, builtinConstants,
} from "./words";

// Nothing is offered inside these nodes, or while typing a new name.
const dontComplete = new Set([
  "String", "BackquoteString", "TemplateContent", "TemplateEscape",
  "LineComment", "StarComment", "Pragma", "Number",
  "VariableDefinition", "TypeDefinition", "MethodDefinition", "ParameterDefinition",
  "ClassDefName", "InterfaceDefName", "FieldSymbolDefinition",
]);

function blocked(node: SyntaxNode) {
  for (let n: SyntaxNode | null = node; n; n = n.parent) if (dontComplete.has(n.name)) return true;
  return false;
}

const snippetTemplates: { label: string; detail: string; template: string }[] = [
  {
    label: "CLASS",
    detail: "definition and implementation",
    template:
      "CLASS ${zcl_name} DEFINITION PUBLIC FINAL CREATE PUBLIC.\n" +
      "  PUBLIC SECTION.\n" +
      "    METHODS ${method_name}\n" +
      "      IMPORTING ${input} TYPE ${string}\n" +
      "      RETURNING VALUE(${result}) TYPE ${string}.\n" +
      "  PROTECTED SECTION.\n" +
      "  PRIVATE SECTION.\n" +
      "ENDCLASS.\n\n" +
      "CLASS ${zcl_name} IMPLEMENTATION.\n" +
      "  METHOD ${method_name}.\n" +
      "    ${}\n" +
      "  ENDMETHOD.\n" +
      "ENDCLASS.",
  },
  {
    label: "CLASS DEFINITION",
    detail: "block",
    template:
      "CLASS ${zcl_name} DEFINITION PUBLIC FINAL CREATE PUBLIC.\n" +
      "  PUBLIC SECTION.\n" +
      "    ${}\n" +
      "  PROTECTED SECTION.\n" +
      "  PRIVATE SECTION.\n" +
      "ENDCLASS.",
  },
  {
    label: "CLASS IMPLEMENTATION",
    detail: "block",
    template: "CLASS ${zcl_name} IMPLEMENTATION.\n  ${}\nENDCLASS.",
  },
  { label: "METHOD", detail: "implementation", template: "METHOD ${name}.\n  ${}\nENDMETHOD." },
  {
    label: "METHODS",
    detail: "declaration",
    template: "METHODS ${name}\n  IMPORTING ${input} TYPE ${string}\n  RETURNING VALUE(${result}) TYPE ${string}.",
  },
  { label: "LOOP AT", detail: "INTO DATA", template: "LOOP AT ${table} INTO DATA(${line}).\n  ${}\nENDLOOP." },
  {
    label: "LOOP AT",
    detail: "ASSIGNING FIELD-SYMBOL",
    template: "LOOP AT ${table} ASSIGNING FIELD-SYMBOL(<${line}>).\n  ${}\nENDLOOP.",
  },
  { label: "IF", detail: "block", template: "IF ${condition}.\n  ${}\nENDIF." },
  { label: "IF", detail: "/ ELSE block", template: "IF ${condition}.\n  ${}\nELSE.\n  \nENDIF." },
  {
    label: "CASE",
    detail: "block",
    template: "CASE ${value}.\n  WHEN ${first}.\n    ${}\n  WHEN OTHERS.\n    \nENDCASE.",
  },
  { label: "DO", detail: "TIMES", template: "DO ${count} TIMES.\n  ${}\nENDDO." },
  { label: "WHILE", detail: "block", template: "WHILE ${condition}.\n  ${}\nENDWHILE." },
  {
    label: "TRY",
    detail: "/ CATCH block",
    template: "TRY.\n  ${}\nCATCH ${cx_root} INTO DATA(${error}).\n  \nENDTRY.",
  },
  { label: "DATA", detail: "declaration", template: "DATA ${name} TYPE ${type}." },
  { label: "DATA(", detail: "inline declaration", template: "DATA(${name}) = ${value}." },
  {
    label: "TYPES",
    detail: "structure",
    template: "TYPES: BEGIN OF ${name},\n         ${field} TYPE ${type},\n       END OF ${name}.",
  },
  { label: "VALUE #(", detail: "constructor", template: "VALUE #( ${} )" },
  { label: "COND #(", detail: "constructor", template: "COND #( WHEN ${condition} THEN ${value} ELSE ${other} )" },
];

// Snippets in upper case, or in lower case for a student who writes
// keywords in lower case. The names in the fields stay as they are.
function snippetsInCase(lower: boolean) {
  let lowerKeywords = (s: string) =>
    s.replace(/\$\{[^}]*\}|\b[A-Z][A-Z-]*\b/g, (w) => (w.startsWith("$") ? w : w.toLowerCase()));
  return snippetTemplates.map((s) =>
    snippetCompletion(lower ? lowerKeywords(s.template) : s.template, {
      label: lower ? s.label.toLowerCase() : s.label,
      detail: s.detail,
      type: "keyword",
    }),
  );
}

/// The snippets, in upper case.
export const snippets: readonly Completion[] = snippetsInCase(false);

function keywordOptions(lower: boolean): Completion[] {
  let word = (w: string) => (lower ? w.toLowerCase() : w);
  return [
    ...snippetsInCase(lower),
    ...statementKeywords.map((w) => ({ label: word(w), type: "keyword", boost: 1 })),
    ...additionKeywords.map((w) => ({ label: word(w), type: "keyword" })),
    ...builtinFunctions.map((w) => ({ label: w, type: "function", detail: "built-in" })),
    ...builtinTypes.map((w) => ({ label: w, type: "type", detail: "built-in" })),
    ...builtinConstants.map((w) => ({ label: w, type: "constant" })),
  ];
}

const upperOptions = keywordOptions(false), lowerOptions = keywordOptions(true);

// `me->`, `zcl_x=>`, `if_x~` or `line-`: only members make sense after these.
const memberBefore = /([\w<>]+)(->|=>|~|-)(\w*)$/;

/// Completes ABAP keywords, built-in functions, types and constants, and
/// the snippets. Keywords come in the case the student is typing in.
export const keywordCompletionSource: CompletionSource = (context) => {
  let node = syntaxTree(context.state).resolveInner(context.pos, -1);
  if (blocked(node)) return null;
  let line = context.state.doc.lineAt(context.pos);
  let before = context.state.sliceDoc(line.from, context.pos);
  let member = memberBefore.exec(before);
  // CLASS-DATA and NO-GAPS are keywords with a dash.
  if (member && !(member[2] == "-" && /^[A-Za-z]+$/.test(member[1]) && hyphenStart.has(member[1].toUpperCase())))
    return null;
  let word = context.matchBefore(/[\w-]*$/);
  if (!word || (word.from == word.to && !context.explicit)) return null;
  let lower = /[a-z]/.test(word.text) && word.text == word.text.toLowerCase();
  return { from: word.from, options: lower ? lowerOptions : upperOptions, validFor: /^[\w-]*$/ };
};

const hyphenStart = new Set(
  [...statementKeywords, ...additionKeywords].filter((w) => w.includes("-")).map((w) => w.split("-")[0]),
);

interface Decl {
  name: string;
  type: string;
  from: number;
  // The name of the declared type, such as `zcl_x` for `TYPE REF TO zcl_x`.
  typeName?: string;
  isRef?: boolean;
  components?: Decl[];
}

interface Container {
  name: string;
  kind: "class" | "interface";
  members: Decl[];
  parameters: Map<string, Decl[]>;
  parent?: string;
}

interface Model {
  containers: Map<string, Container>;
  types: Map<string, Decl>;
  globals: Decl[];
}

function text(state: EditorState, node: SyntaxNode | null) {
  return node ? state.sliceDoc(node.from, node.to) : "";
}

function key(name: string) {
  return name.toLowerCase();
}

function typeOf(state: EditorState, clause: SyntaxNode | null) {
  if (!clause || clause.name != "TypeClause") return {};
  let name = clause.getChild("TypeName");
  let isRef = clause.getChildren("TypeKeyword").some((k) => /^ref$/i.test(text(state, k)));
  let ids = name ? name.getChildren("Identifier") : [];
  return { typeName: ids.length ? key(text(state, ids[ids.length - 1])) : undefined, isRef };
}

// Reads the entries of a DATA or TYPES chain, and puts the fields between
// BEGIN OF and END OF into their structure.
function readChain(state: EditorState, decl: SyntaxNode, defName: string, type: string, into: Decl[], types: Map<string, Decl>) {
  let stack: Decl[] = [];
  let constant = /^constants$/i.test(text(state, decl.firstChild));
  let current: Decl | null = null;
  let add = (d: Decl) => (stack.length ? stack[stack.length - 1].components! : into).push(d);
  for (let child = decl.firstChild; child; child = child.nextSibling) {
    if (child.name == "Begin") {
      let def = child.nextSibling?.nextSibling;
      if (def && def.name == defName) {
        let d: Decl = { name: text(state, def), type: stack.length ? "property" : type, from: def.from, components: [] };
        add(d);
        if (type == "type" && !stack.length) types.set(key(d.name), d);
        stack.push(d);
        child = def;
      }
      current = null;
    } else if (child.name == "End") {
      stack.pop();
      current = null;
    } else if (child.name == defName) {
      current = { name: text(state, child), type: stack.length ? "property" : constant ? "constant" : type, from: child.from };
      add(current);
      if (type == "type" && !stack.length) types.set(key(current.name), current);
    } else if (child.name == "TypeClause" && current) {
      Object.assign(current, typeOf(state, child));
    } else if (child.name == ",") {
      current = null;
    }
  }
}

function readMethods(state: EditorState, decl: SyntaxNode, container: Container | null, into: Decl[]) {
  let params: Decl[] = [];
  for (let child = decl.firstChild; child; child = child.nextSibling) {
    if (child.name == "MethodDefinition") {
      let name = text(state, child);
      into.push({ name, type: "method", from: child.from });
      params = [];
      container?.parameters.set(key(name), params);
    } else if (child.name == "ParameterList") {
      for (let p of child.getChildren("Parameter")) {
        let def = p.getChild("ParameterDefinition");
        if (def) params.push({ name: text(state, def), type: "variable", from: def.from, ...typeOf(state, p.getChild("TypeClause")) });
      }
    }
  }
}

function readDeclaration(state: EditorState, node: SyntaxNode, container: Container | null, into: Decl[], types: Map<string, Decl>) {
  if (node.name == "DataDeclaration") readChain(state, node, "VariableDefinition", "variable", into, types);
  else if (node.name == "TypesDeclaration") readChain(state, node, "TypeDefinition", "type", into, types);
  else if (node.name == "MethodsDeclaration") readMethods(state, node, container, into);
  else if (node.name == "FieldSymbolsDeclaration") {
    for (let def of node.getChildren("FieldSymbolDefinition"))
      into.push({ name: text(state, def), type: "variable", from: def.from, ...typeOf(state, def.nextSibling) });
  }
}

// Reads every declaration in a method body, including those inside blocks
// and inline declarations such as DATA(x).
function readBody(state: EditorState, body: SyntaxNode, into: Decl[], types: Map<string, Decl>) {
  let cursor = body.cursor();
  while (cursor.next() && cursor.from < body.to) {
    let node = cursor.node;
    if (node.name == "InlineDeclaration") {
      let def = node.getChild("VariableDefinition") || node.getChild("FieldSymbolDefinition");
      if (def) into.push({ name: text(state, def), type: "variable", from: def.from });
    } else if (/Declaration$/.test(node.name)) {
      readDeclaration(state, node, null, into, types);
    }
  }
}

const models = new WeakMap<Tree, Model>();

function containerName(state: EditorState, node: SyntaxNode) {
  return text(state, node.getChild("ClassDefName") || node.getChild("InterfaceDefName"));
}

function modelOf(state: EditorState): Model {
  let tree = syntaxTree(state);
  let found = models.get(tree);
  if (found) return found;
  let model: Model = { containers: new Map(), types: new Map(), globals: [] };
  for (let top = tree.topNode.firstChild; top; top = top.nextSibling) {
    let isClass = top.name == "ClassDefinition" || top.name == "ClassDeclaration";
    if (isClass || top.name == "InterfaceDefinition" || top.name == "InterfaceDeclaration") {
      let name = containerName(state, top);
      let container = model.containers.get(key(name));
      if (!container || top.name.endsWith("Definition")) {
        container = { name, kind: isClass ? "class" : "interface", members: [], parameters: new Map() };
        model.containers.set(key(name), container);
      }
      let inheriting = top.getChild("Inheriting");
      let parent = inheriting?.nextSibling?.nextSibling;
      if (parent) container.parent = key(text(state, parent));
      let sections = top.name == "ClassDefinition" ? top.getChildren("VisibilitySection") : [top];
      for (let section of sections)
        for (let child = section.firstChild; child; child = child.nextSibling)
          readDeclaration(state, child, container, container.members, model.types);
    } else {
      readDeclaration(state, top, null, model.globals, model.types);
    }
  }
  models.set(tree, model);
  return model;
}

// The members of a class or interface, with those of the classes it
// inherits from.
function membersOf(model: Model, name: string | undefined): Decl[] {
  let result: Decl[] = [];
  let seen = new Set<string>();
  for (let c = name ? model.containers.get(key(name)) : undefined; c && !seen.has(key(c.name)); ) {
    seen.add(key(c.name));
    result.unshift(...c.members);
    c = c.parent ? model.containers.get(c.parent) : undefined;
  }
  return result;
}

function parametersOf(model: Model, className: string, method: string): Decl[] {
  let [owner, name] = method.includes("~") ? method.split("~") : [className, method];
  let seen = new Set<string>();
  for (let c = model.containers.get(key(owner)); c && !seen.has(key(c.name)); ) {
    seen.add(key(c.name));
    let params = c.parameters.get(key(name));
    if (params) return params;
    c = c.parent ? model.containers.get(c.parent) : undefined;
  }
  return [];
}

interface Scope {
  className?: string;
  decls: Decl[];
}

// The names in scope at a position. ABAP has no block scope, so a method
// sees its class's members, its parameters, and everything declared in it
// before the position.
function scopeAt(state: EditorState, model: Model, node: SyntaxNode, pos: number): Scope {
  let method: SyntaxNode | null = null, impl: SyntaxNode | null = null, def: SyntaxNode | null = null;
  for (let n: SyntaxNode | null = node; n; n = n.parent) {
    if (n.name == "MethodImplementation" && !method) method = n;
    if (n.name == "ClassImplementation") impl = n;
    if (n.name == "ClassDefinition" || n.name == "InterfaceDefinition") def = n;
  }
  let decls: Decl[] = [];
  for (let c of model.containers.values()) decls.push({ name: c.name, type: c.kind, from: 0 });
  decls.push(...model.types.values());
  decls.push(...model.globals.filter((d) => d.from < pos && d.type != "type"));
  let className: string | undefined;
  if (impl) {
    className = text(state, impl.getChild("ClassName"));
    decls.push(...membersOf(model, className).filter((d) => d.type != "type"));
    if (method) {
      decls.push(...parametersOf(model, className, text(state, method.getChild("MethodName"))));
      let local: Decl[] = [];
      readBody(state, method, local, model.types);
      decls.push(...local.filter((d) => d.from < pos));
    }
  } else if (def) {
    className = containerName(state, def);
  }
  return { className, decls };
}

function findDecl(scope: Scope, name: string) {
  let k = key(name);
  for (let i = scope.decls.length - 1; i >= 0; i--) if (key(scope.decls[i].name) == k) return scope.decls[i];
  return null;
}

// The names that make sense after `me->`, `zcl_x=>`, `ref->` or `struct-`.
function membersAfter(model: Model, scope: Scope, target: string, op: string): Decl[] | null {
  if (op != "-") {
    if (/^me$/i.test(target)) return membersOf(model, scope.className);
    if (model.containers.has(key(target))) return membersOf(model, target);
    let decl = findDecl(scope, target);
    if (decl?.isRef && decl.typeName) return membersOf(model, decl.typeName);
    return null;
  }
  let decl = findDecl(scope, target);
  let type = decl?.components ? decl : decl?.typeName ? model.types.get(decl.typeName) : undefined;
  return type?.components ?? null;
}

// One option per name, keeping the latest declaration of it.
function options(decls: Decl[]): Completion[] {
  let seen = new Set<string>();
  let result: Completion[] = [];
  for (let i = decls.length - 1; i >= 0; i--) {
    let d = decls[i], k = key(d.name);
    if (seen.has(k)) continue;
    seen.add(k);
    result.push({ label: d.name, type: d.type });
  }
  return result;
}

/// Completes the names declared in the file that are in scope at the
/// cursor: classes, interfaces, types, attributes, methods, parameters,
/// local data and field symbols, and the members after `->`, `=>` and `-`.
export const localCompletionSource: CompletionSource = (context: CompletionContext): CompletionResult | null => {
  let { state, pos } = context;
  let node = syntaxTree(state).resolveInner(pos, -1);
  if (blocked(node)) return null;
  let model = modelOf(state);
  let line = state.doc.lineAt(pos);
  let before = state.sliceDoc(line.from, pos);

  let member = memberBefore.exec(before);
  if (member && !(member[2] == "-" && hyphenStart.has(member[1].toUpperCase()))) {
    let found = membersAfter(model, scopeAt(state, model, node, pos), member[1], member[2]);
    if (!found) return null;
    return { from: pos - member[3].length, options: options(found), validFor: /^\w*$/ };
  }

  let fieldSymbol = /<\w*$/.exec(before);
  let word = fieldSymbol ? { from: pos - fieldSymbol[0].length } : context.matchBefore(/\w+$/);
  if (!word && !context.explicit) return null;
  let scope = scopeAt(state, model, node, pos);
  let decls = scope.decls.filter((d) => d.name.startsWith("<") == !!fieldSymbol);
  return { from: word ? word.from : pos, options: options(decls), validFor: fieldSymbol ? /^<\w*>?$/ : /^\w*$/ };
};
