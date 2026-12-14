/**
 * Project service is thin: URL/param shaping, envelope unwrapping and
 * legacy-field fallbacks. apiClient and the auth store are mocked, so these
 * tests describe what we send to the backend and what we hand back to the UI.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adminCloseProject,
  closeProject,
  createProject,
  deleteProject,
  fetchProjectById,
  fetchProjects,
  updateProject,
} from '@/core/services/project.service'
import { makeUser } from '../fixtures'

// vi.hoisted keeps the spies available inside vi.mock factories (hoisted above imports).
const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
  getState: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  apiClient: {
    get: mocks.get,
    post: mocks.post,
    patch: mocks.patch,
    delete: mocks.delete,
  },
}))

vi.mock('@/lib/auth', () => ({
  useAuthStore: { getState: mocks.getState },
}))

const envelope = (
  data: unknown[],
  pagination = { number: 0, size: 12, totalElements: data.length }
) => ({ data: { data, pagination } })

beforeEach(() => {
  vi.clearAllMocks()
})

describe('fetchProjects', () => {
  it('converts the 1-based page to the backend 0-based page and drops empty filters', async () => {
    mocks.get.mockResolvedValue(envelope([]))

    await fetchProjects()

    // UI paging is 1-based (default page 1); Spring Data expects 0-based.
    expect(mocks.get).toHaveBeenCalledWith('/projects', { params: { page: 0, size: 12 } })
  })

  it('passes every explicit filter through, translating the page number', async () => {
    mocks.get.mockResolvedValue(envelope([]))

    await fetchProjects({
      page: 3,
      limit: 5,
      status: 'OPEN',
      search: 'ai',
      tags: ['ml'],
      professorId: 'professor-1',
    })

    expect(mocks.get).toHaveBeenCalledWith('/projects', {
      params: {
        page: 2,
        size: 5,
        professorId: 'professor-1',
        status: 'OPEN',
        search: 'ai',
        tags: ['ml'],
      },
    })
  })

  it('omits an empty tag array', async () => {
    mocks.get.mockResolvedValue(envelope([]))

    await fetchProjects({ tags: [] })

    expect(mocks.get).toHaveBeenCalledWith('/projects', { params: { page: 0, size: 12 } })
  })
})

describe('fetchProjects – payload mapping', () => {
  it('maps the backend envelope to domain projects and pagination', async () => {
    mocks.get.mockResolvedValue(
      envelope(
        [
          {
            id: 7,
            title: 'AI',
            description: 'Applied AI',
            professorId: 3,
            status: 'CLOSED',
            maxStudents: 4,
            currentStudents: 2,
            tags: ['AI', 'ML'],
            createdAt: '2026-02-01T00:00:00.000Z',
          },
        ],
        { number: 1, size: 12, totalElements: 13 }
      )
    )

    const result = await fetchProjects({ page: 2 })

    expect(result.data[0]).toMatchObject({
      id: '7',
      professorId: '3',
      status: 'CLOSED',
      maxStudents: 4,
      currentStudents: 2,
      tags: ['AI', 'ML'],
    })
    expect(result.data[0]?.createdAt).toBeInstanceOf(Date)
    expect(result).toMatchObject({ total: 13, page: 2, limit: 12 })
  })

  it('falls back to legacy fields and safe defaults when the payload is sparse', async () => {
    mocks.get.mockResolvedValue({
      data: {
        data: [
          {
            id: 'p1',
            title: 'Physics',
            description: 'Quantum things',
            field: 'Physics',
            regionFocus: 'Central Asia',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    })

    const result = await fetchProjects()

    expect(result.data[0]).toMatchObject({
      professorId: '',
      status: 'OPEN',
      maxStudents: null,
      currentStudents: 0,
      tags: ['Physics', 'Central Asia'],
    })
    expect(result).toMatchObject({ total: 1, page: 1, limit: 12 })
  })
})

describe('fetchProjectById', () => {
  it('unwraps the ApiResponse envelope', async () => {
    mocks.get.mockResolvedValue({
      data: { data: { id: 'p9', title: 'X', description: 'Y', createdAt: '2026-01-01' } },
    })

    const project = await fetchProjectById('p9')

    expect(mocks.get).toHaveBeenCalledWith('/projects/p9')
    expect(project.id).toBe('p9')
  })

  it('accepts a bare project body without the data key', async () => {
    mocks.get.mockResolvedValue({
      data: { id: 'p9', title: 'X', description: 'Y', createdAt: '2026-01-01' },
    })

    await expect(fetchProjectById('p9')).resolves.toMatchObject({ id: 'p9' })
  })
})

describe('createProject', () => {
  const input = {
    title: 'AI Research',
    description: 'A research project about applied AI in Central Asia.',
    maxStudents: 3,
    tags: ['AI', 'ML'],
  }

  it('requires a signed-in user', async () => {
    mocks.getState.mockReturnValue({ user: null })

    await expect(createProject(input)).rejects.toThrow('You must be signed in to create a project')
    expect(mocks.post).not.toHaveBeenCalled()
  })

  it('rejects non-professors on the client side', async () => {
    mocks.getState.mockReturnValue({ user: makeUser({ role: 'STUDENT' }) })

    await expect(createProject(input)).rejects.toThrow('Only professors can create projects')
    expect(mocks.post).not.toHaveBeenCalled()
  })

  it('posts the professor payload, deriving legacy fields from the tags', async () => {
    mocks.getState.mockReturnValue({ user: makeUser({ role: 'PROFESSOR' }) })
    mocks.post.mockResolvedValue({
      data: {
        data: {
          id: 'p1',
          title: input.title,
          description: input.description,
          createdAt: '2026-01-01',
        },
      },
    })

    const project = await createProject(input)

    expect(mocks.post).toHaveBeenCalledWith('/projects', {
      title: input.title,
      description: input.description,
      maxStudents: 3,
      field: 'AI',
      regionFocus: 'Central Asia',
      status: 'OPEN',
      tags: ['AI', 'ML'],
      interviewQuestions: undefined,
    })
    expect(project.id).toBe('p1')
  })
})

describe('project mutations', () => {
  it('patches updates and unwraps the result', async () => {
    mocks.patch.mockResolvedValue({
      data: { data: { id: 'p1', title: 'New', description: 'D', createdAt: '2026-01-01' } },
    })

    await updateProject('p1', { title: 'New' })

    expect(mocks.patch).toHaveBeenCalledWith('/projects/p1', { title: 'New' })
  })

  it('closes a project through the professor endpoint', async () => {
    mocks.post.mockResolvedValue({
      data: {
        data: {
          id: 'p1',
          title: 'T',
          description: 'D',
          status: 'CLOSED',
          createdAt: '2026-01-01',
        },
      },
    })

    await closeProject('p1')

    expect(mocks.post).toHaveBeenCalledWith('/projects/p1/close')
  })

  it('uses the admin endpoints for moderation actions', async () => {
    mocks.post.mockResolvedValue({
      data: { data: { id: 'p1', title: 'T', description: 'D', createdAt: '2026-01-01' } },
    })
    mocks.delete.mockResolvedValue({ data: {} })

    await adminCloseProject('p1')
    await deleteProject('p1')

    expect(mocks.post).toHaveBeenCalledWith('/admin/projects/p1/close')
    expect(mocks.delete).toHaveBeenCalledWith('/projects/p1')
  })
})


