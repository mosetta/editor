#!/usr/bin/env node
// Checks the help manifest of the Workbench against the guides of mosetta/docs and exits with 1
// when a "?" of the Workbench would lead to a page or a section that does not exist. The guides
// are read from `MOSETTA_DOCS_DIR`, the sibling checkout `../docs`, or a shallow clone; a path
// given as the argument wins over all three (the documentation's own CI passes its checkout).
// Usage: node scripts/checkHelpLinks.mjs [path to a checkout of mosetta/docs]
import { helpLinkProblems, guidesDirectory } from './helpLinks.mjs';

const { HELP_TOPICS } = await import('../tiles/content/helpManifest.ts');
const topics = Object.keys(HELP_TOPICS).length;
const problems = await helpLinkProblems({ topics: HELP_TOPICS, guidesDir: process.argv[2] ?? guidesDirectory() });
for (const problem of problems) console.error(problem);
console.log(problems.length
  ? `${problems.length} of ${topics} help topics lead nowhere`
  : `${topics} help topics lead to sections that exist in mosetta/docs`);
process.exit(problems.length ? 1 : 0);
