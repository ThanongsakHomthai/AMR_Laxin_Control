import homeLogo from "@/assets/icons/AI_AMR_logo3.jfif";
import loginLogo from "@/assets/icons/AI_AMR_logo.jfif";

export function Logo({ size = "md", variant = "home", className = "" }) {
  const sizeClass = size === "sm" ? " sm" : size === "lg" ? " lg" : "";
  const variantClass = variant === "login" ? " is-login" : " is-home";
  const src = variant === "login" ? loginLogo : homeLogo;

  return (
    <span className={"app-logo-wrap" + sizeClass + variantClass + (className ? ` ${className}` : "")}>
      <img className="app-logo" src={src} alt="AI AMR" />
    </span>
  );
}
