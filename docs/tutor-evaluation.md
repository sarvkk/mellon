# Compare tutoring providers

Run `pnpm eval:tutors` to print the five shared scenarios and their review criteria. Each scenario starts fresh and includes enough context to assess one tutoring decision.

## Offline comparison

Run `pnpm eval:tutors results.json` to compare a previous report. You can also supply a JSON object keyed by provider name. Each provider needs one raw answer per scenario, keyed by `orient`, `stuck`, `advance`, `echo` and `gap`. Preserve the hidden concept block to check assessment claims.

## Live comparison

With Mellon running on loopback port 3000, use `pnpm eval:tutors --live opencode codex > results.json`. This sends five requests per provider using its default model and existing credentials. Provider usage may be billable. The normal Mellon route can include relevant learner memory. Use an empty test profile for comparisons that must exclude personal history. The report contains raw responses and should stay local.

## Reading the report

Read each pair against its shared criterion. Check whether the tutor moves forward after correct reasoning and diagnoses the specific misconception. The report counts visible characters, question marks and hidden overhead in characters. It flags transfer or mastery claims on the repeated example. These diagnostics describe the generated text. They do not measure billed tokens, establish learning gains or show which claims Mellon accepted into the graph.

For session continuity and graph transitions, run `pnpm test`. The offline suite exercises those paths independently of provider output.
