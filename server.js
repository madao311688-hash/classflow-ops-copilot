import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  evaluateSchedule,
  generateFeedback,
  getFeedbackStats,
  getOverview,
  queryBookings,
  runAgent
} from "./src/domain.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, "public");
const port = Number(process.env.PORT || 3000);
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1_000_000) throw new Error("请求体过大");
  }
  return body ? JSON.parse(body) : {};
}

const routes = {
  "GET /api/overview": () => getOverview(),
  "GET /api/feedback/stats": () => getFeedbackStats(),
  "POST /api/agent": (body) => runAgent(body.message),
  "POST /api/schedule/evaluate": (body) => evaluateSchedule(body),
  "POST /api/feedback": (body) => generateFeedback(body),
  "POST /api/bookings/query": (body) => queryBookings(body)
};

function serveStatic(request, response) {
  const rawPath = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  const requested = rawPath === "/" ? "index.html" : rawPath.replace(/^\/+/, "");
  const filePath = path.resolve(publicDir, requested);
  if (!filePath.startsWith(`${publicDir}${path.sep}`)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream"
    });
    response.end(content);
  });
}

const server = http.createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const routeKey = `${request.method} ${pathname}`;

    if (routes[routeKey]) {
      const body = request.method === "POST" ? await readJson(request) : {};
      sendJson(response, 200, { ok: true, data: routes[routeKey](body) });
      return;
    }

    if (request.method === "GET") {
      serveStatic(request, response);
      return;
    }

    sendJson(response, 404, { ok: false, error: "接口不存在" });
  } catch (error) {
    sendJson(response, 400, { ok: false, error: error.message || "请求处理失败" });
  }
});

server.listen(port, () => {
  console.log(`ClassFlow Copilot running at http://localhost:${port}`);
});
