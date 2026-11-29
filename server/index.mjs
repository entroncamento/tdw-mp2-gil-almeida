import { access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createProductionServer } from "./production.mjs";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const port = Number(process.env.PORT ?? "8443");
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
if (!process.env.ROTATION_CONTACT?.trim()) throw new Error("Set ROTATION_CONTACT before starting the server");
await access(new URL("../dist/index.html", import.meta.url));
const server = createProductionServer(dist);
server.listen(port, "0.0.0.0", () => console.log(`Rotation listening on port ${port}`));
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => { server.close(() => process.exit(0)); });
}
