import { useState, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import TodoItem from './TodoItem';

const TodoPanel = ({
  isOpen,
  onClose,
  todos = [],
  project,
  currentUserId,
  isCurrentUserAdmin = false,
  onCreateTodo,
  onToggleTodo,
  onDeleteTodo
}) => {
  const [filter, setFilter] = useState('all'); // 'all' | 'pending' | 'done'
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState('medium');
  const [assignedTo, setAssignedTo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Deduplicated list of assignable project members (owner + members)
  const assignableMembers = useMemo(() => {
    if (!project) return [];
    const map = new Map();
    if (project.owner?._id) {
      map.set(project.owner._id.toString(), {
        _id: project.owner._id.toString(),
        name: project.owner.name || 'Owner'
      });
    }
    (project.members || []).forEach((m) => {
      const u = m.user;
      const id = (u?._id || u || '').toString();
      if (id && !map.has(id)) {
        map.set(id, { _id: id, name: u?.name || 'Member' });
      }
    });
    return Array.from(map.values());
  }, [project]);

  if (!isOpen) return null;

  const projectOwnerId = project?.owner?._id || project?.owner;
  const doneCount = todos.filter((t) => t.status === 'done').length;
  const filteredTodos = todos.filter((t) => {
    if (filter === 'pending') return t.status !== 'done';
    if (filter === 'done') return t.status === 'done';
    return true;
  });

  const canDeleteTodo = (todo) => {
    const creatorId = todo.createdBy?._id || todo.createdBy;
    return (
      (projectOwnerId && currentUserId && projectOwnerId.toString() === currentUserId.toString()) ||
      isCurrentUserAdmin ||
      (creatorId && currentUserId && creatorId.toString() === currentUserId.toString())
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      toast.error('Please enter a task title');
      return;
    }

    setSubmitting(true);
    const ok = await onCreateTodo({
      title: trimmed,
      priority,
      assignedTo: assignedTo || null
    });
    setSubmitting(false);

    if (ok) {
      setTitle('');
      setPriority('medium');
      setAssignedTo('');
    }
  };

  return (
    <aside className="side-drawer-panel" aria-label="Project todo list">
      <div className="side-drawer-header">
        <div className="side-drawer-title">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 11 12 14 22 4"></polyline>
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
          </svg>
          <span>Tasks ({doneCount}/{todos.length})</span>
        </div>
        <button type="button" className="chat-close-btn" onClick={onClose} title="Close">
          ✕
        </button>
      </div>

      {/* Add Task Form */}
      <form className="todo-add-form" onSubmit={handleSubmit}>
        <input
          type="text"
          className="todo-input"
          placeholder="New task title..."
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          disabled={submitting}
        />

        <div className="todo-form-controls">
          <select
            className="todo-select"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            aria-label="Priority"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>

          <select
            className="todo-select"
            value={assignedTo}
            onChange={(e) => setAssignedTo(e.target.value)}
            aria-label="Assign to"
          >
            <option value="">Unassigned</option>
            {assignableMembers.map((m) => (
              <option key={m._id} value={m._id}>
                {m.name}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={submitting || !title.trim()}
          >
            {submitting ? '...' : 'Add'}
          </button>
        </div>
      </form>

      {/* Filter Pills */}
      <div className="todo-filter-bar">
        {['all', 'pending', 'done'].map((f) => (
          <button
            key={f}
            type="button"
            className={`todo-filter-btn ${filter === f ? 'active' : ''}`}
            onClick={() => setFilter(f)}
          >
            {f === 'all' ? 'All' : f === 'pending' ? 'Pending' : 'Done'}
          </button>
        ))}
      </div>

      {/* Tasks List */}
      <div className="todo-list">
        {filteredTodos.length === 0 ? (
          <div className="chat-empty-state">
            <p>{filter === 'all' ? 'No tasks yet.' : `No ${filter} tasks.`}</p>
            <span>Add tasks and assign them to your team.</span>
          </div>
        ) : (
          filteredTodos.map((todo) => (
            <TodoItem
              key={todo._id}
              todo={todo}
              canDelete={canDeleteTodo(todo)}
              onToggleStatus={onToggleTodo}
              onDelete={onDeleteTodo}
            />
          ))
        )}
      </div>
    </aside>
  );
};

export default TodoPanel;
