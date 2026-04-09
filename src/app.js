import http from "node:http";
import { validateConfig, getMode, getPort, getTrustedOrigins, getRateLimits } from "./config.js";
import { applySecurityHeaders, applyCors, createRateLimiter } from "./security.js";
import { createItemsRepo } from "./items.js";
import { createContainer, Lifetime } from "./di.js";

const ServiceKeys = Object.freeze({
  singletonCounter: Symbol("singletonCounter"),
  scopedCounter: Symbol("scopedCounter"),
  transientCounter: Symbol("transientCounter")
});

function createCounter() {
  return {
    value: 0,
    inc() { this.value += 1; return this.value; }
  };
}

function createAppContainer() {
  const c = createContainer();
  c.register(ServiceKeys.singletonCounter, { lifetime: Lifetime.singleton, factory: createCounter });
  c.register(ServiceKeys.scopedCounter, { lifetime: Lifetime.scoped, factory: createCounter });
  c.register(ServiceKeys.transientCounter, { lifetime: Lifetime.transient, factory: createCounter });
  return c;
}

export function createServer({ cfg }) {
  const errors = validateConfig(cfg);
  if (errors.length > 0) {
    const err = new Error("Некорректные настройки");
    err.errors = errors;
    throw err;
  }

  const mode = getMode(cfg);
  const trustedOrigins = getTrustedOrigins(cfg);
  const limits = getRateLimits(cfg);
  const limiter = createRateLimiter({ readPerMinute: limits.readPerMinute, writePerMinute: limits.writePerMinute });

  const repo = createItemsRepo();
  const container = createAppContainer();

  const server = http.createServer(async (req, res) => {
    const scope = container.createScope();

    applySecurityHeaders(res);

    const cors = applyCors(req, res, trustedOrigins);
    if (cors.isCors && !cors.allowed) {
      res.statusCode = 403;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(mode === "учебный" ? "Источник запроса не входит в список доверенных" : "Доступ запрещён");
      return;
    }

    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    if (!limiter.allow(req)) {
      res.statusCode = 429;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(mode === "учебный" ? "Слишком много запросов (ограничение частоты)" : "Слишком много запросов");
      return;
    }

    try {
      const url = new URL(req.url ?? "/", "http://localhost");

      if (req.method === "GET" && url.pathname === "/api/items") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(repo.list()));
        return;
      }

      if (req.method === "GET" && url.pathname.startsWith("/api/items/by-id/")) {
        const id = url.pathname.split("/").pop();
        const item = repo.get(id);
        if (!item) throw new Error("Элемент не найден");
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(item));
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/items") {
        const body = await readJson(req);
        const name = String(body.name ?? "").trim();
        const price = Number(body.price);

        if (!name) throw new Error("Поле name не должно быть пустым");
        if (!Number.isFinite(price) || price < 0) throw new Error("Поле price задано неверно");

        const created = repo.create(name, price);
        res.statusCode = 201;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Location", `/api/items/by-id/${created.id}`);
        res.end(JSON.stringify(created));
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/mode") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ mode }));
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/di/inc") {
        const single = scope.resolve(ServiceKeys.singletonCounter).inc();
        const scoped = scope.resolve(ServiceKeys.scopedCounter).inc();
        const trans = scope.resolve(ServiceKeys.transientCounter).inc();

        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ singleton: single, scoped, transient: trans }));
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/di/inc-slow") {
        const ms = Math.min(200, Math.max(0, Number(url.searchParams.get("ms") ?? 50)));
        await sleep(ms);
        const scoped = scope.resolve(ServiceKeys.scopedCounter).inc();
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ scoped }));
        return;
      }

      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Маршрут не найден");
    } catch (e) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      const msg = mode === "учебный" ? String(e?.message ?? "Ошибка") : "Ошибка обработки запроса";
      res.end(msg);
    }
  });

  return { server, port: getPort(cfg) };
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.setEncoding("utf8");
    req.on("data", chunk => data += chunk);
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error("Тело запроса не является корректным JSON"));
      }
    });
    req.on("error", reject);
  });
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

