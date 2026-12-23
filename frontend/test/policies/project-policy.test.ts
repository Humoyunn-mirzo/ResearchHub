/**
 * ProjectPolicy: who may create/edit/delete/apply (ownership + role rules).
 * The assert* wrappers must always convert a denied check into ForbiddenError.
 */
import { describe, expect, it } from 'vitest'
import { ProjectPolicy } from '@/core/policies/project-policy'
import { ForbiddenError } from '@/core/domain'
import { makeProject, makeUser } from '../fixtures'

describe('ProjectPolicy.canCreate', () => {
  it.each(['PROFESSOR', 'DEVELOPER', 'PLATFORM_ADMIN'] as const)('allows %s', (role) => {
    expect(ProjectPolicy.canCreate(makeUser({ role }))).toBe(true)
  })

  it.each(['STUDENT', 'UNIVERSITY_ADMIN'] as const)('rejects %s', (role) => {
    expect(ProjectPolicy.canCreate(makeUser({ role }))).toBe(false)
  })
})

describe('ProjectPolicy.canUpdate / canDelete', () => {
  const owner = makeUser({ id: 'professor-1', role: 'PROFESSOR' })
  const otherProfessor = makeUser({ id: 'professor-2', role: 'PROFESSOR' })
  const project = makeProject({ professorId: 'professor-1' })

  it('allows the owning professor', () => {
    expect(ProjectPolicy.canUpdate(owner, project)).toBe(true)
    expect(ProjectPolicy.canDelete(owner, project)).toBe(true)
  })

  it('rejects a professor who does not own the project', () => {
    expect(ProjectPolicy.canUpdate(otherProfessor, project)).toBe(false)
    expect(ProjectPolicy.canDelete(otherProfessor, project)).toBe(false)
  })

  it.each(['DEVELOPER', 'PLATFORM_ADMIN'] as const)('allows platform staff (%s)', (role) => {
    expect(ProjectPolicy.canUpdate(makeUser({ role }), project)).toBe(true)
  })

  it('rejects students and university admins', () => {
    expect(ProjectPolicy.canUpdate(makeUser({ role: 'STUDENT' }), project)).toBe(false)
    expect(ProjectPolicy.canUpdate(makeUser({ role: 'UNIVERSITY_ADMIN' }), project)).toBe(false)
  })

  it('reuses update rules for application management', () => {
    expect(ProjectPolicy.canManageApplications(owner, project)).toBe(true)
    expect(ProjectPolicy.canManageApplications(otherProfessor, project)).toBe(false)
  })
})

describe('ProjectPolicy.canApply', () => {
  it('only allows students to apply', () => {
    expect(ProjectPolicy.canApply(makeUser({ role: 'STUDENT' }))).toBe(true)
    expect(ProjectPolicy.canApply(makeUser({ role: 'PROFESSOR' }))).toBe(false)
    expect(ProjectPolicy.canApply(makeUser({ role: 'UNIVERSITY_ADMIN' }))).toBe(false)
  })
})

describe('ProjectPolicy assertions', () => {
  it('throws ForbiddenError when a student tries to create', () => {
    expect(() => ProjectPolicy.assertCanCreate(makeUser({ role: 'STUDENT' }))).toThrow(
      ForbiddenError
    )
  })

  it('does not throw for an allowed role', () => {
    expect(() => ProjectPolicy.assertCanCreate(makeUser({ role: 'PROFESSOR' }))).not.toThrow()
  })

  it('throws when a professor updates someone else’s project', () => {
    const project = makeProject({ professorId: 'professor-1' })
    const intruder = makeUser({ id: 'professor-2', role: 'PROFESSOR' })

    expect(() => ProjectPolicy.assertCanUpdate(intruder, project)).toThrow(ForbiddenError)
    expect(() => ProjectPolicy.assertCanDelete(intruder, project)).toThrow(ForbiddenError)
  })
})
