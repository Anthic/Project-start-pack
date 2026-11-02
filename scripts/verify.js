const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const packageJsonPath = path.join(process.cwd(), 'package.json');
if (!fs.existsSync(packageJsonPath)) {
  console.error('❌ package.json not found');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
const scripts = pkg.scripts || {};

// Verification steps to execute in sequence
const steps = ['lint', 'typecheck', 'test', 'build'];

console.log('🔍 Starting project verification...\n');

let failed = false;

for (const step of steps) {
  if (scripts[step]) {
    console.log(`▶ npm run ${step}`);
    try {
      execSync(`npm run ${step}`, { stdio: 'inherit' });
      console.log(`✔ ${step} passed\n`);
    } catch (error) {
      console.error(`❌ ${step} failed`);
      failed = true;
      break;
    }
  } else {
    console.log(`⚠ skipped: no '${step}' script in package.json\n`);
  }
}

if (failed) {
  console.error('\n❌ Verification failed.');
  process.exit(1);
} else {
  console.log('✔ All verification checks passed!');
}
