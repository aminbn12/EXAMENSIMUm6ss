import { ExamGroup, ExamSessionInfo, RoomLayout, SavedProposal, Student } from '../types';

export interface GitHubSyncConfig {
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
  token: string;
  authorName: string;
  includeStudents: boolean;
}

export interface SharedWorkPayload {
  version: 1;
  savedAt: string;
  savedBy: string;
  note?: string;
  activeRoomId?: string;
  rooms: RoomLayout[];
  proposals: SavedProposal[];
  groups: ExamGroup[];
  sessionInfo: ExamSessionInfo;
  students?: Student[];
}

export const DEFAULT_GITHUB_SYNC_CONFIG: GitHubSyncConfig = {
  owner: 'aminbn12',
  repo: 'EXAMENSIMUm6ss',
  branch: 'sync-data',
  filePath: 'latest-work.json',
  token: '',
  authorName: '',
  includeStudents: false,
};

export const GITHUB_SYNC_CONFIG_KEY = 'exam_github_sync_config';

export const loadGitHubSyncConfig = (): GitHubSyncConfig => {
  try {
    const raw = localStorage.getItem(GITHUB_SYNC_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_GITHUB_SYNC_CONFIG, ...parsed };
    }
  } catch {}
  return { ...DEFAULT_GITHUB_SYNC_CONFIG };
};

export const saveGitHubSyncConfig = (config: GitHubSyncConfig) => {
  try {
    localStorage.setItem(GITHUB_SYNC_CONFIG_KEY, JSON.stringify(config));
  } catch (err) {
    console.warn('Failed to save GitHub sync config:', err);
  }
};

const utf8ToBase64 = (text: string): string => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
};

const base64ToUtf8 = (base64: string): string => {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
};

const isValidSharedPayload = (data: unknown): data is SharedWorkPayload => {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Record<string, unknown>;
  return Array.isArray(obj.rooms) && obj.rooms.length > 0 && typeof obj.savedAt === 'string';
};

const buildHeaders = (token?: string): HeadersInit => {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
};

const formatGitHubError = (status: number, apiMessage?: string): string => {
  if (status === 401) {
    return 'Token GitHub invalide ou expiré. Vérifie ton token dans les paramètres de synchronisation.';
  }
  if (status === 403) {
    return 'Accès refusé par GitHub (vérifie la permission "Contents: Read and write" sur le token ou la limite de requêtes).';
  }
  if (status === 404) {
    return 'Aucun travail partagé trouvé pour le moment. Publie une première sauvegarde depuis un poste.';
  }
  if (status === 409) {
    return 'Conflit de version détecté sur GitHub. Réessaie de publier.';
  }
  return apiMessage ? `Erreur GitHub (${status}) : ${apiMessage}` : `Erreur GitHub (${status}).`;
};

/**
 * Loads the latest published work from the GitHub repository.
 * Works WITHOUT a token on public repositories.
 */
export const loadSharedWorkFromGitHub = async (
  config: GitHubSyncConfig
): Promise<{ payload: SharedWorkPayload; sha?: string }> => {
  const owner = config.owner.trim();
  const repo = config.repo.trim();
  const branch = config.branch.trim() || 'sync-data';
  const filePath = config.filePath.trim() || 'latest-work.json';

  const encodedPath = filePath
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  const cacheBust = Date.now();
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}&_t=${cacheBust}`;

  try {
    const res = await fetch(apiUrl, {
      method: 'GET',
      headers: buildHeaders(config.token),
      cache: 'no-store',
    });

    if (res.ok) {
      const json = (await res.json()) as {
        content?: string;
        encoding?: string;
        sha?: string;
        download_url?: string;
      };

      let rawText = '';
      if (json.content && json.encoding === 'base64') {
        rawText = base64ToUtf8(json.content);
      } else if (json.download_url) {
        const dlRes = await fetch(`${json.download_url}?_t=${cacheBust}`, { cache: 'no-store' });
        if (!dlRes.ok) throw new Error(formatGitHubError(dlRes.status));
        rawText = await dlRes.text();
      } else {
        throw new Error('Contenu GitHub vide ou illisible.');
      }

      const parsed = JSON.parse(rawText);
      if (!isValidSharedPayload(parsed)) {
        throw new Error('Le fichier partagé sur GitHub a un format invalide.');
      }
      return { payload: parsed, sha: json.sha };
    }

    // If unauthenticated API rate limit (403) or network fallback, try raw.githubusercontent.com
    if (res.status === 403 && !config.token.trim()) {
      const rawUrl = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${encodedPath}?_t=${cacheBust}`;
      const rawRes = await fetch(rawUrl, { cache: 'no-store' });
      if (rawRes.ok) {
        const parsed = JSON.parse(await rawRes.text());
        if (!isValidSharedPayload(parsed)) {
          throw new Error('Le fichier partagé sur GitHub a un format invalide.');
        }
        return { payload: parsed };
      }
    }

    let apiMsg: string | undefined;
    try {
      const errBody = (await res.json()) as { message?: string };
      apiMsg = errBody.message;
    } catch {}
    throw new Error(formatGitHubError(res.status, apiMsg));
  } catch (err) {
    if (err instanceof Error) throw err;
    throw new Error('Impossible de contacter GitHub. Vérifie ta connexion Internet.');
  }
};

const ensureBranchExists = async (
  owner: string,
  repo: string,
  branch: string,
  token: string
): Promise<void> => {
  const headers = buildHeaders(token);
  const refUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`;
  const checkRes = await fetch(refUrl, { headers, cache: 'no-store' });
  if (checkRes.ok) return;

  if (checkRes.status !== 404) {
    let apiMsg: string | undefined;
    try {
      const errBody = (await checkRes.json()) as { message?: string };
      apiMsg = errBody.message;
    } catch {}
    throw new Error(formatGitHubError(checkRes.status, apiMsg));
  }

  // Branch doesn't exist yet -> get default branch HEAD sha and create it
  const repoRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    { headers, cache: 'no-store' }
  );
  if (!repoRes.ok) throw new Error(formatGitHubError(repoRes.status));
  const repoData = (await repoRes.json()) as { default_branch?: string };
  const baseBranch = repoData.default_branch || 'main';

  const baseRefRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
    { headers, cache: 'no-store' }
  );
  if (!baseRefRes.ok) throw new Error(formatGitHubError(baseRefRes.status));
  const baseRef = (await baseRefRes.json()) as { object?: { sha?: string } };
  const baseSha = baseRef.object?.sha;
  if (!baseSha) throw new Error('Impossible de déterminer le commit de base du dépôt.');

  const createRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: baseSha }),
    }
  );
  if (!createRes.ok && createRes.status !== 422) {
    let apiMsg: string | undefined;
    try {
      const errBody = (await createRes.json()) as { message?: string };
      apiMsg = errBody.message;
    } catch {}
    throw new Error(formatGitHubError(createRes.status, apiMsg));
  }
};

/**
 * Publishes the current work snapshot to the GitHub repository so any other browser can load it.
 */
export const publishSharedWorkToGitHub = async (
  config: GitHubSyncConfig,
  payload: SharedWorkPayload
): Promise<{ sha?: string; savedAt: string }> => {
  const token = config.token.trim();
  if (!token) {
    throw new Error('Ajoute ton token GitHub dans les paramètres pour pouvoir publier.');
  }

  const owner = config.owner.trim();
  const repo = config.repo.trim();
  const branch = config.branch.trim() || 'sync-data';
  const filePath = config.filePath.trim() || 'latest-work.json';

  await ensureBranchExists(owner, repo, branch, token);

  const encodedPath = filePath
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  const contentsUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;
  const headers = buildHeaders(token);

  // Check existing file SHA so GitHub updates cleanly
  let existingSha: string | undefined;
  const getRes = await fetch(`${contentsUrl}?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`, {
    headers,
    cache: 'no-store',
  });
  if (getRes.ok) {
    const existing = (await getRes.json()) as { sha?: string };
    existingSha = existing.sha;
  } else if (getRes.status !== 404) {
    let apiMsg: string | undefined;
    try {
      const errBody = (await getRes.json()) as { message?: string };
      apiMsg = errBody.message;
    } catch {}
    throw new Error(formatGitHubError(getRes.status, apiMsg));
  }

  const contentJson = JSON.stringify(payload, null, 2);
  const authorLabel = payload.savedBy || 'Utilisateur';
  const commitMsg = payload.note
    ? `sync: ${payload.note} (${authorLabel})`
    : `sync: sauvegarde planning par ${authorLabel} (${payload.savedAt})`;

  const putRes = await fetch(contentsUrl, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: commitMsg,
      content: utf8ToBase64(contentJson),
      branch,
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });

  if (!putRes.ok) {
    let apiMsg: string | undefined;
    try {
      const errBody = (await putRes.json()) as { message?: string };
      apiMsg = errBody.message;
    } catch {}
    throw new Error(formatGitHubError(putRes.status, apiMsg));
  }

  const result = (await putRes.json()) as { content?: { sha?: string } };
  return { sha: result.content?.sha, savedAt: payload.savedAt };
};
