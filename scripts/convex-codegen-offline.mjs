// Deployment-free bootstrap using the installed Convex CLI's actual templates.
// The published dataModel module eagerly imports the whole deployment CLI, whose
// build-time dependencies aren't distributed. Extract ONLY its constant dynamic
// template with the TypeScript parser; don't evaluate vendor source or emulate APIs.
// Once a backend is configured, use `convex codegen` for full analyzed bindings.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import ts from "typescript";
import { format } from "prettier";
import { apiCodegen } from "../node_modules/convex/dist/esm/cli/codegen_templates/api.js";
import { serverCodegen } from "../node_modules/convex/dist/esm/cli/codegen_templates/server.js";
import { header } from "../node_modules/convex/dist/esm/cli/codegen_templates/common.js";

const source = await readFile("node_modules/convex/src/cli/codegen_templates/dataModel.ts", "utf8");
const tree = ts.createSourceFile("dataModel.ts", source, ts.ScriptTarget.Latest, true);
let dataModel;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(tree) === "dynamicDataModelContent") {
    const template = node.initializer;
    if (!template || !ts.isTemplateExpression(template) || template.templateSpans.length !== 1 ||
      template.templateSpans[0].expression.getText(tree) !== 'header("Generated data model types.")') {
      throw new Error("Convex template changed. Use normal convex codegen after configuring a backend.");
    }
    dataModel = template.head.text + header("Generated data model types.") + template.templateSpans[0].literal.text;
  }
  ts.forEachChild(node, visit);
}
visit(tree);
if (!dataModel) throw new Error("Convex dynamic data model template missing");
const modules = (await readdir("convex", { recursive: true })).map(String)
  .filter((file) => file.endsWith(".ts") && !file.startsWith("_generated") && !file.endsWith(".config.ts") && !file.endsWith(".d.ts"));
const api = apiCodegen(modules);
const server = serverCodegen({ useTypeScript: false });
await mkdir("convex/_generated", { recursive: true });
for (const [file, content] of Object.entries({ "api.js": api.JS, "api.d.ts": api.DTS, "server.js": server.JS, "server.d.ts": server.DTS, "dataModel.d.ts": dataModel })) {
  if (typeof content !== "string") throw new Error("Convex generator output changed");
    const bunContent = content.replaceAll("npx convex dev", "bunx convex dev");
    await writeFile(`convex/_generated/${file}`, await format(bunContent, { parser: "typescript" }));
}
console.log("Bootstrapped official Convex templates offline; no backend, accounts or deployment created.");
