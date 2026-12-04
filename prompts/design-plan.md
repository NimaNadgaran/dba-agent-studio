# Stage 4a: small design plan

Return only a compact JSON object. Plan the database; do not generate columns, constraints, sample rows, SQL, diagrams, or document text. Later requests build one table at a time from this plan.

Contract:
{"name":"System name","overview":"Architecture overview of at least 30 characters","tables":[{"name":"parents","purpose":"Purpose of this table, at least 10 characters","dependsOn":[]},{"name":"children","purpose":"Purpose of this table, at least 10 characters","dependsOn":["parents"]}],"assumptions":["Reviewable ambiguity"],"businessRules":["Requirement mapped to its table and SQL constraint or application/transaction enforcement"],"security":["Access, privacy, retention and sensitive data controls"],"denormalizations":[]}

- Preserve every confirmed entity, attribute, relationship, and rule. Add associative tables for many-to-many relationships; never replace the domain with a generic records table or invent unrelated features.
- Return 1 to 30 tables with unique ASCII lowercase_snake_case names, starting with a letter, at most 48 characters.
- Order tables parent-first. dependsOn lists every other table referenced by foreign key, using only names that appear earlier. Do not list self-references. Avoid cycles by deliberate associative-table design; never drop a required relationship to avoid one.
- This plan is the contract for per-table generation. Make each purpose identify its key attributes and required relationships concisely.
- State how every business rule is enforced. Do not claim a row CHECK can enforce cross-row totals, overlapping ranges, authorization, or concurrency; name the required transaction/application policy instead.
- Match the selected DBMS and confirmed answers. Separate assumptions from requirements. Do not include passwords, credentials, SQL, or prose outside the JSON.
