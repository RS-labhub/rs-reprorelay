/* global Bun */
import { writeFile } from "node:fs/promises";

const result = await Bun.build({ entrypoints: ["src/recorder/target-recorder.ts"], target: "browser", minify: true });
if (!result.success || result.outputs.length !== 1) throw new Error("Recorder bundle could not be built");
const source = await result.outputs[0].text();
await writeFile("public/reprorelay-recorder-v1.js", "(function(){\n" + source + "\n})();\n");
