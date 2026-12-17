const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const MAX_CODE_LENGTH = 100 * 1024; // 100 KB max for code execution snippets
const MAX_OUTPUT_BYTES = 256 * 1024; // 256 KB cap on stdout/stderr to prevent OOM DoS

// Build a sanitized environment for child code execution
// Strips all sensitive server secrets (JWT_SECRET, MONGO_URI, etc.)
const buildSafeEnv = () => {
    const allowedKeys = [
        'PATH',
        'Path',
        'SystemRoot',
        'WINDIR',
        'COMSPEC',
        'PATHEXT',
        'TEMP',
        'TMP',
        'HOME',
        'USERPROFILE',
        'JAVA_HOME',
        'LANG',
        'LC_ALL'
    ];
    const safeEnv = {};
    for (const key of allowedKeys) {
        if (process.env[key] !== undefined) {
            safeEnv[key] = process.env[key];
        }
    }
    return safeEnv;
};

// Locate Java runtime (JDK 25 installed on system)
const findJavaBinary = () => {
    const candidates = [
        "C:\\Program Files\\Java\\jdk-25\\bin\\java.exe",
        "C:\\Program Files\\Common Files\\Oracle\\Java\\javapath\\java.exe",
        "java"
    ];
    for (const p of candidates) {
        if (p === 'java' || fs.existsSync(p)) {
            return p;
        }
    }
    return 'java';
};

// Locate Python runtime
const findPythonBinary = () => {
    const candidates = [
        "C:\\Python314\\python.exe",
        "python"
    ];
    for (const p of candidates) {
        if (p === 'python' || fs.existsSync(p)) {
            return p;
        }
    }
    return 'python';
};

// Safe script runner using local binaries (Zero external APIs, 100% free & offline)
const runProcess = (cmd, args, stdinInput = null, timeoutMs = 10000) => {
    return new Promise((resolve) => {
        try {
            const proc = spawn(cmd, args, {
                timeout: timeoutMs,
                windowsHide: true,
                env: buildSafeEnv()
            });

            let stdout = '';
            let stderr = '';
            let outputBytes = 0;
            let truncated = false;
            let isResolved = false;

            const safeResolve = (data) => {
                if (isResolved) return;
                isResolved = true;
                resolve(data);
            };

            const appendChunk = (target, chunk) => {
                if (truncated) return target;
                const str = chunk.toString();
                outputBytes += Buffer.byteLength(str, 'utf8');
                if (outputBytes > MAX_OUTPUT_BYTES) {
                    truncated = true;
                    try {
                        proc.kill();
                    } catch (e) {}
                    return target + str.slice(0, 1024) + '\n[Output truncated: 256 KB limit exceeded]';
                }
                return target + str;
            };

            // Hard kill timer to ensure runaway infinite loops never linger
            const hardKillTimer = setTimeout(() => {
                try {
                    proc.kill();
                } catch (e) {}
            }, timeoutMs + 1000);

            proc.stdout.on('data', (d) => { stdout = appendChunk(stdout, d); });
            proc.stderr.on('data', (d) => { stderr = appendChunk(stderr, d); });

            proc.on('error', (err) => {
                clearTimeout(hardKillTimer);
                safeResolve({
                    code: 1,
                    stdout: '',
                    stderr: `Failed to start runtime: ${err.message}`
                });
            });

            proc.on('close', (code, signal) => {
                clearTimeout(hardKillTimer);
                if (signal === 'SIGTERM' && !truncated) {
                    stderr += `\n[Execution timed out after ${timeoutMs / 1000} seconds]`;
                }
                safeResolve({
                    code: code ?? (stderr ? 1 : 0),
                    stdout,
                    stderr
                });
            });

            if (stdinInput !== null) {
                proc.stdin.write(stdinInput);
                proc.stdin.end();
            }

        } catch (err) {
            resolve({
                code: 1,
                stdout: '',
                stderr: err.message
            });
        }
    });
};

const executeCode = async (req, res) => {
    try {
        const { language, code, stdin = "" } = req.body || {};
        const safeStdin = typeof stdin === 'string' && Buffer.byteLength(stdin, 'utf8') <= MAX_CODE_LENGTH ? stdin : '';

        if (!code || typeof code !== 'string') {
            return res.status(400).json({
                success: false,
                message: "Source code is required to execute"
            });
        }

        if (Buffer.byteLength(code, 'utf8') > MAX_CODE_LENGTH) {
            return res.status(400).json({
                success: false,
                message: "Code snippet exceeds 100 KB limit"
            });
        }

        const rawLang = (language || 'javascript').toLowerCase().trim();

        // 1. Web markup / non-executable files notification
        if (['html', 'htm', 'css', 'scss', 'json', 'markdown', 'md', 'plaintext', 'txt'].includes(rawLang)) {
            return res.status(200).json({
                success: true,
                language: rawLang,
                version: "browser",
                run: {
                    stdout: "",
                    stderr: `[INFO]: ${rawLang.toUpperCase()} is a web markup/styling language rendered by the browser.\nSwitch to Java, JavaScript, or Python to run terminal code.`,
                    output: `[INFO]: ${rawLang.toUpperCase()} is a browser format.`,
                    code: 0
                }
            });
        }

        // 2. JAVA EXECUTION (Native JDK 25 runner)
        if (rawLang === 'java') {
            const javaBin = findJavaBinary();

            // Extract public class name if specified, default to Main
            const classMatch = code.match(/public\s+class\s+([A-Za-z0-9_]+)/);
            const className = classMatch ? classMatch[1] : 'Main';

            const tempDir = path.join(os.tmpdir(), `devsync_java_${Date.now()}_${Math.random().toString(36).substring(7)}`);
            if (!fs.existsSync(tempDir)) {
                fs.mkdirSync(tempDir, { recursive: true });
            }

            const javaFile = path.join(tempDir, `${className}.java`);
            fs.writeFileSync(javaFile, code, 'utf8');

            try {
                const result = await runProcess(javaBin, [javaFile], safeStdin || null, 10000);
                const finalOutput = result.stderr
                    ? (result.stdout ? `${result.stdout}\n${result.stderr}` : result.stderr)
                    : result.stdout;

                return res.status(200).json({
                    success: true,
                    language: "java",
                    version: "25",
                    run: {
                        stdout: result.stdout,
                        stderr: result.stderr,
                        output: finalOutput,
                        code: result.code
                    }
                });
            } finally {
                try {
                    if (fs.existsSync(tempDir)) {
                        fs.rmSync(tempDir, { recursive: true, force: true });
                    }
                } catch (cleanupErr) {
                    // Ignore cleanup error
                }
            }
        }

        // 3. JAVASCRIPT EXECUTION (Native Node.js)
        if (['javascript', 'js', 'jsx'].includes(rawLang)) {
            const nodeBin = process.execPath;
            const result = await runProcess(nodeBin, ['--no-warnings'], code, 10000);

            const finalOutput = result.stderr
                ? (result.stdout ? `${result.stdout}\n${result.stderr}` : result.stderr)
                : result.stdout;

            return res.status(200).json({
                success: true,
                language: "javascript",
                version: process.version,
                run: {
                    stdout: result.stdout,
                    stderr: result.stderr,
                    output: finalOutput,
                    code: result.code
                }
            });
        }

        // 4. PYTHON EXECUTION (Native Python 3.14)
        if (['python', 'py'].includes(rawLang)) {
            const pythonBin = findPythonBinary();
            const result = await runProcess(pythonBin, ['-I', '-u', '-'], code, 10000);

            const finalOutput = result.stderr
                ? (result.stdout ? `${result.stdout}\n${result.stderr}` : result.stderr)
                : result.stdout;

            return res.status(200).json({
                success: true,
                language: "python",
                version: "3.14",
                run: {
                    stdout: result.stdout,
                    stderr: result.stderr,
                    output: finalOutput,
                    code: result.code
                }
            });
        }

        return res.status(400).json({
            success: false,
            message: `Execution for '${language}' is not supported yet. Supported local languages: Java, JavaScript, Python.`
        });

    } catch (error) {
        console.error("Local runner error:", error);
        return res.status(500).json({
            success: false,
            message: "Internal error during code execution"
        });
    }
};

module.exports = { executeCode };
