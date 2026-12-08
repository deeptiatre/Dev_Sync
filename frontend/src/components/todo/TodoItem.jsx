import { useState } from 'react';

const TodoItem = ({
  todo,
  canDelete,
  onToggleStatus,
  onDelete
}) => {
  const [busy, setBusy] = useState(false);
  const isDone = todo.status === 'done';
  const assigneeName = todo.assignedTo?.name;

  const handleToggle = async () => {
    if (busy) return;
    setBusy(true);
    await onToggleStatus(todo);
    setBusy(false);
  };

  const handleDelete = async () => {
    if (busy) return;
    setBusy(true);
    await onDelete(todo._id);
    setBusy(false);
  };

  return (
    <div className={`todo-item ${isDone ? 'done' : ''}`}>
      <button
        type="button"
        className={`todo-checkbox ${isDone ? 'checked' : ''}`}
        onClick={handleToggle}
        disabled={busy}
        aria-label={isDone ? 'Mark pending' : 'Mark done'}
        title={isDone ? 'Mark pending' : 'Mark complete'}
      >
        {isDone && (
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
        )}
      </button>

      <div className="todo-content">
        <span className="todo-title">{todo.title}</span>
        <div className="todo-meta-row">
          <span className={`todo-priority ${todo.priority || 'medium'}`}>
            {todo.priority || 'medium'}
          </span>

          {assigneeName ? (
            <span className="todo-assignee" title={`Assigned to ${assigneeName}`}>
              <span className="todo-assignee-avatar">{assigneeName.charAt(0).toUpperCase()}</span>
              <span>{assigneeName}</span>
            </span>
          ) : (
            <span className="todo-unassigned">Unassigned</span>
          )}
        </div>
      </div>

      {canDelete && (
        <button
          type="button"
          className="todo-delete-btn"
          onClick={handleDelete}
          disabled={busy}
          title="Delete task"
          aria-label="Delete task"
        >
          ✕
        </button>
      )}
    </div>
  );
};

export default TodoItem;
