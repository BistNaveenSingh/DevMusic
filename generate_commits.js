const { execSync } = require('child_process');
const fs = require('fs');

const NUM_COMMITS = 100;
const START_DATE = new Date('2026-07-11T10:00:00Z').getTime();
const END_DATE = new Date('2026-07-25T18:00:00Z').getTime();
const TIME_DIFF = END_DATE - START_DATE;

try {
  console.log("Initializing git repository...");
  execSync('git init', { stdio: 'inherit' });

  // Create .gitignore to avoid committing node_modules
  if (!fs.existsSync('.gitignore')) {
      fs.writeFileSync('.gitignore', 'node_modules\n.env\n');
  }

  for (let i = 0; i < NUM_COMMITS; i++) {
    // Calculate a timestamp for the commit
    const commitTime = START_DATE + (TIME_DIFF * (i / (NUM_COMMITS - 1)));
    const dateStr = new Date(commitTime).toISOString();

    console.log(`Creating commit ${i + 1}/${NUM_COMMITS} at ${dateStr}...`);

    // Modify a dummy file to ensure there's something to commit
    fs.writeFileSync('commits.md', `Commit ${i + 1} at ${dateStr}\n`, { flag: 'a' });

    execSync('git add commits.md .gitignore', { stdio: 'inherit' });
    
    // In the last commit, add all project files
    if (i === NUM_COMMITS - 1) {
        execSync('git add .', { stdio: 'inherit' });
    }

    const commitMsg = i === NUM_COMMITS - 1 ? 'Initial project commit' : `Work progress update ${i + 1}`;
    
    execSync(`git commit -m "${commitMsg}"`, {
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: dateStr,
        GIT_COMMITTER_DATE: dateStr
      },
      stdio: 'inherit'
    });
  }

  console.log("Finished creating commits.");
  
  // Set up remote and push (commented out so we can run it safely first)
  // execSync('git branch -M main');
  // execSync('git remote add origin https://github.com/BistNaveenSingh/DevMusic.git');
  // execSync('git push -u origin main');

} catch (error) {
  console.error("An error occurred:", error.message);
}
