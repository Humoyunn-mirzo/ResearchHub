package com.researchhub.backend.matching;

import com.researchhub.backend.project.ProjectResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Slf4j
@Component
public class MlMatchingClient {

    private final RestClient restClient;

    public MlMatchingClient(
        @Value("${ml.service.url:http://localhost:8001}") String baseUrl
    ) {
        HttpClient httpClient = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(5))
            .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(15));

        this.restClient = RestClient.builder()
            .baseUrl(baseUrl)
            .requestFactory(requestFactory)
            .build();
    }

    public record ProjectMatchItem(
        UUID id,
        UUID professorId,
        String title,
        String field,
        String regionFocus,
        double match_score
    ) {}

    public record ProjectMatchResponse(
        String query,
        String model,
        double latency_ms,
        List<ProjectMatchItem> results
    ) {}

    public record FacultyPaper(String title, Integer year, String url) {}

    public record FacultyMatchItem(
        String professor_id,
        String name,
        String university,
        String country,
        int h_index,
        List<String> topics,
        List<FacultyPaper> recent_papers,
        String source,
        double match_score
    ) {}

    public record FacultyMatchResponse(
        String query,
        String model,
        boolean fallback_enabled,
        double latency_ms,
        List<FacultyMatchItem> results
    ) {}

    public List<ProjectMatchItem> matchProjects(
        String query,
        List<ProjectResponse> projects,
        int topK,
        double minScore
    ) {
        if (projects == null || projects.isEmpty()) {
            return List.of();
        }
        try {
            var body = Map.of(
                "query", query,
                "top_k", topK,
                "min_score", minScore,
                "projects", projects
            );
            ProjectMatchResponse res = restClient.post()
                .uri("/v1/match/projects")
                .body(body)
                .retrieve()
                .body(ProjectMatchResponse.class);
            return (res != null && res.results() != null) ? res.results() : List.of();
        } catch (Exception ex) {
            log.warn("ML service /v1/match/projects unavailable, returning empty fallback: {}", ex.getMessage());
            return List.of();
        }
    }

    public FacultyMatchResponse matchFaculty(
        String query,
        int topK,
        String country
    ) {
        try {
            var body = new java.util.HashMap<String, Object>();
            body.put("query", query);
            body.put("top_k", topK);
            if (country != null && !country.isBlank()) {
                body.put("country", country);
            }
            FacultyMatchResponse res = restClient.post()
                .uri("/v1/match/faculty")
                .body(body)
                .retrieve()
                .body(FacultyMatchResponse.class);
            return res != null ? res : new FacultyMatchResponse(query, "unavailable", false, 0.0, List.of());
        } catch (Exception ex) {
            log.warn("ML service /v1/match/faculty unavailable: {}", ex.getMessage());
            return new FacultyMatchResponse(query, "unavailable", false, 0.0, List.of());
        }
    }
}
