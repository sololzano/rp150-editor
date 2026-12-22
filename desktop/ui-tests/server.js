// RP150 Editor — Copyright (C) 2026 sololzano
// SPDX-License-Identifier: GPL-3.0-only

// Serves the interface with the simulated pedal in place of the Tauri backend.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const ui = join(here, "../ui");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const port = Number(process.env.PORT) || 4151;

createServer(async (request, response) => {
  try {
    const { pathname } = new URL(request.url, "http://localhost");
    const path = pathname === "/" ? "/index.html" : normalize(pathname);
    const file = path === "/simulated-pedal.js" ? join(here, path) : join(ui, path);
    let body = await readFile(file);
    if (path === "/index.html") {
      body = body.toString().replace("<head>", '<head>\n  <script src="simulated-pedal.js"></script>');
    }
    response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, "localhost", () => console.log(`RP150 Editor with a simulated pedal: http://localhost:${port}`));
