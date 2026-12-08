export const LogoCard = ({ title, img, imgAlt, href, external, children }) => {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const update = () => setDark(document.documentElement.classList.contains("dark"));
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  const base = typeof window !== "undefined" && window.location.pathname.startsWith("/docs") ? "/docs" : "";
  const src = img?.startsWith("/") ? `${base}${img}` : img;
  return <a href={href} target={external ? "_blank" : undefined} rel={external ? "noreferrer" : undefined} className="cs-card-link" style={{ color: "inherit", display: "block", height: "100%", textDecoration: "none" }}>
    <div style={{ alignItems: "center", background: dark ? "rgba(65,65,65,.5)" : "#fff", border: dark ? "1px solid rgba(255,255,255,.08)" : "1px solid #e0e0e0", borderRadius: 12, boxShadow: dark ? "0 1px 3px rgba(0,0,0,.2)" : "0 1px 3px rgba(0,0,0,.1)", cursor: "pointer", display: "flex", gap: 20, height: "100%", padding: 20 }}>
      <div style={{ alignItems: "center", background: dark ? "rgba(255,255,255,.06)" : "rgba(0,0,0,.04)", borderRadius: 16, display: "flex", flexShrink: 0, height: 80, justifyContent: "center", width: 80 }}>
        <img src={src} alt={imgAlt || ""} width="52" height="52" style={{ boxShadow: "none", height: 52, margin: 0, objectFit: "contain", width: 52 }} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ alignItems: "center", color: dark ? "#fff" : "#111", display: "flex", fontSize: 16, fontWeight: 600, gap: 6, lineHeight: 1.3 }}>
          <span>{title}</span>{external && <span aria-hidden="true">↗</span>}
        </div>
        <div style={{ color: dark ? "#b4b4b4" : "#555", fontSize: 14, lineHeight: 1.5, marginTop: 6 }}>{children}</div>
      </div>
    </div>
  </a>;
};

// The filename is the public component identity used by the island wrapper.
export const ClickStackLogoCard = LogoCard;
