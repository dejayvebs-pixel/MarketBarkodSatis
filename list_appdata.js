const fs = require('fs');
const path = require('path');

const outFilePath = path.join(__dirname, 'appdata_check.txt');
const outDir = __dirname;

let output = 'Searching AppData folders...\n';
const appData = process.env.APPDATA;
output += `APPDATA env: "${appData}"\n\n`;

if (!appData) {
    output += 'APPDATA environment variable is not defined!\n';
    fs.writeFileSync(outFilePath, output, 'utf8');
    process.exit(1);
}

try {
    const folders = fs.readdirSync(appData);
    output += 'Matching folders in APPDATA:\n';
    const matches = folders.filter(f => f.toLowerCase().includes('de-ja') || f.toLowerCase().includes('market'));
    output += matches.join('\n') + '\n\n';
    
    matches.forEach(match => {
        const folderPath = path.join(appData, match);
        output += `--- ${match} files: ---\n`;
        try {
            const files = fs.readdirSync(folderPath);
            output += files.join('\n') + '\n\n';
            
            // Copy logs
            files.forEach(file => {
                if (file.endsWith('.log') || file.endsWith('.txt')) {
                    try {
                        fs.copyFileSync(path.join(folderPath, file), path.join(outDir, `${match}_${file}`));
                        output += `Copied: ${file}\n`;
                    } catch (copyErr) {
                        output += `Failed to copy ${file}: ${copyErr.message}\n`;
                    }
                }
            });
        } catch (dirErr) {
            output += `Failed to read ${match}: ${dirErr.message}\n`;
        }
    });
} catch (err) {
    output += `Error reading APPDATA: ${err.message}\n`;
}

output += '\nDone.\n';
fs.writeFileSync(outFilePath, output, 'utf8');
console.log('Script execution finished.');
