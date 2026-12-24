import { join } from "node:path";

const root = join(import.meta.dir, "..");
const pages = ["landing", "viewer", "pastes", "not-found"];

const result = await Bun.build({
  entrypoints: pages.map((name) => join(root, `src/styles/${name}.css`)),
  outdir: join(root, "public"),
  naming: "[name].min.[ext]",
  minify: true,
});

if (!result.success) {
  throw new Error(`CSS build failed:\n${result.logs.join("\n")}`);
}
for (const output of result.outputs) {
  console.log(`  ${output.path.replace(`${root}/`, "")}: ${output.size} bytes`);
}
