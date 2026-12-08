import { useState, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import api from '../../services/api';
import FileUpload from './FileUpload';

const formatBytes = (bytes = 0) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const resolveAssetEndpoint = (url = '') => {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return url.startsWith('/api/') ? url.slice(4) : url;
};

const FileList = ({
  isOpen,
  onClose,
  projectId,
  sharedFiles = [],
  onFileUploaded,
  onDeleteFile,
  currentUserId,
  projectOwnerId,
  isCurrentUserAdmin = false
}) => {
  const [previewAsset, setPreviewAsset] = useState(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Clean up created blob URLs to prevent browser memory leaks
  useEffect(() => {
    return () => {
      if (previewObjectUrl && previewObjectUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewObjectUrl);
      }
    };
  }, [previewObjectUrl]);

  if (!isOpen) return null;

  const canDelete = (asset) => {
    const uploaderId = asset.uploadedBy?._id || asset.uploadedBy;
    return (
      (projectOwnerId && currentUserId && projectOwnerId.toString() === currentUserId.toString()) ||
      isCurrentUserAdmin ||
      (uploaderId && currentUserId && uploaderId.toString() === currentUserId.toString())
    );
  };

  const handleClosePreview = () => {
    if (previewObjectUrl && previewObjectUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewObjectUrl);
    }
    setPreviewObjectUrl('');
    setPreviewAsset(null);
  };

  const handleOpenPreview = async (asset) => {
    if (asset.category !== 'image' && asset.category !== 'pdf') {
      handleDownload(asset);
      return;
    }

    setPreviewAsset(asset);
    if (asset.storageProvider === 'cloudinary' && /^https?:\/\//i.test(asset.url)) {
      setPreviewObjectUrl(asset.url);
      return;
    }

    setLoadingPreview(true);
    try {
      const endpoint = resolveAssetEndpoint(asset.url);
      const res = await api.get(endpoint, { responseType: 'blob' });
      const blobType = res.data?.type || '';
      const validImage = asset.category === 'image' && blobType.startsWith('image/');
      const validPdf = asset.category === 'pdf' && blobType === 'application/pdf';
      if (!validImage && !validPdf) {
        toast.error('Invalid preview content type');
        setPreviewAsset(null);
        return;
      }
      const blobUrl = URL.createObjectURL(res.data);
      setPreviewObjectUrl(blobUrl);
    } catch {
      toast.error('Failed to load file preview');
      setPreviewAsset(null);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleDownload = async (asset) => {
    try {
      if (asset.storageProvider === 'cloudinary' && /^https?:\/\//i.test(asset.url)) {
        const a = document.createElement('a');
        a.href = asset.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.download = asset.name || 'download';
        a.click();
        return;
      }

      const endpoint = `${resolveAssetEndpoint(asset.url)}?download=1`;
      const res = await api.get(endpoint, { responseType: 'blob' });
      const blobUrl = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = asset.name || 'download';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
    } catch {
      toast.error('Download failed');
    }
  };

  const getCategoryBadge = (category) => {
    switch (category) {
      case 'image': return { label: 'IMG', cls: 'img' };
      case 'pdf': return { label: 'PDF', cls: 'pdf' };
      case 'archive': return { label: 'ZIP', cls: 'zip' };
      default: return { label: 'DOC', cls: 'doc' };
    }
  };

  return (
    <aside className="side-drawer-panel" aria-label="Shared files">
      <div className="side-drawer-header">
        <div className="side-drawer-title">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path>
            <polyline points="13 2 13 9 20 9"></polyline>
          </svg>
          <span>Shared Files ({sharedFiles.length})</span>
        </div>
        <button type="button" className="chat-close-btn" onClick={onClose} title="Close">
          ✕
        </button>
      </div>

      <FileUpload projectId={projectId} onUploaded={onFileUploaded} />

      <div className="shared-files-list">
        {sharedFiles.length === 0 ? (
          <div className="chat-empty-state">
            <p>No shared assets yet.</p>
            <span>Upload images, PDFs, ZIPs, or docs for your team.</span>
          </div>
        ) : (
          sharedFiles.map((asset) => {
            const badge = getCategoryBadge(asset.category);
            const isPreviewable = asset.category === 'image' || asset.category === 'pdf';

            return (
              <div key={asset._id} className="shared-file-card">
                <div className="shared-file-top">
                  <span className={`shared-file-badge ${badge.cls}`}>{badge.label}</span>
                  <div className="shared-file-info">
                    <span className="shared-file-name" title={asset.name}>
                      {asset.name}
                    </span>
                    <span className="shared-file-meta">
                      {formatBytes(asset.size)} · {asset.uploadedBy?.name || 'Member'}
                    </span>
                  </div>
                </div>

                <div className="shared-file-actions">
                  {isPreviewable && (
                    <button
                      type="button"
                      className="shared-action-btn"
                      onClick={() => handleOpenPreview(asset)}
                    >
                      Preview
                    </button>
                  )}
                  <button
                    type="button"
                    className="shared-action-btn"
                    onClick={() => handleDownload(asset)}
                  >
                    Download
                  </button>
                  {canDelete(asset) && (
                    <button
                      type="button"
                      className="shared-action-btn danger"
                      onClick={() => {
                        if (window.confirm(`Delete shared file "${asset.name}"?`)) {
                          onDeleteFile?.(asset._id);
                        }
                      }}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {previewAsset && (
        <div className="asset-preview-backdrop" onClick={handleClosePreview}>
          <div className="asset-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="asset-preview-header">
              <span>{previewAsset.name}</span>
              <button type="button" className="chat-close-btn" onClick={handleClosePreview}>
                ✕
              </button>
            </div>
            <div className="asset-preview-body">
              {loadingPreview ? (
                <div className="editor-loader">
                  <span className="spinner"></span>
                  <span>Loading preview...</span>
                </div>
              ) : previewAsset.category === 'image' ? (
                <img src={previewObjectUrl} alt={previewAsset.name} className="asset-preview-img" />
              ) : (
                <iframe
                  src={previewObjectUrl}
                  title={previewAsset.name}
                  className="asset-preview-pdf"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};

export default FileList;
