const PREVIEWS_ENDPOINT = "https://console.clickhouse.cloud/previews.json";

function consoleUrl(id) {
  const url = new URL("https://console.clickhouse.cloud/");
  url.searchParams.set("loc", `docs-self-service-previews-${id}`);
  return url.toString();
}

function validPreview(preview) {
  return typeof preview?.id === "string" && typeof preview?.name === "string"
    && typeof preview?.description === "string"
    && ["public-preview", "private-preview"].includes(preview.type)
    && (preview.docsUrl === null || typeof preview.docsUrl === "string");
}

export const PreviewFeatures = () => {
  const [previews, setPreviews] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    fetch(PREVIEWS_ENDPOINT, { headers: { Accept: "application/json" }, signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`)))
      .then((data) => {
        if (data.version !== 1 || !Array.isArray(data.previews) || !data.previews.every(validPreview)) throw new Error("unexpected response");
        setPreviews(data.previews);
      })
      .catch((fetchError) => {
        if (fetchError.name !== "AbortError") setError("Unable to load the current preview features. Please refresh the page and try again.");
      })
      .finally(() => { clearTimeout(timeout); setLoading(false); });
    return () => { clearTimeout(timeout); controller.abort(); };
  }, []);

  if (loading) return <p role="status">Loading preview features…</p>;
  if (error) return <p role="alert">{error}</p>;
  return <div className="my-6 overflow-x-auto rounded-md border border-gray-200 bg-white dark:border-gray-700 dark:bg-[#161616]">
    <table className="m-0 w-full min-w-[680px] border-collapse text-left">
      <thead className="bg-gray-100 dark:bg-[#1f1f1f]"><tr><th className="px-5 py-3">Feature</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">Action</th></tr></thead>
      <tbody>{previews.map((preview) => {
        const publicPreview = preview.type === "public-preview";
        const action = publicPreview ? "Sign in to enable" : "Sign in to request access";
        return <tr key={preview.id} className="border-t border-gray-200 dark:border-gray-700"><td className="px-5 py-4"><strong>{preview.name}</strong><p className="mb-0 mt-1 text-sm text-gray-600 dark:text-gray-300">{preview.description}</p>{preview.docsUrl && <a href={preview.docsUrl} className="text-sm">Learn more</a>}</td><td className="px-5 py-4"><span className={publicPreview ? "publicPreviewBadge" : "privatePreviewBadge"}>{publicPreview ? "Public preview" : "Private preview"}</span></td><td className="px-5 py-4"><a href={consoleUrl(preview.id)}>{action} ↗</a></td></tr>;
      })}</tbody>
    </table>
  </div>;
};
