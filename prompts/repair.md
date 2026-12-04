# Stage 6: bounded execution-validation repair

Input: the canonical design, selected DBMS, generated schema/seed files, the exact isolated-engine execution error, and the attempt number.
Output: a COMPLETE corrected canonical object matching design-contract.md.

Repair the root cause in keys, types, constraints, seed values, insertion order, or dependency structure. Preserve domain requirements and all valid sample data. Do not output raw executable SQL, disable foreign keys, remove necessary constraints just to pass, or claim success. If the repair changes the design, prior approval is invalid and must be requested again.

The application compiles the corrected SQL, re-runs real validation, logs every attempt, and stops at its hard attempt limit. Do not loop or retry yourself.
