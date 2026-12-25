/** Runs the website and the game server together. Stops both when either one stops. */
const run = (name: string, command: string[]) =>
  Bun.spawn(command, { stdout: "inherit", stderr: "inherit", stdin: "ignore", env: process.env, onExit: (_, code) => stop(`${name} stopped (${code})`) });

let stopping = false;
const children = [
  run("Website", ["bun", "run", "dev:web", ...process.argv.slice(2)]),
  run("Game server", ["bun", "run", "dev:server"]),
];

function stop(reason: string): void {
  if (stopping) return;
  stopping = true;
  console.log(reason);
  for (const child of children) child.kill();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop("Stopping"));
await Promise.all(children.map((child) => child.exited));

export {};
