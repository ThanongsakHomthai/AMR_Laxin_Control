const ms = Math.max(0, Number(process.argv[2]) || 0);
const command = process.argv.slice(3).join(" ").trim();

if (!command) {
  console.error("usage: node scripts/wait-then.mjs <ms> <command>");
  process.exit(1);
}

if (ms > 0) {
  console.log(`delay ${ms / 1000}s before starting web`);
  await new Promise((resolve) => setTimeout(resolve, ms));
}

const { spawn } = await import("node:child_process");
const child = spawn(command, {
  stdio: "inherit",
  shell: true,
  windowsHide: true,
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
