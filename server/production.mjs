import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { createMusicbrainzMiddleware } from "./musicbrainzProxy.ts";

const contentTypes = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".gif": "image/gif",
  ".txt": "text/plain; charset=utf-8",
};

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

// Only the trusted build output is served. Never expose the source tree.
export function createProductionServer(distDirectory) {
  const root = resolve(distDirectory);
  const proxy = createMusicbrainzMiddleware();
  async function sendFile(req, res, file, immutable = false) {
    let info;
    try { info = await stat(file); }
    catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
      throw error;
    }
    if (!info.isFile()) return false;
    res.writeHead(200, {
      "Content-Type": contentTypes[extname(file)] ?? "application/octet-stream",
      "Content-Length": info.size,
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    });
    if (req.method === "HEAD") res.end();
    else await pipeline(createReadStream(file), res);
    return true;
  }
  async function handleStatic(req, res) {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname); }
    catch { return json(res, 400, { error: "Invalid request URL" }); }
    if (pathname === "/healthz" && (req.method === "GET" || req.method === "HEAD")) {
      if (req.method === "HEAD") { res.writeHead(200); return res.end(); }
      return json(res, 200, { status: "ok" });
    }
    if (pathname === "/api" || pathname.startsWith("/api/")) return json(res, 404, { error: "Unknown API route" });
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "Method not allowed" });
    if (pathname.includes("\\") || pathname.includes("\0") || pathname.split("/").some((part) => part.startsWith("."))) {
      return json(res, 404, { error: "Not found" });
    }
    const file = resolve(root, `.${pathname}`);
    if (file !== root && !file.startsWith(root + sep)) return json(res, 404, { error: "Not found" });
    if (file !== root && await sendFile(req, res, file, /^\/assets\/[^/]+-[\w-]{8,}\.[\w]+$/.test(pathname))) return;
    // BrowserRouter routes receive index.html. Missing assets and API routes never do.
    if (pathname !== "/assets" && !pathname.startsWith("/assets/") && !extname(pathname) && (pathname === "/" || /\btext\/html\b/i.test(req.headers.accept ?? ""))) {
      if (await sendFile(req, res, resolve(root, "index.html"))) return;
    }
    return json(res, 404, { error: "Not found" });
  }
  return createServer((req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    const fail = (error) => {
      console.error("Request failed", error.message);
      if (!res.headersSent) json(res, 500, { error: "Internal server error" });
      else res.destroy();
    };
    try { proxy(req, res, () => { void handleStatic(req, res).catch(fail); }); }
    catch (error) { fail(error); }
  });
}
