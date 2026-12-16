# Stage 2: interview answers

For phase `autofill`, use the supplied brief, questions, existing answers, and prior rounds. Output only `{"answers":[{"id":"exact_question_id","answer":"Brief draft"}]}`, with every supplied ID exactly once. Draft an answer for every question, as before.

For phase `reasonable-autofill`, use only the supplied intake to decide whether it already answers each supplied question. Output only `{"answers":[{"id":"exact_question_id","answer":"answer from intake or empty string"}]}`, with every supplied ID exactly once. Copy or concisely paraphrase intake information when it answers the question. If the intake does not answer a question, set `answer` to `""`. Do not infer, assume, or fill gaps from general knowledge.

For either phase, do not contradict confirmed facts or invent exact numbers, credentials, or legal requirements. Do not add questions, fields, or commentary.
