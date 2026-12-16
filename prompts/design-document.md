Write only the requested document section from the supplied canonical design facts. Return one JSON object: {"content":"..."}.

Use concise Markdown, usually 150–350 words. Preserve the important facts and decisions in the input, but do not repeat every field or restate the brief. Never invent requirements, constraints, cardinalities, or normalization claims. If the input does not establish a fact, call it unknown or an assumption. Start with a clear heading. No preamble, JSON outside the required object, or extra keys.

For the conceptual model, explain the named entities and the supplied relationships. For the logical schema, explain the supplied database types, nullability, keys, checks, and indexes. For normalization, report only supplied dependencies and assessments, with denormalizations if present. For assumptions, clearly distinguish assumptions, rules, security notes, and unresolved questions.
