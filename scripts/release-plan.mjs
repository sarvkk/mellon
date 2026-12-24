import fs from "node:fs";
import semanticRelease from "semantic-release";

const output = process.env.GITHUB_OUTPUT;
if (!output) throw new Error("GITHUB_OUTPUT is required.");

const release = await semanticRelease({ dryRun: true });
const version = release ? release.nextRelease.version : "";
fs.appendFileSync(output, `version=${version}\n`);
