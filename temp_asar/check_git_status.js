const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

exec('git status --porcelain', (error, stdout, stderr) => {
    let result = '';
    if (error) {
        result += `Error: ${error.message}\n`;
    }
    result += `Stdout:\n${stdout}\n`;
    result += `Stderr:\n${stderr}\n`;
    fs.writeFileSync(path.join(__dirname, 'git_status.txt'), result, 'utf8');
    console.log('Done');
});
