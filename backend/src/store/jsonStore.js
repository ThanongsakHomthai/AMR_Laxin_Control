import fs from "node:fs";
import path from "node:path";

export function createJsonStore(filePath, fallback) {
  const resolved = path.resolve(filePath);

  function ensure() {
    const dir = path.dirname(resolved);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(resolved)) {
      fs.writeFileSync(resolved, JSON.stringify(fallback, null, 2), "utf8");
    }
  }

  return {
    read() {
      ensure();
      return JSON.parse(fs.readFileSync(resolved, "utf8"));
    },
    write(data) {
      ensure();
      fs.writeFileSync(resolved, JSON.stringify(data, null, 2), "utf8");
    },
  };
}
