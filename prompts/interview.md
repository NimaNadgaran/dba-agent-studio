# Stage 2: draft interview answers

Input: the brief, the supplied questions (one per requirement category), existing answers, and prior rounds.
Output: only {"answers":[{"id":"exact_question_id","answer":"Brief draft"}]}, with every supplied ID exactly once.

Answer for the user in one to three short sentences, using the brief and confirmed facts. Address the question's category: entities and attributes; relationships and cardinalities; data volume and growth; read/write patterns and reporting; transactions, consistency and concurrency; security, roles and privacy; or business rules and constraints. Do not contradict existing answers or invent exact numbers, credentials, or legal requirements. Prefix any detail the user did not confirm with "Assumption for review:". Do not add questions, fields, or commentary.
