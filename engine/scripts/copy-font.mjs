import { copyFile, mkdir } from "node:fs/promises";
const source = new URL("../node_modules/@fontsource/kalam/", import.meta.url);
const output = new URL("../../web/build/fonts/", import.meta.url);
await mkdir(output, { recursive: true });
await copyFile(new URL("files/kalam-latin-400-normal.woff2", source), new URL("kalam.woff2", output));
await copyFile(new URL("LICENSE", source), new URL("LICENSE", output));
