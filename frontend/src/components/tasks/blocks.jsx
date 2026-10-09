import { useEffect, useState } from "react";
import {
  emptyIoState,
  catalogFromDeviceIo,
  emptyMapsFromCatalog,
  mergeIoMaps,
  OPERATION_TYPES,
  RCS_TASK_FIELDS,
  TASK_CHAIN_FIELDS,
  TASK_TEMPLATES,
  applyMapIdToTypePayload,
  buildTypePayload,
  cloneTemplateForm,
  cycleIoState,
  getTaskTemplate,
  isIoChosen,
} from "@aitech/shared";
import { getDeviceIo, listDevices } from "@/services/iotService.js";
import { listMonitorPrograms, listMonitorOperators } from "@/services/monitorService.js";
import { getMapVertexCodes } from "@/services/mapService.js";
import { usePrefs } from "@/hooks/usePrefs.js";
import { useSite } from "@/hooks/useSite.js";

const FIELD_LABEL_KEYS = {
  areaId: "field.area",
  amrId: "field.amr",
  isReturn: "field.return",
  priority: "field.priority",
  taskType: "field.taskType",
  mapId: "field.map",
  endPointCode: "field.dest",
};

function RemoveButton({ id }) {
  const { t } = usePrefs();
  return (
    <button className="block-remove" type="button" data-remove={id} aria-label={t("common.delete")}>
      ×
    </button>
  );
}

function toggleCollapsed(block, onChange) {
  onChange({
    ...block,
    payload: { ...block.payload, collapsed: !block.payload?.collapsed },
  });
}

function FoldHeader({ block, onChange, title, summary }) {
  const { t } = usePrefs();
  const collapsed = Boolean(block.payload?.collapsed);
  return (
    <header className="fold-head">
      <button
        type="button"
        className="fold-toggle"
        aria-expanded={!collapsed}
        title={collapsed ? t("block.expand") : t("block.collapse")}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => toggleCollapsed(block, onChange)}
      >
        <span className={"fold-chevron" + (collapsed ? " is-collapsed" : "")} aria-hidden="true" />
        <span>{title}</span>
      </button>
      {collapsed ? <span className="fold-summary">{summary}</span> : null}
      <RemoveButton id={block.id} />
    </header>
  );
}

function EndPointCodeSelect({ mapId, value, onChange }) {
  const { t } = usePrefs();
  const [codes, setCodes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const validMapId = Number.isInteger(Number(mapId)) && Number(mapId) > 0;

  useEffect(() => {
    if (!validMapId) {
      setCodes([]);
      setError("");
      setLoading(false);
      return;
    }

    let alive = true;
    setLoading(true);
    setError("");
    getMapVertexCodes(mapId)
      .then((list) => {
        if (!alive) return;
        setCodes(list);
      })
      .catch((err) => {
        if (!alive) return;
        setCodes([]);
        setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [mapId, validMapId]);

  const options = [...codes];
  if (value && !options.includes(value)) options.unshift(value);

  let placeholder = t("type.pickDest");
  if (!validMapId) placeholder = t("type.needMap");
  else if (loading) placeholder = t("type.loadingPoints");
  else if (error) placeholder = t("type.loadFail");
  else if (codes.length === 0) placeholder = t("type.noPoints");

  return (
    <>
      <select
        value={value || ""}
        disabled={!validMapId || loading}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((code) => (
          <option key={code} value={code}>
            {code}
          </option>
        ))}
      </select>
      {error ? <small className="type-field-hint">{error}</small> : null}
    </>
  );
}

function FieldInput({ field, value, mapId, onChange }) {
  if (field.type === "taskType") {
    return (
      <select value={value || "O0"} onChange={(event) => onChange(event.target.value)}>
        {OPERATION_TYPES.map((item) => (
          <option key={item.code} value={item.code}>
            {item.code} — {item.label}
          </option>
        ))}
      </select>
    );
  }

  if (field.type === "endPointCode") {
    return <EndPointCodeSelect mapId={mapId} value={value} onChange={onChange} />;
  }

  return (
    <input
      type={field.type === "number" ? "number" : "text"}
      value={value ?? ""}
      onChange={(event) => {
        const next = event.target.value;
        if (field.type === "number") {
          onChange(next === "" ? "" : Number(next));
          return;
        }
        onChange(next);
      }}
      placeholder={field.label}
    />
  );
}

export function MainBlock({ block, onChange }) {
  const { t } = usePrefs();
  const title = block.payload.title || "";
  const shown = !title || title === "โปรแกรมหลัก" || title === "Main program" ? t("block.defaultMain") : title;
  return (
    <div className="prog-block kind-main">
      <header>
        <span>Main</span>
        <RemoveButton id={block.id} />
      </header>
      <input
        value={shown}
        onChange={(event) => onChange({ ...block, payload: { ...block.payload, title: event.target.value } })}
        placeholder={t("block.mainPh")}
        draggable={false}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      />
    </div>
  );
}

export function TaskBlock({ block, onChange }) {
  const { t } = usePrefs();
  const collapsed = Boolean(block.payload?.collapsed);
  const name = block.payload.name || "";
  const shown = !name || name === "Task ใหม่" || name === "New task" ? t("block.defaultTask") : name;
  return (
    <div className={"prog-block kind-task" + (collapsed ? " is-collapsed" : "")}>
      <FoldHeader
        block={block}
        onChange={onChange}
        title="Task"
        summary={block.payload.name || "Task"}
      />
      {collapsed ? null : (
        <input
          className="task-name-input"
          value={shown}
          draggable={false}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onChange={(event) => onChange({ ...block, payload: { ...block.payload, name: event.target.value } })}
          placeholder={t("block.taskPh")}
        />
      )}
    </div>
  );
}

function NamedHolderBlock({ block, onChange, title, placeholder }) {
  const collapsed = Boolean(block.payload?.collapsed);
  return (
    <div className={`prog-block kind-${block.kind}` + (collapsed ? " is-collapsed" : "")}>
      <FoldHeader
        block={block}
        onChange={onChange}
        title={title}
        summary={block.payload.name || title}
      />
      {collapsed ? null : (
        <input
          className="task-name-input"
          value={block.payload.name || ""}
          draggable={false}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onChange={(event) => onChange({ ...block, payload: { ...block.payload, name: event.target.value } })}
          placeholder={placeholder}
        />
      )}
    </div>
  );
}

export function SetBlock({ block, onChange }) {
  const { t } = usePrefs();
  return <NamedHolderBlock block={block} onChange={onChange} title="Set" placeholder={t("block.setPh")} />;
}

export function WaitBlock({ block, onChange }) {
  const { t } = usePrefs();
  return <NamedHolderBlock block={block} onChange={onChange} title="Wait" placeholder={t("block.waitPh")} />;
}

export function ConditionBlock({ block }) {
  const { t } = usePrefs();
  return (
    <div className="prog-block kind-condition">
      <header>
        <span>Condition</span>
        <RemoveButton id={block.id} />
      </header>
      <div className="condition-op">
        <span>{t("block.conditionOp")}</span>
        <strong>OR</strong>
      </div>
    </div>
  );
}

export function CountBlock({ block, onChange }) {
  const { t } = usePrefs();
  const [programs, setPrograms] = useState([]);
  const [loadError, setLoadError] = useState("");
  const payload = block.payload || {};

  useEffect(() => {
    let alive = true;
    listMonitorPrograms()
      .then((data) => {
        if (!alive) return;
        setPrograms(Array.isArray(data?.programs) ? data.programs : []);
      })
      .catch((err) => {
        if (!alive) return;
        setLoadError(err.message);
        setPrograms([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const options = [...programs];
  if (payload.programId && !options.some((item) => item.id === payload.programId)) {
    options.unshift({
      id: payload.programId,
      name: payload.programName || payload.programId,
    });
  }

  return (
    <div className="prog-block kind-count">
      <header>
        <span>Count</span>
        <RemoveButton id={block.id} />
      </header>
      <select
        value={payload.programId || ""}
        draggable={false}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onChange={(event) => {
          const programId = event.target.value;
          const row = options.find((item) => item.id === programId);
          onChange({
            ...block,
            payload: {
              programId,
              programName: row?.name || "",
            },
          });
        }}
      >
        <option value="">{options.length ? t("block.countPick") : t("block.countEmpty")}</option>
        {options.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
      {loadError ? <p className="io-device-error">{loadError}</p> : null}
    </div>
  );
}

export function WordLampBlock({ block, onChange }) {
  const { t } = usePrefs();
  const [operators, setOperators] = useState([]);
  const [loadError, setLoadError] = useState("");
  const payload = block.payload || {};

  useEffect(() => {
    let alive = true;
    listMonitorOperators("wordlamp")
      .then((data) => {
        if (!alive) return;
        setOperators(Array.isArray(data?.operators) ? data.operators : []);
      })
      .catch((err) => {
        if (!alive) return;
        setLoadError(err.message);
        setOperators([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const options = [...operators];
  if (payload.itemId && !options.some((item) => (item.id || item.item_id) === payload.itemId)) {
    options.unshift({
      id: payload.itemId,
      item_id: payload.itemId,
      name: payload.name || payload.itemId,
    });
  }

  const nameCounts = options.reduce((map, item) => {
    const name = String(item.name || "").trim();
    if (!name) return map;
    map.set(name, (map.get(name) || 0) + 1);
    return map;
  }, new Map());

  return (
    <div className="prog-block kind-wordlamp">
      <header>
        <span>Word lamp</span>
        <RemoveButton id={block.id} />
      </header>
      <select
        value={payload.itemId || ""}
        draggable={false}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onChange={(event) => {
          const itemId = event.target.value;
          const row = options.find((item) => (item.id || item.item_id) === itemId);
          onChange({
            ...block,
            payload: {
              ...payload,
              itemId,
              name: row?.name || "",
            },
          });
        }}
      >
        <option value="">{options.length ? t("block.wordlampPick") : t("block.wordlampEmpty")}</option>
        {options.map((item) => {
          const id = item.id || item.item_id;
          const name = String(item.name || "").trim() || id;
          const label = nameCounts.get(name) > 1 ? `${name} (${id})` : name;
          return (
            <option key={id} value={id}>
              {label}
            </option>
          );
        })}
      </select>
      <div className="type-details">
        <label className="type-field">
          <span>{t("block.wordlampValue")}</span>
          <input
            value={payload.value || ""}
            draggable={false}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onChange={(event) =>
              onChange({
                ...block,
                payload: { ...payload, value: event.target.value },
              })
            }
            placeholder={t("block.wordlampValuePh")}
          />
        </label>
      </div>
      {loadError ? <p className="io-device-error">{loadError}</p> : null}
    </div>
  );
}

export function PositionBlock({ block, onChange }) {
  const { t } = usePrefs();
  return (
    <div className="prog-block kind-position">
      <header>
        <span>Position</span>
        <RemoveButton id={block.id} />
      </header>
      <input
        value={block.payload.value || ""}
        onChange={(event) => onChange({ ...block, payload: { value: event.target.value } })}
        placeholder={t("block.pointPh")}
      />
    </div>
  );
}

export function TypeBlock({ block, onChange }) {
  const { t } = usePrefs();
  const { mapId: settingsMapId, mapReady } = useSite();
  const templateId = block.payload.templateId || "";
  const template = templateId ? TASK_TEMPLATES.find((item) => item.id === templateId) : null;
  const taskChain = block.payload.taskChain || {};
  const tasks = block.payload.tasks || [];

  useEffect(() => {
    if (!mapReady || !template) return;
    const nextPayload = applyMapIdToTypePayload(block.payload, settingsMapId);
    if (nextPayload === block.payload) return;
    onChange({ ...block, payload: buildTypePayload(template, nextPayload, settingsMapId) });
  }, [mapReady, settingsMapId, templateId]);

  function selectTemplate(id) {
    if (!id) {
      onChange({ ...block, payload: { code: "O0" } });
      return;
    }
    const next = getTaskTemplate(id);
    onChange({
      ...block,
      payload: buildTypePayload(next, cloneTemplateForm(next, settingsMapId), settingsMapId),
    });
  }

  function setChain(key, value) {
    onChange({
      ...block,
      payload: buildTypePayload(template, {
        taskChain: { ...taskChain, [key]: value },
        tasks,
      }),
    });
  }

  function setTask(index, key, value) {
    onChange({
      ...block,
      payload: buildTypePayload(template, {
        taskChain,
        tasks: tasks.map((task, i) => (i === index ? { ...task, [key]: value } : task)),
      }),
    });
  }

  return (
    <div className="prog-block kind-type">
      <header>
        <span>Type</span>
        <RemoveButton id={block.id} />
      </header>
      <select
        value={templateId}
        onChange={(event) => selectTemplate(event.target.value)}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <option value="">{t("type.selectTask")}</option>
        {TASK_TEMPLATES.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label}
          </option>
        ))}
      </select>

      {template ? (
        <div className="type-details" onPointerDown={(event) => event.stopPropagation()}>
          <div className="type-detail-group">
            <h4>{t("field.chain")}</h4>
            {TASK_CHAIN_FIELDS.filter((field) => template.chainFields.includes(field.key)).map((field) => (
              <label key={field.key} className="type-field">
                <span>{t(FIELD_LABEL_KEYS[field.key] || field.label)}</span>
                <FieldInput
                  field={field}
                  value={taskChain[field.key]}
                  onChange={(value) => setChain(field.key, value)}
                />
              </label>
            ))}
          </div>

          {tasks.map((task, index) => (
            <div key={`${templateId}-${index}`} className="type-detail-group">
              <h4>
                {template.taskNames?.[index]
                  ? t("field.step", { n: index + 1, name: template.taskNames[index] })
                  : t("field.stepOnly", { n: index + 1 })}
              </h4>
              {RCS_TASK_FIELDS.map((field) => (
                <label key={field.key} className="type-field">
                  <span>{t(FIELD_LABEL_KEYS[field.key] || field.label)}</span>
                  <FieldInput
                    field={field}
                    value={task[field.key]}
                    mapId={task.mapId}
                    onChange={(value) => setTask(index, field.key, value)}
                  />
                </label>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function IoChip({ item, value, onCycle }) {
  const chosen = isIoChosen(value);
  const on = value === true;
  const off = value === false;
  return (
    <button
      type="button"
      className={"io-chip" + (on ? " on" : "") + (off ? " off" : "") + (!chosen ? " idle" : "")}
      onClick={() => onCycle(item.id)}
    >
      <b>{item.id}</b>
      <small>
        {item.label}
        {chosen ? ` · ${on ? "ON" : "OFF"}` : ""}
      </small>
    </button>
  );
}

export function IoBlock({ block, onChange, hideRemove = false, title = "IOT IO", inputOnly = false }) {
  const { t } = usePrefs();
  const payload = { ...emptyIoState(), ...(block.payload || {}) };
  const [adding, setAdding] = useState(false);
  const [devices, setDevices] = useState([]);
  const [catalog, setCatalog] = useState({ inputs: [], outputs: [] });
  const [ioReady, setIoReady] = useState(!payload.deviceId);
  const [loadError, setLoadError] = useState("");
  const side = inputOnly
    ? "inputs"
    : payload.side === "outputs"
      ? "outputs"
      : payload.side === "inputs"
        ? "inputs"
        : "";
  const pinCatalog = side === "outputs" ? catalog.outputs : catalog.inputs;
  const values = side ? payload[side] || {} : {};
  const chosen = pinCatalog.filter((item) => isIoChosen(values[item.id]));
  const showAll = Boolean(side) && (adding || chosen.length === 0);
  const visible = showAll ? pinCatalog : chosen;

  useEffect(() => {
    if (!inputOnly || payload.side === "inputs") return;
    onChange({
      ...block,
      payload: { ...payload, side: "inputs", outputs: {} },
    });
  }, [inputOnly, payload.side]);

  useEffect(() => {
    let alive = true;
    listDevices()
      .then((rows) => {
        if (alive) setDevices(rows);
      })
      .catch((err) => {
        if (alive) setLoadError(err.message);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!payload.deviceId) {
      setCatalog({ inputs: [], outputs: [] });
      setIoReady(true);
      return;
    }
    let alive = true;
    setIoReady(false);
    getDeviceIo(payload.deviceId)
      .then((data) => {
        if (!alive) return;
        const nextCatalog = catalogFromDeviceIo(data);
        setCatalog(nextCatalog);
        const maps = emptyMapsFromCatalog(nextCatalog);
        const nextInputs = mergeIoMaps(maps.inputs, payload.inputs);
        const nextOutputs = inputOnly ? {} : mergeIoMaps(maps.outputs, payload.outputs);
        const sameIn = Object.keys(nextInputs).join() === Object.keys(payload.inputs || {}).join();
        const sameOut = inputOnly
          ? true
          : Object.keys(nextOutputs).join() === Object.keys(payload.outputs || {}).join();
        if (!sameIn || !sameOut || (inputOnly && payload.side !== "inputs")) {
          onChange({
            ...block,
            payload: {
              ...payload,
              ...(inputOnly ? { side: "inputs", outputs: {} } : {}),
              inputs: nextInputs,
              outputs: nextOutputs,
            },
          });
        }
        setIoReady(true);
      })
      .catch((err) => {
        if (!alive) return;
        setLoadError(err.message);
        setIoReady(true);
      });
    return () => {
      alive = false;
    };
  }, [payload.deviceId]);

  function selectDevice(id) {
    const device = devices.find((item) => item.id === id);
    onChange({
      ...block,
      payload: {
        ...emptyIoState(),
        deviceId: device?.id || "",
        deviceName: device?.name || "",
        deviceIp: device?.ip || "",
        ...(inputOnly ? { side: "inputs" } : {}),
      },
    });
    setAdding(false);
    setCatalog({ inputs: [], outputs: [] });
  }

  function setSide(next) {
    onChange({ ...block, payload: { ...payload, side: next } });
    setAdding(false);
  }

  function cycle(id) {
    const nextValue = cycleIoState(values[id]);
    onChange({
      ...block,
      payload: {
        ...payload,
        [side]: { ...values, [id]: nextValue },
      },
    });
    if (nextValue != null) setAdding(false);
  }

  return (
    <div className="prog-block kind-io">
      {hideRemove ? null : (
        <header>
          <span>{title}</span>
          <RemoveButton id={block.id} />
        </header>
      )}
      <select
        className="io-device-select"
        value={payload.deviceId}
        draggable={false}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onChange={(event) => selectDevice(event.target.value)}
      >
        <option value="">{t("block.pickDevice")}</option>
        {payload.deviceId && !devices.some((device) => device.id === payload.deviceId) ? (
          <option value={payload.deviceId}>
            {payload.deviceName || payload.deviceId} · {payload.deviceIp}
          </option>
        ) : null}
        {devices.map((device) => (
          <option key={device.id} value={device.id}>
            {device.name} · {device.ip}
          </option>
        ))}
      </select>
      {loadError ? <p className="io-device-error">{loadError}</p> : null}

      {payload.deviceId && !inputOnly ? (
        <select
          className="io-side-select"
          value={side}
          draggable={false}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onChange={(event) => setSide(event.target.value)}
        >
          <option value="">{t("block.pickSide")}</option>
          <option value="inputs">INPUT</option>
          <option value="outputs">OUTPUT</option>
        </select>
      ) : null}

      {payload.deviceId && side ? (
        <div className="io-col">
          <h4>{side === "outputs" ? "OUTPUT" : "INPUT"}</h4>
          {!ioReady ? <p className="io-device-hint">{t("block.loadingIo")}</p> : null}
          {ioReady && visible.length === 0 ? (
            <p className="io-device-hint">{t("block.noSide", { side: side === "outputs" ? "output" : "input" })}</p>
          ) : null}
          {visible.map((item) => (
            <IoChip key={item.id} item={item} value={values[item.id]} onCycle={cycle} />
          ))}
          {chosen.length > 0 && !adding ? (
            <button className="io-add" type="button" onClick={() => setAdding(true)}>
              {t("block.pickOtherIo")}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function BlockView({ block, onChange }) {
  if (block.kind === "main") return <MainBlock block={block} onChange={onChange} />;
  if (block.kind === "task") return <TaskBlock block={block} onChange={onChange} />;
  if (block.kind === "set") return <SetBlock block={block} onChange={onChange} />;
  if (block.kind === "wait") return <WaitBlock block={block} onChange={onChange} />;
  if (block.kind === "condition") return <ConditionBlock block={block} onChange={onChange} />;
  if (block.kind === "count") return <CountBlock block={block} onChange={onChange} />;
  if (block.kind === "wordlamp") return <WordLampBlock block={block} onChange={onChange} />;
  if (block.kind === "position") return <PositionBlock block={block} onChange={onChange} />;
  if (block.kind === "type") return <TypeBlock block={block} onChange={onChange} />;
  return <IoBlock block={block} onChange={onChange} />;
}
