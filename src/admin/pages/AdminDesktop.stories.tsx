import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, screen, userEvent, waitFor, within } from 'storybook/test';
import { buildDemoSiteExplorerTree } from '../bricks/FileExplorerWindow';
import type { AdminApiClient, AdminApiHost, AdminApiPermission, AdminApiResult, AdminApiRole, AdminApiSite, AdminApiUser } from '../api';
import {
  createAdminApiHandlers,
  createFailingSitesListHandlers,
  MSW_SAMPLE_USERS,
} from '../api/msw';
import { AdminDesktop } from './AdminDesktop';


async function openControlPanelFromStartMenu(
  canvas: ReturnType<typeof within>,
) {
  await userEvent.click(canvas.getByRole('button', { name: 'Menu' }));
  await userEvent.click(canvas.getByRole('menuitem', { name: 'Control Panel' }));
}

const SAMPLE_SITES = [
  { id: 1, name: 'Example Site', slug: 'example', enabled: true },
  { id: 2, name: 'Docs', slug: 'docs', enabled: true },
];

const SAMPLE_API_SITES: AdminApiSite[] = [
  { id: 1, name: 'Example Site', slug: 'example', themeId: 'default', enabled: true, protected: false, hostCount: 2, faviconMediaId: null },
  { id: 2, name: 'Docs', slug: 'docs', themeId: 'default', enabled: true, protected: false, hostCount: 1, faviconMediaId: null },
];

const SAMPLE_API_HOSTS: AdminApiHost[] = [
  {
    id: 10,
    host: 'admin.example.test',
    siteId: 1,
    siteSlug: 'example',
    siteName: 'Example Site',
    surface: 'admin',
    verification: 'verified',
    enabled: true,
    protected: false,
  },
  {
    id: 11,
    host: 'www.example.test',
    siteId: 1,
    siteSlug: 'example',
    siteName: 'Example Site',
    surface: 'site',
    verification: 'verified',
    enabled: true,
    protected: false,
  },
];

const SAMPLE_API_PERMISSIONS: AdminApiPermission[] = [
  {
    id: 1,
    name: 'content.edit',
    label: 'Edit content',
    description: 'Allows editing site content.',
  },
  {
    id: 2,
    name: 'content.publish',
    label: 'Publish content',
    description: '',
  },
];

const SAMPLE_API_ROLES: AdminApiRole[] = [
  {
    id: 1,
    name: 'ROLE_ADMIN',
    label: 'Admin',
    description: 'Full platform access.',
    protected: true,
    permissionIds: [],
    permissionCount: 0,
  },
  {
    id: 2,
    name: 'ROLE_SITE_ADMIN',
    label: 'Site Admin',
    description: 'Administer assigned sites.',
    protected: true,
    permissionIds: [],
    permissionCount: 0,
  },
  {
    id: 3,
    name: 'ROLE_AUTHOR',
    label: 'Author',
    description: 'Edit and publish content.',
    protected: false,
    permissionIds: [1, 2],
    permissionCount: 2,
  },
];

function createMockAdminApi(
  initialSites: AdminApiSite[],
  initialHosts: AdminApiHost[] = [],
  initialPermissions: AdminApiPermission[] = [],
  initialRoles: AdminApiRole[] = [],
  initialUsers: AdminApiUser[] = MSW_SAMPLE_USERS,
): AdminApiClient {
  let siteRows = [...initialSites];
  let hostRows = [...initialHosts];
  let permissionRows = [...initialPermissions];
  let roleRows = [...initialRoles];
  let userRows = structuredClone(initialUsers);
  return {
    listSites: async () => ({ ok: true, status: 200, data: [...siteRows] }),
    getSite: async (id) => {
      const site = siteRows.find((row) => row.id === id);
      if (!site) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Site not found.' },
        };
      }
      return { ok: true, status: 200, data: site };
    },
    createSite: async (body) => {
      const created: AdminApiSite = {
        id: Math.max(0, ...siteRows.map((row) => row.id)) + 1,
        name: body.name,
        slug: body.slug,
        themeId: 'default',
        enabled: body.enabled ?? true,
        protected: false,
        hostCount: 0, faviconMediaId: null,
      };
      siteRows = [...siteRows, created];
      return { ok: true, status: 201, data: created };
    },
    updateSite: async (id, body) => {
      const existing = siteRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Site not found.' },
        };
      }
      if (
        body.slug != null &&
        siteRows.some((row) => row.slug === body.slug && row.id !== id)
      ) {
        return {
          ok: false,
          status: 409,
          error: {
            code: 'slug_taken',
            message: 'A site with this slug already exists.',
            fields: { slug: 'Slug is already taken.' },
          },
        };
      }
      const updated: AdminApiSite = {
        ...existing,
        name: body.name ?? existing.name,
        slug: body.slug ?? existing.slug,
        enabled: body.enabled ?? existing.enabled,
      };
      siteRows = siteRows.map((row) => (row.id === id ? updated : row));
      return { ok: true, status: 200, data: updated };
    },
    deleteSite: async (id) => {
      const existing = siteRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Site not found.' },
        };
      }
      if (hostRows.some((row) => row.siteId === id)) {
        return {
          ok: false,
          status: 409,
          error: {
            code: 'hosts_assigned',
            message: 'Unassign or delete hosts before deleting this site.',
          },
        };
      }
      siteRows = siteRows.filter((row) => row.id !== id);
      return { ok: true, status: 204, data: undefined };
    },
    listHosts: async () => ({ ok: true, status: 200, data: [...hostRows] }),
    getHost: async (id) => {
      const host = hostRows.find((row) => row.id === id);
      if (!host) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Host not found.' },
        };
      }
      return { ok: true, status: 200, data: host };
    },
    createHost: async (body) => {
      const created: AdminApiHost = {
        id: Math.max(0, ...hostRows.map((row) => row.id)) + 1,
        host: body.host,
        siteId: null,
        siteSlug: null,
        siteName: null,
        surface: body.surface ?? 'site',
        verification: 'pending',
        enabled: body.enabled ?? true,
        protected: false,
      };
      hostRows = [...hostRows, created];
      return { ok: true, status: 201, data: created };
    },
    updateHost: async (id, body) => {
      const existing = hostRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Host not found.' },
        };
      }
      const site =
        body.siteId === undefined
          ? undefined
          : body.siteId == null
            ? null
            : siteRows.find((row) => row.id === body.siteId);
      if (site === null && existing.siteId != null) {
        siteRows = siteRows.map((row) =>
          row.id === existing.siteId
            ? { ...row, hostCount: Math.max(0, row.hostCount - 1) }
            : row,
        );
      }
      if (site && existing.siteId == null) {
        siteRows = siteRows.map((row) =>
          row.id === site.id ? { ...row, hostCount: row.hostCount + 1 } : row,
        );
      }
      const updated: AdminApiHost = {
        ...existing,
        host: body.host ?? existing.host,
        surface: body.surface ?? existing.surface,
        enabled: body.enabled ?? existing.enabled,
        siteId: site === undefined ? existing.siteId : site?.id ?? null,
        siteSlug: site === undefined ? existing.siteSlug : site?.slug ?? null,
        siteName: site === undefined ? existing.siteName : site?.name ?? null,
        verification:
          body.host != null && body.host !== existing.host
            ? 'pending'
            : existing.verification,
      };
      hostRows = hostRows.map((row) => (row.id === id ? updated : row));
      return { ok: true, status: 200, data: updated };
    },
    deleteHost: async (id) => {
      const existing = hostRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Host not found.' },
        };
      }
      hostRows = hostRows.filter((row) => row.id !== id);
      if (existing.siteId != null) {
        siteRows = siteRows.map((row) =>
          row.id === existing.siteId
            ? { ...row, hostCount: Math.max(0, row.hostCount - 1) }
            : row,
        );
      }
      return { ok: true, status: 200, data: { deleted: true as const } };
    },
    unassignHost: async (id) => {
      const existing = hostRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Host not found.' },
        };
      }
      if (existing.siteId != null) {
        siteRows = siteRows.map((row) =>
          row.id === existing.siteId
            ? { ...row, hostCount: Math.max(0, row.hostCount - 1) }
            : row,
        );
      }
      const updated: AdminApiHost = {
        ...existing,
        siteId: null,
        siteSlug: null,
        siteName: null,
      };
      hostRows = hostRows.map((row) => (row.id === id ? updated : row));
      return { ok: true, status: 200, data: updated };
    },
    verifyHost: async (id) => {
      const existing = hostRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Host not found.' },
        };
      }
      if (existing.verification !== 'pending') {
        return {
          ok: false,
          status: 422,
          error: {
            code: 'not_pending',
            message: 'Only pending hosts can be verified.',
          },
        };
      }
      const updated: AdminApiHost = { ...existing, verification: 'verified' };
      hostRows = hostRows.map((row) => (row.id === id ? updated : row));
      return { ok: true, status: 200, data: updated };
    },
    assignHost: async (id, body) => {
      const existing = hostRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Host not found.' },
        };
      }
      if (existing.verification !== 'verified' || existing.siteId != null) {
        return {
          ok: false,
          status: 422,
          error: {
            code: 'not_assignable',
            message: 'Only verified, unassigned hosts can be assigned to a site.',
          },
        };
      }
      const site = siteRows.find((row) => row.id === body.siteId);
      if (!site) {
        return {
          ok: false,
          status: 404,
          error: { code: 'site_not_found', message: 'The selected site does not exist.' },
        };
      }
      const updated: AdminApiHost = {
        ...existing,
        siteId: site.id,
        siteSlug: site.slug,
        siteName: site.name,
      };
      hostRows = hostRows.map((row) => (row.id === id ? updated : row));
      siteRows = siteRows.map((row) =>
        row.id === site.id ? { ...row, hostCount: row.hostCount + 1 } : row,
      );
      return { ok: true, status: 200, data: updated };
    },
    getSettings: async () => {
      const admin = hostRows.find(
        (row) =>
          row.surface === 'admin' &&
          row.verification === 'verified' &&
          row.enabled &&
          row.siteSlug === 'main',
      );
      return {
        ok: true as const,
        status: 200,
        data: {
          adminAccess: 'path' as const,
          effectiveAdminAccess: 'path' as const,
          domainAvailable: admin != null,
          adminHost: admin ? { id: admin.id, host: admin.host } : null,
          paths: {
            admin: '/admin',
            adminApi: '/admin/api',
            publicApi: '/api',
            login: '/login',
            register: '/register',
          },
          symfonyDebugToolbar: true,
          symfonyDebugToolbarEditable: true,
        },
      };
    },
    updateSettings: async (body) => {
      const admin = hostRows.find(
        (row) =>
          row.surface === 'admin' &&
          row.verification === 'verified' &&
          row.enabled &&
          row.siteSlug === 'main',
      );
      const adminAccess = body.adminAccess ?? 'path';
      return {
        ok: true as const,
        status: 200,
        data: {
          adminAccess,
          effectiveAdminAccess: adminAccess,
          domainAvailable: admin != null,
          adminHost: admin ? { id: admin.id, host: admin.host } : null,
          paths: {
            admin: '/admin',
            adminApi: '/admin/api',
            publicApi: '/api',
            login: '/login',
            register: '/register',
          },
          symfonyDebugToolbar: body.symfonyDebugToolbar ?? true,
          symfonyDebugToolbarEditable: true,
        },
      };
    },
    listPermissions: async () => ({ ok: true, status: 200, data: [...permissionRows] }),
    getPermission: async (id) => {
      const permission = permissionRows.find((row) => row.id === id);
      if (!permission) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Permission not found.' },
        };
      }
      return { ok: true, status: 200, data: permission };
    },
    createPermission: async (body) => {
      const name = body.name.trim().toLowerCase();
      if (permissionRows.some((row) => row.name === name)) {
        return {
          ok: false,
          status: 409,
          error: {
            code: 'name_taken',
            message: 'A permission with this name already exists.',
            fields: { name: 'Name is already taken.' },
          },
        };
      }
      const created: AdminApiPermission = {
        id: Math.max(0, ...permissionRows.map((row) => row.id)) + 1,
        name,
        label: body.label,
        description: body.description ?? '',
      };
      permissionRows = [...permissionRows, created];
      return { ok: true, status: 201, data: created };
    },
    updatePermission: async (id, body) => {
      const existing = permissionRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Permission not found.' },
        };
      }
      const name = body.name != null ? body.name.trim().toLowerCase() : existing.name;
      if (permissionRows.some((row) => row.name === name && row.id !== id)) {
        return {
          ok: false,
          status: 409,
          error: {
            code: 'name_taken',
            message: 'A permission with this name already exists.',
            fields: { name: 'Name is already taken.' },
          },
        };
      }
      const updated: AdminApiPermission = {
        ...existing,
        name,
        label: body.label ?? existing.label,
        description: body.description ?? existing.description,
      };
      permissionRows = permissionRows.map((row) => (row.id === id ? updated : row));
      return { ok: true, status: 200, data: updated };
    },
    deletePermission: async (id) => {
      if (!permissionRows.some((row) => row.id === id)) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Permission not found.' },
        };
      }
      permissionRows = permissionRows.filter((row) => row.id !== id);
      return { ok: true, status: 204, data: undefined };
    },
    listRoles: async () => ({ ok: true, status: 200, data: [...roleRows] }),
    getRole: async (id) => {
      const role = roleRows.find((row) => row.id === id);
      if (!role) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Role not found.' },
        };
      }
      return { ok: true, status: 200, data: role };
    },
    createRole: async (body) => {
      const name = body.name.trim().toUpperCase();
      if (roleRows.some((row) => row.name === name)) {
        return {
          ok: false,
          status: 409,
          error: {
            code: 'name_taken',
            message: 'A role with this name already exists.',
            fields: { name: 'Name is already taken.' },
          },
        };
      }
      const permissionIds = [...new Set(body.permissionIds ?? [])];
      const created: AdminApiRole = {
        id: Math.max(0, ...roleRows.map((row) => row.id)) + 1,
        name,
        label: body.label,
        description: body.description ?? '',
        protected: false,
        permissionIds,
        permissionCount: permissionIds.length,
      };
      roleRows = [...roleRows, created];
      return { ok: true, status: 201, data: created };
    },
    updateRole: async (id, body) => {
      const existing = roleRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Role not found.' },
        };
      }
      if (existing.protected) {
        return {
          ok: false,
          status: 409,
          error: {
            code: 'role_protected',
            message: 'Protected system roles cannot be edited.',
          },
        };
      }
      const name = body.name != null ? body.name.trim().toUpperCase() : existing.name;
      if (roleRows.some((row) => row.name === name && row.id !== id)) {
        return {
          ok: false,
          status: 409,
          error: {
            code: 'name_taken',
            message: 'A role with this name already exists.',
            fields: { name: 'Name is already taken.' },
          },
        };
      }
      const permissionIds =
        body.permissionIds !== undefined
          ? [...new Set(body.permissionIds)]
          : existing.permissionIds;
      const updated: AdminApiRole = {
        ...existing,
        name,
        label: body.label ?? existing.label,
        description:
          body.description !== undefined
            ? body.description
            : existing.description,
        permissionIds,
        permissionCount: permissionIds.length,
      };
      roleRows = roleRows.map((row) => (row.id === id ? updated : row));
      return { ok: true, status: 200, data: updated };
    },
    deleteRole: async (id) => {
      const existing = roleRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'Role not found.' },
        };
      }
      if (existing.protected) {
        return {
          ok: false,
          status: 409,
          error: {
            code: 'role_protected',
            message: 'Protected system roles cannot be deleted.',
          },
        };
      }
      roleRows = roleRows.filter((row) => row.id !== id);
      return { ok: true, status: 204, data: undefined };
    },
    listUsers: async () => ({ ok: true, status: 200, data: [...userRows] }),
    getUser: async (id) => {
      const user = userRows.find((row) => row.id === id);
      if (!user) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'User not found.' },
        };
      }
      return { ok: true, status: 200, data: user };
    },
    createUser: async (body) => {
      const email = body.email.trim().toLowerCase();
      if (userRows.some((row) => row.email === email)) {
        return {
          ok: false,
          status: 409,
          error: {
            code: 'email_taken',
            message: 'A user with this email already exists.',
            fields: { email: 'Email is already taken.' },
          },
        };
      }
      const roleIds = [...new Set(body.roleIds ?? [])];
      const roles = roleIds
        .map((roleId) => roleRows.find((row) => row.id === roleId))
        .filter((row): row is AdminApiRole => row != null)
        .map((row) => ({ id: row.id, name: row.name, label: row.label }));
      const siteAssignments = (body.siteAssignments ?? []).map((row, index) => {
        const site = siteRows.find((s) => s.id === row.siteId);
        const role = roleRows.find((r) => r.id === row.roleId);
        return {
          id: index + 1,
          siteId: row.siteId,
          siteName: site?.name ?? `Site ${row.siteId}`,
          roleId: row.roleId,
          roleName: role?.name ?? `ROLE_${row.roleId}`,
          roleLabel: role?.label ?? `Role ${row.roleId}`,
        };
      });
      const created: AdminApiUser = {
        id: Math.max(0, ...userRows.map((row) => row.id)) + 1,
        email,
        displayName: body.displayName?.trim() || null,
        telephone: body.telephone?.trim() || null,
        address: body.address?.trim() || null,
        zip: body.zip?.trim() || null,
        city: body.city?.trim() || null,
        country: body.country?.trim() || null,
        roleIds: roles.map((row) => row.id),
        roles,
        siteAssignments,
        roleCount: roles.length,
        siteAssignmentCount: siteAssignments.length,
      };
      userRows = [...userRows, created].sort((a, b) =>
        a.email.localeCompare(b.email),
      );
      return { ok: true, status: 201, data: created };
    },
    updateUser: async (id, body) => {
      const existing = userRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'User not found.' },
        };
      }
      const email =
        body.email != null ? body.email.trim().toLowerCase() : existing.email;
      if (userRows.some((row) => row.email === email && row.id !== id)) {
        return {
          ok: false,
          status: 409,
          error: {
            code: 'email_taken',
            message: 'A user with this email already exists.',
            fields: { email: 'Email is already taken.' },
          },
        };
      }
      const roleIds =
        body.roleIds !== undefined
          ? [...new Set(body.roleIds)]
          : existing.roleIds;
      const roles = roleIds
        .map((roleId) => roleRows.find((row) => row.id === roleId))
        .filter((row): row is AdminApiRole => row != null)
        .map((row) => ({ id: row.id, name: row.name, label: row.label }));
      const siteAssignments =
        body.siteAssignments !== undefined
          ? body.siteAssignments.map((row, index) => {
              const site = siteRows.find((s) => s.id === row.siteId);
              const role = roleRows.find((r) => r.id === row.roleId);
              return {
                id: index + 1,
                siteId: row.siteId,
                siteName: site?.name ?? `Site ${row.siteId}`,
                roleId: row.roleId,
                roleName: role?.name ?? `ROLE_${row.roleId}`,
                roleLabel: role?.label ?? `Role ${row.roleId}`,
              };
            })
          : existing.siteAssignments;
      const updated: AdminApiUser = {
        ...existing,
        email,
        displayName:
          body.displayName !== undefined
            ? body.displayName?.trim() || null
            : existing.displayName,
        telephone:
          body.telephone !== undefined
            ? body.telephone?.trim() || null
            : existing.telephone,
        address:
          body.address !== undefined
            ? body.address?.trim() || null
            : existing.address,
        zip: body.zip !== undefined ? body.zip?.trim() || null : existing.zip,
        city:
          body.city !== undefined ? body.city?.trim() || null : existing.city,
        country:
          body.country !== undefined
            ? body.country?.trim() || null
            : existing.country,
        roleIds: roles.map((row) => row.id),
        roles,
        siteAssignments,
        roleCount: roles.length,
        siteAssignmentCount: siteAssignments.length,
      };
      userRows = userRows
        .map((row) => (row.id === id ? updated : row))
        .sort((a, b) => a.email.localeCompare(b.email));
      return { ok: true, status: 200, data: updated };
    },
    deleteUser: async (id) => {
      const existing = userRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'User not found.' },
        };
      }
      userRows = userRows.filter((row) => row.id !== id);
      return { ok: true, status: 204, data: undefined };
    },
    setUserPassword: async (
      id,
      body,
    ): Promise<AdminApiResult<{ ok: true }>> => {
      const existing = userRows.find((row) => row.id === id);
      if (!existing) {
        return {
          ok: false,
          status: 404,
          error: { code: 'not_found', message: 'User not found.' },
        };
      }
      const isSelf = id === 1;
      if (isSelf) {
        if (!body.currentPassword) {
          return {
            ok: false,
            status: 422,
            error: {
              code: 'validation_failed',
              message: 'Password could not be set.',
              fields: { currentPassword: 'Current password is required.' },
            },
          };
        }
        if (body.currentPassword !== 'password') {
          return {
            ok: false,
            status: 409,
            error: {
              code: 'password_mismatch',
              message: 'Current password is incorrect.',
              fields: { currentPassword: 'Current password is incorrect.' },
            },
          };
        }
      }
      if (!body.password || body.password.length < 8) {
        return {
          ok: false,
          status: 422,
          error: {
            code: 'validation_failed',
            message: 'Password could not be set.',
            fields: {
              password: !body.password
                ? 'Password is required.'
                : 'Password must be at least 8 characters.',
            },
          },
        };
      }
      return { ok: true, status: 200, data: { ok: true } };
    },
    getMe: async () => ({
      ok: true,
      status: 200,
      data: {
        user: 'admin@example.test',
        id: 1,
        email: 'admin@example.test',
        roles: ['ROLE_ADMIN', 'ROLE_USER'],
        capabilities: {
          listUsers: true,
          viewUser: true,
          createUser: true,
          editUser: true,
          deleteUser: true,
        },
      },
    }),
    getExplorerForest: async (siteId) => {
      const site = siteRows.find((row) => row.id === siteId);
      return {
        ok: true,
        status: 200,
        data: buildDemoSiteExplorerTree(site ?? { id: siteId, name: 'Site' }),
      };
    },
    getContentTrash: async () => ({
      ok: true,
      status: 200,
      data: { nodes: [], media: [] },
    }),
    createContentNode: async () => ({
      ok: false,
      status: 501,
      error: { code: 'not_implemented', message: 'Use MSW story for content mutations.' },
    }),
    updateContentNode: async () => ({
      ok: false,
      status: 501,
      error: { code: 'not_implemented', message: 'Use MSW story for content mutations.' },
    }),
    deleteContentNode: async () => ({
      ok: false,
      status: 501,
      error: { code: 'not_implemented', message: 'Use MSW story for content mutations.' },
    }),
    restoreContentNode: async () => ({
      ok: false,
      status: 501,
      error: { code: 'not_implemented', message: 'Use MSW story for content mutations.' },
    }),
    purgeContentNode: async () => ({
      ok: true,
      status: 200,
      data: { id: 0, purged: true as const },
    }),
    uploadMedia: async () => ({
      ok: false,
      status: 501,
      error: { code: 'not_implemented', message: 'Use MSW story for media upload.' },
    }),
    getMediaUsage: async () => ({
      ok: true,
      status: 200,
      data: { mediaRefs: [], embeds: [] },
    }),
    deleteMedia: async () => ({
      ok: false,
      status: 501,
      error: { code: 'not_implemented', message: 'Use MSW story for media mutations.' },
    }),
    restoreMedia: async () => ({
      ok: false,
      status: 501,
      error: { code: 'not_implemented', message: 'Use MSW story for media mutations.' },
    }),
    purgeMedia: async () => ({
      ok: true,
      status: 200,
      data: { id: 0, purged: true as const },
    }),
    getSiteSettings: async (siteId) => {
      const site = siteRows.find((row) => row.id === siteId);
      return {
        ok: true,
        status: 200,
        data: {
          siteId,
          slug: site?.slug ?? 'site',
          name: site?.name ?? 'Site',
          description: null,
          themeId: site?.themeId ?? 'default',
          protected: site?.protected ?? false,
          faviconMediaId: null,
          favicon: null,
          hosts: hostRows
            .filter((row) => row.siteId === siteId)
            .map((row) => ({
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
      };
    },
    updateSiteSettings: async (siteId, body) => {
      const site = siteRows.find((row) => row.id === siteId);
      if (site && body.name) {
        site.name = body.name;
      }
      return {
        ok: true,
        status: 200,
        data: {
          siteId,
          slug: site?.slug ?? 'site',
          name: site?.name ?? body.name ?? 'Site',
          description: body.description ?? null,
          themeId: site?.themeId ?? 'default',
          protected: site?.protected ?? false,
          faviconMediaId: body.faviconMediaId ?? null,
          favicon: null,
          hosts: hostRows
            .filter((row) => row.siteId === siteId)
            .map((row) => ({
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
      };
    },
  };
}
function stylePx(element: HTMLElement, prop: 'left' | 'top' | 'width' | 'height'): number {
  return Number.parseFloat(element.style[prop] || '0');
}

/** Realistic pointer drag — works in Vitest browser and Chromatic. */
async function pointerDrag(
  target: Element,
  from: { clientX: number; clientY: number },
  to: { clientX: number; clientY: number },
) {
  await userEvent.pointer([
    { keys: '[MouseLeft>]', target, coords: from },
    { coords: to },
    { keys: '[/MouseLeft]' },
  ]);
}
/** Docs: fixed-height teal canvas; Canvas keeps fullscreen body desktop. */
const withDocsDesktopFrame: Decorator = (Story, context) => {
  if (context.viewMode !== 'docs') {
    return <Story />;
  }
  return (
    <div className="sb-admin-desktop-docs">
      <Story />
    </div>
  );
};

const meta = {
  title: 'Admin/Components/AdminDesktop',
  component: AdminDesktop,
  decorators: [withDocsDesktopFrame],
  parameters: {
    layout: 'fullscreen',
    backgrounds: { value: 'desktop' },
    docs: {
      description: {
        component:
          'Admin desktop shell: window drag/resize/maximize, desktop icon drag, taskbar, Start menu, and localStorage persistence.',
      },
      source: {
        language: 'tsx',
        code: `import { AdminDesktop } from '@webhemi/ui';

<AdminDesktop
  sites={[
    { id: 1, name: 'Example Site', slug: 'example', enabled: true },
  ]}
/>`,
      },
    },
  },
  args: {
    sites: SAMPLE_SITES,
    // Rich fixture in Storybook; product PHP path uses empty roots by default.
    explorerTreeForSite: buildDemoSiteExplorerTree,
    logoutHref: '/logout',
    // Isolation for interaction tests (product default key is enabled in app).
    persistenceKey: false as const,
    // Ignore Storybook iframe query; deep-link stories set this explicitly.
    locationSearch: '',
  },
} satisfies Meta<typeof AdminDesktop>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const OpenControlPanel: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);
    await expect(canvas.getByText('Control Panel', { selector: '.title-bar-text' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Sites' })).toBeVisible();
  },
};

export const OpenSitesWindow: Story = {
  args: {
    sitesApi: createMockAdminApi(SAMPLE_API_SITES, SAMPLE_API_HOSTS),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Sites' }));

    const sitesHost = canvasElement.querySelector('#sites') as HTMLElement;
    await expect(sitesHost).toBeTruthy();
    await expect(sitesHost).toHaveAttribute('data-shell-window', 'sites');
    await expect(
      within(sitesHost).getByText('Sites', { selector: '.title-bar-text' }),
    ).toBeVisible();
    await expect(within(sitesHost).getByRole('button', { name: /^new$/i })).toBeEnabled();

    const table = await within(sitesHost).findByRole('table', { name: 'Sites' });
    await expect(within(table).getByText('Example Site')).toBeVisible();
    await expect(within(table).getByText('Docs')).toBeVisible();
  },
};

export const OpenHostsWindow: Story = {
  args: {
    sitesApi: createMockAdminApi(SAMPLE_API_SITES, SAMPLE_API_HOSTS),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Hosts' }));

    const hostsHost = canvasElement.querySelector('#hosts') as HTMLElement;
    await expect(hostsHost).toBeTruthy();
    await expect(hostsHost).toHaveAttribute('data-shell-window', 'hosts');
    await expect(
      within(hostsHost).getByText('Hosts', { selector: '.title-bar-text' }),
    ).toBeVisible();
    await expect(within(hostsHost).getByRole('button', { name: /^new$/i })).toBeEnabled();

    const table = await within(hostsHost).findByRole('table', { name: 'Hosts' });
    await expect(within(table).getByText('admin.example.test')).toBeVisible();
    await expect(within(table).getByText('www.example.test')).toBeVisible();
  },
};

export const OpenSiteExplorer: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Example Site' }));
    await expect(
      canvas.getByText('Example Site', { selector: '.title-bar-text' }),
    ).toBeVisible();
    await expect(canvas.getByRole('menuitem', { name: 'File' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Up one level' })).toBeDisabled();
    const content = within(
      canvasElement.querySelector('.explorer-content') as HTMLElement,
    );
    await expect(content.getByText('About')).toBeVisible();
  },
};

export const ActiveInactive: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await openControlPanelFromStartMenu(canvas);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Example Site' }));

    const controlPanel = canvasElement.querySelector('#control-panel') as HTMLElement;
    const siteWindow = canvasElement.querySelector('#site-1') as HTMLElement;
    await expect(controlPanel).toBeTruthy();
    await expect(siteWindow).toBeTruthy();
    await expect(controlPanel).toHaveAttribute('data-shell-window', 'control-panel');
    await expect(siteWindow).toHaveAttribute('data-shell-window', 'site-1');

    const siteTitleBar = siteWindow.querySelector('.title-bar') as HTMLElement;
    const cpTitleBar = controlPanel.querySelector('.title-bar') as HTMLElement;
    await expect(siteTitleBar).not.toHaveClass('inactive');
    await expect(cpTitleBar).toHaveClass('inactive');

    await userEvent.click(cpTitleBar);
    await expect(cpTitleBar).not.toHaveClass('inactive');
    await expect(siteTitleBar).toHaveClass('inactive');
  },
};

export const TitleBarDrag: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);

    const host = canvasElement.querySelector('#control-panel') as HTMLElement;
    const titleBar = host.querySelector('.title-bar') as HTMLElement;
    const startLeft = stylePx(host, 'left');
    const startTop = stylePx(host, 'top');

    await pointerDrag(titleBar, { clientX: 120, clientY: 40 }, { clientX: 220, clientY: 120 });

    await expect(stylePx(host, 'left')).toBeGreaterThan(startLeft);
    await expect(stylePx(host, 'top')).toBeGreaterThan(startTop);
  },
};

export const IconDrag: Story = {
  play: async ({ canvasElement }) => {
    const icon = canvasElement.querySelector(
      '#desktop-icon-site-1',
    ) as HTMLElement;
    await expect(icon).toBeTruthy();

    const startLeft = stylePx(icon, 'left');
    const rect = icon.getBoundingClientRect();

    await pointerDrag(
      icon,
      { clientX: rect.left + 20, clientY: rect.top + 20 },
      { clientX: rect.left + 200, clientY: rect.top + 40 },
    );

    await expect(stylePx(icon, 'left')).toBeGreaterThan(startLeft);
    // Snapped to 90px grid (origin 20).
    await expect(stylePx(icon, 'left') % 90).toBe(20);
    await expect(stylePx(icon, 'top') % 90).toBe(20);
  },
};

export const TaskbarMinimize: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);

    const host = canvasElement.querySelector('#control-panel') as HTMLElement;
    const task = canvas.getByRole('button', { name: 'Control Panel', pressed: true });
    await expect(host).not.toHaveClass('is-minimized');
    await expect(task).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(canvas.getByRole('button', { name: 'Minimize' }));
    await expect(host).toHaveClass('is-minimized');
    await expect(task).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(task);
    await expect(host).not.toHaveClass('is-minimized');
    await expect(task).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(task);
    await expect(host).toHaveClass('is-minimized');
  },
};

export const StartMenuControlPanel: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const menuButton = canvas.getByRole('button', { name: 'Menu' });

    await expect(canvasElement.querySelector('#start-menu')).toHaveAttribute('hidden');
    await userEvent.click(menuButton);
    await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    await expect(canvasElement.querySelector('#start-menu')).not.toHaveAttribute('hidden');

    await expect(canvas.getByRole('menuitem', { name: 'Uploads' })).toBeDisabled();
    await expect(canvas.getByRole('menuitem', { name: 'Logout' })).toBeEnabled();

    await userEvent.click(canvas.getByRole('menuitem', { name: 'Control Panel' }));
    await expect(canvasElement.querySelector('#start-menu')).toHaveAttribute('hidden');
    await expect(
      canvas.getByText('Control Panel', { selector: '.title-bar-text' }),
    ).toBeVisible();
  },
};

export const MaximizeRestore: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);

    const host = canvasElement.querySelector('#control-panel') as HTMLElement;
    await expect(host).not.toHaveClass('is-maximized');
    await expect(host.querySelectorAll('.window-resize-handle')).toHaveLength(5);

    await userEvent.click(canvas.getByRole('button', { name: 'Maximize' }));
    await expect(host).toHaveClass('is-maximized');
    await expect(host.querySelectorAll('.window-resize-handle')).toHaveLength(0);
    await expect(canvas.getByRole('button', { name: 'Restore' })).toBeEnabled();

    await userEvent.click(canvas.getByRole('button', { name: 'Restore' }));
    await expect(host).not.toHaveClass('is-maximized');
    await expect(host.querySelectorAll('.window-resize-handle')).toHaveLength(5);
  },
};

export const ResizeHandle: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);

    const host = canvasElement.querySelector('#control-panel') as HTMLElement;
    const handle = host.querySelector('.window-resize-handle[data-edge="se"]') as HTMLElement;
    const startWidth = stylePx(host, 'width') || host.offsetWidth;
    const startHeight = stylePx(host, 'height') || host.offsetHeight;

    await pointerDrag(
      handle,
      { clientX: startWidth, clientY: startHeight },
      { clientX: startWidth + 80, clientY: startHeight + 60 },
    );

    await expect(stylePx(host, 'width') || host.offsetWidth).toBeGreaterThan(startWidth);
    await expect(stylePx(host, 'height') || host.offsetHeight).toBeGreaterThan(startHeight);
  },
};

const PERSISTENCE_STORY_KEY = 'webhemi.admin.desktop.windows.storybook';

export const Persistence: Story = {
  args: {
    persistenceKey: PERSISTENCE_STORY_KEY,
  },
  play: async ({ canvasElement }) => {
    localStorage.removeItem(PERSISTENCE_STORY_KEY);
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);

    const host = canvasElement.querySelector('#control-panel') as HTMLElement;
    const titleBar = host.querySelector('.title-bar') as HTMLElement;
    const startLeft = stylePx(host, 'left');

    await pointerDrag(titleBar, { clientX: 120, clientY: 40 }, { clientX: 220, clientY: 100 });

    await expect(stylePx(host, 'left')).toBeGreaterThan(startLeft);

    await new Promise((resolve) => {
      window.setTimeout(resolve, 250);
    });

    const raw = localStorage.getItem(PERSISTENCE_STORY_KEY);
    await expect(raw).toBeTruthy();
    const data = JSON.parse(raw!) as {
      entries: Record<string, { left: number; closed: boolean }>;
    };
    await expect(data.entries['control-panel']).toBeTruthy();
    await expect(data.entries['control-panel'].closed).toBe(false);
    await expect(data.entries['control-panel'].left).toBe(stylePx(host, 'left'));

    localStorage.removeItem(PERSISTENCE_STORY_KEY);
  },
};

export const DeepLinkSitesWithId: Story = {
  args: {
    sitesApi: createMockAdminApi(SAMPLE_API_SITES, SAMPLE_API_HOSTS),
    locationSearch: '?window=sites&id=2',
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      expect(canvasElement.querySelector('#sites')).not.toBeNull();
    });
    const sitesHost = canvasElement.querySelector('#sites') as HTMLElement;
    await expect(sitesHost).toHaveAttribute('data-shell-window', 'sites');

    const table = await within(sitesHost).findByRole('table', { name: 'Sites' });
    await waitFor(() => {
      const docsRow = within(table).getByText('Docs').closest('tr');
      expect(docsRow).toHaveClass('highlighted');
    });
  },
};

export const DeepLinkHostsWithId: Story = {
  args: {
    sitesApi: createMockAdminApi(SAMPLE_API_SITES, SAMPLE_API_HOSTS),
    locationSearch: '?window=hosts&id=11',
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      expect(canvasElement.querySelector('#hosts')).not.toBeNull();
    });
    const hostsHost = canvasElement.querySelector('#hosts') as HTMLElement;
    await expect(hostsHost).toHaveAttribute('data-shell-window', 'hosts');

    const table = await within(hostsHost).findByRole('table', { name: 'Hosts' });
    await waitFor(() => {
      const wwwRow = within(table).getByText('www.example.test').closest('tr');
      expect(wwwRow).toHaveClass('highlighted');
    });
  },
};

export const DeepLinkSiteExplorer: Story = {
  args: {
    locationSearch: '?window=site&id=1',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvasElement.querySelector('#site-1')).not.toBeNull();
    });
    const siteHost = canvasElement.querySelector('#site-1') as HTMLElement;
    await expect(siteHost).toHaveAttribute('data-shell-window', 'site-1');
    await expect(
      within(siteHost).getByText('Example Site', { selector: '.title-bar-text' }),
    ).toBeVisible();
    await expect(canvas.getByRole('menuitem', { name: 'File' })).toBeVisible();
  },
};

export const DeepLinkPermissionsWithId: Story = {
  args: {
    sitesApi: createMockAdminApi(SAMPLE_API_SITES, SAMPLE_API_HOSTS, SAMPLE_API_PERMISSIONS),
    locationSearch: '?window=permissions&id=2',
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      expect(canvasElement.querySelector('#permissions')).not.toBeNull();
    });
    const permissionsHost = canvasElement.querySelector('#permissions') as HTMLElement;
    await expect(permissionsHost).toHaveAttribute('data-shell-window', 'permissions');

    const table = await within(permissionsHost).findByRole('table', {
      name: 'Permissions',
    });
    await waitFor(() => {
      const row = within(table).getByText('content.publish').closest('tr');
      expect(row).toHaveClass('highlighted');
    });
  },
};

export const DeepLinkRolesWithId: Story = {
  args: {
    sitesApi: createMockAdminApi(
      SAMPLE_API_SITES,
      SAMPLE_API_HOSTS,
      SAMPLE_API_PERMISSIONS,
      SAMPLE_API_ROLES,
    ),
    locationSearch: '?window=roles&id=3',
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      expect(canvasElement.querySelector('#roles')).not.toBeNull();
    });
    const rolesHost = canvasElement.querySelector('#roles') as HTMLElement;
    await expect(rolesHost).toHaveAttribute('data-shell-window', 'roles');

    const table = await within(rolesHost).findByRole('table', {
      name: 'Roles',
    });
    await waitFor(() => {
      const row = within(table).getByText('ROLE_AUTHOR').closest('tr');
      expect(row).toHaveClass('highlighted');
    });
  },
};

/** MSW: real `createAdminApiClient` + `/admin/api` handlers (no `sitesApi` inject). */
export const MswOpenSitesWindow: Story = {
  args: {
    apiCsrfToken: 'storybook-csrf',
  },
  parameters: {
    msw: createAdminApiHandlers(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Sites' }));

    const sitesHost = canvasElement.querySelector('#sites') as HTMLElement;
    await expect(sitesHost).toBeTruthy();
    const table = await within(sitesHost).findByRole('table', { name: 'Sites' });
    await expect(within(table).getByText('Example Site')).toBeVisible();
    await expect(within(table).getByText('Docs')).toBeVisible();
  },
};

export const MswCreateSite: Story = {
  args: {
    apiCsrfToken: 'storybook-csrf',
    sites: SAMPLE_SITES,
  },
  parameters: {
    msw: createAdminApiHandlers(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Sites' }));

    const sitesHost = canvasElement.querySelector('#sites') as HTMLElement;
    await within(sitesHost).findByRole('table', { name: 'Sites' });

    await userEvent.click(within(sitesHost).getByRole('button', { name: /^new$/i }));
    await expect(
      canvas.getByText('New Site', { selector: '.title-bar-text' }),
    ).toBeVisible();
    await userEvent.type(canvas.getByLabelText(/name/i), 'Blog');
    await userEvent.type(canvas.getByLabelText(/slug/i), 'blog');
    await userEvent.click(canvas.getByRole('button', { name: /^ok$/i }));

    const table = await within(sitesHost).findByRole('table', { name: 'Sites' });
    await expect(await within(table).findByText('Blog')).toBeVisible();
    await expect(within(table).getByText('blog')).toBeVisible();
  },
};

export const MswSitesListError: Story = {
  args: {
    apiCsrfToken: 'storybook-csrf',
  },
  parameters: {
    msw: createFailingSitesListHandlers(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Sites' }));

    await expect(
      await canvas.findByText('Could not load sites. Try again.'),
    ).toBeVisible();
  },
};

export const MswOpenPermissionsWindow: Story = {
  args: {
    apiCsrfToken: 'storybook-csrf',
  },
  parameters: {
    msw: createAdminApiHandlers(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Permissions' }));

    const permissionsHost = canvasElement.querySelector('#permissions') as HTMLElement;
    await expect(permissionsHost).toBeTruthy();
    const table = await within(permissionsHost).findByRole('table', {
      name: 'Permissions',
    });
    await expect(within(table).getByText('content.edit')).toBeVisible();
    await expect(within(table).getByText('Edit content')).toBeVisible();
  },
};

export const MswOpenRolesWindow: Story = {
  args: {
    apiCsrfToken: 'storybook-csrf',
  },
  parameters: {
    msw: createAdminApiHandlers(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Roles' }));

    const rolesHost = canvasElement.querySelector('#roles') as HTMLElement;
    await expect(rolesHost).toBeTruthy();
    const table = await within(rolesHost).findByRole('table', {
      name: 'Roles',
    });
    await expect(within(table).getByText('ROLE_ADMIN')).toBeVisible();
    await expect(within(table).getByText('Admin')).toBeVisible();
    await expect(within(table).getByText('ROLE_AUTHOR')).toBeVisible();
  },
};

function openContextMenu(target: Element) {
  fireEvent.contextMenu(target, { clientX: 48, clientY: 48 });
}

export const DesktopContextMenu: Story = {
  args: {
    sitesApi: createMockAdminApi(SAMPLE_API_SITES, SAMPLE_API_HOSTS),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dashboard = canvasElement.querySelector('.dashboard') as HTMLElement;
    openContextMenu(dashboard);
    const desktopMenu = await screen.findByRole('menu', { name: 'Desktop' });
    await expect(within(desktopMenu).getByRole('menuitem', { name: 'Refresh' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect(screen.queryByRole('menu', { name: 'Desktop' })).toBeNull();

    const icon = canvas.getByRole('link', { name: 'Example Site' }).closest('.icon') as HTMLElement;
    openContextMenu(icon);
    const siteMenu = await screen.findByRole('menu', { name: 'Example Site' });
    await expect(within(siteMenu).getByRole('menuitem', { name: 'Open' })).toBeEnabled();
    const openSiteItem = within(siteMenu).getByRole('menuitem', { name: 'Open site' });
    await waitFor(() => expect(openSiteItem).toBeEnabled());
    await expect(openSiteItem.querySelector('.menu-popup-glyph.website')).toBeTruthy();
    const settingsItem = within(siteMenu).getByRole('menuitem', { name: 'Settings' });
    await expect(settingsItem).toBeEnabled();
    await expect(settingsItem.querySelector('.menu-popup-glyph.settings')).toBeTruthy();
    const opened: string[] = [];
    const originalOpen = window.open;
    window.open = ((url?: string | URL) => {
      opened.push(String(url ?? ''));
      return null;
    }) as typeof window.open;
    try {
      await userEvent.click(openSiteItem);
      await expect(opened.some((href) => href.includes('www.example.test'))).toBe(true);
    } finally {
      window.open = originalOpen;
    }

    openContextMenu(icon);
    const siteMenuSettings = await screen.findByRole('menu', { name: 'Example Site' });
    await userEvent.click(within(siteMenuSettings).getByRole('menuitem', { name: 'Settings' }));
    await expect(
      canvas.getByText('Example Site — Settings', { selector: '.title-bar-text' }),
    ).toBeVisible();

    const settingsWindow = canvas
      .getByText('Example Site — Settings', { selector: '.title-bar-text' })
      .closest('.window') as HTMLElement;
    await userEvent.click(within(settingsWindow).getByRole('button', { name: 'Close' }));
    await expect(
      canvas.queryByText('Example Site — Settings', { selector: '.title-bar-text' }),
    ).toBeNull();

    openContextMenu(icon);
    const siteMenuAgain = await screen.findByRole('menu', { name: 'Example Site' });
    await userEvent.click(within(siteMenuAgain).getByRole('menuitem', { name: 'Open' }));
    await expect(
      canvas.getByText('Example Site', { selector: '.title-bar-text' }),
    ).toBeVisible();
  },
};

export const ExplorerContextMenu: Story = {
  args: {
    sitesApi: createMockAdminApi(SAMPLE_API_SITES, SAMPLE_API_HOSTS),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Example Site' }));
    const content = canvasElement.querySelector('.explorer-content') as HTMLElement;
    const contact = within(content).getByText('Contact');
    openContextMenu(contact);
    const itemMenu = await screen.findByRole('menu', { name: 'Item' });
    await expect(within(itemMenu).getByRole('menuitem', { name: 'Open' })).toBeEnabled();
    await expect(within(itemMenu).getByRole('menuitem', { name: 'Properties' })).toBeEnabled();
    await userEvent.click(within(itemMenu).getByRole('menuitem', { name: 'Properties' }));
    await expect(
      canvasElement.querySelector('.explorer-properties-dialog'),
    ).toBeTruthy();
    await userEvent.click(
      within(canvasElement.querySelector('.explorer-properties-dialog') as HTMLElement).getByRole(
        'button',
        { name: 'OK' },
      ),
    );

    const pane = canvasElement.querySelector('.explorer-content-inner') as HTMLElement;
    openContextMenu(pane);
    const folderMenu = await screen.findByRole('menu', { name: 'Folder' });
    await expect(within(folderMenu).getByRole('menuitem', { name: 'View' })).toBeVisible();
    await waitFor(() =>
      expect(within(folderMenu).getByRole('menuitem', { name: 'Open site' })).toBeEnabled(),
    );
    await expect(
      within(folderMenu)
        .getByRole('menuitem', { name: 'Open site' })
        .querySelector('.menu-popup-glyph.website'),
    ).toBeTruthy();
    await expect(within(folderMenu).getByRole('menuitem', { name: 'Settings' })).toBeEnabled();
    await userEvent.click(within(folderMenu).getByRole('menuitem', { name: 'Settings' }));
    await expect(
      canvas.getByText('Example Site — Settings', { selector: '.title-bar-text' }),
    ).toBeVisible();
  },
};

export const SitesHostsContextMenu: Story = {
  args: {
    sitesApi: createMockAdminApi(SAMPLE_API_SITES, SAMPLE_API_HOSTS),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);
    await userEvent.dblClick(canvas.getByRole('link', { name: 'Sites' }));
    const sitesHost = canvasElement.querySelector('#sites') as HTMLElement;
    const sitesTable = await within(sitesHost).findByRole('table', { name: 'Sites' });
    openContextMenu(within(sitesTable).getByText('Example Site'));
    const siteMenu = await screen.findByRole('menu', { name: 'Site' });
    await expect(within(siteMenu).getByRole('menuitem', { name: 'Edit' })).toBeEnabled();
    await userEvent.keyboard('{Escape}');

    await userEvent.dblClick(canvas.getByRole('link', { name: 'Hosts' }));
    const hostsHost = canvasElement.querySelector('#hosts') as HTMLElement;
    const hostsTable = await within(hostsHost).findByRole('table', { name: 'Hosts' });
    openContextMenu(within(hostsTable).getByText('admin.example.test'));
    const hostMenu = await screen.findByRole('menu', { name: 'Host' });
    await expect(within(hostMenu).getByRole('menuitem', { name: 'Verify' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
  },
};

export const TaskbarContextMenu: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openControlPanelFromStartMenu(canvas);
    const task = canvas.getByRole('button', { name: 'Control Panel' });
    openContextMenu(task);
    const taskMenu = await screen.findByRole('menu', { name: 'Control Panel' });
    await expect(within(taskMenu).getByRole('menuitem', { name: 'Minimize' })).toBeEnabled();
    await userEvent.click(within(taskMenu).getByRole('menuitem', { name: 'Minimize' }));
    const host = canvasElement.querySelector('#control-panel') as HTMLElement;
    await expect(host).toHaveClass('is-minimized');

    const toolbar = canvasElement.querySelector('#toolbar') as HTMLElement;
    fireEvent.contextMenu(toolbar, {
      clientX: 48,
      clientY: window.innerHeight - 8,
    });
    const taskbarMenu = await screen.findByRole('menu', { name: 'Taskbar' });
    await expect(
      within(taskbarMenu).getByRole('menuitem', { name: 'Minimize All Windows' }),
    ).toBeVisible();
    await waitFor(() => {
      const box = taskbarMenu.getBoundingClientRect();
      expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
      expect(box.top).toBeGreaterThanOrEqual(0);
    });
    await userEvent.keyboard('{Escape}');
  },
};
