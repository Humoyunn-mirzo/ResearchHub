'use client'

import { useQuery } from '@tanstack/react-query'
import {
  fetchProjects,
  fetchResearchTopics,
  matchProjectsAI,
  matchFacultyFallback,
  type ProjectFilters,
} from '@/core/services'
import { ProjectCard } from '@/components/shared/project-card'
import { Badge, Button, Input } from '@/components/ui'
import { useState } from 'react'
import { Search, RefreshCw, Sparkles, GraduationCap, ExternalLink } from 'lucide-react'
import Link from 'next/link'
import { useAuthStore } from '@/lib/auth'
import { useTranslation } from '@/lib/i18n'

export function ProjectsList() {
  const { user, isAuthenticated } = useAuthStore()
  const { t } = useTranslation()
  const [filters, setFilters] = useState<ProjectFilters>({
    page: 1,
    limit: 12,
    status: 'OPEN',
    sort: 'newest',
  })
  const [searchInput, setSearchInput] = useState('')
  const [aiMode, setAiMode] = useState(false)
  const [aiQuery, setAiQuery] = useState('')
  const [showFacultyFallback, setShowFacultyFallback] = useState(true)

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['projects', filters],
    queryFn: () => fetchProjects(filters),
    staleTime: 15 * 1000,
    enabled: !aiMode || aiQuery.length === 0,
  })

  const {
    data: aiProjects = [],
    isLoading: aiLoading,
    isFetching: aiFetching,
    refetch: refetchAiProjects,
  } = useQuery({
    queryKey: ['projects-ai-match', aiQuery],
    queryFn: () => matchProjectsAI(aiQuery, 12, 0.43),
    enabled: aiMode && aiQuery.trim().length > 0,
    staleTime: 30 * 1000,
  })

  const { data: facultyFallback, isLoading: facultyLoading } = useQuery({
    queryKey: ['faculty-ai-match', aiQuery],
    queryFn: () => matchFacultyFallback(aiQuery, 5),
    enabled: aiMode && showFacultyFallback && aiQuery.trim().length > 0,
    staleTime: 60 * 1000,
  })

  const { data: researchTopics = [] } = useQuery({
    queryKey: ['research-topics'],
    queryFn: fetchResearchTopics,
    staleTime: 60 * 1000,
  })

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (aiMode) {
      setAiQuery(searchInput.trim())
    } else {
      setFilters((prev) => ({ ...prev, search: searchInput, page: 1 }))
    }
  }

  const toggleAiMode = () => {
    const next = !aiMode
    setAiMode(next)
    if (next && searchInput.trim()) {
      setAiQuery(searchInput.trim())
    }
  }

  const topicNames = researchTopics.map((topic) => topic.name)
  const selectedTags = filters.tags ?? []

  const toggleTag = (tag: string) => {
    setFilters((prev) => {
      const tags = prev.tags ?? []
      const next = tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag]
      return { ...prev, tags: next.length ? next : undefined, page: 1 }
    })
  }

  if (error && !aiMode) {
    const errMsg = error instanceof Error ? error.message : 'Unknown error'
    return (
      <div className="rounded-lg bg-destructive/10 p-4 text-center text-destructive">
        <p className="font-medium">{t('projects.loadFailed')}</p>
        <p className="mt-2 text-sm opacity-90">{errMsg}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>
          {t('common.retry')}
        </Button>
      </div>
    )
  }

  const activeAiSearch = aiMode && aiQuery.trim().length > 0

  return (
    <div className="space-y-6">
      {/* Header actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted-foreground">
          {activeAiSearch ? (
            <span>
              {t(aiProjects.length === 1 ? 'projects.aiRankedOne' : 'projects.aiRankedMany', {
                count: aiProjects.length,
              })}
            </span>
          ) : data ? (
            <span>{t('projects.showing', { shown: data.data.length, total: data.total })}</span>
          ) : (
            <span>{t('projects.browseHint')}</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant={aiMode ? 'default' : 'outline'}
            size="sm"
            type="button"
            onClick={toggleAiMode}
            className="gap-1.5"
          >
            <Sparkles className="h-4 w-4" />
            {aiMode ? t('projects.aiToggleOn') : t('projects.aiToggleOff')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => (activeAiSearch ? refetchAiProjects() : refetch())}
            disabled={activeAiSearch ? aiFetching : isFetching}
          >
            <RefreshCw
              className={`h-4 w-4 ${(activeAiSearch ? aiFetching : isFetching) ? 'animate-spin' : ''}`}
            />
            {t('common.refresh')}
          </Button>
          {isAuthenticated && user?.role === 'PROFESSOR' && (
            <Link href="/dashboard/professor/projects/new">
              <Button>{t('projects.create')}</Button>
            </Link>
          )}
        </div>
      </div>

      {/* Search Bar */}
      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1">
          {aiMode ? (
            <Sparkles className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />
          ) : (
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          )}
          <Input
            type="text"
            placeholder={
              aiMode ? t('projects.aiSearchPlaceholder') : t('projects.searchPlaceholder')
            }
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-10"
          />
        </div>
        <Button type="submit">{aiMode ? t('projects.aiMatchButton') : t('common.search')}</Button>
      </form>

      {/* AI Mode Options */}
      {aiMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-4 py-2.5 text-sm">
          <span className="text-muted-foreground">{t('projects.aiBanner')}</span>
          <label className="flex cursor-pointer items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={showFacultyFallback}
              onChange={(e) => setShowFacultyFallback(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            {t('projects.aiShowFaculty')}
          </label>
        </div>
      )}

      {/* Standard Filters (hidden during active AI semantic ranking) */}
      {!activeAiSearch && (
        <div className="flex flex-col gap-4 rounded-lg border bg-muted/30 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-muted-foreground">{t('common.status')}</span>
            <div className="flex gap-2">
              <Button
                variant={filters.status === 'OPEN' ? 'default' : 'outline'}
                onClick={() => setFilters((prev) => ({ ...prev, status: 'OPEN', page: 1 }))}
              >
                {t('common.open')}
              </Button>
              <Button
                variant={filters.status === 'CLOSED' ? 'default' : 'outline'}
                onClick={() => setFilters((prev) => ({ ...prev, status: 'CLOSED', page: 1 }))}
              >
                {t('common.closed')}
              </Button>
              <Button
                variant={filters.status === undefined ? 'default' : 'outline'}
                onClick={() => {
                  const { status: _status, ...rest } = filters
                  setFilters({ ...rest, page: 1 })
                }}
              >
                {t('common.all')}
              </Button>
            </div>

            <div className="ml-auto flex items-center gap-2">
              <span className="text-sm font-medium text-muted-foreground">{t('common.sort')}</span>
              <select
                value={filters.sort ?? 'newest'}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, sort: e.target.value as 'newest' | 'oldest', page: 1 }))
                }
                className="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="newest">{t('common.newest')}</option>
                <option value="oldest">{t('common.oldest')}</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-muted-foreground">{t('projects.topics')}</span>
            <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">
              {topicNames.length === 0 ? (
                <span className="text-sm text-muted-foreground">{t('projects.noTopics')}</span>
              ) : (
                topicNames.map((tag) => {
                  const active = selectedTags.includes(tag)
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={`rounded-full border px-3 py-1 text-sm transition ${
                        active ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent'
                      }`}
                    >
                      {tag}
                    </button>
                  )
                })
              )}
            </div>

            {selectedTags.length > 0 && (
              <div className="ml-auto flex items-center gap-2">
                <Badge variant="secondary">{t('projects.selected', { count: selectedTags.length })}</Badge>
                <Button
                  variant="outline"
                  onClick={() => setFilters((prev) => ({ ...prev, tags: undefined, page: 1 }))}
                >
                  {t('common.clear')}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active filter chips */}
      {!activeAiSearch && (filters.search || (filters.tags && filters.tags.length > 0) || filters.status) && (
        <div className="flex flex-wrap items-center gap-2">
          {filters.search && (
            <Badge variant="outline">{t('projects.filterSearch', { term: filters.search })}</Badge>
          )}
          {filters.status && (
            <Badge variant="outline">
              {t('projects.filterStatus', {
                status: filters.status === 'OPEN' ? t('projects.statusOpen') : t('projects.statusClosed'),
              })}
            </Badge>
          )}
          {filters.tags?.map((tag) => (
            <button key={tag} type="button" onClick={() => toggleTag(tag)}>
              <Badge variant="outline" className="hover:bg-accent">
                {tag} ×
              </Badge>
            </button>
          ))}
        </div>
      )}

      {/* Results: AI Semantic Mode vs Standard Mode */}
      {activeAiSearch ? (
        <div className="space-y-8">
          {/* Active Projects Semantic Matches */}
          <div className="space-y-4">
            <h2 className="text-lg font-semibold">{t('projects.aiMatchingProjects')}</h2>
            {aiLoading ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="h-72 animate-pulse rounded-lg bg-muted" />
                ))}
              </div>
            ) : aiProjects.length > 0 ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {aiProjects.map(({ project, matchScore }) => (
                  <div key={project.id} className="relative">
                    <div className="mb-1.5 flex items-center justify-end">
                      <Badge variant="secondary" className="gap-1 text-xs">
                        <Sparkles className="h-3 w-3" />
                        {t('projects.aiMatchPercent', { percent: Math.round(matchScore * 100) })}
                      </Badge>
                    </div>
                    <ProjectCard project={project} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                {t('projects.aiNoProjects', { query: aiQuery })}
              </div>
            )}
          </div>

          {/* OpenAlex Verified Faculty Cold-Start Fallback */}
          {showFacultyFallback && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <GraduationCap className="h-5 w-5 text-primary" />
                  {t('projects.aiFacultyHeading')}
                </h2>
                {facultyFallback?.latency_ms ? (
                  <span className="text-xs text-muted-foreground">
                    {Math.round(facultyFallback.latency_ms)} ms
                  </span>
                ) : null}
              </div>

              {facultyLoading ? (
                <div className="grid gap-4 md:grid-cols-2">
                  {Array.from({ length: 2 }).map((_, i) => (
                    <div key={i} className="h-44 animate-pulse rounded-lg bg-muted" />
                  ))}
                </div>
              ) : facultyFallback?.results && facultyFallback.results.length > 0 ? (
                <div className="grid gap-4 md:grid-cols-2">
                  {facultyFallback.results.map((prof) => (
                    <div
                      key={prof.professor_id}
                      className="flex flex-col justify-between rounded-lg border bg-card p-5 shadow-sm"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-semibold">{prof.name}</h3>
                            <p className="text-sm text-muted-foreground">
                              {prof.university} · {prof.country} ·{' '}
                              {t('projects.aiHIndex', { value: prof.h_index })}
                            </p>
                          </div>
                          <Badge variant="secondary" className="shrink-0">
                            {t('projects.aiMatchPercent', {
                              percent: Math.round(prof.match_score * 100),
                            })}
                          </Badge>
                        </div>

                        {prof.topics.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {prof.topics.slice(0, 4).map((topic) => (
                              <Badge key={topic} variant="outline" className="text-xs">
                                {topic}
                              </Badge>
                            ))}
                          </div>
                        )}

                        {prof.recent_papers[0] && (
                          <div className="pt-2 text-xs text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {t('projects.aiRecentWork')}{' '}
                            </span>
                            {prof.recent_papers[0].url ? (
                              <a
                                href={prof.recent_papers[0].url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 underline hover:text-primary"
                              >
                                {prof.recent_papers[0].title}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              prof.recent_papers[0].title
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                  {t('projects.aiNoFaculty')}
                </div>
              )}
            </div>
          )}
        </div>
      ) : isLoading ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-96 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : data && data.data.length > 0 ? (
        <>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {data.data.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>

          {/* Pagination */}
          {data.total > data.limit && (
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button
                variant="outline"
                disabled={filters.page === 1}
                onClick={() => setFilters((prev) => ({ ...prev, page: (prev.page || 1) - 1 }))}
              >
                {t('common.previous')}
              </Button>
              <span className="flex items-center px-2 text-sm text-muted-foreground">
                {t('common.pageOf', {
                  page: data.page,
                  total: Math.ceil(data.total / data.limit),
                })}
              </span>
              <Button
                variant="outline"
                disabled={data.page >= Math.ceil(data.total / data.limit)}
                onClick={() => setFilters((prev) => ({ ...prev, page: (prev.page || 1) + 1 }))}
              >
                {t('common.next')}
              </Button>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-lg border border-dashed p-12 text-center">
          <p className="text-muted-foreground">{t('projects.none')}</p>
        </div>
      )}
    </div>
  )
}
