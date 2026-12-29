import { scenarios } from './scenarios';
import { countFailures } from '../vscode-driver/windows';

const filter = process.argv[2] ?? '';
const jobs = Object.entries(scenarios)
  .filter(([name]) => name.includes(filter))
  .map(([name, scenario]) => ({ name, ...scenario }));
process.exit((await countFailures(jobs, 9400, 3)) ? 1 : 0);
