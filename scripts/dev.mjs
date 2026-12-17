import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const venvPython = path.join(root, ".venv", "Scripts", "python.exe");
const pythonBin = fs.existsSync(venvPython) ? venvPython : "python";

const backend = spawn(
  pythonBin,
  ["-m", "uvicorn", "backend.app:app", "--reload", "--port", "8000"],
  { cwd: root, stdio: "inherit" }
);

const frontend = spawn("npm --prefix frontend run dev", {
  cwd: root,
  stdio: "inherit",
  shell: true,
});

function shutdown(signal) {
  backend.kill(signal);
  frontend.kill(signal);
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

backend.on("exit", (code) => {
  if (code && code !== 0) {
    console.error(`[backend] exited with code ${code}`);
  }
});

frontend.on("exit", (code) => {
  backend.kill();
  process.exit(code ?? 0);
});
