/**
 * Zod contracts between backend JSON and domain types: valid payloads are
 * parsed/coerced, invalid ones must fail safeParse (never throw in UI code).
 */
import { describe, expect, it } from 'vitest'
import {
  CreateProjectInputSchema,
  ProjectSchema,
  ScreeningQuestionSchema,
  UpdateProjectInputSchema,
  UserSchema,
} from '@/core/domain'

const validUser = {
  id: 'user-1',
  name: 'Test Student',
  email: 'student@university.edu',
  role: 'STUDENT',
  createdAt: '2026-01-01T00:00:00.000Z',
}

const validProject = {
  id: 'project-1',
  title: 'AI for Central Asia',
  description: 'A research project about applied AI in Central Asia.',
  professorId: 'professor-1',
  status: 'OPEN',
  maxStudents: 5,
  currentStudents: 0,
  tags: ['AI'],
  createdAt: '2026-01-02T00:00:00.000Z',
}

describe('UserSchema', () => {
  it('parses a valid user and coerces createdAt to a Date', () => {
    const parsed = UserSchema.parse(validUser)

    expect(parsed.createdAt).toBeInstanceOf(Date)
    expect(parsed.role).toBe('STUDENT')
  })

  it('rejects an invalid email', () => {
    expect(UserSchema.safeParse({ ...validUser, email: 'not-an-email' }).success).toBe(false)
  })

  it('rejects an unknown role', () => {
    expect(UserSchema.safeParse({ ...validUser, role: 'ADMIN' }).success).toBe(false)
  })

  it('treats professorStatus as optional and validates it when present', () => {
    expect(UserSchema.safeParse(validUser).success).toBe(true)
    expect(
      UserSchema.safeParse({ ...validUser, role: 'PROFESSOR', professorStatus: 'PENDING' }).success
    ).toBe(true)
    expect(
      UserSchema.safeParse({ ...validUser, role: 'PROFESSOR', professorStatus: 'APPROVED' }).success
    ).toBe(false)
  })
})

describe('ProjectSchema', () => {
  it('parses a backend-shaped project payload', () => {
    const parsed = ProjectSchema.parse(validProject)

    expect(parsed.createdAt).toBeInstanceOf(Date)
    expect(parsed.maxStudents).toBe(5)
  })

  it('accepts a null student cap and a null professor relation', () => {
    expect(
      ProjectSchema.safeParse({ ...validProject, maxStudents: null, professor: null }).success
    ).toBe(true)
  })

  it('rejects unknown statuses and non-integer caps', () => {
    expect(ProjectSchema.safeParse({ ...validProject, status: 'PAUSED' }).success).toBe(false)
    expect(ProjectSchema.safeParse({ ...validProject, maxStudents: 2.5 }).success).toBe(false)
  })

  it('requires the counters and tag list', () => {
    const { currentStudents: _omitted, ...withoutCounter } = validProject
    expect(ProjectSchema.safeParse(withoutCounter).success).toBe(false)
    expect(ProjectSchema.safeParse({ ...validProject, tags: 'AI' }).success).toBe(false)
  })
})

describe('CreateProjectInputSchema', () => {
  const validInput = {
    title: 'AI for Central Asia',
    description: 'A research project about applied AI in Central Asia.',
    maxStudents: 5,
    tags: ['AI'],
  }

  it('accepts a valid input, including a null cap', () => {
    expect(CreateProjectInputSchema.safeParse(validInput).success).toBe(true)
    expect(CreateProjectInputSchema.safeParse({ ...validInput, maxStudents: null }).success).toBe(
      true
    )
  })

  it('enforces title/description minimums and at least one tag', () => {
    expect(CreateProjectInputSchema.safeParse({ ...validInput, title: 'AI' }).success).toBe(false)
    expect(
      CreateProjectInputSchema.safeParse({ ...validInput, description: 'too short' }).success
    ).toBe(false)
    expect(CreateProjectInputSchema.safeParse({ ...validInput, tags: [] }).success).toBe(false)
  })

  it('caps the student count between 1 and 20', () => {
    expect(CreateProjectInputSchema.safeParse({ ...validInput, maxStudents: 0 }).success).toBe(false)
    expect(CreateProjectInputSchema.safeParse({ ...validInput, maxStudents: 21 }).success).toBe(
      false
    )
  })

  it('validates screening questions', () => {
    expect(
      ScreeningQuestionSchema.safeParse({ question: 'Why this topic?', type: 'text' }).success
    ).toBe(true)
    expect(ScreeningQuestionSchema.safeParse({ question: '', type: 'text' }).success).toBe(false)
    expect(
      ScreeningQuestionSchema.safeParse({ question: 'Pick one', type: 'ranking' }).success
    ).toBe(false)
  })
})

describe('UpdateProjectInputSchema', () => {
  it('allows partial payloads', () => {
    expect(UpdateProjectInputSchema.safeParse({}).success).toBe(true)
    expect(UpdateProjectInputSchema.safeParse({ title: 'A new title' }).success).toBe(true)
  })

  it('still validates the fields that are provided', () => {
    expect(UpdateProjectInputSchema.safeParse({ title: 'x' }).success).toBe(false)
  })
})
