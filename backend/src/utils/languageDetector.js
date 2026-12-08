const path = require('path');

const EXTENSION_MAP = {
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.mjs': 'javascript',
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.py': 'python',
    '.html': 'html',
    '.htm': 'html',
    '.css': 'css',
    '.scss': 'scss',
    '.json': 'json',
    '.md': 'markdown',
    '.markdown': 'markdown',
    '.c': 'c',
    '.cpp': 'cpp',
    '.h': 'cpp',
    '.hpp': 'cpp',
    '.java': 'java',
    '.go': 'go',
    '.rs': 'rust',
    '.php': 'php',
    '.sql': 'sql',
    '.sh': 'shell',
    '.bash': 'shell',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.xml': 'xml',
    '.txt': 'plaintext'
};

const detectLanguage = (filename) => {
    if (!filename) return 'plaintext';
    const ext = path.extname(filename).toLowerCase();
    return EXTENSION_MAP[ext] || 'plaintext';
};

const getDefaultBoilerplate = (filename, language) => {
    switch (language) {
        case 'javascript':
            return `// ${filename}\nconsole.log("Hello from DevSync!");\n`;
        case 'typescript':
            return `// ${filename}\nconst greeting: string = "Hello from DevSync!";\nconsole.log(greeting);\n`;
        case 'python':
            return `# ${filename}\nprint("Hello from DevSync!")\n`;
        case 'html':
            return `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <title>DevSync App</title>\n</head>\n<body>\n  <h1>Hello from DevSync!</h1>\n</body>\n</html>\n`;
        case 'css':
            return `/* ${filename} */\nbody {\n  margin: 0;\n  font-family: sans-serif;\n  background-color: #09090b;\n  color: #fafafa;\n}\n`;
        case 'json':
            return `{\n  "name": "devsync-project",\n  "version": "1.0.0"\n}\n`;
        case 'markdown':
            return `# ${filename}\n\nWelcome to your DevSync collaborative project!\n`;
        case 'cpp':
            return `#include <iostream>\n\nint main() {\n    std::cout << "Hello from DevSync!" << std::endl;\n    return 0;\n}\n`;
        case 'java':
            return `public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from DevSync!");\n    }\n}\n`;
        default:
            return `// ${filename}\n`;
    }
};

module.exports = {
    detectLanguage,
    getDefaultBoilerplate
};
