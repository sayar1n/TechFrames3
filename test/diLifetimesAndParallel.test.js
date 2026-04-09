import test from "node:test";
import assert from "node:assert/strict";
import { createContainer, Lifetime } from "../src/di.js";
import { createServer } from "../src/app.js";

test("DI lifetimes: singleton и scoped сохраняют состояние, transient нет", () => {
  const Keys = {
    singleton: Symbol("s"),
    scoped: Symbol("sc"),
    transient: Symbol("t")
  };

  const c = createContainer();
  c.register(Keys.singleton, { lifetime: Lifetime.singleton, factory: () => ({ n: 0 }) });
  c.register(Keys.scoped, { lifetime: Lifetime.scoped, factory: () => ({ n: 0 }) });
  c.register(Keys.transient, { lifetime: Lifetime.transient, factory: () => ({ n: 0 }) });

  const a = c.createScope();
  const b = c.createScope();

  a.resolve(Keys.singleton).n += 1;
  assert.equal(b.resolve(Keys.singleton).n, 1);

  a.resolve(Keys.scoped).n += 1;
  assert.equal(a.resolve(Keys.scoped).n, 1);
  assert.equal(b.resolve(Keys.scoped).n, 0);

  a.resolve(Keys.transient).n += 1;
  assert.equal(a.resolve(Keys.transient).n, 0);
});

test("Параллельные запросы не делят scoped состояние между собой", async () => {
  const cfg = {
    app: {
      mode: "учебный",
      port: 3000,
      trustedOrigins: ["http://localhost:5173"],
      rateLimits: { readPerMinute: 10_000, writePerMinute: 10_000 }
    }
  };

  const { server } = createServer({ cfg });
  await new Promise(r => server.listen(0, r));
  const port = server.address().port;

  try {
    const url = (p) => `http://127.0.0.1:${port}${p}`;

    const req = () =>
      fetch(url("/api/di/inc-slow?ms=50"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:5173" },
        body: "{}"
      }).then(r => r.json());

    const [a, b] = await Promise.all([req(), req()]);

    assert.equal(a.scoped, 1);
    assert.equal(b.scoped, 1);
  } finally {
    server.close();
  }
});

