// Adds one counting call to the start of every function, and to every place that catches an error.
// Nothing else in the code changes, and every line keeps its number. The files on disk are never touched.
import { parse } from "acorn";

const isFunction = (n) =>
  n.type === "FunctionDeclaration" ||
  n.type === "FunctionExpression" ||
  n.type === "ArrowFunctionExpression";

export function instrument(source, { module = true, add, addCatch }) {
  const tree = parse(source, {
    ecmaVersion: "latest",
    sourceType: module ? "module" : "script",
    locations: true,
    allowHashBang: true,
    allowReturnOutsideFunction: !module,
  });
  const cuts = []; // [position, text, order]
  const put = (at, text, order = 0) => cuts.push([at, text, order]);
  const text = (n) =>
    n.end - n.start < 60 ? source.slice(n.start, n.end).replace(/\s+/g, " ") : "…";
  const callee = (n) =>
    (n.type === "MemberExpression"
      ? `${n.object.type === "Identifier" || n.object.type === "ThisExpression" ? text(n.object) : ""}.${text(n.property)}`
      : text(n)
    ).replace(/^\./, "");

  function nameOf(node, parent, owner) {
    if (node.id) return node.id.name;
    if (!parent) return "(unnamed)";
    if (parent.type === "VariableDeclarator") return text(parent.id);
    if (parent.type === "MethodDefinition" || parent.type === "PropertyDefinition")
      return `${owner ? `${owner}.` : ""}${text(parent.key)}`;
    if (parent.type === "Property") return text(parent.key);
    if (parent.type === "AssignmentExpression") return text(parent.left);
    if (parent.type === "CallExpression" || parent.type === "NewExpression") {
      const word = parent.arguments.find(
        (a) => a.type === "Literal" && typeof a.value === "string",
      );
      return `${parent.type === "NewExpression" ? "new " : ""}${callee(parent.callee)}(${word ? `"${word.value}"` : ""})`;
    }
    if (parent.type === "ReturnStatement" || parent.type === "ArrowFunctionExpression")
      return "(function it returns)";
    return "(unnamed)";
  }

  function walk(node, parent, inside, owner) {
    if (isFunction(node)) {
      const name = nameOf(node, parent, owner);
      const id = add({ name, line: node.loc.start.line, end: node.loc.end.line, inside });
      if (node.body.type === "BlockStatement") {
        const after = node.body.body.findLast((s) => s.directive !== undefined);
        put(after ? after.end : node.body.start + 1, `${after ? ";" : ""}__cm(${id});`);
      } else {
        put(node.body.start, `(__cm(${id}),`, 1);
        put(node.body.end, ")", -1);
      }
      inside = name;
    }
    if (node.type === "CatchClause") {
      const id = addCatch({ line: node.loc.start.line, inside });
      const known =
        node.param?.type === "Identifier" ? node.param.name : node.param ? "undefined" : "__error";
      if (!node.param) put(node.body.start, "(__error)");
      put(node.body.start + 1, `__cmCatch(${id},${known});`, 2);
    }
    if (
      node.type === "CallExpression" &&
      node.callee.type === "MemberExpression" &&
      !node.callee.computed &&
      node.callee.property.name === "catch" &&
      node.arguments.length === 1
    ) {
      const id = addCatch({ line: node.loc.start.line, inside }),
        arg = node.arguments[0];
      put(arg.start, `__cmCaught(${id},`, 0);
      put(arg.end, ")", 0);
    }
    if (node.type === "ClassDeclaration" || node.type === "ClassExpression") owner = node.id?.name;
    for (const key in node) {
      const child = node[key];
      if (key === "loc" || !child || typeof child !== "object") continue;
      if (Array.isArray(child)) {
        for (const c of child) if (c?.type) walk(c, node, inside, owner);
      } else if (child.type) walk(child, node, inside, owner);
    }
  }
  walk(tree);
  cuts.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  let out = "",
    at = 0;
  for (const [where, what] of cuts) {
    out += source.slice(at, where) + what;
    at = where;
  }
  return out + source.slice(at);
}
