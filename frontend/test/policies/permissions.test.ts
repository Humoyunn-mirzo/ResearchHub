/**
 * Locks the ROLE_PERMISSIONS matrix. If a role gains/loses a capability,
 * this file must change in the same commit — that is the point.
 */
import { describe, expect, it } from 'vitest'
import {
  Permission,
  ROLE_PERMISSIONS,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
} from '@/core/policies/permissions'
import type { Role } from '@/core/domain'

const ALL_ROLES: Role[] = ['STUDENT', 'PROFESSOR', 'UNIVERSITY_ADMIN', 'DEVELOPER', 'PLATFORM_ADMIN']

function permissionsOf(role: Role): Set<Permission> {
  return new Set(ROLE_PERMISSIONS[role])
}

describe('ROLE_PERMISSIONS matrix', () => {
  it('defines permissions for every role', () => {
    for (const role of ALL_ROLES) {
      expect(ROLE_PERMISSIONS[role], `missing permissions for ${role}`).toBeInstanceOf(Array)
    }
  })

  it('gives students browse, apply and own-application access only', () => {
    expect(permissionsOf('STUDENT')).toEqual(
      new Set([
        Permission.BROWSE_PROJECTS,
        Permission.APPLY_TO_PROJECT,
        Permission.VIEW_OWN_APPLICATIONS,
      ])
    )
  })

  it('lets professors manage their projects and applications', () => {
    expect(permissionsOf('PROFESSOR')).toEqual(
      new Set([
        Permission.BROWSE_PROJECTS,
        Permission.CREATE_PROJECT,
        Permission.UPDATE_PROJECT,
        Permission.DELETE_PROJECT,
        Permission.VIEW_APPLICATIONS,
        Permission.MANAGE_APPLICATIONS,
      ])
    )
  })

  it('lets university admins moderate users and content but not create projects', () => {
    const admin = permissionsOf('UNIVERSITY_ADMIN')

    expect(admin).toEqual(
      new Set([
        Permission.BROWSE_PROJECTS,
        Permission.VIEW_USERS,
        Permission.MANAGE_USERS,
        Permission.MODERATE_CONTENT,
        Permission.VIEW_ANALYTICS,
      ])
    )
    expect(admin.has(Permission.CREATE_PROJECT)).toBe(false)
    expect(admin.has(Permission.APPLY_TO_PROJECT)).toBe(false)
  })

  it.each(['DEVELOPER', 'PLATFORM_ADMIN'] as const)(
    'grants %s every staff capability but no student-only ones',
    (role) => {
      expect(permissionsOf(role)).toEqual(
        new Set([
          Permission.BROWSE_PROJECTS,
          Permission.CREATE_PROJECT,
          Permission.UPDATE_PROJECT,
          Permission.DELETE_PROJECT,
          Permission.VIEW_APPLICATIONS,
          Permission.MANAGE_APPLICATIONS,
          Permission.VIEW_USERS,
          Permission.MANAGE_USERS,
          Permission.MODERATE_CONTENT,
          Permission.VIEW_ANALYTICS,
        ])
      )
    }
  )
})

describe('hasPermission', () => {
  it('returns true for an explicitly granted capability', () => {
    expect(hasPermission('PROFESSOR', Permission.CREATE_PROJECT)).toBe(true)
    expect(hasPermission('STUDENT', Permission.APPLY_TO_PROJECT)).toBe(true)
  })

  it('returns false for a capability the role does not have', () => {
    expect(hasPermission('STUDENT', Permission.CREATE_PROJECT)).toBe(false)
    expect(hasPermission('UNIVERSITY_ADMIN', Permission.APPLY_TO_PROJECT)).toBe(false)
  })

  it('returns false for an unknown role instead of throwing', () => {
    expect(hasPermission('NOPE' as Role, Permission.BROWSE_PROJECTS)).toBe(false)
  })
})

describe('hasAnyPermission / hasAllPermissions', () => {
  it('any-permission is true when at least one capability matches', () => {
    expect(
      hasAnyPermission('PROFESSOR', [Permission.MANAGE_USERS, Permission.CREATE_PROJECT])
    ).toBe(true)
  })

  it('any-permission is false for an empty list', () => {
    expect(hasAnyPermission('PROFESSOR', [])).toBe(false)
  })

  it('all-permissions requires every capability', () => {
    expect(hasAllPermissions('DEVELOPER', ROLE_PERMISSIONS.DEVELOPER)).toBe(true)
    expect(hasAllPermissions('STUDENT', [Permission.BROWSE_PROJECTS, Permission.CREATE_PROJECT])).toBe(
      false
    )
  })

  it('all-permissions is vacuously true for an empty list', () => {
    expect(hasAllPermissions('STUDENT', [])).toBe(true)
  })
})
