export function ToolbarIcon({ src }) {
  const mask = `url("${src}")`;
  return (
    <span
      className="toolbar-icon"
      aria-hidden="true"
      style={{ WebkitMaskImage: mask, maskImage: mask }}
    />
  );
}
