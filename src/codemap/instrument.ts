// Adds one counting call to the start of every function, and to every place that catches an error.
// Nothing else in the code changes, and every line keeps its number. The files on disk are never touched.
import ts from "typescript";

export type FoundFunction = { name: string; line: number; end: number; inside?: string };
export type FoundCatch = { line: number; inside?: string };
/** `add` and `addCatch` take what was found and give the number it is counted under. */
type Options = {
  add: (found: FoundFunction) => number;
  addCatch: (found: FoundCatch) => number;
  /** Modules to import in place of others, by name. */
  standIns?: Record<string, string>;
};

export function instrument(source: string, { add, addCatch, standIns = {} }: Options) {
  const file = ts.createSourceFile("code.ts", source, ts.ScriptTarget.Latest, true);
  const cuts: { at: number; end: number; text: string; order: number }[] = [];
  const put = (at: number, text: string, order = 0, end = at) =>
    cuts.push({ at, end, text, order });
  const lineAt = (position: number) => file.getLineAndCharacterOfPosition(position).line + 1;
  const lineOf = (node: ts.Node) => lineAt(node.getStart());
  const short = (node: ts.Node) =>
    node.getWidth() < 60 ? node.getText().replace(/\s+/g, " ") : "…";

  function called(node: ts.Expression) {
    if (!ts.isPropertyAccessExpression(node)) return short(node);
    const { expression: of, name } = node;
    const plain = ts.isIdentifier(of) || of.kind === ts.SyntaxKind.ThisKeyword;
    return plain ? `${short(of)}.${name.text}` : name.text;
  }

  function nameOf(node: ts.Node, owner?: string): string {
    const own = (node as { name?: ts.Node }).name;
    const inClass = ts.isClassLike(node.parent) && owner ? `${owner}.` : "";
    if (ts.isConstructorDeclaration(node)) return `${inClass}constructor`;
    if (own) return `${inClass}${short(own)}`;
    let parent = node.parent;
    while (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent))
      parent = parent.parent;
    if (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent))
      return short(parent.name);
    if (ts.isPropertyDeclaration(parent)) return `${owner ? `${owner}.` : ""}${short(parent.name)}`;
    if (ts.isBinaryExpression(parent)) return short(parent.left);
    if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
      const word = parent.arguments?.find(ts.isStringLiteral);
      const how = ts.isNewExpression(parent) ? "new " : "";
      return `${how}${called(parent.expression)}(${word ? `"${word.text}"` : ""})`;
    }
    if (ts.isReturnStatement(parent) || ts.isArrowFunction(parent)) return "(function it returns)";
    return "(unnamed)";
  }

  function countBody(body: ts.Node, id: number) {
    if (!ts.isBlock(body)) {
      put(body.getStart(), `(__cm(${id}),`, 1);
      put(body.getEnd(), ")", -1);
      return;
    }
    const rule = body.statements.findLast(
      (s) => ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression), // like "use strict"
    );
    put(rule ? rule.getEnd() : body.getStart() + 1, `${rule ? ";" : ""}__cm(${id});`);
  }

  function countCatch({ variableDeclaration: given, block }: ts.CatchClause, id: number) {
    const error = !given ? "__error" : ts.isIdentifier(given.name) ? given.name.text : "undefined";
    if (!given) put(block.getStart(), "(__error)");
    put(block.getStart() + 1, `__cmCatch(${id},${error});`, 2);
  }

  function walk(node: ts.Node, inside?: string, owner?: string) {
    const line = lineOf(node);
    let within = inside;
    let its = owner;
    if (ts.isFunctionLike(node) && "body" in node && node.body) {
      within = nameOf(node, owner);
      const id = add({ name: within, line, end: lineAt(node.getEnd()), inside });
      countBody(node.body as ts.Node, id);
    }
    if (ts.isCatchClause(node)) countCatch(node, addCatch({ line, inside }));
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "catch" &&
      node.arguments.length === 1
    ) {
      put(node.arguments[0].getStart(), `__cmCaught(${addCatch({ line, inside })},`);
      put(node.arguments[0].getEnd(), ")");
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const from = node.moduleSpecifier;
      const standIn = standIns[from.text];
      if (standIn) put(from.getStart(), JSON.stringify(standIn), 0, from.getEnd());
    }
    if (ts.isClassLike(node)) its = node.name?.text;
    ts.forEachChild(node, (child) => walk(child, within, its));
  }

  walk(file);
  cuts.sort((a, b) => a.at - b.at || a.order - b.order);
  let out = "";
  let at = 0;
  for (const cut of cuts) {
    out += source.slice(at, cut.at) + cut.text;
    at = cut.end;
  }
  return out + source.slice(at);
}
