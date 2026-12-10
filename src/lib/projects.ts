import { uid } from './ids';

/** A project is the unit of isolation: files, chats, checkpoints and git. */
export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_PROJECT_NAME = 'My project';

/** URL-safe id: ids appear in `/p/:projectId` and in storage keys. */
export function newProjectId(): string {
  return `p-${uid().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12)}`;
}

export const projectPath = (id: string): string => `/p/${encodeURIComponent(id)}`;

/** Reads the project id from a `/p/:id` pathname, or null for another route. */
export function projectIdFromPath(pathname: string): string | null {
  const match = /^\/p\/([^/?#]+)/.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function newProjectMeta(id: string, name?: string): ProjectMeta {
  const now = Date.now();
  return {
    id,
    name: (name ?? '').trim() || DEFAULT_PROJECT_NAME,
    createdAt: now,
    updatedAt: now,
  };
}
