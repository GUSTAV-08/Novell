/**
 * Клиент GitHub REST API для админки: чтение репозитория и коммит через Git Data API
 * (все изменения одной публикации — один коммит).
 *
 * Токен хранится только в браузере автора и отправляется только на api.github.com.
 */
const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(message, { status = 0, cause } = {}) {
    super(message, { cause });
    this.name = 'GitHubError';
    this.status = status;
  }
}

function explain(status, body) {
  const detail = String(body?.message ?? '');
  if (status === 401) return 'GitHub не принял токен: он неверный, отозван или истёк. Создайте новый токен и войдите снова.';
  if (status === 403 && /rate limit/i.test(detail)) return 'Исчерпан лимит запросов к GitHub. Подождите несколько минут и повторите.';
  if (status === 403) return 'У токена не хватает прав. Нужен доступ к репозиторию сайта с правом «Contents: Read and write».';
  if (status === 404) return 'Репозиторий или ветка не найдены — либо токен не даёт к ним доступа. Проверьте название репозитория и настройки токена.';
  if (status === 409) return 'Репозиторий пуст или ветка недоступна.';
  if (status === 422 && /fast forward/i.test(detail)) return 'Пока вы редактировали, сайт изменился в другом месте. Обновите данные и повторите.';
  return `GitHub ответил ошибкой ${status}${detail ? `: ${detail}` : ''}.`;
}

/* ---------------- base64 для бинарных файлов ---------------- */

export function bytesToBase64(bytes) {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

export function base64ToBytes(base64) {
  const binary = atob(String(base64).replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Сколько знаков текста отправлять в одном запросе дерева (кириллица — около мегабайта). */
const TREE_PART = 500_000;

/** Записи коммита — частями по TREE_PART знаков (файл больше — отдельной частью), порядок сохраняется. */
function treeParts(entries) {
  const parts = [];
  let part = [];
  let size = 0;
  for (const entry of entries) {
    const length = entry.content?.length ?? 0;
    if (part.length && size + length > TREE_PART) {
      parts.push(part);
      part = [];
      size = 0;
    }
    part.push(entry);
    size += length;
  }
  if (part.length || !parts.length) parts.push(part);
  return parts;
}

/**
 * @param {{ token: string, owner: string, repo: string, branch?: string, fetchImpl?: typeof fetch }} options
 */
export function createClient({ token, owner, repo, branch = 'main', fetchImpl = (...args) => globalThis.fetch(...args) }) {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  async function call(method, path, body) {
    let response;
    try {
      response = await fetchImpl(`${API}${path}`, {
        method,
        cache: 'no-store', // ответы API кэшируются браузером на минуту — нам нужна свежая ветка
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${token}`,
          'x-github-api-version': '2022-11-28',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      throw new GitHubError('Нет связи с GitHub. Проверьте подключение к интернету и повторите.', { cause: error });
    }
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw new GitHubError(explain(response.status, data), { status: response.status });
    return data;
  }

  return {
    owner,
    repo,
    branch,
    webUrl: `https://github.com/${owner}/${repo}`,
    user: () => call('GET', '/user'),

    /** GraphQL — для того, чего нет в REST (категории GitHub Discussions). */
    async graphql(query, variables = {}) {
      const data = await call('POST', '/graphql', { query, variables });
      if (data?.errors?.length) throw new GitHubError(data.errors.map((e) => e.message).join('; '));
      return data?.data;
    },
    repository: () => call('GET', repoPath),

    /** Последний коммит ветки, его дерево и время (time — когда коммит попал в ветку, ISO). */
    async head() {
      const ref = await call('GET', `${repoPath}/git/ref/heads/${encodeURIComponent(branch)}`);
      const commit = await call('GET', `${repoPath}/git/commits/${ref.object.sha}`);
      return { commit: commit.sha, tree: commit.tree.sha, time: commit.committer?.date ?? commit.author?.date ?? null };
    },

    /** Все файлы репозитория: путь → { sha, size }. */
    async tree(treeSha) {
      const data = await call('GET', `${repoPath}/git/trees/${treeSha}?recursive=1`);
      if (data.truncated) throw new GitHubError('Репозиторий слишком большой для админки: GitHub отдал неполный список файлов.');
      return new Map(data.tree.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, { sha: entry.sha, size: entry.size, mode: entry.mode }]));
    },

    async blob(sha) {
      const data = await call('GET', `${repoPath}/git/blobs/${sha}`);
      return base64ToBytes(data.content);
    },

    async createBlob(bytes) {
      const data = await call('POST', `${repoPath}/git/blobs`, { content: bytesToBase64(bytes), encoding: 'base64' });
      return data.sha;
    },

    /**
     * Один коммит со всеми изменениями. entries: { path, content } (текст), { path, sha } (готовый blob)
     * или { path, sha: null } (удалить). Ветка сдвигается только вперёд — чужие изменения не затираются.
     * Большой коммит (название сайта или канал меняют все страницы s/ — мегабайты текста) уходит
     * несколькими деревьями, каждое поверх предыдущего: запрос не упирается в лимит времени GitHub.
     */
    async commit({ base, entries, message }) {
      let tree = base.tree;
      for (const part of treeParts(entries)) {
        tree = (await call('POST', `${repoPath}/git/trees`, {
          base_tree: tree,
          tree: part.map(({ path, content, sha }) => (content !== undefined
            ? { path, mode: '100644', type: 'blob', content }
            : { path, mode: '100644', type: 'blob', sha })),
        })).sha;
      }
      const commit = await call('POST', `${repoPath}/git/commits`, { message, tree, parents: [base.commit] });
      await call('PATCH', `${repoPath}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha, force: false });
      return { commit: commit.sha, tree, url: `https://github.com/${owner}/${repo}/commit/${commit.sha}` };
    },
  };
}
