// File extension to Monaco language mapping and color definitions

const LANGUAGE_MAP = {
  js: { language: 'javascript', label: 'JS', color: '#f7df1e' },
  jsx: { language: 'javascript', label: 'JSX', color: '#61dafb' },
  mjs: { language: 'javascript', label: 'JS', color: '#f7df1e' },
  ts: { language: 'typescript', label: 'TS', color: '#3178c6' },
  tsx: { language: 'typescript', label: 'TSX', color: '#3178c6' },
  py: { language: 'python', label: 'PY', color: '#3572a5' },
  html: { language: 'html', label: 'HTML', color: '#e34c26' },
  htm: { language: 'html', label: 'HTML', color: '#e34c26' },
  css: { language: 'css', label: 'CSS', color: '#563d7c' },
  scss: { language: 'scss', label: 'SCSS', color: '#c6538c' },
  json: { language: 'json', label: 'JSON', color: '#cbcd23' },
  md: { language: 'markdown', label: 'MD', color: '#083fa1' },
  markdown: { language: 'markdown', label: 'MD', color: '#083fa1' },
  cpp: { language: 'cpp', label: 'C++', color: '#f34b7d' },
  cc: { language: 'cpp', label: 'C++', color: '#f34b7d' },
  c: { language: 'c', label: 'C', color: '#555555' },
  h: { language: 'cpp', label: 'H', color: '#a8b9cc' },
  hpp: { language: 'cpp', label: 'HPP', color: '#a8b9cc' },
  java: { language: 'java', label: 'JAVA', color: '#b07219' },
  go: { language: 'go', label: 'GO', color: '#00add8' },
  rs: { language: 'rust', label: 'RS', color: '#dea584' },
  php: { language: 'php', label: 'PHP', color: '#4f5d95' },
  sql: { language: 'sql', label: 'SQL', color: '#e38c00' },
  sh: { language: 'shell', label: 'SH', color: '#89e051' },
  bash: { language: 'shell', label: 'BASH', color: '#89e051' },
  yaml: { language: 'yaml', label: 'YAML', color: '#cb171e' },
  yml: { language: 'yaml', label: 'YML', color: '#cb171e' },
  xml: { language: 'xml', label: 'XML', color: '#0060ac' },
  txt: { language: 'plaintext', label: 'TXT', color: '#8c8c8c' }
};

export const getFileInfo = (filename) => {
  if (!filename) {
    return { language: 'plaintext', label: 'FILE', color: '#8c8c8c' };
  }
  const parts = filename.split('.');
  if (parts.length === 1) {
    return { language: 'plaintext', label: 'FILE', color: '#8c8c8c' };
  }
  const ext = parts.pop().toLowerCase();
  return LANGUAGE_MAP[ext] || { language: 'plaintext', label: ext.toUpperCase().slice(0, 4), color: '#8c8c8c' };
};

export const detectLanguage = (filename) => {
  return getFileInfo(filename).language;
};
