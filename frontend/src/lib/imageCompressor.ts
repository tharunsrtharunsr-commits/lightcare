export interface CompressionResult {
  file: File;
  originalBytes: number;
  compressedBytes: number;
  savedPercent: number;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export async function compressMedicalImage(file: File, maxBytes = 150 * 1024): Promise<CompressionResult> {
  const originalBytes = file.size;
  if (file.type === 'application/pdf' || file.size <= maxBytes) {
    return { file, originalBytes, compressedBytes: file.size, savedPercent: 0 };
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1280;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ file, originalBytes, compressedBytes: file.size, savedPercent: 0 });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      const encode = (quality: number) => {
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve({ file, originalBytes, compressedBytes: file.size, savedPercent: 0 });
              return;
            }
            if (blob.size > maxBytes && quality > 0.35) {
              encode(quality - 0.15);
              return;
            }
            const compressedFile = new File(
              [blob],
              file.name.replace(/\.[^.]+$/, '.webp'),
              { type: blob.type || 'image/jpeg' }
            );
            const savedPercent = Math.max(
              0,
              Math.round(((originalBytes - compressedFile.size) / originalBytes) * 100)
            );
            resolve({
              file: compressedFile,
              originalBytes,
              compressedBytes: compressedFile.size,
              savedPercent,
            });
          },
          'image/webp',
          quality
        );
      };
      encode(0.78);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ file, originalBytes, compressedBytes: file.size, savedPercent: 0 });
    };

    img.src = objectUrl;
  });
}
