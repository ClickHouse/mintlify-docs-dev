// A static, theme-token-based port of ClickStack's overview card. Keeping it
// free of client hooks lets Astro render it reliably during preview builds.
export const LogoCard = ({ title, img, imgAlt, href, external, children }) => {
  const assetBase = import.meta.env.BASE_URL.replace(/\/$/, "");
  const withBase = (value) => value?.startsWith("/") ? `${assetBase}${value}` : value;

  return (
    <a
      href={withBase(href)}
      className="cs-card-link"
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : undefined}
      style={{ color: "inherit", display: "block", height: "100%", textDecoration: "none" }}
    >
      <div
        style={{
          alignItems: "center",
          backgroundColor: "var(--nb-card)",
          border: "1px solid var(--nb-border-strong)",
          borderRadius: "12px",
          color: "var(--nb-card-foreground)",
          display: "flex",
          gap: "20px",
          height: "100%",
          padding: "20px",
        }}
      >
        <div
          style={{
            alignItems: "center",
            backgroundColor: "var(--nb-muted)",
            borderRadius: "16px",
            display: "flex",
            flexShrink: 0,
            height: "80px",
            justifyContent: "center",
            width: "80px",
          }}
        >
          <img
            src={withBase(img)}
            alt={imgAlt || ""}
            width="52"
            height="52"
            style={{ borderRadius: 0, boxShadow: "none", height: "52px", margin: 0, objectFit: "contain", width: "52px" }}
          />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ alignItems: "center", display: "flex", fontSize: "16px", fontWeight: 600, gap: "6px", lineHeight: 1.3 }}>
            <span>{title}</span>
            {external && (
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, opacity: 0.6 }}>
                <path d="M4.5 11.5l7-7M6 4.5h5.5V10" />
              </svg>
            )}
          </div>
          <div style={{ color: "var(--nb-muted-foreground)", fontSize: "14px", lineHeight: 1.5, marginTop: "6px" }}>{children}</div>
        </div>
      </div>
    </a>
  );
};

// The filename is the public component identity used by the island wrapper.
export const ClickStackLogoCard = LogoCard;

export default LogoCard;
