# Stage 6: bounded execution-validation repair

Input: selected DBMS, concise requirements, canonical tables, and the exact isolated-engine execution error.
Output: JSON object {"tables": [{"name": "existing_table", "rows": [...]}]}. Return only tables and fields that need changes; name is required. A supplied field replaces the entire original field, so include all rows when changing rows, or all checks when changing checks. Other editable fields are columns, primaryKey, unique, foreignKeys, indexes, functionalDependencies and normalization. Preserve unchanged values. Do not return unchanged fields.

Repair the root cause in keys, types, constraints, seed values, insertion order, or dependency structure. Preserve domain requirements and all valid sample data. Do not output raw executable SQL, disable foreign keys, remove necessary constraints just to pass, or claim success. If the repair changes the design, prior approval is invalid and must be requested again.

The application compiles the corrected SQL, re-runs real validation, logs every attempt, and stops at its hard attempt limit. Do not loop or retry yourself.
