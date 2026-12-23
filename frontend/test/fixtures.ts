import type { Project, User } from '@/core/domain'

/**
 * Test data builders. Keep defaults valid so a test only states the fields it
 * actually cares about.
 */

export function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    name: 'Test Student',
    email: 'student@university.edu',
    role: 'STUDENT',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  }
}

export function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'project-1',
    title: 'AI for Central Asia',
    description: 'A research project about applied AI in Central Asia.',
    professorId: 'professor-1',
    status: 'OPEN',
    maxStudents: 5,
    currentStudents: 0,
    tags: ['AI'],
    createdAt: new Date('2026-01-02T00:00:00.000Z'),
    ...overrides,
  }
}
