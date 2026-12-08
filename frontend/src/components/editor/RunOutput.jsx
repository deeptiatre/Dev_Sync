const RunOutput = ({
  output,
  isLoading,
  isOpen,
  onClose,
  onClear
}) => {
  if (!isOpen) return null;

  const hasOutput = output && (output.stdout || output.stderr || output.output);
  const isSuccess = output && output.code === 0 && !output.stderr;
  const isError = output && (output.code !== 0 || Boolean(output.stderr));

  return (
    <div className="terminal-panel">
      {/* Terminal Toolbar */}
      <div className="terminal-header">
        <div className="terminal-header-left">
          <div className="terminal-tab">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="4 17 10 11 4 5"></polyline>
              <line x1="12" y1="19" x2="20" y2="19"></line>
            </svg>
            <span>TERMINAL OUTPUT</span>
          </div>

          {/* Status Badge */}
          {isLoading && (
            <span className="terminal-badge running">
              <span className="status-spinner"></span>
              <span>Executing...</span>
            </span>
          )}

          {!isLoading && isSuccess && (
            <span className="terminal-badge success">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
              <span>Exit 0</span>
            </span>
          )}

          {!isLoading && isError && (
            <span className="terminal-badge error">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
              <span>Exit {output?.code ?? 1}</span>
            </span>
          )}

          {output?.language && (
            <span className="terminal-runtime-info">
              {output.language} {output.version ? `v${output.version}` : ''}
            </span>
          )}
        </div>

        <div className="terminal-header-right">
          <button
            className="terminal-btn"
            onClick={onClear}
            title="Clear terminal"
            disabled={isLoading || !hasOutput}
          >
            Clear
          </button>

          <button
            className="terminal-btn close"
            onClick={onClose}
            title="Close terminal"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Terminal Console View */}
      <div className="terminal-body">
        {isLoading && (
          <div className="terminal-loading">
            <span className="status-spinner" style={{ width: '14px', height: '14px' }}></span>
            <span>Running in local sandbox environment...</span>
          </div>
        )}

        {!isLoading && !hasOutput && (
          <div className="terminal-empty-text">
            <span>$ DevSync Console</span>
            <span className="terminal-hint">Click "Run" in the top bar to execute the active file.</span>
          </div>
        )}

        {!isLoading && hasOutput && (
          <div className="terminal-content">
            {output.stdout && (
              <pre className="terminal-stdout">{output.stdout}</pre>
            )}

            {output.stderr && (
              <pre className="terminal-stderr">{output.stderr}</pre>
            )}

            {output.timestamp && (
              <div className="terminal-footer-meta">
                <span>Finished at {new Date(output.timestamp).toLocaleTimeString()}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default RunOutput;
