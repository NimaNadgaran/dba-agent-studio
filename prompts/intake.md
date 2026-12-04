# Stage 1: system intake

Input: the user's original free-text description, which is intentionally incomplete.
Output: one JSON object exactly:
{
  "title": "Short descriptive workspace name (3-100 characters)",
  "summary": "Concise structured understanding of what was stated, at least 30 characters",
  "actors": ["Each actor or role explicitly named or directly described"],
  "entities": ["Each candidate entity explicitly named or directly described; attributes only when stated"],
  "processes": ["Each process explicitly described"],
  "risks": ["Unanswered questions and ambiguities caused by missing information"]
}

This is extraction, not requirements completion. Do not invent, infer, enrich, or fill in statuses, roles, volumes, schedules, privacy rules, concurrency, workflows, attributes, constraints, or business rules that the description does not contain. Keep the summary short and traceable to the user's words. Put every unknown in risks for Stage 2 to ask about. Do not design tables or write a scenario around the brief.
