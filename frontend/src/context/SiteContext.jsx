import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import { getPublicSettings } from "@/services/settingsService.js";

export const SiteContext = createContext(null);

const DEFAULT_TITLE = "aitech";

export function SiteProvider({ children }) {
  const [siteTitle, setSiteTitle] = useState(DEFAULT_TITLE);

  const reloadSiteTitle = useCallback(async () => {
    try {
      const data = await getPublicSettings();
      const next = String(data?.site_title || "").trim().slice(0, 32) || DEFAULT_TITLE;
      setSiteTitle(next);
      document.title = next;
    } catch {
      setSiteTitle(DEFAULT_TITLE);
    }
  }, []);

  useEffect(() => {
    reloadSiteTitle();
  }, [reloadSiteTitle]);

  const value = useMemo(
    () => ({
      siteTitle,
      setSiteTitle: (value) => {
        const next = String(value || "").trim().slice(0, 32) || DEFAULT_TITLE;
        setSiteTitle(next);
        document.title = next;
      },
      reloadSiteTitle,
    }),
    [siteTitle, reloadSiteTitle]
  );

  return <SiteContext.Provider value={value}>{children}</SiteContext.Provider>;
}
