export interface PR {
  state: string;
  head: { sha: string; repo: { full_name: string; private: boolean } | null };
  user: { type: string };
  labels: { name: string }[];
  changed_files: number;
}
export interface FileChange { filename: string; previous_filename?: string }
const translated = /^(ar|es|fr|ja|ko|pt-BR|ru|zh)\//;
export function eligible(pr: PR, files: FileChange[], source: string, root = 'docs/'): boolean {
  if (pr.state !== 'open') return false;
  // First prototype supports same-repository branches only.
  if (!pr.head.repo || pr.head.repo.full_name !== source) return false;
  if (pr.user.type === 'Bot' && !pr.labels.some(l => l.name === 'docs-preview')) return false;
  if (pr.changed_files >= 3000 || files.length !== pr.changed_files) {
    throw new Error('File list may be incomplete; refusing scope classification');
  }
  return files.some(f => [f.filename, f.previous_filename].some(p => {
    if (p === undefined || !p.startsWith(root)) return false;
    const relative = p.slice(root.length);
    if (translated.test(relative)) return false;
    if (root) return true;
    // mintlify-docs-dev keeps content at the repository root.
    return /\.(md|mdx)$/.test(relative) && !/^(README|AGENTS|DESIGN)\.md$/.test(relative) && !/^(reports|tools|bin|src|tests|\.github)\//.test(relative)
      || ['docs.json', 'remotes.json', 'nimbus.json'].includes(relative)
      || /^(images|img|public|static|snippets)\//.test(relative)
      || relative.endsWith('/navigation.json');
  }));
}
export function conclusion(type: string): 'success' | 'failure' | 'cancelled' | undefined {
  if (type === 'deployment.succeeded') return 'success';
  if (type === 'deployment.error') return 'failure';
  if (type === 'deployment.canceled') return 'cancelled';
  // deployment.ready is BEFORE blocking Vercel checks finish.
  return undefined;
}
