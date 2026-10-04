import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import { MONITOR_MAP_ID } from "@/constants/config.js";
import { getPublicSettings } from "@/services/settingsService.js";

export const SiteContext = createContext(null);

const DEFAULT_TITLE = "aitech";

function parseMapId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : MONITOR_MAP_ID;
}

export function SiteProvider({ children }) {
  const [siteTitle, setSiteTitle] = useState(DEFAULT_TITLE);
  const [mapId, setMapIdState] = useState(MONITOR_MAP_ID);
  const [mapReady, setMapReady] = useState(false);

  const reloadSiteTitle = useCallback(async () => {
    try {
      const data = await getPublicSettings();
      const next = String(data?.site_title || "").trim().slice(0, 32) || DEFAULT_TITLE;
      setSiteTitle(next);
      document.title = next;
      setMapIdState(parseMapId(data?.monitor_map_id));
    } catch {
      setSiteTitle(DEFAULT_TITLE);
      setMapIdState(MONITOR_MAP_ID);
    } finally {
      setMapReady(true);
    }
  }, []);

  useEffect(() => {
    reloadSiteTitle();
  }, [reloadSiteTitle]);

  const value = useMemo(
    () => ({
      siteTitle,
      mapId,
      mapReady,
      setSiteTitle: (value) => {
        const next = String(value || "").trim().slice(0, 32) || DEFAULT_TITLE;
        setSiteTitle(next);
        document.title = next;
      },
      setMapId: (value) => {
        setMapIdState(parseMapId(value));
        setMapReady(true);
      },
      reloadSiteTitle,
    }),
    [siteTitle, mapId, mapReady, reloadSiteTitle]
  );

  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}
