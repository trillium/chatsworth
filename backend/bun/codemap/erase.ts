// Turns TypeScript into JavaScript by writing spaces over the types, so every line and column stays where it was.
// It knows the types that disappear without leaving code behind, the only ones that `erasableSyntaxOnly` allows here.
import ts from "typescript";

const KEPT = [
  ts.SyntaxKind.AsyncKeyword,
  ts.SyntaxKind.DefaultKeyword,
  ts.SyntaxKind.ExportKeyword,
  ts.SyntaxKind.StaticKeyword,
];
const modifiers = (node: ts.Node) =>
  (ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined) ?? [];

const onlyTypes = (node: ts.Node) =>
  ts.isInterfaceDeclaration(node) ||
  ts.isTypeAliasDeclaration(node) ||
  (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly) ||
  (ts.isExportDeclaration(node) && node.isTypeOnly) ||
  (ts.isFunctionLike(node) && "body" in node && !node.body) ||
  (ts.isHeritageClause(node) && node.token === ts.SyntaxKind.ImplementsKeyword) ||
  modifiers(node).some((m) => m.kind === ts.SyntaxKind.DeclareKeyword);

/** What may hang on a node: `(a: number)`, `<T>` where it is made, `<string>` where it is used. */
type Typed = {
  type?: ts.Node;
  typeParameters?: ts.NodeArray<ts.Node>;
  typeArguments?: ts.NodeArray<ts.Node>;
};

export function erase(source: string) {
  const file = ts.createSourceFile("code.ts", source, ts.ScriptTarget.Latest, true);
  const code = source.split("");
  const blank = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (code[i] !== "\n") code[i] = " ";
  };
  const blankNode = (node?: ts.Node) => node && blank(node.getStart(), node.getEnd());
  const blankList = (list?: ts.NodeArray<ts.Node>) =>
    list && blank(list.pos - 1, source.indexOf(">", list.end) + 1); // with its brackets

  function walk(node: ts.Node) {
    if (onlyTypes(node)) return blankNode(node);
    if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node)) {
      const end = node.getEnd() + (source[node.getEnd()] === "," ? 1 : 0);
      if (node.isTypeOnly) blank(node.getStart(), end);
      return;
    }
    for (const m of modifiers(node)) if (!KEPT.includes(m.kind)) blankNode(m);
    if (ts.isParameter(node) || ts.isPropertyDeclaration(node)) blankNode(node.questionToken);
    if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node))
      blankNode(node.exclamationToken);
    if (ts.isNonNullExpression(node)) blank(node.getEnd() - 1, node.getEnd());
    const { type, typeParameters, typeArguments } = node as Typed;
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node))
      blank(node.expression.getEnd(), node.getEnd());
    else if (type) blank(type.pos - 1, type.end); // with the colon before it
    blankList(typeParameters);
    blankList(typeArguments);
    ts.forEachChild(node, (child) => {
      if (!ts.isTypeNode(child) || ts.isExpressionWithTypeArguments(child)) walk(child);
    });
  }

  walk(file);
  return code.join("");
}
