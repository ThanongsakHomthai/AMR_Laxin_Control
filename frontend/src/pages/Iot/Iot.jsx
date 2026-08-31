import { useEffect, useRef, useState } from "react";
import { createDevice, getDeviceIo, listDevices, saveDeviceIo, updateDevice } from "@/services/iotService.js";

const EMPTY = {
  id: "",
  ip: "",
  port: 502,
  slave_id: 17,
};

function padIo(items, size = 8) {
  const list = Array.isArray(items) ? items : [];
  return Array.from({ length: Math.max(size, list.length) }, (_, i) => list[i] || { index: i + 1, name: "", empty: true });
}

export function Iot() {
  const [devices, setDevices] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState("");
  const [idError, setIdError] = useState("");
  const [message, setMessage] = useState(null);
  const [ioEditor, setIoEditor] = useState(null);
  const [ioSaving, setIoSaving] = useState(false);
  const idInputRef = useRef(null);

  async function refresh() {
    const rows = await listDevices();
    setDevices(rows);
  }

  useEffect(() => {
    refresh().catch((err) => setMessage({ ok: false, text: err.message }));
  }, []);

  function setField(name, value) {
    if (name === "id") setIdError("");
    setForm((current) => ({ ...current, [name]: value }));
  }

  function markDuplicateId(text) {
    setIdError(text || "id นี้ถูกใช้แล้ว");
    setMessage({ ok: false, text: text || "id นี้ถูกใช้แล้ว กรุณาแก้ไขที่ช่อง id" });
    requestAnimationFrame(() => {
      idInputRef.current?.focus();
      idInputRef.current?.select();
    });
  }

  async function onSubmit(event) {
    event.preventDefault();
    const id = String(form.id || "").trim();
    if (!id) {
      markDuplicateId("กรอก id");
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
      setMessage({ ok: true, text: `บันทึกอุปกรณ์ ${payload.id} แล้ว` });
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
      setMessage({ ok: true, text: `บันทึกชื่อ IO ของ ${ioEditor.device.name} แล้ว` });
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    } finally {
      setIoSaving(false);
    }
  }

  return (
    <section className="page-view">
      <div className="view-toolbar">
        <div>
          <h1>เพิ่มข้อมูลอุปกรณ์ IoT</h1>
          <p>กรอก id, IP, Port และ slave_id แล้วบันทึกลงฐานข้อมูล</p>
        </div>
      </div>
      <div className="iot-layout">
        <form className="iot-form" onSubmit={onSubmit} noValidate>
          <h2 className="section-title">รายละเอียดการเชื่อมต่อ</h2>
          <p className="section-help">บันทึกแล้วตรวจ id ซ้ำก่อนเก็บลงตาราง amr_iot_config</p>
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
                  placeholder="เช่น PLC-01"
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
              บันทึกอุปกรณ์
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
              ล้างฟอร์ม
            </button>
          </div>
          {message ? <div className={"conn-result show " + (message.ok ? "ok" : "fail")}>{message.text}</div> : null}
        </form>

        <aside className="iot-list">
          <h2 className="section-title">อุปกรณ์ที่บันทึกไว้</h2>
          <p className="section-help">ข้อมูลจาก amr_iot_data · ซิงก์จาก con_iot_data · แก้ไขเพื่อตั้งชื่อ IO</p>
          {devices.length === 0 ? (
            <div className="empty-list">ยังไม่มีอุปกรณ์จาก con_iot_data</div>
          ) : (
            devices.map((device) => (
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
                <div className="device-io-board" aria-label="รายการ IO">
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
                    แก้ไข
                  </button>
                </div>
              </article>
            ))
          )}
        </aside>
      </div>

      {ioEditor ? (
        <div className="confirm-overlay" onClick={() => !ioSaving && setIoEditor(null)}>
          <div
            className="confirm-dialog io-editor-dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <h3>แก้ไขชื่อ IO · {ioEditor.device.name}</h3>
            <p>
              {ioEditor.device.ip} · Input {ioEditor.device.di_count} · Output {ioEditor.device.do_count}
            </p>
            <div className="io-editor-grid">
              <section>
                <h4>Input (DI)</h4>
                {ioEditor.inputs.length === 0 ? (
                  <div className="empty-list">ไม่มี input</div>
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
                  <div className="empty-list">ไม่มี output</div>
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
                ยกเลิก
              </button>
              <button className="btn btn-primary" type="button" disabled={ioSaving} onClick={saveIoEditor}>
                {ioSaving ? "กำลังบันทึก..." : "บันทึกชื่อ IO"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
