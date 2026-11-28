import { parser } from "./syntax.grammar";
import {
  LRLanguage, LanguageSupport, TreeIndentContext,
  continuedIndent, foldNodeProp, indentNodeProp,
} from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { SyntaxNode } from "@lezer/common";
import { styleTags, tags as t } from "@lezer/highlight";
import { keywordCompletionSource, localCompletionSource } from "./complete";

export { keywordCompletionSource, localCompletionSource, snippets } from "./complete";
export {
  statementKeywords, additionKeywords, builtinFunctions, builtinTypes, builtinConstants,
} from "./words";

const clauses = new Set([
  "VisibilitySection", "ElseIfClause", "ElseClause", "WhenClause", "CatchClause", "CleanupClause",
]);

// Indents the lines inside a block by one unit, and puts the words that
// close or split the block (such as ELSE and ENDIF) back at its start.
// Some clauses (WHEN, and the sections of a class) sit one unit in from
// the block. A line straight after a clause with no body yet, such as
// `WHEN 1.` or `PUBLIC SECTION.`, goes one unit in from the clause.
function blockIndent(closing: RegExp, innerClause?: RegExp) {
  return (cx: TreeIndentContext) => {
    if (closing.test(cx.textAfter)) return cx.baseIndent;
    if (innerClause && innerClause.test(cx.textAfter)) return cx.baseIndent + cx.unit;
    let before = cx.node.childBefore(cx.pos);
    if (before && clauses.has(before.name)) return cx.lineIndent(before.from) + cx.unit;
    return cx.baseIndent + cx.unit;
  };
}

const blockEnds: { [node: string]: RegExp } = {
  ClassDefinition: /^\s*ENDCLASS\b/i,
  VisibilitySection: /^\s*(PUBLIC|PROTECTED|PRIVATE|ENDCLASS)\b/i,
  ClassImplementation: /^\s*ENDCLASS\b/i,
  InterfaceDefinition: /^\s*ENDINTERFACE\b/i,
  MethodImplementation: /^\s*ENDMETHOD\b/i,
  IfStatement: /^\s*(ELSEIF|ELSE|ENDIF)\b/i,
  ElseIfClause: /^\s*(ELSEIF|ELSE|ENDIF)\b/i,
  ElseClause: /^\s*ENDIF\b/i,
  CaseStatement: /^\s*ENDCASE\b/i,
  WhenClause: /^\s*(WHEN|ENDCASE)\b/i,
  LoopStatement: /^\s*ENDLOOP\b/i,
  AtBlock: /^\s*ENDAT\b/i,
  DoStatement: /^\s*ENDDO\b/i,
  WhileStatement: /^\s*ENDWHILE\b/i,
  TryStatement: /^\s*(CATCH|CLEANUP|ENDTRY)\b/i,
  CatchClause: /^\s*(CATCH|CLEANUP|ENDTRY)\b/i,
  CleanupClause: /^\s*ENDTRY\b/i,
};

const indentRules: { [node: string]: (cx: TreeIndentContext) => number } = {};
for (let name in blockEnds) indentRules[name] = blockIndent(blockEnds[name]);
indentRules.ClassDefinition = blockIndent(blockEnds.ClassDefinition, /^\s*(PUBLIC|PROTECTED|PRIVATE)\b/i);
indentRules.CaseStatement = blockIndent(blockEnds.CaseStatement, /^\s*WHEN\b/i);

// Folds a block from the end of its first line to the line before the
// word that closes it, so that ENDIF and ENDMETHOD stay visible.
function foldBlock(node: SyntaxNode, state: EditorState) {
  let from = state.doc.lineAt(node.from).to;
  let last = node.lastChild;
  if (last && last.name == ".") last = last.prevSibling;
  let to = node.to;
  if (last && /^End/.test(last.name)) to = state.doc.lineAt(last.from).from - 1;
  return to > from ? { from, to } : null;
}

// Folds a clause such as ELSE or WHEN, or a declaration that runs over
// several lines, from the end of its first line.
function foldClause(node: SyntaxNode, state: EditorState) {
  let from = state.doc.lineAt(node.from).to;
  return node.to > from ? { from, to: node.to } : null;
}

export const abapLanguage = LRLanguage.define({
  name: "abap",
  parser: parser.configure({
    props: [
      indentNodeProp.add({
        ...indentRules,
        "Statement DataDeclaration TypesDeclaration MethodsDeclaration FieldSymbolsDeclaration": continuedIndent(),
      }),
      foldNodeProp.add({
        "ClassDefinition ClassImplementation InterfaceDefinition MethodImplementation": foldBlock,
        "IfStatement CaseStatement LoopStatement AtBlock DoStatement WhileStatement TryStatement": foldBlock,
        "VisibilitySection ElseIfClause ElseClause WhenClause CatchClause CleanupClause": foldClause,
        "DataDeclaration TypesDeclaration MethodsDeclaration": foldClause,
      }),
      styleTags({
        "LineComment StarComment": t.lineComment,
        Pragma: t.meta,
        Keyword: t.keyword,
        "Class Definition Implementation Deferred EndClass Interface EndInterface": t.definitionKeyword,
        "Method EndMethod Methods Data Types FieldSymbols Begin End Include InlineDecl": t.definitionKeyword,
        "Visibility Section Inheriting Friends": t.modifier,
        "ParameterKind Raising Optional Default Preferred Value Type TypeKeyword": t.keyword,
        "If ElseIf Else EndIf Case When EndCase Loop EndLoop At EndAt": t.controlKeyword,
        "Do EndDo While EndWhile Try Catch Cleanup EndTry": t.controlKeyword,
        "ConstructorOp OperatorKeyword": t.operatorKeyword,
        Atom: t.atom,
        Self: t.self,
        Number: t.number,
        "String BackquoteString": t.string,
        StringTemplate: t.special(t.string),
        TemplateEscape: t.escape,
        "Interpolation/{ Interpolation/}": t.special(t.brace),
        Identifier: t.variableName,
        FieldSymbol: t.special(t.variableName),
        "VariableDefinition/Identifier ParameterDefinition/Identifier": t.definition(t.variableName),
        "FieldSymbolDefinition/FieldSymbol": t.definition(t.special(t.variableName)),
        "TypeDefinition/Identifier": t.definition(t.typeName),
        "ClassDefName/Identifier InterfaceDefName/Identifier": t.definition(t.className),
        "MethodDefinition/Identifier MethodName/Identifier": t.function(t.definition(t.variableName)),
        "ClassName/Identifier": t.className,
        "TypeName/Identifier ExceptionName/Identifier ConstructorType/Identifier ConstructorType/CallName": t.typeName,
        CallName: t.function(t.variableName),
        "MemberAccess/Call/CallName": t.function(t.propertyName),
        "PropertyName/Identifier": t.propertyName,
        ArithOp: t.arithmeticOperator,
        CompareOp: t.compareOperator,
        UpdateOp: t.updateOperator,
        "=": t.definitionOperator,
        "-> => ~ ->* ComponentDash": t.derefOperator,
        "OffsetPlus #": t.operator,
        "( ) LengthOpen": t.paren,
        "[ ]": t.squareBracket,
        ".": t.punctuation,
        ", :": t.separator,
      }),
    ],
  }),
  languageData: {
    commentTokens: { line: '"' },
    closeBrackets: { brackets: ["(", "[", "'", "`", "|"] },
    indentOnInput:
      /^\s*(ELSE|ELSEIF|ENDIF|WHEN|ENDCASE|ENDLOOP|ENDDO|ENDWHILE|ENDAT|CATCH|CLEANUP|ENDTRY|ENDMETHOD|ENDCLASS|ENDINTERFACE|PUBLIC|PROTECTED|PRIVATE)$/i,
  },
});

/// ABAP support, with completion of keywords, built-in functions and
/// types, snippets, and the names declared in the file.
export function abap() {
  return new LanguageSupport(abapLanguage, [
    abapLanguage.data.of({ autocomplete: keywordCompletionSource }),
    abapLanguage.data.of({ autocomplete: localCompletionSource }),
  ]);
}
