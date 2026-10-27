import { http, HttpResponse, type RequestHandler } from 'msw';
import type {
  AdminApiHost,
  AdminApiPermission,
  AdminApiRole,
  AdminApiSettings,
  AdminApiSite,
  AdminApiUser,
  AdminApiUserSiteAssignment,
} from '../types';
import {
  buildDemoSiteExplorerTree,
  buildEmptySiteExplorerTree,
} from '../../bricks/FileExplorerWindow/FileExplorerWindow.data';
import {
  pasteExplorerClipboard,
} from '../../bricks/FileExplorerWindow/explorerTreeOps';
import type { ExplorerItem } from '../../bricks/FileExplorerWindow/types';
import {
  MSW_DEFAULT_SETTINGS,
  MSW_SAMPLE_HOSTS,
  MSW_SAMPLE_PERMISSIONS,
  MSW_SAMPLE_ROLES,
  MSW_SAMPLE_SITES,
  MSW_SAMPLE_USERS,
} from './fixtures';

export type AdminApiMswStore = {
  sites: AdminApiSite[];
  hosts: AdminApiHost[];
  permissions: AdminApiPermission[];
  roles: AdminApiRole[];
  users: AdminApiUser[];
  settings: AdminApiSettings;
  /** Simulated signed-in user id for self_delete checks (default first admin). */
  actorUserId: number;
};

export type CreateAdminApiHandlersOptions = {
  sites?: AdminApiSite[];
  hosts?: AdminApiHost[];
  permissions?: AdminApiPermission[];
  roles?: AdminApiRole[];
  users?: AdminApiUser[];
  settings?: AdminApiSettings;
  actorUserId?: number;
  /** When true, GET /sites returns 500. */
  failListSites?: boolean;
  /** When true, GET /permissions returns 500. */
  failListPermissions?: boolean;
  /** When true, GET /roles returns 500. */
  failListRoles?: boolean;
  /** When true, GET /users returns 500. */
  failListUsers?: boolean;
};

const ROLE_NAME_PATTERN = /^ROLE_[A-Z0-9_]+$/;
const RESERVED_ROLE_NAMES = new Set(['ROLE_ADMIN', 'ROLE_SITE_ADMIN']);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeRoleName(raw: string): string {
  return raw.trim().toUpperCase();
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function normalizePermissionIds(
  raw: number[] | undefined,
  permissions: AdminApiPermission[],
): number[] {
  if (!raw) {
    return [];
  }
  const valid = new Set(permissions.map((row) => row.id));
  return [...new Set(raw.filter((id) => valid.has(id)))].sort((a, b) => a - b);
}

function countAdmins(users: AdminApiUser[], excludeId?: number): number {
  return users.filter(
    (user) =>
      user.id !== excludeId &&
      user.roles.some((role) => role.name === 'ROLE_ADMIN'),
  ).length;
}

function buildUserRoles(
  roleIds: number[],
  roles: AdminApiRole[],
): { ok: true; roles: AdminApiUser['roles']; roleIds: number[] } | { ok: false; message: string } {
  const resolved: AdminApiUser['roles'] = [];
  const ids: number[] = [];
  for (const id of roleIds) {
    const role = roles.find((row) => row.id === id);
    if (!role) {
      return { ok: false, message: 'One or more roles were not found.' };
    }
    if (role.name === 'ROLE_SITE_ADMIN') {
      return {
        ok: false,
        message: 'Site Admin cannot be assigned as a global role; use siteAssignments.',
      };
    }
    ids.push(role.id);
    resolved.push({ id: role.id, name: role.name, label: role.label });
  }
  resolved.sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, roles: resolved, roleIds: [...new Set(ids)].sort((a, b) => a - b) };
}

function buildSiteAssignments(
  raw: { siteId: number; roleId: number }[] | undefined,
  sites: AdminApiSite[],
  roles: AdminApiRole[],
  nextAssignmentId: number,
):
  | { ok: true; assignments: AdminApiUserSiteAssignment[]; nextId: number }
  | { ok: false; code: string; message: string; fields?: Record<string, string> } {
  if (!raw) {
    return { ok: true, assignments: [], nextId: nextAssignmentId };
  }
  const siteIds = raw.map((row) => row.siteId);
  if (siteIds.length !== new Set(siteIds).size) {
    return {
      ok: false,
      code: 'validation_failed',
      message: 'User could not be saved.',
      fields: {
        siteAssignments: 'Each site may appear only once in siteAssignments.',
      },
    };
  }
  const assignments: AdminApiUserSiteAssignment[] = [];
  let id = nextAssignmentId;
  for (const row of raw) {
    const site = sites.find((entry) => entry.id === row.siteId);
    if (!site) {
      return {
        ok: false,
        code: 'site_not_found',
        message: 'One or more sites were not found.',
      };
    }
    const role = roles.find((entry) => entry.id === row.roleId);
    if (!role) {
      return {
        ok: false,
        code: 'invalid_role',
        message: 'One or more roles were not found.',
      };
    }
    if (role.name === 'ROLE_ADMIN') {
      return {
        ok: false,
        code: 'invalid_role',
        message: 'Administrator cannot be used as a site assignment role.',
      };
    }
    assignments.push({
      id,
      siteId: site.id,
      siteName: site.name,
      roleId: role.id,
      roleName: role.name,
      roleLabel: role.label,
    });
    id += 1;
  }
  assignments.sort((a, b) => a.siteName.localeCompare(b.siteName));
  return { ok: true, assignments, nextId: id };
}

/**
 * In-memory `/admin/api` handlers for Storybook (MSW).
 * Co-located under `admin/api/msw` — not part of package `exports` / `dist`.
 */
export function createAdminApiHandlers(
  options: CreateAdminApiHandlersOptions = {},
): RequestHandler[] {
  const store: AdminApiMswStore = {
    sites: structuredClone(options.sites ?? MSW_SAMPLE_SITES),
    hosts: structuredClone(options.hosts ?? MSW_SAMPLE_HOSTS),
    permissions: structuredClone(options.permissions ?? MSW_SAMPLE_PERMISSIONS),
    roles: structuredClone(options.roles ?? MSW_SAMPLE_ROLES),
    users: structuredClone(options.users ?? MSW_SAMPLE_USERS),
    settings: structuredClone(options.settings ?? MSW_DEFAULT_SETTINGS),
    actorUserId: options.actorUserId ?? 1,
  };

  let nextSiteAssignmentId =
    Math.max(
      0,
      ...store.users.flatMap((user) =>
        user.siteAssignments.map((row) => row.id),
      ),
    ) + 1;

  const failListSites = Boolean(options.failListSites);
  const failListPermissions = Boolean(options.failListPermissions);
  const failListRoles = Boolean(options.failListRoles);
  const failListUsers = Boolean(options.failListUsers);

  /** In-memory explorer forests per site (Slice 2 Storybook). */
  const explorerForests = new Map<number, ExplorerItem[]>();
  let nextNodeId = 1000;
  let nextMediaId = 5000;
  /** Persisted document bodies keyed by `siteId:nodeId`. */
  const nodeBodies = new Map<string, string | null>();
  /** Publication status keyed by `siteId:nodeId`. */
  const nodePublications = new Map<
    string,
    'draft' | 'published' | 'scheduled'
  >();

  /** Demo fixtures use string ids; API client expects `node-{id}` / `media-{id}`. */
  const withApiEntityIds = (items: ExplorerItem[]): ExplorerItem[] => {
    let nodeSeq = 1;
    let mediaSeq = 1;
    const walk = (nodes: ExplorerItem[]): ExplorerItem[] =>
      nodes.map((item) => {
        let id = item.id;
        if (
          (item.role === 'document' || item.role === 'folder') &&
          !/^node-\d+$/.test(item.id)
        ) {
          id = `node-${nodeSeq++}`;
        } else if (
          item.role === 'media-asset' &&
          !/^media-\d+$/.test(item.id)
        ) {
          id = `media-${mediaSeq++}`;
        }
        return {
          ...item,
          id,
          children: item.children ? walk(item.children) : item.children,
        };
      });
    return walk(items);
  };

  const forestForSite = (siteId: number): ExplorerItem[] => {
    let forest = explorerForests.get(siteId);
    if (!forest) {
      const site = store.sites.find((row) => row.id === siteId);
      forest = withApiEntityIds(
        site
          ? buildDemoSiteExplorerTree(site)
          : buildEmptySiteExplorerTree({ id: siteId, name: 'Site' }),
      );
      explorerForests.set(siteId, forest);
    }
    return forest;
  };

  return [
    http.get('/admin/api/me', () => {
      const actor =
        store.users.find((row) => row.id === store.actorUserId) ??
        store.users[0] ??
        null;
      const isAdmin = Boolean(
        actor?.roles.some((role) => role.name === 'ROLE_ADMIN'),
      );
      return HttpResponse.json({
        user: actor?.email ?? null,
        id: actor?.id ?? null,
        email: actor?.email ?? null,
        roles: actor
          ? [
              ...actor.roles.map((role) => role.name),
              'ROLE_USER',
            ]
          : ['ROLE_USER'],
        capabilities: {
          listUsers: isAdmin,
          viewUser: isAdmin,
          createUser: isAdmin,
          editUser: isAdmin,
          deleteUser: isAdmin,
        },
      });
    }),

    http.get('/admin/api/me/profile', () => {
      const actor =
        store.users.find((row) => row.id === store.actorUserId) ??
        store.users[0] ??
        null;
      if (!actor) {
        return HttpResponse.json(
          { error: { code: 'unauthorized', message: 'Not authenticated.' } },
          { status: 401 },
        );
      }
      return HttpResponse.json({
        data: {
          id: actor.id,
          email: actor.email,
          displayName: null,
          telephone: null,
          address: null,
          zip: null,
          city: null,
          country: null,
          bio: null,
          avatarType: 'default',
          avatarUrl: null,
          links: [],
        },
      });
    }),

    http.patch('/admin/api/me/profile', async ({ request }) => {
      const actor =
        store.users.find((row) => row.id === store.actorUserId) ??
        store.users[0] ??
        null;
      if (!actor) {
        return HttpResponse.json(
          { error: { code: 'unauthorized', message: 'Not authenticated.' } },
          { status: 401 },
        );
      }
      const body = (await request.json()) as {
        email?: string;
        displayName?: string | null;
        telephone?: string | null;
        address?: string | null;
        zip?: string | null;
        city?: string | null;
        country?: string | null;
        bio?: string | null;
        avatarType?: string;
        links?: Array<{ name: string; url: string }>;
      };
      if (body.email) {
        actor.email = body.email.trim().toLowerCase();
      }
      return HttpResponse.json({
        data: {
          id: actor.id,
          email: actor.email,
          displayName: body.displayName ?? null,
          telephone: body.telephone ?? null,
          address: body.address ?? null,
          zip: body.zip ?? null,
          city: body.city ?? null,
          country: body.country ?? null,
          bio: body.bio ?? null,
          avatarType: body.avatarType ?? 'default',
          avatarUrl: null,
          links: (body.links ?? []).map((link, index) => ({
            id: index + 1,
            name: link.name,
            url: link.url,
            position: index,
          })),
        },
      });
    }),

    http.post('/admin/api/me/avatar', () => {
      const actor =
        store.users.find((row) => row.id === store.actorUserId) ??
        store.users[0] ??
        null;
      if (!actor) {
        return HttpResponse.json(
          { error: { code: 'unauthorized', message: 'Not authenticated.' } },
          { status: 401 },
        );
      }
      return HttpResponse.json({
        data: {
          id: actor.id,
          email: actor.email,
          displayName: null,
          telephone: null,
          address: null,
          zip: null,
          city: null,
          country: null,
          bio: null,
          avatarType: 'upload',
          avatarUrl: '/admin/api/me/avatar',
          links: [],
        },
      });
    }),

    http.get('/admin/api/sites', () => {
      if (failListSites) {
        return HttpResponse.json(
          {
            error: {
              code: 'server_error',
              message: 'Could not load sites. Try again.',
            },
          },
          { status: 500 },
        );
      }
      return HttpResponse.json({ data: store.sites });
    }),

    http.get('/admin/api/sites/:id', ({ params }) => {
      const id = Number(params.id);
      const site = store.sites.find((row) => row.id === id);
      if (!site) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Site not found.' } },
          { status: 404 },
        );
      }
      return HttpResponse.json({ data: site });
    }),

    http.post('/admin/api/sites', async ({ request }) => {
      const body = (await request.json()) as {
        name?: string;
        slug?: string;
        enabled?: boolean;
      };
      if (!body.name?.trim() || !body.slug?.trim()) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Name and slug are required.',
              fields: {
                ...(body.name?.trim() ? {} : { name: 'Name is required.' }),
                ...(body.slug?.trim() ? {} : { slug: 'Slug is required.' }),
              },
            },
          },
          { status: 422 },
        );
      }
      if (store.sites.some((row) => row.slug === body.slug)) {
        return HttpResponse.json(
          {
            error: {
              code: 'slug_taken',
              message: 'A site with this slug already exists.',
              fields: { slug: 'Slug is already taken.' },
            },
          },
          { status: 409 },
        );
      }
      const created: AdminApiSite = {
        id: Math.max(0, ...store.sites.map((row) => row.id)) + 1,
        name: body.name.trim(),
        slug: body.slug.trim(),
        themeId: 'default',
        enabled: body.enabled ?? true,
        protected: false,
        hostCount: 0,
        faviconMediaId: null,
      };
      store.sites = [...store.sites, created];
      return HttpResponse.json({ data: created }, { status: 201 });
    }),

    http.patch('/admin/api/sites/:id', async ({ params, request }) => {
      const id = Number(params.id);
      const existing = store.sites.find((row) => row.id === id);
      if (!existing) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Site not found.' } },
          { status: 404 },
        );
      }
      const body = (await request.json()) as {
        name?: string;
        slug?: string;
        enabled?: boolean;
      };
      if (existing.protected) {
        if (body.slug != null && body.slug !== existing.slug) {
          return HttpResponse.json(
            {
              error: {
                code: 'site_protected',
                message: 'Protected system site slug cannot be changed.',
                fields: { slug: 'Protected system site slug cannot be changed.' },
              },
            },
            { status: 409 },
          );
        }
        if (body.enabled === false) {
          return HttpResponse.json(
            {
              error: {
                code: 'site_protected',
                message: 'Protected system site cannot be disabled.',
                fields: {
                  enabled: 'Protected system site cannot be disabled.',
                },
              },
            },
            { status: 409 },
          );
        }
      }
      if (
        body.slug != null &&
        store.sites.some((row) => row.slug === body.slug && row.id !== id)
      ) {
        return HttpResponse.json(
          {
            error: {
              code: 'slug_taken',
              message: 'A site with this slug already exists.',
              fields: { slug: 'Slug is already taken.' },
            },
          },
          { status: 409 },
        );
      }
      const updated: AdminApiSite = {
        ...existing,
        name: body.name ?? existing.name,
        slug: body.slug ?? existing.slug,
        enabled: body.enabled ?? existing.enabled,
      };
      store.sites = store.sites.map((row) => (row.id === id ? updated : row));
      return HttpResponse.json({ data: updated });
    }),

    http.delete('/admin/api/sites/:id', ({ params }) => {
      const id = Number(params.id);
      const existing = store.sites.find((row) => row.id === id);
      if (!existing) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Site not found.' } },
          { status: 404 },
        );
      }
      if (existing.protected) {
        return HttpResponse.json(
          {
            error: {
              code: 'site_protected',
              message: 'Protected system site cannot be deleted.',
            },
          },
          { status: 409 },
        );
      }
      if (store.hosts.some((row) => row.siteId === id)) {
        return HttpResponse.json(
          {
            error: {
              code: 'hosts_assigned',
              message: 'Unassign or delete hosts before deleting this site.',
            },
          },
          { status: 409 },
        );
      }
      store.sites = store.sites.filter((row) => row.id !== id);
      return new HttpResponse(null, { status: 204 });
    }),

    http.get('/admin/api/hosts', () => {
      return HttpResponse.json({ data: store.hosts });
    }),

    http.get('/admin/api/hosts/:id', ({ params }) => {
      const id = Number(params.id);
      const host = store.hosts.find((row) => row.id === id);
      if (!host) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Host not found.' } },
          { status: 404 },
        );
      }
      return HttpResponse.json({ data: host });
    }),

    http.post('/admin/api/hosts', async ({ request }) => {
      const body = (await request.json()) as {
        host?: string;
        surface?: 'admin' | 'site';
        enabled?: boolean;
      };
      if (!body.host?.trim()) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Host is required.',
              fields: { host: 'Host is required.' },
            },
          },
          { status: 422 },
        );
      }
      const created: AdminApiHost = {
        id: Math.max(0, ...store.hosts.map((row) => row.id)) + 1,
        host: body.host.trim(),
        siteId: null,
        siteSlug: null,
        siteName: null,
        surface: body.surface ?? 'site',
        verification: 'pending',
        enabled: body.enabled ?? true,
        protected: false,
      };
      store.hosts = [...store.hosts, created];
      return HttpResponse.json({ data: created }, { status: 201 });
    }),

    http.get('/admin/api/settings', () => {
      return HttpResponse.json({ data: store.settings });
    }),

    http.patch('/admin/api/settings', async ({ request }) => {
      const body = (await request.json()) as {
        adminAccess?: 'path' | 'domain';
        symfonyDebugToolbar?: boolean;
      };
      const hasAccess =
        body.adminAccess === 'path' || body.adminAccess === 'domain';
      const hasToolbar = typeof body.symfonyDebugToolbar === 'boolean';
      if (!hasAccess && !hasToolbar) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Invalid settings payload.',
            },
          },
          { status: 422 },
        );
      }
      if (
        hasToolbar &&
        store.settings.symfonyDebugToolbarEditable === false
      ) {
        return HttpResponse.json(
          {
            error: {
              code: 'toolbar_not_editable',
              message:
                'Symfony debug toolbar can only be changed in the dev or stage environment.',
            },
          },
          { status: 422 },
        );
      }
      store.settings = {
        ...store.settings,
        ...(hasAccess
          ? {
              adminAccess: body.adminAccess!,
              effectiveAdminAccess: body.adminAccess!,
            }
          : {}),
        ...(hasToolbar
          ? { symfonyDebugToolbar: body.symfonyDebugToolbar! }
          : {}),
      };
      return HttpResponse.json({ data: store.settings });
    }),

    http.get('/admin/api/permissions', () => {
      if (failListPermissions) {
        return HttpResponse.json(
          {
            error: {
              code: 'server_error',
              message: 'Could not load permissions. Try again.',
            },
          },
          { status: 500 },
        );
      }
      return HttpResponse.json({ data: store.permissions });
    }),

    http.get('/admin/api/permissions/:id', ({ params }) => {
      const id = Number(params.id);
      const permission = store.permissions.find((row) => row.id === id);
      if (!permission) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Permission not found.' } },
          { status: 404 },
        );
      }
      return HttpResponse.json({ data: permission });
    }),

    http.post('/admin/api/permissions', async ({ request }) => {
      const body = (await request.json()) as {
        name?: string;
        label?: string;
        description?: string;
      };
      const name = body.name?.trim().toLowerCase() ?? '';
      const label = body.label?.trim() ?? '';
      const description = body.description?.trim() ?? '';
      if (!name || !label) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Name and label are required.',
              fields: {
                ...(name ? {} : { name: 'Name is required.' }),
                ...(label ? {} : { label: 'Label is required.' }),
              },
            },
          },
          { status: 422 },
        );
      }
      if (store.permissions.some((row) => row.name === name)) {
        return HttpResponse.json(
          {
            error: {
              code: 'name_taken',
              message: 'A permission with this name already exists.',
              fields: { name: 'Name is already taken.' },
            },
          },
          { status: 409 },
        );
      }
      const created: AdminApiPermission = {
        id: Math.max(0, ...store.permissions.map((row) => row.id)) + 1,
        name,
        label,
        description,
      };
      store.permissions = [...store.permissions, created].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      return HttpResponse.json({ data: created }, { status: 201 });
    }),

    http.patch('/admin/api/permissions/:id', async ({ params, request }) => {
      const id = Number(params.id);
      const index = store.permissions.findIndex((row) => row.id === id);
      if (index < 0) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Permission not found.' } },
          { status: 404 },
        );
      }
      const body = (await request.json()) as {
        name?: string;
        label?: string;
        description?: string;
      };
      const current = store.permissions[index];
      const name =
        body.name !== undefined ? body.name.trim().toLowerCase() : current.name;
      const label = body.label !== undefined ? body.label.trim() : current.label;
      const description =
        body.description !== undefined
          ? body.description.trim()
          : current.description;
      if (!name || !label) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Name and label are required.',
              fields: {
                ...(name ? {} : { name: 'Name is required.' }),
                ...(label ? {} : { label: 'Label is required.' }),
              },
            },
          },
          { status: 422 },
        );
      }
      if (store.permissions.some((row) => row.name === name && row.id !== id)) {
        return HttpResponse.json(
          {
            error: {
              code: 'name_taken',
              message: 'A permission with this name already exists.',
              fields: { name: 'Name is already taken.' },
            },
          },
          { status: 409 },
        );
      }
      const updated: AdminApiPermission = { ...current, name, label, description };
      store.permissions = store.permissions
        .map((row) => (row.id === id ? updated : row))
        .sort((a, b) => a.name.localeCompare(b.name));
      return HttpResponse.json({ data: updated });
    }),

    http.delete('/admin/api/permissions/:id', ({ params }) => {
      const id = Number(params.id);
      if (!store.permissions.some((row) => row.id === id)) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Permission not found.' } },
          { status: 404 },
        );
      }
      store.permissions = store.permissions.filter((row) => row.id !== id);
      return new HttpResponse(null, { status: 204 });
    }),

    http.get('/admin/api/roles', () => {
      if (failListRoles) {
        return HttpResponse.json(
          {
            error: {
              code: 'server_error',
              message: 'Could not load roles. Try again.',
            },
          },
          { status: 500 },
        );
      }
      return HttpResponse.json({ data: store.roles });
    }),

    http.get('/admin/api/roles/:id', ({ params }) => {
      const id = Number(params.id);
      const role = store.roles.find((row) => row.id === id);
      if (!role) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Role not found.' } },
          { status: 404 },
        );
      }
      return HttpResponse.json({ data: role });
    }),

    http.post('/admin/api/roles', async ({ request }) => {
      const body = (await request.json()) as {
        name?: string;
        label?: string;
        description?: string;
        permissionIds?: number[];
      };
      const name = normalizeRoleName(body.name ?? '');
      const label = body.label?.trim() ?? '';
      const description = body.description?.trim() ?? '';
      if (!name || !label) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Name and label are required.',
              fields: {
                ...(name ? {} : { name: 'Name is required.' }),
                ...(label ? {} : { label: 'Label is required.' }),
              },
            },
          },
          { status: 422 },
        );
      }
      if (!ROLE_NAME_PATTERN.test(name)) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Name must match ROLE_[A-Z0-9_]+.',
              fields: { name: 'Name must match ROLE_[A-Z0-9_]+.' },
            },
          },
          { status: 422 },
        );
      }
      if (RESERVED_ROLE_NAMES.has(name)) {
        return HttpResponse.json(
          {
            error: {
              code: 'name_taken',
              message: 'This system role name is reserved.',
              fields: { name: 'This system role name is reserved.' },
            },
          },
          { status: 409 },
        );
      }
      if (store.roles.some((row) => row.name === name)) {
        return HttpResponse.json(
          {
            error: {
              code: 'name_taken',
              message: 'A role with this name already exists.',
              fields: { name: 'Name is already taken.' },
            },
          },
          { status: 409 },
        );
      }
      const permissionIds = normalizePermissionIds(
        body.permissionIds,
        store.permissions,
      );
      const created: AdminApiRole = {
        id: Math.max(0, ...store.roles.map((row) => row.id)) + 1,
        name,
        label,
        description,
        protected: false,
        permissionIds,
        permissionCount: permissionIds.length,
      };
      store.roles = [...store.roles, created].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      return HttpResponse.json({ data: created }, { status: 201 });
    }),

    http.patch('/admin/api/roles/:id', async ({ params, request }) => {
      const id = Number(params.id);
      const index = store.roles.findIndex((row) => row.id === id);
      if (index < 0) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Role not found.' } },
          { status: 404 },
        );
      }
      const current = store.roles[index];
      if (current.protected) {
        return HttpResponse.json(
          {
            error: {
              code: 'role_protected',
              message: 'Protected system roles cannot be edited.',
            },
          },
          { status: 409 },
        );
      }
      const body = (await request.json()) as {
        name?: string;
        label?: string;
        description?: string;
        permissionIds?: number[];
      };
      const name =
        body.name !== undefined ? normalizeRoleName(body.name) : current.name;
      const label = body.label !== undefined ? body.label.trim() : current.label;
      const description =
        body.description !== undefined
          ? body.description.trim()
          : current.description;
      if (!name || !label) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Name and label are required.',
              fields: {
                ...(name ? {} : { name: 'Name is required.' }),
                ...(label ? {} : { label: 'Label is required.' }),
              },
            },
          },
          { status: 422 },
        );
      }
      if (!ROLE_NAME_PATTERN.test(name)) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Name must match ROLE_[A-Z0-9_]+.',
              fields: { name: 'Name must match ROLE_[A-Z0-9_]+.' },
            },
          },
          { status: 422 },
        );
      }
      if (RESERVED_ROLE_NAMES.has(name) && name !== current.name) {
        return HttpResponse.json(
          {
            error: {
              code: 'name_taken',
              message: 'This system role name is reserved.',
              fields: { name: 'This system role name is reserved.' },
            },
          },
          { status: 409 },
        );
      }
      if (store.roles.some((row) => row.name === name && row.id !== id)) {
        return HttpResponse.json(
          {
            error: {
              code: 'name_taken',
              message: 'A role with this name already exists.',
              fields: { name: 'Name is already taken.' },
            },
          },
          { status: 409 },
        );
      }
      const permissionIds =
        body.permissionIds !== undefined
          ? normalizePermissionIds(body.permissionIds, store.permissions)
          : current.permissionIds;
      const updated: AdminApiRole = {
        ...current,
        name,
        label,
        description,
        permissionIds,
        permissionCount: permissionIds.length,
      };
      store.roles = store.roles
        .map((row) => (row.id === id ? updated : row))
        .sort((a, b) => a.name.localeCompare(b.name));
      return HttpResponse.json({ data: updated });
    }),

    http.delete('/admin/api/roles/:id', ({ params }) => {
      const id = Number(params.id);
      const existing = store.roles.find((row) => row.id === id);
      if (!existing) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Role not found.' } },
          { status: 404 },
        );
      }
      if (existing.protected) {
        return HttpResponse.json(
          {
            error: {
              code: 'role_protected',
              message: 'Protected system roles cannot be deleted.',
            },
          },
          { status: 409 },
        );
      }
      store.roles = store.roles.filter((row) => row.id !== id);
      return new HttpResponse(null, { status: 204 });
    }),

    http.get('/admin/api/users', () => {
      if (failListUsers) {
        return HttpResponse.json(
          {
            error: {
              code: 'server_error',
              message: 'Could not load users. Try again.',
            },
          },
          { status: 500 },
        );
      }
      return HttpResponse.json({ data: store.users });
    }),

    http.get('/admin/api/users/:id', ({ params }) => {
      const id = Number(params.id);
      const user = store.users.find((row) => row.id === id);
      if (!user) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'User not found.' } },
          { status: 404 },
        );
      }
      return HttpResponse.json({ data: user });
    }),

    http.post('/admin/api/users', async ({ request }) => {
      const body = (await request.json()) as {
        email?: string;
        password?: string;
        displayName?: string | null;
        telephone?: string | null;
        address?: string | null;
        zip?: string | null;
        city?: string | null;
        country?: string | null;
        roleIds?: number[];
        siteAssignments?: { siteId: number; roleId: number }[];
      };
      const email = normalizeEmail(body.email ?? '');
      const password = body.password ?? '';
      const displayName = (body.displayName ?? '').trim();
      const fields: Record<string, string> = {};
      if (!displayName) {
        fields.displayName = 'Name is required.';
      }
      if (!email) {
        fields.email = 'Email is required.';
      } else if (!EMAIL_PATTERN.test(email)) {
        fields.email = 'Email must be a valid email address.';
      }
      if (!password) {
        fields.password = 'Password is required.';
      } else if (password.length < 8) {
        fields.password = 'Password must be at least 8 characters.';
      }
      if (Object.keys(fields).length > 0) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'User could not be created.',
              fields,
            },
          },
          { status: 422 },
        );
      }
      if (store.users.some((row) => row.email === email)) {
        return HttpResponse.json(
          {
            error: {
              code: 'email_taken',
              message: 'A user with this email already exists.',
              fields: { email: 'Email is already taken.' },
            },
          },
          { status: 409 },
        );
      }
      const rolesResult = buildUserRoles(body.roleIds ?? [], store.roles);
      if (!rolesResult.ok) {
        return HttpResponse.json(
          { error: { code: 'invalid_role', message: rolesResult.message } },
          { status: 409 },
        );
      }
      const assignmentsResult = buildSiteAssignments(
        body.siteAssignments,
        store.sites,
        store.roles,
        nextSiteAssignmentId,
      );
      if (!assignmentsResult.ok) {
        return HttpResponse.json(
          {
            error: {
              code: assignmentsResult.code,
              message: assignmentsResult.message,
              fields: assignmentsResult.fields,
            },
          },
          { status: assignmentsResult.code === 'validation_failed' ? 422 : 409 },
        );
      }
      nextSiteAssignmentId = assignmentsResult.nextId;
      let roleIds = rolesResult.roleIds;
      let roles = rolesResult.roles;
      if (roleIds.length === 0) {
        const guest = store.roles.find((row) => row.name === 'ROLE_GUEST');
        if (guest) {
          roleIds = [guest.id];
          roles = [{ id: guest.id, name: guest.name, label: guest.label }];
        }
      }
      if (roleIds.length === 0) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'User could not be created.',
              fields: { roleIds: 'At least one role is required.' },
            },
          },
          { status: 422 },
        );
      }
      const created: AdminApiUser = {
        id: Math.max(0, ...store.users.map((row) => row.id)) + 1,
        email,
        displayName: displayName || email,
        telephone: body.telephone?.trim() || null,
        address: body.address?.trim() || null,
        zip: body.zip?.trim() || null,
        city: body.city?.trim() || null,
        country: body.country?.trim() || null,
        roleIds,
        roles,
        siteAssignments: assignmentsResult.assignments,
        roleCount: roleIds.length,
        siteAssignmentCount: assignmentsResult.assignments.length,
      };
      store.users = [...store.users, created].sort((a, b) =>
        a.email.localeCompare(b.email),
      );
      return HttpResponse.json({ data: created }, { status: 201 });
    }),

    http.patch('/admin/api/users/:id', async ({ params, request }) => {
      const id = Number(params.id);
      const index = store.users.findIndex((row) => row.id === id);
      if (index < 0) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'User not found.' } },
          { status: 404 },
        );
      }
      const current = store.users[index];
      const body = (await request.json()) as {
        email?: string;
        password?: string;
        displayName?: string | null;
        telephone?: string | null;
        address?: string | null;
        zip?: string | null;
        city?: string | null;
        country?: string | null;
        roleIds?: number[];
        siteAssignments?: { siteId: number; roleId: number }[];
      };
      if (body.password !== undefined && body.password !== '' && body.password.length < 8) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'User could not be updated.',
              fields: {
                password: 'Password must be at least 8 characters.',
              },
            },
          },
          { status: 422 },
        );
      }
      if (
        body.email === undefined &&
        (body.password === undefined || body.password === '') &&
        body.displayName === undefined &&
        body.telephone === undefined &&
        body.address === undefined &&
        body.zip === undefined &&
        body.city === undefined &&
        body.country === undefined &&
        body.roleIds === undefined &&
        body.siteAssignments === undefined
      ) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'User could not be updated.',
              fields: {
                _body: 'At least one updatable field is required.',
              },
            },
          },
          { status: 422 },
        );
      }

      let email = current.email;
      if (body.email !== undefined) {
        email = normalizeEmail(body.email);
        if (!email) {
          return HttpResponse.json(
            {
              error: {
                code: 'validation_failed',
                message: 'User could not be updated.',
                fields: { email: 'Email is required.' },
              },
            },
            { status: 422 },
          );
        }
        if (!EMAIL_PATTERN.test(email)) {
          return HttpResponse.json(
            {
              error: {
                code: 'validation_failed',
                message: 'User could not be updated.',
                fields: { email: 'Email must be a valid email address.' },
              },
            },
            { status: 422 },
          );
        }
        if (store.users.some((row) => row.email === email && row.id !== id)) {
          return HttpResponse.json(
            {
              error: {
                code: 'email_taken',
                message: 'A user with this email already exists.',
                fields: { email: 'Email is already taken.' },
              },
            },
            { status: 409 },
          );
        }
      }

      let roleIds = current.roleIds;
      let roles = current.roles;
      if (body.roleIds !== undefined) {
        const rolesResult = buildUserRoles(body.roleIds, store.roles);
        if (!rolesResult.ok) {
          return HttpResponse.json(
            { error: { code: 'invalid_role', message: rolesResult.message } },
            { status: 409 },
          );
        }
        const hadAdmin = current.roles.some((role) => role.name === 'ROLE_ADMIN');
        const willHaveAdmin = rolesResult.roles.some(
          (role) => role.name === 'ROLE_ADMIN',
        );
        if (hadAdmin && !willHaveAdmin && countAdmins(store.users, id) === 0) {
          return HttpResponse.json(
            {
              error: {
                code: 'last_admin',
                message:
                  'Cannot remove Administrator from the last Administrator account.',
              },
            },
            { status: 409 },
          );
        }
        roleIds = rolesResult.roleIds;
        roles = rolesResult.roles;
      }

      let siteAssignments = current.siteAssignments;
      if (body.siteAssignments !== undefined) {
        const assignmentsResult = buildSiteAssignments(
          body.siteAssignments,
          store.sites,
          store.roles,
          nextSiteAssignmentId,
        );
        if (!assignmentsResult.ok) {
          return HttpResponse.json(
            {
              error: {
                code: assignmentsResult.code,
                message: assignmentsResult.message,
                fields: assignmentsResult.fields,
              },
            },
            {
              status:
                assignmentsResult.code === 'validation_failed' ? 422 : 409,
            },
          );
        }
        nextSiteAssignmentId = assignmentsResult.nextId;
        siteAssignments = assignmentsResult.assignments;
      }

      const updated: AdminApiUser = {
        ...current,
        email,
        displayName:
          body.displayName !== undefined
            ? body.displayName?.trim() || null
            : current.displayName,
        telephone:
          body.telephone !== undefined
            ? body.telephone?.trim() || null
            : current.telephone,
        address:
          body.address !== undefined
            ? body.address?.trim() || null
            : current.address,
        zip: body.zip !== undefined ? body.zip?.trim() || null : current.zip,
        city:
          body.city !== undefined ? body.city?.trim() || null : current.city,
        country:
          body.country !== undefined
            ? body.country?.trim() || null
            : current.country,
        roleIds,
        roles,
        siteAssignments,
        roleCount: roleIds.length,
        siteAssignmentCount: siteAssignments.length,
      };
      store.users = store.users
        .map((row) => (row.id === id ? updated : row))
        .sort((a, b) => a.email.localeCompare(b.email));
      return HttpResponse.json({ data: updated });
    }),

    http.delete('/admin/api/users/:id', ({ params }) => {
      const id = Number(params.id);
      const existing = store.users.find((row) => row.id === id);
      if (!existing) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'User not found.' } },
          { status: 404 },
        );
      }
      if (id === store.actorUserId) {
        return HttpResponse.json(
          {
            error: {
              code: 'self_delete',
              message: 'You cannot delete your own account.',
            },
          },
          { status: 409 },
        );
      }
      if (
        existing.roles.some((role) => role.name === 'ROLE_ADMIN') &&
        countAdmins(store.users, id) === 0
      ) {
        return HttpResponse.json(
          {
            error: {
              code: 'last_admin',
              message: 'Cannot delete the last Administrator account.',
            },
          },
          { status: 409 },
        );
      }
      store.users = store.users.filter((row) => row.id !== id);
      return new HttpResponse(null, { status: 204 });
    }),

    http.post('/admin/api/users/:id/password', async ({ params, request }) => {
      const id = Number(params.id);
      const existing = store.users.find((row) => row.id === id);
      if (!existing) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'User not found.' } },
          { status: 404 },
        );
      }
      const isSelf = id === store.actorUserId;
      const body = (await request.json()) as {
        currentPassword?: string;
        password?: string;
        confirmPassword?: string;
      };
      const currentPassword = String(body.currentPassword ?? '');
      const password = String(body.password ?? '');
      const fields: Record<string, string> = {};
      if (isSelf) {
        if (!currentPassword) {
          fields.currentPassword = 'Current password is required.';
        } else if (currentPassword !== 'password') {
          // MSW fixture: accept literal "password" as the current password.
          return HttpResponse.json(
            {
              error: {
                code: 'password_mismatch',
                message: 'Current password is incorrect.',
                fields: { currentPassword: 'Current password is incorrect.' },
              },
            },
            { status: 409 },
          );
        }
      }
      if (!password) {
        fields.password = 'Password is required.';
      } else if (password.length < 8) {
        fields.password = 'Password must be at least 8 characters.';
      }
      if (
        body.confirmPassword != null &&
        String(body.confirmPassword) !== password
      ) {
        fields.confirmPassword = 'Passwords do not match.';
      }
      if (Object.keys(fields).length > 0) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Password could not be set.',
              fields,
            },
          },
          { status: 422 },
        );
      }
      return HttpResponse.json({ data: { ok: true } });
    }),

    http.get('/admin/api/sites/:siteId/explorer', ({ params }) => {
      const siteId = Number(params.siteId);
      if (!store.sites.some((row) => row.id === siteId)) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Site not found.' } },
          { status: 404 },
        );
      }
      return HttpResponse.json({ data: forestForSite(siteId) });
    }),

    http.get('/admin/api/sites/:siteId/trash', ({ params }) => {
      const siteId = Number(params.siteId);
      const forest = forestForSite(siteId);
      const trash = forest.find((row) => row.role === 'trash');
      return HttpResponse.json({
        data: {
          nodes: (trash?.children ?? [])
            .filter((row) => row.role !== 'media-asset')
            .map((row, index) => ({
              id: index + 1,
              siteId,
              parentId: null,
              tree: 'site',
              kind: row.role === 'folder' ? 'folder' : 'document',
              folderType: row.role === 'folder' ? 'normal' : null,
              slug: row.id,
              title: row.label,
              body: null,
              redirectTarget: null,
              mediaAssetId: null,
              publication: 'draft',
              publishAt: null,
              hidden: false,
              sortOrder: index,
              deletedAt: new Date().toISOString(),
              originalParentId: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            })),
          media: [],
        },
      });
    }),

    http.post('/admin/api/sites/:siteId/nodes', async ({ params, request }) => {
      const siteId = Number(params.siteId);
      const forest = forestForSite(siteId);
      const body = (await request.json()) as {
        kind?: string;
        title?: string;
        slug?: string;
        parentId?: number | null;
        tree?: string;
        mediaAssetId?: number | null;
        publication?: string;
      };
      const id = nextNodeId++;
      const kind =
        body.kind === 'folder'
          ? 'folder'
          : body.kind === 'media_ref'
            ? 'media_ref'
            : body.kind === 'redirect'
              ? 'redirect'
              : 'document';
      const item: ExplorerItem = {
        id: `node-${id}`,
        label: body.title?.trim() || 'Untitled',
        kind:
          kind === 'folder'
            ? 'folder'
            : kind === 'media_ref'
              ? 'file-image'
              : 'file-document',
        role: kind === 'folder' ? 'folder' : 'document',
        typeLabel:
          kind === 'folder'
            ? 'Folder'
            : kind === 'media_ref'
              ? 'Media reference'
              : 'HTML Document',
        children: kind === 'folder' ? [] : undefined,
      };
      const parentExplorerId =
        body.parentId == null ? null : `node-${body.parentId}`;
      const rootRole = body.tree === 'media' ? 'media-library' : 'site';
      const root = forest.find((row) => row.role === rootRole);
      const findNode = (nodes: ExplorerItem[]): ExplorerItem | null => {
        for (const node of nodes) {
          if (node.id === parentExplorerId) {
            return node;
          }
          if (node.children) {
            const hit = findNode(node.children);
            if (hit) {
              return hit;
            }
          }
        }
        return null;
      };
      const parent = parentExplorerId == null ? root : findNode(forest);
      if (parent) {
        parent.children = [...(parent.children ?? []), item];
      }
      explorerForests.set(siteId, forest);
      if (kind !== 'folder') {
        nodeBodies.set(`${siteId}:${id}`, null);
      }
      const publication = body.publication === 'published' ? 'published' : 'draft';
      nodePublications.set(`${siteId}:${id}`, publication);
      item.publication = publication;
      return HttpResponse.json(
        {
          data: {
            id,
            siteId,
            parentId: body.parentId ?? null,
            tree: body.tree === 'media' ? 'media' : 'site',
            kind,
            folderType: kind === 'folder' ? 'normal' : null,
            slug: body.slug ?? 'untitled',
            title: item.label,
            body: null,
            redirectTarget: null,
            mediaAssetId: kind === 'media_ref' ? (body.mediaAssetId ?? null) : null,
            publication,
            publishAt: null,
            hidden: false,
            sortOrder: 0,
            deletedAt: null,
            originalParentId: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
        { status: 201 },
      );
    }),

    http.post('/admin/api/sites/:siteId/nodes/:id/copy', async ({ params, request }) => {
      const siteId = Number(params.siteId);
      const nodeId = Number(params.id);
      const forest = forestForSite(siteId);
      const body = (await request.json().catch(() => ({}))) as {
        parentId?: number | null;
      };
      const sourceId = `node-${nodeId}`;
      const findById = (nodes: ExplorerItem[], id: string): ExplorerItem | null => {
        for (const node of nodes) {
          if (node.id === id) {
            return node;
          }
          if (node.children) {
            const hit = findById(node.children, id);
            if (hit) {
              return hit;
            }
          }
        }
        return null;
      };
      const source = findById(forest, sourceId);
      if (!source) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Node not found.' } },
          { status: 404 },
        );
      }
      const locationId =
        body.parentId == null
          ? (forest.find((row) => row.role === 'site')?.id ?? null)
          : `node-${body.parentId}`;
      if (!locationId) {
        return HttpResponse.json(
          { error: { code: 'invalid_parent', message: 'Parent folder is invalid.' } },
          { status: 422 },
        );
      }
      const result = pasteExplorerClipboard(forest, locationId, {
        mode: 'copy',
        items: [source],
        sourceParentId: null,
      });
      if (!result) {
        return HttpResponse.json(
          { error: { code: 'invalid_parent', message: 'Parent folder is invalid.' } },
          { status: 422 },
        );
      }
      explorerForests.set(siteId, result.tree);
      const pasted = result.pasted[0];
      const pastedNum =
        Number(String(pasted.id).replace(/^node-/, '')) || nextNodeId++;
      return HttpResponse.json(
        {
          data: {
            id: Number.isFinite(pastedNum) ? pastedNum : nextNodeId++,
            siteId,
            parentId: body.parentId ?? null,
            tree: 'site',
            kind: pasted.role === 'folder' ? 'folder' : 'document',
            folderType: pasted.role === 'folder' ? 'normal' : null,
            slug: 'copy',
            title: pasted.label,
            body: null,
            redirectTarget: null,
            mediaAssetId: null,
            publication: pasted.publication ?? 'draft',
            publishAt: null,
            hidden: false,
            sortOrder: 0,
            deletedAt: null,
            originalParentId: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
        { status: 201 },
      );
    }),

    http.get('/admin/api/sites/:siteId/nodes/:id', ({ params }) => {
      const siteId = Number(params.siteId);
      const nodeId = Number(params.id);
      const forest = forestForSite(siteId);
      const targetId = `node-${nodeId}`;
      const findById = (nodes: ExplorerItem[], id: string): ExplorerItem | null => {
        for (const node of nodes) {
          if (node.id === id) {
            return node;
          }
          if (node.children) {
            const hit = findById(node.children, id);
            if (hit) {
              return hit;
            }
          }
        }
        return null;
      };
      const found = findById(forest, targetId);
      if (!found) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Node not found.' } },
          { status: 404 },
        );
      }
      const bodyKey = `${siteId}:${nodeId}`;
      return HttpResponse.json({
        data: {
          id: nodeId,
          siteId,
          parentId: null,
          tree: 'site',
          kind: found.role === 'folder' ? 'folder' : 'document',
          folderType: found.role === 'folder' ? 'normal' : null,
          slug: 'item',
          title: found.label,
          body: nodeBodies.has(bodyKey) ? nodeBodies.get(bodyKey)! : null,
          redirectTarget: null,
          mediaAssetId: null,
          publication:
            nodePublications.get(bodyKey) ?? found.publication ?? 'draft',
          publishAt: null,
          hidden: false,
          sortOrder: 0,
          deletedAt: null,
          originalParentId: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    }),

    http.patch('/admin/api/sites/:siteId/nodes/:id', async ({ params, request }) => {
      const siteId = Number(params.siteId);
      const nodeId = Number(params.id);
      const forest = forestForSite(siteId);
      const body = (await request.json()) as {
        title?: string;
        slug?: string;
        parentId?: number | null;
        body?: string | null;
        publication?: 'draft' | 'published' | 'scheduled';
      };
      const targetId = `node-${nodeId}`;
      const findById = (nodes: ExplorerItem[], id: string): ExplorerItem | null => {
        for (const node of nodes) {
          if (node.id === id) {
            return node;
          }
          if (node.children) {
            const hit = findById(node.children, id);
            if (hit) {
              return hit;
            }
          }
        }
        return null;
      };
      const found = findById(forest, targetId);
      if (!found) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Node not found.' } },
          { status: 404 },
        );
      }
      if (body.title) {
        found.label = body.title;
      }
      const bodyKey = `${siteId}:${nodeId}`;
      if (Object.prototype.hasOwnProperty.call(body, 'body')) {
        nodeBodies.set(bodyKey, body.body ?? null);
      }
      if (body.publication) {
        nodePublications.set(bodyKey, body.publication);
        found.publication = body.publication;
        if (found.role === 'document') {
          found.kind =
            body.publication === 'draft' ? 'file-draft' : 'file-document';
        }
        if (found.role === 'folder') {
          found.kind =
            body.publication === 'draft'
              ? 'folder-draft'
              : body.publication === 'scheduled'
                ? 'folder-scheduled'
                : 'folder';
        }
      }
      explorerForests.set(siteId, forest);
      return HttpResponse.json({
        data: {
          id: nodeId,
          siteId,
          parentId: body.parentId ?? null,
          tree: 'site',
          kind: found.role === 'folder' ? 'folder' : 'document',
          folderType: found.role === 'folder' ? 'normal' : null,
          slug: body.slug ?? 'item',
          title: found.label,
          body: nodeBodies.has(bodyKey) ? nodeBodies.get(bodyKey)! : null,
          redirectTarget: null,
          mediaAssetId: null,
          publication:
            nodePublications.get(bodyKey) ?? found.publication ?? 'draft',
          publishAt: null,
          hidden: false,
          sortOrder: 0,
          deletedAt: null,
          originalParentId: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    }),

    http.delete('/admin/api/sites/:siteId/nodes/:id', ({ params }) => {
      const nodeId = Number(params.id);
      return HttpResponse.json({
        data: {
          id: nodeId,
          siteId: Number(params.siteId),
          parentId: null,
          tree: 'site',
          kind: 'document',
          folderType: null,
          slug: 'deleted',
          title: 'Deleted',
          body: null,
          redirectTarget: null,
          mediaAssetId: null,
          publication: 'draft',
          publishAt: null,
          hidden: false,
          sortOrder: 0,
          deletedAt: new Date().toISOString(),
          originalParentId: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    }),

    http.post('/admin/api/sites/:siteId/nodes/:id/restore', ({ params }) => {
      const nodeId = Number(params.id);
      return HttpResponse.json({
        data: {
          id: nodeId,
          siteId: Number(params.siteId),
          parentId: null,
          tree: 'site',
          kind: 'document',
          folderType: null,
          slug: 'restored',
          title: 'Restored',
          body: null,
          redirectTarget: null,
          mediaAssetId: null,
          publication: 'draft',
          publishAt: null,
          hidden: false,
          sortOrder: 0,
          deletedAt: null,
          originalParentId: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    }),

    http.delete('/admin/api/sites/:siteId/nodes/:id/purge', ({ params }) => {
      return HttpResponse.json({
        data: { id: Number(params.id), purged: true },
      });
    }),

    http.post('/admin/api/sites/:siteId/media', async ({ params, request }) => {
      const siteId = Number(params.siteId);
      const forest = forestForSite(siteId);
      const form = await request.formData();
      const file = form.get('file');
      if (!(file instanceof File)) {
        return HttpResponse.json(
          {
            error: {
              code: 'validation_failed',
              message: 'Multipart file field "file" is required.',
            },
          },
          { status: 422 },
        );
      }
      const rawFolder = form.get('folderNodeId');
      const folderNodeId =
        rawFolder == null || rawFolder === '' ? null : Number(rawFolder);
      const id = nextMediaId++;
      const mime = file.type || 'application/octet-stream';
      const kind =
        mime.startsWith('video/')
          ? ('file-video' as const)
          : mime.startsWith('audio/')
            ? ('file-audio' as const)
            : mime.startsWith('image/')
              ? ('file-image' as const)
              : ('file-document' as const);
      const item: ExplorerItem = {
        id: `media-${id}`,
        label: file.name || 'upload.bin',
        kind,
        role: 'media-asset',
        typeLabel: mime,
        sizeBytes: file.size,
      };
      const parentExplorerId =
        folderNodeId == null ? null : `node-${folderNodeId}`;
      const removeNothing = forest;
      const findNode = (nodes: ExplorerItem[]): ExplorerItem | null => {
        for (const node of nodes) {
          if (parentExplorerId == null && node.role === 'media-library') {
            return node;
          }
          if (parentExplorerId != null && node.id === parentExplorerId) {
            return node;
          }
          if (node.children) {
            const hit = findNode(node.children);
            if (hit) {
              return hit;
            }
          }
        }
        return null;
      };
      const parent = findNode(removeNothing);
      if (parent) {
        parent.children = [...(parent.children ?? []), item];
      }
      explorerForests.set(siteId, forest);
      return HttpResponse.json(
        {
          data: {
            id,
            siteId,
            folderNodeId,
            contentHash: '0'.repeat(64),
            storageKey: 'msw',
            mimeType: mime,
            byteSize: file.size,
            originalFilename: file.name || 'upload.bin',
            deletedAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            deduped: false,
          },
        },
        { status: 201 },
      );
    }),

    http.patch('/admin/api/sites/:siteId/media/:id', async ({ params, request }) => {
      const siteId = Number(params.siteId);
      const mediaId = Number(params.id);
      const forest = forestForSite(siteId);
      const body = (await request.json()) as { folderNodeId?: number | null };
      const mediaExplorerId = `media-${mediaId}`;
      const findById = (nodes: ExplorerItem[], id: string): ExplorerItem | null => {
        for (const node of nodes) {
          if (node.id === id) {
            return node;
          }
          if (node.children) {
            const hit = findById(node.children, id);
            if (hit) {
              return hit;
            }
          }
        }
        return null;
      };
      const asset = findById(forest, mediaExplorerId);
      if (!asset) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Media asset not found.' } },
          { status: 404 },
        );
      }
      const parentExplorerId =
        body.folderNodeId == null ? null : `node-${body.folderNodeId}`;
      const removeFrom = (nodes: ExplorerItem[]): ExplorerItem[] =>
        nodes
          .filter((node) => node.id !== mediaExplorerId)
          .map((node) =>
            node.children
              ? { ...node, children: removeFrom(node.children) }
              : node,
          );
      let next = removeFrom(forest);
      const findNode = (nodes: ExplorerItem[]): ExplorerItem | null => {
        for (const node of nodes) {
          if (parentExplorerId == null && node.role === 'media-library') {
            return node;
          }
          if (parentExplorerId != null && node.id === parentExplorerId) {
            return node;
          }
          if (node.children) {
            const hit = findNode(node.children);
            if (hit) {
              return hit;
            }
          }
        }
        return null;
      };
      const parent = findNode(next);
      if (parent) {
        parent.children = [...(parent.children ?? []), asset];
      }
      explorerForests.set(siteId, next);
      return HttpResponse.json({
        data: {
          id: mediaId,
          siteId,
          folderNodeId: body.folderNodeId ?? null,
          contentHash: '0'.repeat(64),
          storageKey: 'msw',
          mimeType: 'application/octet-stream',
          byteSize: asset.sizeBytes ?? 0,
          originalFilename: asset.label,
          deletedAt: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    }),

    http.get('/admin/api/sites/:siteId/media/:id/usage', () => {
      return HttpResponse.json({
        data: { mediaRefs: [], embeds: [] },
      });
    }),

    http.delete('/admin/api/sites/:siteId/media/:id', ({ params }) => {
      return HttpResponse.json({
        data: {
          id: Number(params.id),
          siteId: Number(params.siteId),
          folderNodeId: null,
          contentHash: '0'.repeat(64),
          storageKey: 'msw',
          mimeType: 'application/octet-stream',
          byteSize: 0,
          originalFilename: 'file.bin',
          deletedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          cascadedMediaRefIds: [],
        },
      });
    }),

    http.post('/admin/api/sites/:siteId/media/:id/restore', ({ params }) => {
      return HttpResponse.json({
        data: {
          id: Number(params.id),
          siteId: Number(params.siteId),
          folderNodeId: null,
          contentHash: '0'.repeat(64),
          storageKey: 'msw',
          mimeType: 'application/octet-stream',
          byteSize: 0,
          originalFilename: 'file.bin',
          deletedAt: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    }),

    http.delete('/admin/api/sites/:siteId/media/:id/purge', ({ params }) => {
      return HttpResponse.json({
        data: { id: Number(params.id), purged: true },
      });
    }),

    http.get('/admin/api/sites/:siteId/settings', ({ params }) => {
      const siteId = Number(params.siteId);
      const site = store.sites.find((row) => row.id === siteId);
      if (!site) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Site not found.' } },
          { status: 404 },
        );
      }
      const hosts = store.hosts.filter((row) => row.siteId === siteId);
      return HttpResponse.json({
        data: {
          siteId,
          slug: site.slug,
          name: site.name,
          description: null,
          themeId: site.themeId,
          protected: site.protected,
          faviconMediaId: null,
          favicon: null,
          hosts: hosts.map((row) => ({
            id: row.id,
            host: row.host,
            surface: row.surface,
            verification: row.verification,
            enabled: row.enabled,
            protected: row.protected,
          })),
          assignments: [],
          capabilities: { manageHosts: true, manageUsers: true },
        },
      });
    }),

    http.patch('/admin/api/sites/:siteId/settings', async ({ params, request }) => {
      const siteId = Number(params.siteId);
      const site = store.sites.find((row) => row.id === siteId);
      if (!site) {
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Site not found.' } },
          { status: 404 },
        );
      }
      const body = (await request.json()) as {
        name?: string;
        description?: string | null;
        faviconMediaId?: number | null;
      };
      if (body.name != null) {
        site.name = String(body.name).trim() || site.name;
      }
      const hosts = store.hosts.filter((row) => row.siteId === siteId);
      return HttpResponse.json({
        data: {
          siteId,
          slug: site.slug,
          name: site.name,
          description: body.description ?? null,
          themeId: site.themeId,
          protected: site.protected,
          faviconMediaId: body.faviconMediaId ?? null,
          favicon: null,
          hosts: hosts.map((row) => ({
            id: row.id,
            host: row.host,
            surface: row.surface,
            verification: row.verification,
            enabled: row.enabled,
            protected: row.protected,
          })),
          assignments: [],
          capabilities: { manageHosts: true, manageUsers: true },
        },
      });
    }),
  ];
}

/** List Sites fails with 500. */
export function createFailingSitesListHandlers(): RequestHandler[] {
  return createAdminApiHandlers({ failListSites: true });
}

/** Empty Permissions list. */
export function createEmptyPermissionsHandlers(): RequestHandler[] {
  return createAdminApiHandlers({ permissions: [] });
}

/** List Permissions fails with 500. */
export function createFailingPermissionsListHandlers(): RequestHandler[] {
  return createAdminApiHandlers({ failListPermissions: true });
}

/** Empty Roles list. */
export function createEmptyRolesHandlers(): RequestHandler[] {
  return createAdminApiHandlers({ roles: [] });
}

/** List Roles fails with 500. */
export function createFailingRolesListHandlers(): RequestHandler[] {
  return createAdminApiHandlers({ failListRoles: true });
}

/** Empty Users list. */
export function createEmptyUsersHandlers(): RequestHandler[] {
  return createAdminApiHandlers({ users: [] });
}

/** List Users fails with 500. */
export function createFailingUsersListHandlers(): RequestHandler[] {
  return createAdminApiHandlers({ failListUsers: true });
}
