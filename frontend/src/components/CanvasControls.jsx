import { useState } from "react";
import { CANVAS_CONTROLS_KEY } from "@/constants/config.js";
import { usePrefs } from "@/hooks/usePrefs.js";

function readOpen() {
  try {
    return localStorage.getItem(CANVAS_CONTROLS_KEY) !== "0";
  } catch {
    return true;
  }
}

export function CanvasControls({ children }) {
  const { t } = usePrefs();
  const [open, setOpen] = useState(readOpen);

  function toggle() {
    setOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(CANVAS_CONTROLS_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  return (
    <div
      className={"canvas-controls" + (open ? "" : " is-collapsed")}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      {open ? <div className="canvas-controls-body">{children}</div> : null}
      <button
        className="canvas-controls-toggle"
        type="button"
        title={open ? t("canvas.controlsHide") : t("canvas.controlsShow")}
        aria-label={open ? t("canvas.controlsHide") : t("canvas.controlsShow")}
        aria-expanded={open}
        onClick={toggle}
      >
        <span className="canvas-controls-chevron" aria-hidden="true" />
      </button>
    </div>
  );
}
