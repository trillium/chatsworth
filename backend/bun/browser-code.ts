// The page's own code is TypeScript, and a browser reads only JavaScript, so the types come out as a file is served.
const transpiler = new Bun.Transpiler({ loader: "ts" });

export const browserCode = (code: string) => transpiler.transformSync(code);
