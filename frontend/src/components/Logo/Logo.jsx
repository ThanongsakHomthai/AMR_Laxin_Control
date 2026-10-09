import logo from "@/assets/images/AMR1123.png";

export function Logo({ size = "md", variant = "home", className = "" }) {
  const sizeClass = size === "sm" ? " sm" : size === "lg" ? " lg" : "";
  const variantClass = variant === "login" ? " is-login" : " is-home";
  const src = logo;

  return (
    <span className={"app-logo-wrap" + sizeClass + variantClass + (className ? ` ${className}` : "")}>
      <span className="app-logo-art">
        <img className="app-logo" src={src} alt="AI AMR" />
        <img className="app-logo app-logo-banner" src={src} alt="" aria-hidden="true" />
      </span>
    </span>
  );
}
