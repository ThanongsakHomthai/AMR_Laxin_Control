import { useContext } from "react";
import { SiteContext } from "@/context/SiteContext.jsx";

export function useSite() {
  const value = useContext(SiteContext);
  if (!value) throw new Error("useSite ต้องอยู่ภายใน SiteProvider");
  return value;
}
