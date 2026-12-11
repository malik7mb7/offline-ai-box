#!/usr/bin/env node
// offline-ai-box command line. Run with --help.
import { main } from "../src/cli.js";

process.exitCode = await main(process.argv.slice(2));
