import { useState, useRef } from 'react';
import { toast } from 'react-hot-toast';
import api from '../../services/api';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.zip', '.txt', '.md', '.json', '.csv'];

const FileUpload = ({ projectId, onUploaded }) => {
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const fileInputRef = useRef(null);

  const validateAndUpload = async (file) => {
    if (!file || uploading) return;

    const lower = (file.name || '').toLowerCase();
    const hasAllowedExt = ALLOWED_EXTS.some((ext) => lower.endsWith(ext));
    if (!hasAllowedExt) {
      toast.error('Unsupported file type. Allowed: PNG, JPG, GIF, WEBP, PDF, ZIP, TXT, MD, JSON, CSV');
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      toast.error('File exceeds 10 MB limit');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);

    setUploading(true);
    setProgress(0);

    try {
      const res = await api.post(`/projects/${projectId}/files/upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          if (evt.total) {
            setProgress(Math.round((evt.loaded * 100) / evt.total));
          }
        }
      });

      if (res.data.file) {
        onUploaded?.(res.data.file);
      }
      toast.success(`Uploaded ${file.name}`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'File upload failed');
    } finally {
      setUploading(false);
      setProgress(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) {
      validateAndUpload(dropped);
    }
  };

  return (
    <div className="file-upload-section">
      <div
        className={`file-dropzone ${isDragging ? 'dragging' : ''} ${uploading ? 'uploading' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        onClick={() => !uploading && fileInputRef.current?.click()}
      >
        <input
          ref={fileInputRef}
          type="file"
          hidden
          accept={ALLOWED_EXTS.join(',')}
          onChange={(e) => validateAndUpload(e.target.files?.[0])}
        />

        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="17 8 12 3 7 8"></polyline>
          <line x1="12" y1="3" x2="12" y2="15"></line>
        </svg>

        <div className="dropzone-text">
          <span>{uploading ? `Uploading... ${progress}%` : 'Drop file here or Browse'}</span>
          <small>Images, PDF, ZIP, Docs (max 10 MB)</small>
        </div>

        {uploading && (
          <div className="upload-progress-track">
            <div className="upload-progress-bar" style={{ width: `${progress}%` }}></div>
          </div>
        )}
      </div>
    </div>
  );
};

export default FileUpload;
