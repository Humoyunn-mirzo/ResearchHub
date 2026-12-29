package com.researchhub.backend.project;

import com.researchhub.backend.common.ApiResponse;
import com.researchhub.backend.common.ApiResponsePage;
import com.researchhub.backend.matching.MlMatchingClient;

import lombok.RequiredArgsConstructor;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/projects")
@RequiredArgsConstructor
public class ProjectController {

    private final ProjectService projectService;
    private final MlMatchingClient mlMatchingClient;

    public record MatchedProjectResponse(ProjectResponse project, double matchScore) {}

    @GetMapping
    public ResponseEntity<ApiResponsePage<ProjectResponse>> getProjects(
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "20") int size,
        @RequestParam(required = false) UUID professorId,
        @RequestParam(required = false) String status,
        @RequestParam(required = false) String search,
        @RequestParam(required = false) List<String> tags
    ) {
        Pageable pageable = PageRequest.of(
            page,
            size,
            Sort.by("createdAt").descending()
        );
        Page<ProjectResponse> projects = projectService.getProjects(pageable, professorId, status, search, tags);
        return ResponseEntity.ok(new ApiResponsePage<>(projects));
    }

    @GetMapping("/match")
    public ResponseEntity<ApiResponse<List<MatchedProjectResponse>>> matchProjects(
        @RequestParam String q,
        @RequestParam(defaultValue = "10") int topK,
        @RequestParam(defaultValue = "0.43") double minScore
    ) {
        // Fetch up to 100 active projects to rank semantically
        Pageable pageable = PageRequest.of(0, 100, Sort.by("createdAt").descending());
        List<ProjectResponse> openProjects = projectService
            .getProjects(pageable, null, "OPEN", null, null)
            .getContent();

        Map<UUID, ProjectResponse> byId = openProjects.stream()
            .collect(Collectors.toMap(ProjectResponse::id, Function.identity()));

        List<MatchedProjectResponse> ranked = mlMatchingClient
            .matchProjects(q, openProjects, topK, minScore)
            .stream()
            .filter(item -> byId.containsKey(item.id()))
            .map(item -> new MatchedProjectResponse(byId.get(item.id()), item.match_score()))
            .toList();

        return ResponseEntity.ok(new ApiResponse<>(ranked));
    }

    @GetMapping("/match/faculty")
    public ResponseEntity<ApiResponse<MlMatchingClient.FacultyMatchResponse>> matchFacultyFallback(
        @RequestParam String q,
        @RequestParam(defaultValue = "5") int topK,
        @RequestParam(required = false) String country
    ) {
        return ResponseEntity.ok(new ApiResponse<>(mlMatchingClient.matchFaculty(q, topK, country)));
    }

    @PostMapping
    public ResponseEntity<ApiResponse<ProjectResponse>> createProject(@RequestBody CreateProjectRequest request) {
        ProjectResponse response = projectService.createProject(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(new ApiResponse<>(response));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<ProjectResponse>> getProjectById(@PathVariable UUID id) {
        ProjectResponse response = projectService.getProjectById(id);
        return ResponseEntity.ok(new ApiResponse<>(response));
    }

    @PatchMapping("/{id}")
    public ResponseEntity<ApiResponse<ProjectResponse>> updateProject(@PathVariable UUID id, @RequestBody UpdateProjectRequest request) {
        ProjectResponse response = projectService.updateProject(id, request);
        return ResponseEntity.ok(new ApiResponse<>(response));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deleteProject(@PathVariable UUID id) {
        projectService.deleteProject(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/close")
    public ResponseEntity<ApiResponse<ProjectResponse>> closeProject(@PathVariable UUID id) {
        ProjectResponse response = projectService.closeProject(id);
        return ResponseEntity.ok(new ApiResponse<>(response));
    }
}
