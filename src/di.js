export const Lifetime = Object.freeze({
  singleton: "singleton",
  transient: "transient",
  scoped: "scoped"
});

export function createContainer() {
  const registrations = new Map();
  const singletons = new Map();

  function register(key, { lifetime, factory }) {
    registrations.set(key, { lifetime, factory });
  }

  function resolveFrom({ scopeCache, key }) {
    const reg = registrations.get(key);
    if (!reg) throw new Error(`Сервис не зарегистрирован: ${String(key)}`);

    if (reg.lifetime === Lifetime.transient) return reg.factory();

    if (reg.lifetime === Lifetime.singleton) {
      if (!singletons.has(key)) singletons.set(key, reg.factory());
      return singletons.get(key);
    }

    if (reg.lifetime === Lifetime.scoped) {
      if (!scopeCache.has(key)) scopeCache.set(key, reg.factory());
      return scopeCache.get(key);
    }

    throw new Error(`Неизвестный lifetime: ${String(reg.lifetime)}`);
  }

  return {
    register,
    createScope() {
      const scopeCache = new Map();
      return {
        resolve(key) {
          return resolveFrom({ scopeCache, key });
        }
      };
    },
    resolve(key) {
      return resolveFrom({ scopeCache: new Map(), key });
    }
  };
}

