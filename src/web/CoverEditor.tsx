import { useRef, useState } from 'react';
import { t } from '../shared/i18n.ts';
import type { GameDto } from '../shared/types.ts';
import { call, useAction } from './api.ts';
import { errorText } from './ui.tsx';

const MAX_W = 600, MAX_H = 900;

/** Shrinks the picture in the browser, so a 10 MB photo is stored as a small cover. */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error(t('This file could not be read as an image. Use a JPG, PNG or WebP file.')); });
  const scale = Math.min(1, MAX_W / bitmap.width, MAX_H / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/webp', 0.86);
}

/** Tries the link first: many sites give a page instead of an image, or refuse other sites. */
function checkLink(url: string): Promise<void> {
  if (!/^https:\/\//i.test(url)) return Promise.reject(new Error(t('The link must start with https://')));
  return new Promise((resolve, reject) => {
    const img = new Image();
    const fail = () => reject(new Error(t('No image opens at that link. Right-click the picture and copy the image address, or save it and upload the file.')));
    const timer = setTimeout(fail, 15_000);
    img.onload = () => { clearTimeout(timer); resolve(); };
    img.onerror = () => { clearTimeout(timer); fail(); };
    img.src = url;
  });
}

export function CoverEditor({ game, onDone }: { game: GameDto; onDone: () => void }) {
  const [url, setUrl] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const path = `/games/${game.id}/cover`;
  const save = useAction(async (v: string | File) => {
    if (typeof v === 'string') { await checkLink(v); await call(path, 'PUT', { url: v }); } else await call(path, 'PUT', { image: await shrink(v) });
    onDone();
  });
  const remove = useAction(() => call(path, 'DELETE').then(onDone));
  const busy = save.isPending || remove.isPending;
  const error = errorText(save.error) ?? errorText(remove.error);
  return (
    <form className="stack cover-edit" onSubmit={(e) => { e.preventDefault(); if (url.trim()) save.mutate(url.trim()); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onDone(); } }}>
      <label>{t('Image link')}<input autoFocus type="url" placeholder="https://" maxLength={2000} value={url} onChange={(e) => setUrl(e.target.value)} /></label>
      <div className="row">
        <button disabled={busy || !url.trim()}>{save.isPending ? t('Saving…') : t('Use link')}</button>
        <button type="button" disabled={busy} onClick={() => file.current?.click()}>{t('Upload image')}</button>
        <input ref={file} type="file" accept="image/*" hidden aria-label={t('Cover image file')} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) save.mutate(f); }} />
        {game.coverChosen && <button type="button" className="link" disabled={busy} onClick={() => remove.mutate()}>{t('Remove my cover')}</button>}
        <button type="button" className="link" onClick={onDone}>{t('Cancel')}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
