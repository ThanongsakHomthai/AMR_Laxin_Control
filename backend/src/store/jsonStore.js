import fs from "node:fs";
import path from "node:path";

function replaceFile(from, to) {
  try {
    fs.renameSync(from, to);
  } catch {
    fs.copyFileSync(from, to);
    try {
      fs.unlinkSync(from);
    } catch {
      /* ignore temp cleanup */
    }
  }
}

export function createJsonStore(filePath, fallback) {
  const resolved = path.resolve(filePath);
  let cachedText = null;

  function ensure() {
    const dir = path.dirname(resolved);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(resolved)) {
      const text = JSON.stringify(fallback, null, 2);
      fs.writeFileSync(resolved, text, "utf8");
      cachedText = text;
    }
  }

  return {
    read() {
      ensure();
      if (cachedText == null) cachedText = fs.readFileSync(resolved, "utf8");
      return JSON.parse(cachedText);
    },
    write(data) {
      ensure();
      const text = JSON.stringify(data, null, 2);
      const tmp = `${resolved}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, text, "utf8");
      replaceFile(tmp, resolved);
      cachedText = text;
    },
  };
}
