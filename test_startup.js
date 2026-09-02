const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const electronExe = path.join(__dirname, 'node_modules', 'electron', 'dist', 'electron.exe');
const appPath = __dirname;

const child = spawn(electronExe, [appPath], {
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' }
});

let stdout = '';
let stderr = '';

child.stdout.on('data', (data) => {
    stdout += data.toString();
});

child.stderr.on('data', (data) => {
    stderr += data.toString();
});

child.on('close', (code) => {
    fs.writeFileSync(path.join(__dirname, 'startup_check.txt'), 
        `Exit Code: ${code}\n\nSTDOUT:\n${stdout}\n\nSTDERR:\n${stderr}\n`
    );
    console.log('Child process closed');
    process.exit(0);
});

// Let it run for 5 seconds to capture startup behavior, then kill it
setTimeout(() => {
    console.log('Timeout reached, killing child...');
    child.kill();
}, 5000);
