import http from "node:http";
import {
  resolveConfigFromThreeSources,
  defaultConfigPath,
  validateConfig,
  getPort
} from "./config.js";
import { createServer } from "./app.js";

const cfg = resolveConfigFromThreeSources({
  configPath: defaultConfigPath(),
  env: process.env,
  argv: process.argv.slice(2)
});

const errors = validateConfig(cfg);
if (errors.length > 0) {
  console.error("Запуск остановлен из за некорректных настроек");
  for (const e of errors) console.error("- " + e);
  process.exit(1);
}

const port = getPort(cfg);
const { server } = createServer({ cfg });

server.listen(port, () => {
  console.log(`Служба запущена на порту ${port}`);
});

