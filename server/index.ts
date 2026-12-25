import { startServer } from "./app";
import { readConfig } from "./config";

const config = readConfig();
const game = startServer(config);
console.log(`Empyre game server listening on port ${game.server.port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => void game.stop().then(() => process.exit(0)));
}
