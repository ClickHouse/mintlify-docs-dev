import { InkeepEmbeddedSearch } from '@inkeep/cxkit-react';

const STAGING_API_KEY = 'd3e2792740610240ff7bcf2c2a78a33012812eb4f3e34d54';
const DEFAULT_API_KEY = 'b25e5cf856ec9da60d250578b59dace8417359feeedcbc6b';
const PREVIEW_URL_RE = /^https?:\/\/private-7c7dfe99\.mintlify\.(?:app|site)\/(?:docs(?:\/|(?=[?#]|$)))?/;

const searchStyles = [
  {
    key: 'hide-single-tab',
    type: 'style',
    value: '.ikp-ai-search-results__tab-list { display: none !important; }',
  },
  {
    key: 'section-search-box',
    type: 'style',
    value: [
      '.ikp-ai-search-input-group {',
      '  border-radius: 6px;',
      '  background: var(--background-light, #ffffff);',
      '  box-shadow: 0 0 0 1px rgb(156 163 175 / 0.3);',
      '  padding-top: 0;',
      '  padding-bottom: 0;',
      '  min-height: 2.25rem;',
      '}',
      '.ikp-ai-search-input { min-height: 0; }',
      '.ikp-ai-search-results__list { margin-top: 0.5rem !important; }',
      '.ikp-ai-search-input-group:hover { box-shadow: 0 0 0 1px rgb(75 85 99 / 0.3); }',
      '.dark .ikp-ai-search-input-group {',
      '  background: var(--background-dark, #151515);',
      '  box-shadow: 0 0 0 1px rgb(75 85 99 / 0.3);',
      '  filter: brightness(1.1);',
      '}',
      '.dark .ikp-ai-search-input-group:hover {',
      '  box-shadow: 0 0 0 1px rgb(107 114 128 / 0.3);',
      '  filter: brightness(1.25);',
      '}',
    ].join('\n'),
  },
];

export const SectionSearch = ({
  section = '/reference/statements',
  label = 'Statements',
  placeholder = 'Search this section...',
}) => {
  const [themeTarget, setThemeTarget] = useState(null);
  useEffect(() => setThemeTarget(document.documentElement), []);

  const config = useMemo(() => {
    if (!themeTarget) return null;
    const apiKey = /\.mintlify\.(?:app|site)$/.test(window.location.hostname)
      ? STAGING_API_KEY
      : DEFAULT_API_KEY;
    const toPath = (url) => (url || '')
      .replace(PREVIEW_URL_RE, 'https://clickhouse.com/docs/')
      .replace(/^https?:\/\/clickhouse\.com\/docs/, '')
      .replace(/^https?:\/\/[^/]+/, '')
      .replace(/[?#].*$/, '');

    return {
      baseSettings: {
        apiKey,
        organizationDisplayName: 'ClickHouse',
        primaryBrandColor: '#fdff75',
        transformSource: (source) => {
          let url = source.url || '';
          if (PREVIEW_URL_RE.test(url)) {
            url = url.replace(PREVIEW_URL_RE, 'https://clickhouse.com/docs/');
          }
          const path = toPath(url);
          const inSection = path === section || path.startsWith(`${section}/`);
          return { ...source, url, tabs: inSection ? [label] : [] };
        },
        colorMode: {
          sync: {
            target: themeTarget,
            attributes: ['class'],
            isDarkMode: (attributes) => attributes?.class?.includes('dark') ?? false,
          },
        },
        theme: { styles: searchStyles },
      },
      searchSettings: {
        placeholder,
        debounceTimeMs: 300,
        maxResults: 20,
        shouldShowContentSnippets: true,
        contentSnippetLength: 200,
        shouldHighlightMatches: true,
        tabs: [label],
      },
    };
  }, [label, placeholder, section, themeTarget]);

  return (
    <div className="not-prose" style={{ margin: '1.25rem 0' }}>
      {config && <InkeepEmbeddedSearch {...config} />}
    </div>
  );
};
