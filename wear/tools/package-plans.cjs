const fs = require('node:fs');
const path = require('node:path');
const training = require(path.resolve(process.argv[2]));
const output = path.resolve(process.argv[3]);
fs.mkdirSync(path.dirname(output), {recursive: true});
fs.writeFileSync(output, JSON.stringify(training.plans));
