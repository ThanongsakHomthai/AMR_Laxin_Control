import { useEffect, useRef, useState } from "react";
import editIcon from "@/assets/icons/pencil-square.svg";
import exitFullscreenIcon from "@/assets/icons/fullscreen-exit.svg";
import fullscreenIcon from "@/assets/icons/fullscreen.svg";
import lockedIcon from "@/assets/icons/lock-fill.svg";
import playIcon from "@/assets/icons/play-circle-fill.svg";
import saveIcon from "@/assets/icons/save.svg";
import unlockIcon from "@/assets/icons/unlock-fill.svg";
import { ToolbarIcon } from "@/components/ToolbarIcon.jsx";
import { MonitorWorkspace } from "@/components/monitor/MonitorWorkspace.jsx";
import { JsonTransferButtons } from "@/components/JsonTransferButtons.jsx";
import { getMonitor, saveMonitor, setMonitorStatus, setMonitorCount, syncMonitorRun } from "@/services/monitorService.js";
import { getHeartbeat, offlineHeartbeatLabels } from "@/services/heartbeatService.js";
import { pauseAmr, resumeAmr, cancelTask } from "@/services/mapService.js";
import { usePrefs } from "@/hooks/usePrefs.js";
import { startPoll } from "@/utils/poll.js";
import { TRANSFER_KINDS } from "@/utils/jsonTransfer.js";

export function Monitor() {
  const { t } = usePrefs();
  const pageRef = useRef(null);
  const statusGen = useRef(new Map());
  const [widgets, setWidgets] = useState([]);
  const [board, setBoard] = useState({ w: 960, h: 640, custom: false, showPointLabels: true });
  const [running, setRunning] = useState(false);
  const [locked, setLocked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [checking, setChecking] = useState(false);
  const [runAlert, setRunAlert] = useState(null);
  const [screenLocked, setScreenLocked] = useState(false);

  useEffect(() => {
    getMonitor()
      .then((data) => {
        setWidgets(Array.isArray(data?.widgets) ? data.widgets : []);
        if (data?.board) setBoard(data.board);
        const live = Boolean(data?.running);
        setRunning(live);
        if (live) setLocked(true);
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    if (!running) return undefined;
    const stop = startPoll(async () => {
      const data = await getMonitor();
      const next = Array.isArray(data?.widgets) ? data.widgets : [];
      setWidgets((prev) => {
        const localOn = new Map(prev.map((item) => [item.id, item.on]));
        return next.map((item) => {
          if (item.kind === "button" && localOn.has(item.id)) {
            const local = localOn.get(item.id);
            return { ...item, on: local === undefined ? item.on : local };
          }
          return item;
        });
      });
      if (data?.board) setBoard(data.board);
    }, 1000);
    return stop;
  }, [running]);

  useEffect(() => {
    function onFullscreenChange() {
      setFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  async function enterFullscreen() {
    setFullscreen(true);
    try {
      if (!document.fullscreenElement) await pageRef.current?.requestFullscreen?.();
    } catch {
      /* CSS fullscreen still applies */
    }
  }

  async function exitFullscreen() {
    setFullscreen(false);
    try {
      if (document.fullscreenElement) await document.exitFullscreen?.();
    } catch {
      /* ignore */
    }
  }

  async function save() {
    if (locked || running || busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await saveMonitor({ widgets, board });
      setWidgets(Array.isArray(next?.widgets) ? next.widgets : widgets);
      if (next?.board) setBoard(next.board);
      setSaved(true);
      setLocked(true);
      setTimeout(() => setSaved(false), 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function startRun() {
    if (checking || busy) return;
    setError("");
    setChecking(true);
    try {
      const heartbeat = await getHeartbeat();
      const offline = offlineHeartbeatLabels(heartbeat);
      if (offline.length) {
        setRunAlert(offline);
        return;
      }
      const next = await syncMonitorRun(true);
      if (Array.isArray(next?.widgets)) setWidgets(next.widgets);
      setRunning(true);
      setScreenLocked(false);
      await enterFullscreen();
    } catch (err) {
      if (Array.isArray(err.offline) && err.offline.length) {
        setRunAlert(err.offline);
      } else if (Array.isArray(err.failedWindows) && err.failedWindows.length) {
        setError(err.message);
      } else {
        setError(err.message);
      }
    } finally {
      setChecking(false);
    }
  }

  async function stopRun() {
    setError("");
    try {
      await exitFullscreen();
      const next = await syncMonitorRun(false);
      if (Array.isArray(next?.widgets)) {
        setWidgets(next.widgets.map((widget) => ({ ...widget, on: false })));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
      setScreenLocked(false);
    }
  }

  return (
    <section
      ref={pageRef}
      className={
        "page-view monitor-page" +
        (locked ? " is-locked-editor" : "") +
        (fullscreen ? " is-fullscreen" : "") +
        (running ? " is-running-monitor" : "")
      }
    >
      <div className="monitor-toolbar-dock">
      <div className="view-toolbar">
        <div>
          <h1>{t("nav.monitor")}</h1>
          <p className={running || saved || locked ? undefined : "ui-hint"}>
            {running
              ? t("monitor.running")
              : saved
                ? t("common.saved")
                : locked
                  ? t("monitor.locked")
                  : t("monitor.editHint")}
          </p>
        </div>
        <div className="toolbar-actions">
          <JsonTransferButtons
            expectedKind={TRANSFER_KINDS.monitor}
            filenamePrefix="aitech-monitor"
            importDisabled={running}
            buildExport={() => ({
              kind: TRANSFER_KINDS.monitor,
              version: 1,
              exportedAt: new Date().toISOString(),
              board,
              widgets,
            })}
            onImport={async (data) => {
              if (running) return;
              const nextWidgets = Array.isArray(data.widgets) ? data.widgets : [];
              const nextBoard = data.board && typeof data.board === "object" ? data.board : board;
              const next = await saveMonitor({ widgets: nextWidgets, board: nextBoard });
              setWidgets(Array.isArray(next?.widgets) ? next.widgets : nextWidgets);
              if (next?.board) setBoard(next.board);
              setLocked(true);
              setSaved(true);
              setTimeout(() => setSaved(false), 1500);
            }}
            onError={(message) => setError(message)}
          />
          {running ? null : locked ? (
            <button
              className="btn btn-ghost toolbar-icon-btn"
              type="button"
              onClick={() => setLocked(false)}
            >
              <ToolbarIcon src={editIcon} />
              {t("common.edit")}
            </button>
          ) : (
            <button className="btn btn-primary toolbar-icon-btn is-badge" type="button" disabled={busy} onClick={save}>
              <ToolbarIcon src={saveIcon} />
              {busy ? t("common.saving") : t("common.save")}
            </button>
          )}
          {fullscreen ? (
            <button className="btn btn-ghost toolbar-icon-btn" type="button" onClick={exitFullscreen}>
              <ToolbarIcon src={exitFullscreenIcon} />
              {t("monitor.exitFullscreen")}
            </button>
          ) : (
            <button className="btn btn-ghost toolbar-icon-btn is-badge" type="button" onClick={enterFullscreen}>
              <ToolbarIcon src={fullscreenIcon} />
              {t("monitor.fullscreen")}
            </button>
          )}
          {fullscreen || running ? (
            <button
              className={"btn btn-ghost toolbar-icon-btn" + (screenLocked ? "" : " is-badge")}
              type="button"
              onClick={() => setScreenLocked((prev) => !prev)}
            >
              <ToolbarIcon src={screenLocked ? unlockIcon : lockedIcon} />
              {screenLocked ? t("monitor.unlockScreen") : t("monitor.lockScreen")}
            </button>
          ) : null}
          {running ? (
            <button className="btn btn-danger" type="button" onClick={stopRun}>
              {t("monitor.stop")}
            </button>
          ) : locked ? (
            <button
              className="btn btn-primary toolbar-icon-btn is-play"
              type="button"
              disabled={checking}
              onClick={startRun}
            >
              <ToolbarIcon src={playIcon} />
              {checking ? t("monitor.checking") : t("monitor.start")}
            </button>
          ) : null}
        </div>
      </div>
      </div>
      {running ? (
        <p className={"login-error show" + (error ? "" : " is-ok")}>
          {error || t("monitor.runOk")}
        </p>
      ) : error ? (
        <p className="login-error show">{error}</p>
      ) : null}
      <MonitorWorkspace
        widgets={widgets}
        board={board}
        running={running}
        locked={locked}
        fullscreen={fullscreen}
        screenLocked={screenLocked}
        onChange={(next) => {
          if (!locked && !running) setWidgets(next);
        }}
        onBoardChange={(next) => {
          if (!locked && !running) setBoard(next);
        }}
        onStatus={async (id, on) => {
          if (!running) return;
          const gen = (statusGen.current.get(id) || 0) + 1;
          statusGen.current.set(id, gen);
          const latest = () => statusGen.current.get(id) === gen;
          setError("");
          setWidgets((prev) => prev.map((item) => (item.id === id ? { ...item, on } : item)));
          try {
            const data = await setMonitorStatus(id, on);
            if (!latest()) return;
            if (data?.wordlamp?.id) {
              setWidgets((prev) =>
                prev.map((item) =>
                  item.id === data.wordlamp.id && item.kind === "wordlamp"
                    ? { ...item, wordStatus: String(data.wordlamp.wordStatus ?? "0") }
                    : item
                )
              );
            }
          } catch (err) {
            if (err.status === 404 || !latest()) return;
            setWidgets((prev) => prev.map((item) => (item.id === id ? { ...item, on: !on } : item)));
            setError(err.message);
            throw err;
          }
        }}
        onCount={(id, count, on) => {
          if (!running) return;
          setWidgets((prev) =>
            prev.map((item) => (item.id === id ? { ...item, count, lastOn: on, on } : item))
          );
          setMonitorCount(id, count, on).catch((err) => {
            if (err.status === 404 || err.status === 409) return;
            setError(err.message);
          });
        }}
        onError={(message) => setError(message)}
        onCommand={async (widget) => {
          if (!running) return;
          const amrId = widget.amrId || "1";
          setError("");
          try {
            if (widget.kind === "pause") await pauseAmr(amrId);
            else if (widget.kind === "resume") await resumeAmr(amrId);
            else if (widget.kind === "cancel") await cancelTask(amrId);
          } catch (err) {
            setError(err.message);
            throw err;
          }
        }}
      />
      {runAlert ? (
        <div className="confirm-overlay" onClick={() => setRunAlert(null)}>
          <div className="confirm-dialog" onClick={(event) => event.stopPropagation()}>
            <h3>{t("monitor.notReady")}</h3>
            <p>{t("monitor.checkChips")}</p>
            <p>
              {t("monitor.offline", { list: runAlert.join(", ") })}
            </p>
            <div className="confirm-actions">
              <button className="btn btn-primary" type="button" onClick={() => setRunAlert(null)}>
                {t("common.ok")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
