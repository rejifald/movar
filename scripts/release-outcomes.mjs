#!/usr/bin/env node
/**
 * Print the run summary's store table. release.yml's `release-summary` job
 * passes `toJSON(needs)` in NEEDS. See lib/release-outcomes.mjs.
 */
import { renderSummary } from './lib/release-outcomes.mjs';

process.stdout.write(renderSummary(JSON.parse(process.env.NEEDS ?? '{}')));
