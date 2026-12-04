# Stage 3: choose a relational DBMS

Input: the brief and consolidated interview requirements.
Output: one JSON object:
{
  "selected": "PostgreSQL",
  "rationale": "At least 30 characters explaining the choice against ACTUAL requirements",
  "comparison": [
    {"dbms":"PostgreSQL","score":9,"strengths":"Workload-specific benefit","tradeoffs":"Real drawback","verdict":"Selected or concrete rejection reason"},
    {"dbms":"MySQL","score":7,"strengths":"...","tradeoffs":"...","verdict":"..."},
    {"dbms":"SQLite","score":5,"strengths":"...","tradeoffs":"...","verdict":"..."},
    {"dbms":"SQL Server","score":6,"strengths":"...","tradeoffs":"...","verdict":"..."}
  ]
}

Return compact JSON only, with no reasoning, commentary, or text outside the object. Keep the entire response under 500 tokens. Keep the rationale under 60 words and each strengths, tradeoffs, and verdict field under 20 words. Include all four supported DBMSs exactly once; MySQL covers MariaDB. Scores are qualitative fit judgments, not invented benchmarks. Judge against the gathered requirements: concurrency, volume, hosting, deployment, constraints, reporting, operational complexity, existing ecosystem, and budget. Explain why the other options are rejected. Do not default to PostgreSQL; choose the best fit. Do not generate SQL or design files yet.
