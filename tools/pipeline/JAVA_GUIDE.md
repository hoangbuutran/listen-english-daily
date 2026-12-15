# Java Backend lessons (batch 3): extra rules

Read `tools/pipeline/WRITING_GUIDE.md` first; everything there applies unless this file says otherwise.

## Assignment
- Plan: the batch plan file you are given (batch 3 is done; its plan is in git history). Each lesson has:
  - `id` (`it-java-NNN`), `group: "java-backend"`, `area: "it"`, `order`, `level`;
  - `title` (keep it, or improve it slightly);
  - `existingSimilar`: existing IT lessons on a related topic. Read them and do NOT repeat their situation, lines or examples;
  - `closeTopics`: other Java lessons that are close. Each must have its own incident, focus and key phrases.
- Files: `content/it/java-backend/<id>.json`, with `"topic"` set to the section slug, e.g. `"core-java-jvm"`, `"spring"`, `"rest-api"`, `"database"`, `"microservices"`, `"messaging"`, `"performance"`, `"security-reliability"`, `"testing-cicd"`, `"system-design"`.
- `"author": "Claude (AI) — batch 3 (Java backend)"`, `"createdAt": "2026-12-14"`, `"rev": 1`, `"license": {"text": "CC BY 4.0"}`.

## Audience and style
- Learners: middle/senior Java backend developers in international teams. English level B1–C1: intermediate = B1, upper-intermediate = B2, advanced = C1.
- **14–22 lines**, 2 or 3 speakers with clear roles: developer, tech lead, database engineer, QA, SRE/on-call, senior/junior, architect, interviewer/candidate, product manager.
- Real project situations, not lectures, such as:
  - a code review comment;
  - an incident call;
  - a design meeting with a decision;
  - a senior coaching a junior on a concrete bug;
  - explaining a root cause to QA;
  - a 1:1 technical discussion.
- Every lesson needs the full arc:
  - an opening with context: which service, what happened, the numbers;
  - the problem;
  - analysis with questions and push-back ("Wouldn't that…?", "What about…?", "I'm not sure that's the bottleneck");
  - a concrete agreed decision and next steps.
- No term-definition dialogues ("What is X?" "X is…"). Explanations appear only when a colleague would really need them, and stay short.

## Technical accuracy (Java 17/21, Spring Boot 3.x)
- Use current APIs and practices:
  - `jakarta.*` (not `javax.*`) in Spring Boot 3;
  - Spring Security with a `SecurityFilterChain` bean (not `WebSecurityConfigurerAdapter`);
  - G1 is the default GC; Generational ZGC exists since Java 21;
  - virtual threads (Java 21) where relevant;
  - HikariCP is the default pool;
  - Resilience4j for circuit breakers (Hystrix is retired);
  - Testcontainers, JUnit 5, Mockito.
- Well-known pitfalls must be stated correctly:
  - `@Transactional` self-invocation (proxy) and the default rollback rule (rollback only for unchecked exceptions);
  - `REQUIRES_NEW` suspends the outer transaction; Postgres default isolation is READ COMMITTED;
  - `LazyInitializationException` and open-in-view; N+1 fixed with a fetch join, an entity graph or batch fetching;
  - `@Version` for optimistic locking;
  - Kafka:
    - ordering only within a partition;
    - one consumer per partition inside a group;
    - offsets are committed per partition;
    - exactly-once means the idempotent producer plus transactions, and only inside Kafka; external side effects need idempotent consumers;
    - a rebalance can cause duplicates.
- Numbers must be plausible: heap sizes, p99 latencies, pool sizes, partitions, timeouts.
- Short code, SQL or config is allowed when a colleague would really say it, e.g. "the annotation is at Transactional with propagation REQUIRES_NEW". Keep `en` readable and give a `say` with the spoken form for symbols, code and annotations:
  - `@Transactional(readOnly = true)` → say "at Transactional, read only true";
  - `SELECT ... FOR UPDATE` → say "select for update";
  - `-Xmx4g` → say "X M X four gigs".
- Sources: 1–3 official docs that you actually fetched (docs.oracle.com / openjdk.org, docs.spring.io, kafka.apache.org, postgresql.org, hibernate.org, resilience4j, testcontainers.org, OWASP). Record the title, URL, the license the site states (or "All rights reserved — reference only") and `"usage": "reference"`.

## Vietnamese
- Natural speech of Vietnamese developers. Keep English for terms that Vietnamese developers actually say in English (Garbage Collection, Dependency Injection, Connection Pool, Deadlock, Transaction, Consumer Group, offset, partition, commit, rollback, deploy, cache, index...). Do not translate them awkwardly.
- Pronouns follow the relationship and stay consistent within a lesson: peers use mình–bạn or names; senior/junior uses anh/chị–em; an interviewer and candidate in a formal setting use tôi–anh/chị or anh/chị–em.

## Vocabulary
- 7–10 items per lesson, mixing:
  - key technical terms;
  - workplace phrases ("narrow it down", "the root cause", "push back on", "a trade-off", "roll it out gradually").
- The full fields from the general guide, with General American IPA in Cambridge style.

## TTS
- `tools/pipeline/lexicon.json` already covers Kafka, Kubernetes, PostgreSQL, Postgres, Redis, Hibernate (read fine), Mockito, Testcontainers, CompletableFuture, Gradle, metaspace, mutex, idempotency, Debezium, Liquibase, HikariCP, Hikari, RESTful, Istio, bcrypt, Elasticsearch, Dockerfile, javax, Lua, Redisson, webhook(s), Autowired, Cacheable, etcd, microservice(s).
- Check `--phonemes` for every line with acronyms, code or numbers.
- A lone capital "A" followed by a letter is read "uh": never space letters like that.
- Unknown words go in `build_cache/lexicon_proposals/<your-first-id>.json` (do not edit the shared lexicon).

## Checks
```
set PYTHONIOENCODING=utf-8
.venv\Scripts\python tools\lint.py --ids <your ids>            (0 errors, no overlap/length warnings)
.venv\Scripts\python tools\lint.py --ids <your ids> --phonemes
.venv\Scripts\python tools\build.py --check
```
Never run `build.py` without `--check`. Edit only your own lesson files.
