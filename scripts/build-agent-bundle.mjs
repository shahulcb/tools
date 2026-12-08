// Reads the /agent folder into a JSON file the download route packs into a zip. Embedding the
// files at build time means the route needs no filesystem access on the server.
// Windows batch and script files get CRLF line endings, because cmd.exe can mis-read labels in
// LF-only .bat files.
import { readFileSync, writeFileSync } from "node:fs";

const FILES = [
  "Install-ScanAgent.bat",
  "Uninstall-ScanAgent.bat",
  "ScanAgent.ps1",
  "Stop-ScanAgent.ps1",
  "RunHidden.vbs",
  "README.md",
];

const bundle = {};
for (const name of FILES) {
  let text = readFileSync(`agent/${name}`, "utf8").replace(/\r?\n/g, "\r\n");
  // Windows PowerShell 5 reads a script without a byte-order mark as ANSI, so mark it as UTF-8.
  if (name.endsWith(".ps1")) text = `﻿${text}`;
  bundle[name] = text;
}

writeFileSync("src/features/image-to-pdf/agent-files.generated.json", JSON.stringify(bundle));
console.log(`Bundled ${FILES.length} agent files`);
