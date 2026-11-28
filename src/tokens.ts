import { ExternalTokenizer, InputStream, Stack } from "@lezer/lr";
import {
  StarComment, ComponentDash, OffsetPlus, LengthOpen,
  Identifier, CallName, Keyword, OperatorKeyword, TypeKeyword, Atom, Self,
  Class, Definition, Implementation, Deferred, EndClass, Visibility, Section,
  Inheriting, Friends, Interface, EndInterface, Method, EndMethod, Methods,
  ParameterKind, Raising, Optional, Default, Preferred, Value,
  Data, Types, FieldSymbols, Begin, End, Include, Type,
  If, ElseIf, Else, EndIf, Case, When, EndCase, Loop, EndLoop, At, EndAt,
  Do, EndDo, While, EndWhile, Try, Catch, Cleanup, EndTry,
  ConstructorOp, InlineDecl, InterpolationEnd,
} from "./syntax.grammar.terms";
import { keywords, statementKeywords as statementKeywordList, operatorKeywords, typeKeywords, atoms, constructorOperators } from "./words";

const newline = 10, carriageReturn = 13, space = 32, tab = 9;
const star = 42, hyphen = 45, plus = 43, openParen = 40, closeParen = 41;
const openBracket = 91, closeBracket = 93, greaterThan = 62, lessThan = 60;
const equals = 61, tilde = 126, hash = 35, question = 63, ampersand = 38, slash = 47;
const underscore = 95;

function isLetter(ch: number) {
  return (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122);
}

function isWordStart(ch: number) {
  return isLetter(ch) || ch == underscore;
}

function isWordChar(ch: number) {
  return isLetter(ch) || ch == underscore || (ch >= 48 && ch <= 57);
}

function isSpace(ch: number) {
  return ch == space || ch == tab || ch == newline || ch == carriageReturn;
}

// A `*` in the first column makes the whole line a comment.
export const starComment = new ExternalTokenizer((input) => {
  if (input.next != star) return;
  let prev = input.peek(-1);
  if (prev != -1 && prev != newline) return;
  let len = 1;
  while (input.peek(len) != newline && input.peek(len) != -1) len++;
  input.acceptToken(StarComment, len);
});

// ABAP needs spaces around its operators, so a `-`, `+` or `(` written
// straight after a name means something else: `ls_line-name` selects a
// component, and `text+2(3)` takes three characters from the third.
export const tightPunctuation = new ExternalTokenizer(
  (input, stack) => {
    let next = input.next, prev = input.peek(-1), after = input.peek(1);
    let afterName = isWordChar(prev) || prev == greaterThan || prev == closeBracket || prev == closeParen;
    if (next == hyphen) {
      if (afterName && isWordChar(after) && stack.canShift(ComponentDash)) input.acceptToken(ComponentDash, 1);
    } else if (next == plus) {
      if ((isWordChar(prev) || prev == greaterThan) && isWordChar(after) && stack.canShift(OffsetPlus))
        input.acceptToken(OffsetPlus, 1);
    } else if (next == openParen) {
      if ((isWordChar(prev) || prev == greaterThan) && !isSpace(after) && after != closeParen && after != -1 &&
          stack.canShift(LengthOpen))
        input.acceptToken(LengthOpen, 1);
    }
  },
  { contextual: true },
);

const specific: { [word: string]: number } = {
  CLASS: Class, DEFINITION: Definition, IMPLEMENTATION: Implementation,
  DEFERRED: Deferred, LOAD: Deferred, ENDCLASS: EndClass,
  PUBLIC: Visibility, PROTECTED: Visibility, PRIVATE: Visibility, SECTION: Section,
  INHERITING: Inheriting, FRIENDS: Friends, INTERFACE: Interface, ENDINTERFACE: EndInterface,
  METHOD: Method, ENDMETHOD: EndMethod, METHODS: Methods, "CLASS-METHODS": Methods,
  IMPORTING: ParameterKind, EXPORTING: ParameterKind, CHANGING: ParameterKind, RETURNING: ParameterKind,
  RAISING: Raising, OPTIONAL: Optional, DEFAULT: Default, PREFERRED: Preferred,
  DATA: Data, "CLASS-DATA": Data, STATICS: Data, CONSTANTS: Data,
  TYPES: Types, "FIELD-SYMBOLS": FieldSymbols,
  BEGIN: Begin, END: End, INCLUDE: Include, TYPE: Type, LIKE: Type,
  IF: If, ELSEIF: ElseIf, ELSE: Else, ENDIF: EndIf,
  CASE: Case, WHEN: When, ENDCASE: EndCase,
  LOOP: Loop, ENDLOOP: EndLoop, AT: At, ENDAT: EndAt,
  DO: Do, ENDDO: EndDo, WHILE: While, ENDWHILE: EndWhile,
  TRY: Try, CATCH: Catch, CLEANUP: Cleanup, ENDTRY: EndTry,
};

// Words that open a bracket straight after them: DATA(x) and
// FIELD-SYMBOL(<fs>) declare a name, and VALUE(x) passes a parameter by value.
const inlineWords = new Set(["DATA", "FINAL", "FIELD-SYMBOL"]);
const parenWords = new Set(["VALUE", "REFERENCE", "RESUMABLE"]);

// If one of these words comes before TYPE, it is still a keyword, as in
// `RAISE EXCEPTION TYPE cx_x`.
const beforeType = new Set(["EXCEPTION", "CASE", "WHEN", "BASE", "OBJECT", "CREATE", "RAISE", "OTHERS", "DATA"]);

function readWord(input: InputStream, from: number) {
  let end = from;
  while (isWordChar(input.peek(end))) end++;
  let text = "";
  for (let i = from; i < end; i++) text += String.fromCharCode(input.peek(i));
  return { end, text: text.toUpperCase() };
}

function skipSpaces(input: InputStream, from: number) {
  while (isSpace(input.peek(from))) from++;
  return from;
}

function nextWord(input: InputStream, from: number) {
  let pos = skipSpaces(input, from);
  return isWordStart(input.peek(pos)) ? readWord(input, pos) : null;
}

// The words before the token, latest first, read back over spaces on the
// same statement.
function previousWords(input: InputStream, count: number) {
  let result: string[] = [];
  let pos = -1;
  while (result.length < count) {
    while (input.peek(pos) == space || input.peek(pos) == tab || input.peek(pos) == newline || input.peek(pos) == carriageReturn) pos--;
    let end = pos + 1;
    while (isWordChar(input.peek(pos))) pos--;
    if (end == pos + 1) break;
    let text = "";
    for (let i = pos + 1; i < end; i++) text += String.fromCharCode(input.peek(i));
    result.push(text.toUpperCase());
  }
  return result;
}

// `x = 1`, `x += 1` and `x ?= y` assign to x, so x is a name.
function isAssignment(input: InputStream, pos: number) {
  let a = input.peek(pos), b = input.peek(pos + 1), c = input.peek(pos + 2);
  if (a == equals) return b != greaterThan && b != lessThan;
  if ((a == plus || a == hyphen || a == star || a == slash || a == question) && b == equals) return true;
  return a == ampersand && b == ampersand && c == equals;
}

// The type after TYPE, LIKE, REF TO or TABLE OF is a name, even if it is
// also an ABAP word, as in `TYPE REF TO data`.
const statementKeywords = new Set(statementKeywordList);
const operatorChars = new Set([equals, lessThan, greaterThan, plus, hyphen, star, slash, ampersand]);
const openers = new Set([openParen, openBracket, 123]);
const closers = new Set([closeParen, closeBracket, 125]);

// The character before the word, skipping spaces. A `>` closing a field
// symbol such as `<fs>`, or the `*` of `ref->*`, doesn't count as an operator.
function previousChar(input: InputStream) {
  let pos = -1;
  while (isSpace(input.peek(pos))) pos--;
  let ch = input.peek(pos), before = input.peek(pos - 1);
  if (operatorChars.has(ch) && !isSpace(before) && !operatorChars.has(before)) return -1;
  if (ch == star && before == greaterThan) return -1;
  return ch;
}

// Words that can end an expression, as in `( x IS INITIAL )`.
const closingWords = new Set(list("INITIAL BOUND ASSIGNED SUPPLIED SIZE ASCENDING DESCENDING KEY OTHERS"));

// After these words, the next word is an operand, as in `count DIV rows`.
const beforeOperand = new Set(list(`
  MOD DIV AND OR EQ NE LT GT LE GE CO CN CA NA CS NS CP NP EQUIV XOR BIT-AND BIT-OR BIT-XOR
  DO SUBMATCHES KEY COMPONENTS
`));

function list(text: string) {
  return text.trim().split(/\s+/);
}

// A word used as an operand is a name, even if it is also an ABAP word:
// `index < 0`, `x = table`, `{ unit }` or `DO rows TIMES`.
function isOperand(input: InputStream, word: string, pos: number, following: { text: string } | null) {
  if (operatorKeywords.has(word)) return false;
  let before = previousChar(input), next = input.peek(pos);
  if (openers.has(before) && closers.has(next)) return true;
  if (closers.has(next) && !closingWords.has(word)) {
    let [last] = previousWords(input, 1);
    if (last == "ELSE" || last == "THEN") return true;
  }
  if (operatorChars.has(before)) return !(word == "GROUP" && following?.text == "SIZE");
  if (operatorChars.has(next) && isSpace(input.peek(pos + 1)) && !statementKeywords.has(word) &&
      word != "SINGLE" && word != "DISTINCT")
    return true;
  if ((next == lessThan || next == greaterThan) && input.peek(pos + 1) != next && isSpace(input.peek(pos + 2)) &&
      !statementKeywords.has(word))
    return true;
  if (following?.text == "IN") return true;
  let [last, beforeLast] = previousWords(input, 2);
  if (last && beforeOperand.has(last)) return true;
  if (last && operandStatements.has(last) && !statementAdditions.has(word) && startsStatement(input)) return true;
  if (last == "AT" && beforeLast == "LOOP") return word != "GROUP" && word != "SCREEN";
  return false;
}

// After these words at the start of a statement, the next word is an
// operand unless it is one of the additions, as in `APPEND line TO result`
// and `APPEND LINES OF x TO result`.
const operandStatements = new Set(list(`
  APPEND INSERT CLEAR FREE CONDENSE SPLIT SORT COLLECT TRANSLATE SHIFT CHECK WRITE ASSIGN
  MOVE ADD SUBTRACT MULTIPLY DIVIDE UNASSIGN CONCATENATE
`));
const statementAdditions = new Set(list(`
  LINES INITIAL TABLE ALL FIRST CORRESPONDING COMPONENT LEFT RIGHT CIRCULAR DELETING INTO
  AT NOT SORTED STANDARD HASHED
`));

// Whether the word before the token starts its statement.
function startsStatement(input: InputStream) {
  let pos = -1;
  while (isSpace(input.peek(pos))) pos--;
  while (isWordChar(input.peek(pos)) || input.peek(pos) == hyphen) pos--;
  while (input.peek(pos) == space || input.peek(pos) == tab) pos--;
  if (input.peek(pos) == newline || input.peek(pos) == -1) return true;
  while (isSpace(input.peek(pos))) pos--;
  let ch = input.peek(pos);
  return ch == 46 /* . */ || ch == 58 /* : */;
}

// The formatting options in a string template, as in `{ x WIDTH = 5 ALIGN = RIGHT }`.
const formatOptions = new Set(list(`
  WIDTH ALIGN PAD CASE SIGN EXPONENT DECIMALS ZERO XSD STYLE CURRENCY NUMBER DATE TIME
  TIMESTAMP TIMEZONE COUNTRY ALPHA
`));
const formatValues = new Set(list("LEFT RIGHT CENTER ISO USER ENVIRONMENT RAW UPPER LOWER IN OUT"));

function inTypePosition(input: InputStream) {
  let [last, before] = previousWords(input, 2);
  if (last == "TYPE" || last == "LIKE") return true;
  if (last == "TO") return before == "REF";
  if (last == "OF") return before == "TABLE" || before == "LINE" || before == "RANGE";
  return false;
}

function classify(input: InputStream, stack: Stack, word: string, len: number): number {
  let after = input.peek(len);

  if (word == "ME" && stack.canShift(Self)) return Self;
  if (atoms.has(word) && stack.canShift(Atom)) return Atom;

  if (after == openParen) {
    let inside = input.peek(len + 1);
    if (inlineWords.has(word) && stack.canShift(InlineDecl)) return InlineDecl;
    if (parenWords.has(word) && stack.canShift(Value)) return Value;
    if ((isSpace(inside) || inside == closeParen) && stack.canShift(CallName)) return CallName;
    return Identifier;
  }
  if (after == openBracket || after == tilde) return Identifier;
  if (after == hyphen && (isWordChar(input.peek(len + 1)) || input.peek(len + 1) == greaterThan)) return Identifier;
  if (after == equals && input.peek(len + 1) == greaterThan) return Identifier;
  if (after == plus && isWordChar(input.peek(len + 1))) return Identifier;

  let pos = skipSpaces(input, len);
  if (stack.canShift(InterpolationEnd) && stack.canShift(Keyword)) {
    if (formatOptions.has(word) && input.peek(pos) == equals) return Keyword;
    if (formatValues.has(word) && previousChar(input) == equals) return Keyword;
  }
  if (isAssignment(input, pos) && stack.canShift(Identifier)) return Identifier;

  let following = isWordStart(input.peek(pos)) ? readWord(input, pos) : null;
  if (following && (following.text == "TYPE" || following.text == "LIKE") && !beforeType.has(word) &&
      stack.canShift(Identifier))
    return Identifier;

  let anyType = (word == "ANY" || word == "INDEX") && following?.text != "TABLE";
  if ((!typeKeywords.has(word) || anyType) && inTypePosition(input) && stack.canShift(Identifier)) return Identifier;

  if (constructorOperators.has(word) && stack.canShift(ConstructorOp)) {
    let next = input.peek(pos);
    if (next == hash) return ConstructorOp;
    if (following) {
      let close = input.peek(following.end);
      if (close == openParen || (close == equals && input.peek(following.end + 1) == greaterThan)) return ConstructorOp;
    }
  }

  let term: number | undefined = specific[word];
  if (term == Begin || term == End) {
    if (following?.text != "OF") term = undefined;
  }
  if (word == "LOCAL" && following?.text == "FRIENDS") term = Deferred;
  if (term != undefined && stack.canShift(term)) return term;

  if (isOperand(input, word, pos, following) && stack.canShift(Identifier)) return Identifier;


  if (typeKeywords.has(word) && stack.canShift(TypeKeyword)) {
    // `TYPE ANY TABLE` uses ANY as a keyword, and `TYPE any` names a type.
    if ((word != "ANY" && word != "INDEX") || following?.text == "TABLE") return TypeKeyword;
  }
  if (operatorKeywords.has(word) && stack.canShift(OperatorKeyword)) return OperatorKeyword;
  // LINE and LINES are common names, and keywords only in `INITIAL LINE`
  // and `LINES OF`.
  if (word == "LINE" || word == "LINES") {
    let [last] = previousWords(input, 1);
    let keyword = following?.text == "OF" || (word == "LINE" && last == "INITIAL");
    return keyword && stack.canShift(Keyword) ? Keyword : Identifier;
  }
  if ((keywords.has(word) || term != undefined) && stack.canShift(Keyword)) return Keyword;
  return Identifier;
}

const hyphenTerms: { [word: string]: number } = {
  "CLASS-DATA": Data, "CLASS-METHODS": Methods, "FIELD-SYMBOLS": FieldSymbols,
};

export const words = new ExternalTokenizer(
  (input, stack) => {
    if (!isWordStart(input.next)) return;
    let { end, text } = readWord(input, 0);

    // Keywords such as CLASS-DATA and NO-GAPS are written with hyphens.
    let pos = end;
    while (input.peek(pos) == hyphen && isWordStart(input.peek(pos + 1))) {
      let segment = readWord(input, pos + 1);
      let full = "";
      for (let i = 0; i < segment.end; i++) full += String.fromCharCode(input.peek(i));
      full = full.toUpperCase();
      pos = segment.end;
      if (full == "FIELD-SYMBOL" && input.peek(pos) == openParen && stack.canShift(InlineDecl)) {
        input.acceptToken(InlineDecl, pos);
        return;
      }
      if (keywords.has(full) || operatorKeywords.has(full) || hyphenTerms[full]) {
        let term = hyphenTerms[full];
        if (term != undefined && stack.canShift(term)) return input.acceptToken(term, pos);
        if (operatorKeywords.has(full) && stack.canShift(OperatorKeyword)) return input.acceptToken(OperatorKeyword, pos);
        if (stack.canShift(Keyword)) return input.acceptToken(Keyword, pos);
      }
    }

    input.acceptToken(classify(input, stack, text, end), end);
  },
  { contextual: true },
);
