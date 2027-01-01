export function assertFileSize(file: File, maxBytes: number, label: string) {
  if (file.size === 0) throw new Error(`${file.name} is empty.`);
  if (file.size > maxBytes) {
    throw new Error(`${file.name} is ${(file.size / 1048576).toFixed(1)} MB. The limit for ${label} is ${Math.round(maxBytes / 1048576)} MB.`);
  }
}

export const safeFileName = (name: string, fallback = 'chart') =>
  name.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().replace(/\s+/g, '-') || fallback;

type Host = { claude?: { use?: (name: string) => Promise<{ save(r: { filename: string; data: Blob }): Promise<unknown> } | null> } };

/** Offer a generated file to the user. Returns false if they declined. */
export async function saveFile(filename: string, data: Blob): Promise<boolean> {
  // Sandboxed hosts (e.g. claude.ai artifacts) block <a download> and provide their own API.
  const host = (window as unknown as Host).claude;
  if (host?.use) {
    const downloads = await host.use('downloads');
    if (downloads) {
      try {
        await downloads.save({ filename, data });
        return true;
      } catch (e) {
        const err = e as { code?: string; message?: string };
        if (err.code === 'declined') return false;
        throw new Error(err.message || 'The file could not be saved here.');
      }
    }
  }
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
