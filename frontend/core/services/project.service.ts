import { apiClient } from '@/lib/api'
import { type Project, type CreateProjectInput, type UpdateProjectInput } from '@/core/domain'
import { useAuthStore } from '@/lib/auth'

export type ProjectFilters = {
  search?: string
  tags?: string[]
  status?: 'OPEN' | 'CLOSED'
  professorId?: string
  page?: number
  limit?: number
  sort?: 'newest' | 'oldest'
}

type ProjectsResponse = {
  data: Project[]
  total: number
  page: number
  limit: number
}


function cleanParams<T extends Record<string, unknown>>(params: T): T {
  return Object.fromEntries(
    Object.entries(params).filter(
      ([, v]) => v !== undefined && v !== null && v !== ''
    )
  ) as T
}

function mapBackendProjectToFrontend(p: Record<string, unknown>): Project {
  return {
    id: String(p.id),
    title: String(p.title ?? ''),
    description: String(p.description ?? ''),
    professorId: p.professorId != null ? String(p.professorId) : '',
    status: (p.status as 'OPEN' | 'CLOSED') ?? 'OPEN',
    maxStudents: typeof p.maxStudents === 'number' ? p.maxStudents : null,
    currentStudents: typeof p.currentStudents === 'number' ? p.currentStudents : 0,
    tags: Array.isArray(p.tags) ? (p.tags as string[]) : [p.field, p.regionFocus].filter(Boolean).map(String),
    interviewQuestions: Array.isArray(p.interviewQuestions) ? p.interviewQuestions : undefined,
    createdAt: p.createdAt ? new Date(p.createdAt as string) : new Date(),
    professor: p.professor as Project['professor'],
  }
}

export async function fetchProjects(filters: ProjectFilters = {}): Promise<ProjectsResponse> {
  const page = filters.page ?? 1
  const limit = filters.limit ?? 12
  const response = await apiClient.get('/projects', {
    params: cleanParams({
      page: page - 1,
      size: limit,
      ...(filters.professorId && { professorId: filters.professorId }),
      ...(filters.status && { status: filters.status }),
      ...(filters.search && { search: filters.search }),
      ...(filters.tags && filters.tags.length > 0 && { tags: filters.tags }),
    }),
  })
  const body = response.data as {
    data?: unknown[]
    pagination?: { number: number; size: number; totalElements: number }
  }
  const items = Array.isArray(body.data) ? body.data : []
  const pagination = body.pagination ?? { number: 0, size: limit, totalElements: items.length }
  return {
    data: items.map((p) => mapBackendProjectToFrontend(p as Record<string, unknown>)),
    total: Number(pagination.totalElements),
    page: Number(pagination.number) + 1,
    limit: Number(pagination.size),
  }
}

export async function fetchProjectById(id: string): Promise<Project> {
  const response = await apiClient.get(`/projects/${id}`)
  const body = response.data as { data?: Record<string, unknown> }
  const raw = body.data ?? response.data
  return mapBackendProjectToFrontend(raw as Record<string, unknown>)
}

export async function createProject(input: CreateProjectInput): Promise<Project> {
  const user = useAuthStore.getState().user
  if (!user) throw new Error('You must be signed in to create a project')
  if (user.role !== 'PROFESSOR') throw new Error('Only professors can create projects')

  const payload = {
    title: input.title,
    description: input.description,
    maxStudents: input.maxStudents,
    field: input.tags?.[0] ?? 'General',
    regionFocus: 'Central Asia',
    status: 'OPEN',
    tags: input.tags ?? [],
    interviewQuestions: input.interviewQuestions,
  }
  const response = await apiClient.post('/projects', payload)
  const body = response.data as { data?: Record<string, unknown> }
  const raw = body.data ?? response.data
  return mapBackendProjectToFrontend(raw as Record<string, unknown>)
}

export async function updateProject(id: string, input: UpdateProjectInput): Promise<Project> {
  const response = await apiClient.patch(`/projects/${id}`, input)
  const body = response.data as { data?: Record<string, unknown> }
  const raw = body.data ?? response.data
  return mapBackendProjectToFrontend(raw as Record<string, unknown>)
}

export async function deleteProject(id: string): Promise<void> {
  await apiClient.delete(`/projects/${id}`)
}

export async function adminDeleteProject(id: string): Promise<void> {
  await apiClient.delete(`/admin/projects/${id}`)
}

export async function adminCloseProject(id: string): Promise<Project> {
  const response = await apiClient.post(`/admin/projects/${id}/close`)
  const body = response.data as { data?: Record<string, unknown> }
  const raw = body.data ?? response.data
  return mapBackendProjectToFrontend(raw as Record<string, unknown>)
}

export async function adminModerateProject(
  id: string,
  input: { tags?: string[]; status?: 'OPEN' | 'CLOSED' }
): Promise<Project> {
  const response = await apiClient.patch(`/admin/projects/${id}`, input)
  const body = response.data as { data?: Record<string, unknown> }
  const raw = body.data ?? response.data
  return mapBackendProjectToFrontend(raw as Record<string, unknown>)
}

export async function closeProject(id: string): Promise<Project> {
  const response = await apiClient.post(`/projects/${id}/close`)
  const body = response.data as { data?: Record<string, unknown> }
  const raw = body.data ?? response.data
  return mapBackendProjectToFrontend(raw as Record<string, unknown>)
}

export type MatchedProject = {
  project: Project
  matchScore: number
}

export type FacultyPaper = {
  title: string
  year?: number | null
  url?: string | null
}

export type FacultyMatchItem = {
  professor_id: string
  name: string
  university: string
  country: string
  h_index: number
  topics: string[]
  recent_papers: FacultyPaper[]
  source: string
  match_score: number
}

export type FacultyMatchResponse = {
  query: string
  model: string
  fallback_enabled: boolean
  latency_ms: number
  results: FacultyMatchItem[]
}

export async function matchProjectsAI(
  q: string,
  topK = 10,
  minScore = 0.43
): Promise<MatchedProject[]> {
  const response = await apiClient.get('/projects/match', {
    params: { q, topK, minScore },
  })
  const body = response.data as {
    data?: Array<{ project: Record<string, unknown>; matchScore: number }>
  }
  const items = Array.isArray(body.data) ? body.data : []
  return items.map((item) => ({
    project: mapBackendProjectToFrontend(item.project),
    matchScore: Number(item.matchScore ?? 0),
  }))
}

export async function matchFacultyFallback(
  q: string,
  topK = 5,
  country?: string
): Promise<FacultyMatchResponse> {
  const response = await apiClient.get('/projects/match/faculty', {
    params: cleanParams({ q, topK, country }),
  })
  const body = response.data as { data?: FacultyMatchResponse }
  return (
    body.data ?? {
      query: q,
      model: 'unavailable',
      fallback_enabled: false,
      latency_ms: 0,
      results: [],
    }
  )
}
