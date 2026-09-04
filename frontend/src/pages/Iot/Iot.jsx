import { useEffect, useRef, useState } from "react";
import { createDevice, deleteDevice, getDeviceIo, listConfigs, listDevices, saveDeviceIo, updateDevice } from "@/services/iotService.js";
import { startPoll } from "@/utils/poll.js";
import { usePrefs } from "@/hooks/usePrefs.js";

const EMPTY = {
  id: "",
  ip: "",
  port: 28899,
  slave_id: 17,
};

const DEVICE_PAGE_SIZE = 2;

function padIo(items, size = 8) {
  const list = Array.isArray(items) ? items : [];
  return Array.from({ length: Math.max(size, list.length) }, (_, i) => list[i] || { index: i + 1, name: "", empty: true });
}

export function Iot() {
  const { t } = usePrefs();
  const [devices, setDevices] = useState([]);
  const [configs, setConfigs] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState("");
  const [idError, setIdError] = useState("");
  const [message, setMessage] = useState(null);
  const [ioEditor, setIoEditor] = useState(null);
  const [ioSaving, setIoSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [devicePage, setDevicePage] = useState(1);
  const idInputRef = useRef(null);

  async function refresh() {
    const [dataRows, configRows] = await Promise.all([listDevices(), listConfigs()]);
    setDevices(dataRows);
    setConfigs(configRows);
  }

  useEffect(() => {
    let alive = true;
    let first = true;
    const stop = startPoll(async () => {
      try {
        await refresh();
        first = false;
      } catch (err) {
        if (alive && first) setMessage({ ok: false, text: err.message });
      }
    }, 4000);
    return () => {
      alive = false;
      stop();
    };
  }, []);

  useEffect(() => {
    const pages = Math.max(1, Math.ceil(devices.length / DEVICE_PAGE_SIZE));
    setDevicePage((page) => Math.min(page, pages));
  }, [devices.length]);

  function setField(name, value) {
    if (name === "id") setIdError("");
    setForm((current) => ({ ...current, [name]: value }));
  }

  function markDuplicateId(text) {
    setIdError(text || t("iot.idUsed"));
    setMessage({ ok: false, text: text || t("iot.idUsedFix") });
    requestAnimationFrame(() => {
      idInputRef.current?.focus();
      idInputRef.current?.select();
    });
  }

  async function onSubmit(event) {
    event.preventDefault();
    const id = String(form.id || "").trim();
    if (!id) {
      markDuplicateId(t("iot.idRequired"));
      return;
    }

    const payload = {
      id,
      ip: String(form.ip || "").trim(),
      port: Number(form.port) || 502,
      slave_id: Number(form.slave_id) || 17,
    };

    try {
      if (editingId) {
        await updateDevice(editingId, payload);
      } else {
        await createDevice(payload);
      }
      await refresh();
      setForm(EMPTY);
      setEditingId("");
      setIdError("");
      setMessage({ ok: true, text: t("iot.savedDevice", { id: payload.id }) });
    } catch (err) {
      if (err.field === "id" || err.status === 409) {
        markDuplicateId(err.message);
        return;
      }
      setMessage({ ok: false, text: err.message });
    }
  }

  async function openIoEditor(device) {
    try {
      const data = await getDeviceIo(device.id);
      setIoEditor({
        device: data.device,
        inputs: data.inputs.map((item) => ({ ...item })),
        outputs: data.outputs.map((item) => ({ ...item })),
      });
      setMessage(null);
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    }
  }

  function setIoName(side, index, name) {
    setIoEditor((current) => {
      if (!current) return current;
      return {
        ...current,
        [side]: current[side].map((item) => (item.index === index ? { ...item, name } : item)),
      };
    });
  }

  async function saveIoEditor() {
    if (!ioEditor) return;
    setIoSaving(true);
    try {
      await saveDeviceIo(ioEditor.device.id, {
        inputs: ioEditor.inputs,
        outputs: ioEditor.outputs,
      });
      setIoEditor(null);
      await refresh();
      setMessage({ ok: true, text: t("iot.savedIo", { name: ioEditor.device.name }) });
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    } finally {
      setIoSaving(false);
    }
  }

  const devicePageCount = Math.max(1, Math.ceil(devices.length / DEVICE_PAGE_SIZE));
  const safeDevicePage = Math.min(devicePage, devicePageCount);
  const pagedDevices = devices.slice(
    (safeDevicePage - 1) * DEVICE_PAGE_SIZE,
    safeDevicePage * DEVICE_PAGE_SIZE
  );

  return (
    <section className="page-view">
      <div className="view-toolbar">
        <div>
          <h1>{t("iot.title")}</h1>
          <p>{t("iot.lead")}</p>
        </div>
      </div>
      <div className="iot-layout">
        <form className="iot-form" onSubmit={onSubmit} noValidate>
          <h2 className="section-title">{t("iot.connTitle")}</h2>
          <p className="section-help">{t("iot.connHelp")}</p>
          <div className="form-grid">
            <div className="field-row">
              <div className={"field" + (idError ? " is-invalid" : "")}>
                <label htmlFor="device-id">id</label>
                <input
                  id="device-id"
                  ref={idInputRef}
                  value={form.id}
                  onChange={(e) => setField("id", e.target.value)}
                  required
                  autoComplete="off"
                  placeholder={t("iot.placeholder")}
                  aria-invalid={idError ? "true" : "false"}
                />
                {idError ? <span className="field-error">{idError}</span> : null}
              </div>
              <div className="field">
                <label htmlFor="device-ip">IP</label>
                <input
                  id="device-ip"
                  value={form.ip}
                  onChange={(e) => setField("ip", e.target.value)}
                  required
                  placeholder="192.168.1.50"
                />
              </div>
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="device-port">Port</label>
                <input
                  id="device-port"
                  type="number"
                  min="1"
                  max="65535"
                  value={form.port}
                  onChange={(e) => setField("port", Number(e.target.value))}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="device-slave-id">slave_id</label>
                <input
                  id="device-slave-id"
                  type="number"
                  min="0"
                  max="255"
                  value={form.slave_id}
                  onChange={(e) => setField("slave_id", Number(e.target.value))}
                  required
                />
              </div>
            </div>
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" type="submit">
              {t("iot.saveDevice")}
            </button>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => {
                setForm(EMPTY);
                setEditingId("");
                setIdError("");
                setMessage(null);
              }}
            >
              {t("iot.clear")}
            </button>
          </div>
          {message ? <div className={"conn-result show " + (message.ok ? "ok" : "fail")}>{message.text}</div> : null}

          <div className="iot-config-section">
            <h3 className="iot-config-title">{t("iot.addedTitle")}</h3>
            <p className="section-help">{t("iot.addedHelp")}</p>
            {configs.length === 0 ? (
              <div className="empty-list">{t("iot.empty")}</div>
            ) : (
              <div className="iot-config-grid">
                {configs.map((item) => (
                  <article className="iot-config-box" key={item.id}>
                    <header>
                      <div>
                        <h3>{item.id}</h3>
                        <span
                          className={"iot-conn-status " + (item.connected ? "is-connect" : "is-disconnect")}
                          title={item.error || undefined}
                        >
                          {item.connected ? "connect" : "disconnect"}
                        </span>
                      </div>
                      <button
                        className="btn btn-danger"
                        type="button"
                        onClick={() => setPendingDelete(item)}
                      >
                        {t("common.delete")}
                      </button>
                    </header>
                    <dl className="iot-config-meta">
                      <div>
                        <dt>IP</dt>
                        <dd>{item.ip}</dd>
                      </div>
                      <div>
                        <dt>Port</dt>
                        <dd>{item.port}</dd>
                      </div>
                      <div>
                        <dt>slave_id</dt>
                        <dd>{item.slave_id}</dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            )}
          </div>
        </form>

        <aside className="iot-list">
          <h2 className="section-title">{t("iot.ioTitle")}</h2>
          <p className="section-help">{t("iot.ioHelp")}</p>
          {devices.length === 0 ? (
            <div className="empty-list">{t("iot.empty")}</div>
          ) : (
            <>
              <div className="iot-list-cards">
                {pagedDevices.map((device) => (
                  <article className="device-card" key={device.id}>
                    <header>
                      <div>
                        <h3>{device.name}</h3>
                        <div className="device-meta">{device.ip}</div>
                      </div>
                      <div className="device-tags">
                        <span className="tag">DI {device.di_count}</span>
                        <span className="tag">DO {device.do_count}</span>
                      </div>
                    </header>
                    <div className="device-io-board" aria-label={t("iot.ioList")}>
                      <div className="device-io-row">
                        {padIo(device.inputs).map((item) => (
                          <span
                            key={`in-${item.index}`}
                            className={"device-io-block is-di" + (item.empty ? " is-empty" : "")}
                            title={item.empty ? `DI${item.index}` : `DI${item.index} · ${item.name}`}
                          >
                            <b>DI{item.index}</b>
                            <small>{item.empty ? "—" : item.name}</small>
                          </span>
                        ))}
                      </div>
                      <div className="device-io-row">
                        {padIo(device.outputs).map((item) => (
                          <span
                            key={`out-${item.index}`}
                            className={"device-io-block is-do" + (item.empty ? " is-empty" : "")}
                            title={item.empty ? `DO${item.index}` : `DO${item.index} · ${item.name}`}
                          >
                            <b>DO{item.index}</b>
                            <small>{item.empty ? "—" : item.name}</small>
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="device-actions">
                      <button className="btn btn-ghost" type="button" onClick={() => openIoEditor(device)}>
                        {t("common.edit")}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              <nav className="iot-pager" aria-label={t("iot.pager")}>
                <button type="button" disabled={safeDevicePage <= 1} onClick={() => setDevicePage(safeDevicePage - 1)}>
                  Previous
                </button>
                {Array.from({ length: devicePageCount }, (_, i) => i + 1).map((page) => (
                  <button
                    key={page}
                    type="button"
                    className={"iot-pager-page" + (page === safeDevicePage ? " is-active" : "")}
                    aria-current={page === safeDevicePage ? "page" : undefined}
                    onClick={() => setDevicePage(page)}
                  >
                    {page}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={safeDevicePage >= devicePageCount}
                  onClick={() => setDevicePage(safeDevicePage + 1)}
                >
                  Next
                </button>
              </nav>
            </>
          )}
        </aside>
      </div>

      {pendingDelete ? (
        <div className="confirm-overlay" onClick={() => !deleting && setPendingDelete(null)}>
          <div className="confirm-dialog" onClick={(event) => event.stopPropagation()}>
            <h3>{t("iot.deleteTitle")}</h3>
            <p>
              {t("iot.deleteAsk", { id: pendingDelete.id })}
            </p>
            <div className="confirm-actions">
              <button className="btn btn-ghost" type="button" disabled={deleting} onClick={() => setPendingDelete(null)}>
                {t("common.cancel")}
              </button>
              <button
                className="btn btn-danger"
                type="button"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  try {
                    await deleteDevice(pendingDelete.id);
                    if (editingId === pendingDelete.id || form.id === pendingDelete.id) {
                      setForm(EMPTY);
                      setEditingId("");
                    }
                    setPendingDelete(null);
                    await refresh();
                    setMessage({ ok: true, text: t("iot.deleted", { id: pendingDelete.id }) });
                  } catch (err) {
                    setMessage({ ok: false, text: err.message });
                    setPendingDelete(null);
                  } finally {
                    setDeleting(false);
                  }
                }}
              >
                {deleting ? t("common.deleting") : t("common.delete")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {ioEditor ? (
        <div className="confirm-overlay" onClick={() => !ioSaving && setIoEditor(null)}>
          <div
            className="confirm-dialog io-editor-dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <h3>{t("iot.editIo", { name: ioEditor.device.name })}</h3>
            <p>
              {ioEditor.device.ip} · Input {ioEditor.device.di_count} · Output {ioEditor.device.do_count}
            </p>
            <div className="io-editor-grid">
              <section>
                <h4>Input (DI)</h4>
                {ioEditor.inputs.length === 0 ? (
                  <div className="empty-list">{t("iot.noInput")}</div>
                ) : (
                  ioEditor.inputs.map((item) => (
                    <div className="field io-name-field" key={`in-${item.index}`}>
                      <label htmlFor={`io-in-${item.index}`}>DI{item.index}</label>
                      <input
                        id={`io-in-${item.index}`}
                        value={item.name}
                        onChange={(event) => setIoName("inputs", item.index, event.target.value)}
                      />
                    </div>
                  ))
                )}
              </section>
              <section>
                <h4>Output (DO)</h4>
                {ioEditor.outputs.length === 0 ? (
                  <div className="empty-list">{t("iot.noOutput")}</div>
                ) : (
                  ioEditor.outputs.map((item) => (
                    <div className="field io-name-field" key={`out-${item.index}`}>
                      <label htmlFor={`io-out-${item.index}`}>DO{item.index}</label>
                      <input
                        id={`io-out-${item.index}`}
                        value={item.name}
                        onChange={(event) => setIoName("outputs", item.index, event.target.value)}
                      />
                    </div>
                  ))
                )}
              </section>
            </div>
            <div className="confirm-actions">
              <button className="btn btn-ghost" type="button" disabled={ioSaving} onClick={() => setIoEditor(null)}>
                {t("common.cancel")}
              </button>
              <button className="btn btn-primary" type="button" disabled={ioSaving} onClick={saveIoEditor}>
                {ioSaving ? t("common.saving") : t("iot.saveIo")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
