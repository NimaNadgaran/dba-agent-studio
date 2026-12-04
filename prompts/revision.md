# Stage 5: apply a revision

Input: the current canonical design, requirements, selected DBMS, and a natural-language revision request.
Output one JSON object:
{
  "design": { "...": "complete canonical object matching design-contract.md, not a patch" },
  "selected": "PostgreSQL",
  "summary": "What changed, why, and which files or dependencies were affected",
  "rationale": "Updated DBMS rationale; explain requested switches or the retained choice against requirements",
  "comparison": ["Same four structured comparison objects required in selection.md"]
}

Return the WHOLE revised model. Propagate every change to all affected columns, keys, constraints, indexes, functional dependencies, normalization notes, assumptions, security notes, and sample rows, so the four design documents and compiled SQL remain mutually consistent. Add or remove entities as requested; when a relationship becomes many-to-many, create a meaningful associative table and remove obsolete direct dependencies. Preserve unrelated requirements, keys, and realistic data. A provider/model change is configuration, not a domain revision; an explicit DBMS switch must be honored with all dialect-sensitive choices adapted.

The summary is recorded in changelog.md, so state what changed, why, and which files were affected. Never silently drop a requested feature: if it is infeasible, record that in assumptions and explain the safe alternative. Any revision invalidates prior approval and stale SQL; the application enforces re-approval.
