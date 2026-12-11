-- Sample data for demos. Every person, university and project here is fictional.
-- Safe to run repeatedly. All IDs start with "de000000" so remove.sql can find them.
-- The password hash "!" never matches, so nobody can log in to these accounts.
BEGIN;

INSERT INTO universities (id, name, country, region, ranking_score, total_projects, created_at, updated_at) VALUES
  ('de000000-0000-4000-8000-000000000101', 'Central Asia University', 'Uzbekistan', 'Central Asia', 90, 3, now(), now()),
  ('de000000-0000-4000-8000-000000000102', 'EU Tech Institute', 'Germany', 'European Union', 85, 3, now(), now()),
  ('de000000-0000-4000-8000-000000000103', 'Steppe State University', 'Kazakhstan', 'Central Asia', 80, 2, now(), now())
ON CONFLICT DO NOTHING;

INSERT INTO users (id, email, password_hash, name) VALUES
  ('de000000-0000-4000-8000-000000000201', 'dilnoza.karimova@demo.example', '!', 'Dilnoza Karimova'),
  ('de000000-0000-4000-8000-000000000202', 'jonas.weber@demo.example', '!', 'Jonas Weber'),
  ('de000000-0000-4000-8000-000000000203', 'aigerim.sadykova@demo.example', '!', 'Aigerim Sadykova'),
  ('de000000-0000-4000-8000-000000000204', 'rustam.yuldashev@demo.example', '!', 'Rustam Yuldashev'),
  ('de000000-0000-4000-8000-000000000301', 'malika.tosheva@demo.example', '!', 'Malika Tosheva'),
  ('de000000-0000-4000-8000-000000000302', 'timur.abdullaev@demo.example', '!', 'Timur Abdullaev'),
  ('de000000-0000-4000-8000-000000000303', 'elena.fischer@demo.example', '!', 'Elena Fischer'),
  ('de000000-0000-4000-8000-000000000304', 'daniyar.omarov@demo.example', '!', 'Daniyar Omarov'),
  ('de000000-0000-4000-8000-000000000305', 'sevara.nazarova@demo.example', '!', 'Sevara Nazarova'),
  ('de000000-0000-4000-8000-000000000306', 'lukas.novak@demo.example', '!', 'Lukas Novak')
ON CONFLICT DO NOTHING;

INSERT INTO professors (id, university_id, field_of_study, title, department, bio, research_interests,
                        ranking_score, total_projects, students_supervised, acceptance_rate, status, created_at, updated_at)
SELECT v.id::uuid, v.uni::uuid, v.field, v.title, v.dept, v.bio, v.interests, v.score, v.projects, v.students, v.rate, 'CONFIRMED', now(), now()
FROM (VALUES
  ('de000000-0000-4000-8000-000000000201', 'de000000-0000-4000-8000-000000000101', 'Computer Science', 'Associate Professor', 'Applied Artificial Intelligence', 'Demo profile. Builds machine learning tools for environmental problems in Central Asia.', 'Machine learning, climate data, water resources', 92, 2, 2, 0.50::real),
  ('de000000-0000-4000-8000-000000000202', 'de000000-0000-4000-8000-000000000102', 'Information Systems', 'Professor', 'Human-Computer Interaction', 'Demo profile. Studies how people understand and trust data.', 'Data visualization, HCI, security', 88, 3, 2, 0.50::real),
  ('de000000-0000-4000-8000-000000000203', 'de000000-0000-4000-8000-000000000103', 'Biology', 'Senior Lecturer', 'Life Sciences', 'Demo profile. Works on steppe ecosystems and crop resilience.', 'Plant biology, ecology, climate adaptation', 81, 2, 1, 0.50::real),
  ('de000000-0000-4000-8000-000000000204', 'de000000-0000-4000-8000-000000000101', 'Economics', 'Professor', 'Public Policy', 'Demo profile. Researches trade and education policy across the region.', 'Regional trade, education policy', 76, 1, 0, NULL::real)
) AS v(id, uni, field, title, dept, bio, interests, score, projects, students, rate)
JOIN users u ON u.id = v.id::uuid
ON CONFLICT DO NOTHING;

INSERT INTO students (id, university_id, field_of_interest, bio, total_applications, accepted_projects, created_at, updated_at)
SELECT v.id::uuid, v.uni::uuid, v.field, v.bio, v.total, v.accepted, now(), now()
FROM (VALUES
  ('de000000-0000-4000-8000-000000000301', 'de000000-0000-4000-8000-000000000101', 'Machine Learning', 'Demo profile. Final-year student interested in climate modelling.', 2, 1),
  ('de000000-0000-4000-8000-000000000302', 'de000000-0000-4000-8000-000000000101', 'Natural Language Processing', 'Demo profile. Works on tools for the Uzbek language.', 2, 1),
  ('de000000-0000-4000-8000-000000000303', 'de000000-0000-4000-8000-000000000102', 'Data Visualization', 'Demo profile. Front-end developer moving into research.', 2, 2),
  ('de000000-0000-4000-8000-000000000304', 'de000000-0000-4000-8000-000000000103', 'Biology', 'Demo profile. Studies drought-resistant crops.', 1, 1),
  ('de000000-0000-4000-8000-000000000305', 'de000000-0000-4000-8000-000000000101', 'Economics', 'Demo profile. Interested in education policy.', 2, 0),
  ('de000000-0000-4000-8000-000000000306', 'de000000-0000-4000-8000-000000000102', 'Security', 'Demo profile. Enjoys privacy and usable security.', 1, 0)
) AS v(id, uni, field, bio, total, accepted)
JOIN users u ON u.id = v.id::uuid
ON CONFLICT DO NOTHING;

INSERT INTO user_roles (user_id, role)
SELECT id, 'PROFESSOR' FROM professors WHERE id::text LIKE 'de000000-%'
UNION ALL
SELECT id, 'STUDENT' FROM students WHERE id::text LIKE 'de000000-%'
ON CONFLICT DO NOTHING;

INSERT INTO projects (id, professor_id, title, description, field, region_focus, requirements, max_students, current_students, status, interview_questions, created_at, updated_at)
SELECT v.id::uuid, v.prof::uuid, v.title, v.description, v.field, v.region, v.req, v.max, v.cur, v.status, '[]'::jsonb, now() - v.age * interval '1 day', now()
FROM (VALUES
  ('de000000-0000-4000-8000-000000000401', 'de000000-0000-4000-8000-000000000201', 'Machine Learning for Climate Prediction', 'Develop models that predict regional climate patterns using public Central Asian and European datasets.', 'Machine Learning', 'Central Asia', 'Python and basic statistics', 3, 1, 'OPEN', 2),
  ('de000000-0000-4000-8000-000000000402', 'de000000-0000-4000-8000-000000000201', 'Language Tools for Uzbek Policy Documents', 'Build search and summarization tools for public documents in Uzbek, Russian and English.', 'NLP', 'Central Asia', 'Python; Uzbek or Russian is a plus', 2, 1, 'OPEN', 5),
  ('de000000-0000-4000-8000-000000000403', 'de000000-0000-4000-8000-000000000202', 'Dashboards for Research Impact', 'Design interactive dashboards that explain research results to the public.', 'Data Visualization', 'European Union', 'JavaScript and an eye for design', 4, 1, 'OPEN', 8),
  ('de000000-0000-4000-8000-000000000404', 'de000000-0000-4000-8000-000000000202', 'Usable Privacy for University Apps', 'Interview students and prototype privacy settings people actually understand.', 'Security', 'European Union', NULL, 2, 0, 'OPEN', 11),
  ('de000000-0000-4000-8000-000000000405', 'de000000-0000-4000-8000-000000000202', 'Accessible Design for Online Learning', 'Evaluated how well online courses work for students with disabilities. This project is complete.', 'HCI', 'European Union', NULL, 2, 1, 'CLOSED', 60),
  ('de000000-0000-4000-8000-000000000406', 'de000000-0000-4000-8000-000000000203', 'Drought-Resistant Crops of the Steppe', 'Study which traditional wheat varieties cope best with hotter, drier summers.', 'Biology', 'Central Asia', 'Coursework in biology', 3, 1, 'OPEN', 4),
  ('de000000-0000-4000-8000-000000000407', 'de000000-0000-4000-8000-000000000203', 'Mapping Aral Sea Ecosystems', 'Use satellite images to track how plants return to the dry seabed.', 'Climate', 'Central Asia', 'Interest in maps or satellite imagery', 3, 0, 'OPEN', 1),
  ('de000000-0000-4000-8000-000000000408', 'de000000-0000-4000-8000-000000000204', 'Student Mobility Between Central Asia and the EU', 'Analyze exchange programs and what helps students take part.', 'Policy', 'Central Asia', 'Basic statistics', 2, 0, 'OPEN', 7)
) AS v(id, prof, title, description, field, region, req, max, cur, status, age)
JOIN professors p ON p.id = v.prof::uuid
ON CONFLICT DO NOTHING;

-- Keeps tags valid if the topic list was edited
INSERT INTO research_topics (name)
VALUES ('Machine Learning'), ('Climate'), ('NLP'), ('Policy'), ('Data Visualization'), ('Research Impact'),
       ('Biology'), ('Security'), ('HCI'), ('Economics')
ON CONFLICT (name) DO NOTHING;

INSERT INTO project_tags (project_id, tag)
SELECT v.id::uuid, v.tag
FROM (VALUES
  ('de000000-0000-4000-8000-000000000401', 'Machine Learning'), ('de000000-0000-4000-8000-000000000401', 'Climate'),
  ('de000000-0000-4000-8000-000000000402', 'NLP'), ('de000000-0000-4000-8000-000000000402', 'Policy'),
  ('de000000-0000-4000-8000-000000000403', 'Data Visualization'), ('de000000-0000-4000-8000-000000000403', 'Research Impact'),
  ('de000000-0000-4000-8000-000000000404', 'Security'), ('de000000-0000-4000-8000-000000000404', 'HCI'),
  ('de000000-0000-4000-8000-000000000405', 'HCI'),
  ('de000000-0000-4000-8000-000000000406', 'Biology'), ('de000000-0000-4000-8000-000000000406', 'Climate'),
  ('de000000-0000-4000-8000-000000000407', 'Climate'), ('de000000-0000-4000-8000-000000000407', 'Biology'),
  ('de000000-0000-4000-8000-000000000408', 'Policy'), ('de000000-0000-4000-8000-000000000408', 'Economics')
) AS v(id, tag)
JOIN projects p ON p.id = v.id::uuid
ON CONFLICT DO NOTHING;

INSERT INTO applications (id, student_id, project_id, status, screening_answers, applied_at, updated_at)
SELECT v.id::uuid, v.student::uuid, v.project::uuid, v.status, '[]'::jsonb, now(), now()
FROM (VALUES
  ('de000000-0000-4000-8000-000000000501', 'de000000-0000-4000-8000-000000000301', 'de000000-0000-4000-8000-000000000401', 'ACCEPTED'),
  ('de000000-0000-4000-8000-000000000502', 'de000000-0000-4000-8000-000000000301', 'de000000-0000-4000-8000-000000000407', 'PENDING'),
  ('de000000-0000-4000-8000-000000000503', 'de000000-0000-4000-8000-000000000302', 'de000000-0000-4000-8000-000000000402', 'ACCEPTED'),
  ('de000000-0000-4000-8000-000000000504', 'de000000-0000-4000-8000-000000000302', 'de000000-0000-4000-8000-000000000401', 'PENDING'),
  ('de000000-0000-4000-8000-000000000505', 'de000000-0000-4000-8000-000000000303', 'de000000-0000-4000-8000-000000000403', 'ACCEPTED'),
  ('de000000-0000-4000-8000-000000000506', 'de000000-0000-4000-8000-000000000303', 'de000000-0000-4000-8000-000000000405', 'ACCEPTED'),
  ('de000000-0000-4000-8000-000000000507', 'de000000-0000-4000-8000-000000000304', 'de000000-0000-4000-8000-000000000406', 'ACCEPTED'),
  ('de000000-0000-4000-8000-000000000508', 'de000000-0000-4000-8000-000000000305', 'de000000-0000-4000-8000-000000000408', 'PENDING'),
  ('de000000-0000-4000-8000-000000000509', 'de000000-0000-4000-8000-000000000305', 'de000000-0000-4000-8000-000000000402', 'REJECTED'),
  ('de000000-0000-4000-8000-000000000510', 'de000000-0000-4000-8000-000000000306', 'de000000-0000-4000-8000-000000000404', 'PENDING')
) AS v(id, student, project, status)
JOIN students s ON s.id = v.student::uuid
JOIN projects p ON p.id = v.project::uuid
ON CONFLICT DO NOTHING;

COMMIT;
