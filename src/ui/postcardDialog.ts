import type { Lang } from '../data/bodies';
import { t } from './i18n';
import './postcardDialog.css';

interface Postcard {
  title: string;
  description: string;
  filename: string;
  render: () => Promise<Blob>;
}

/** The preview and download share a single PNG generated when the dialog opens. */
export class PostcardDialog {
  private readonly dialog = document.createElement('dialog');
  private readonly title = document.createElement('h2');
  private readonly close = document.createElement('button');
  private readonly status = document.createElement('p');
  private readonly preview = document.createElement('img');
  private readonly save = document.createElement('a');
  private request = 0;
  private url: string | null = null;

  constructor(id: string) {
    this.dialog.id = id;
    this.dialog.className = 'postcard-dialog';
    this.dialog.dataset.sceneShortcuts = 'off';
    this.title.id = `${id}-title`;
    this.dialog.setAttribute('aria-labelledby', this.title.id);
    this.close.type = 'button'; this.close.className = 'postcard-close'; this.close.autofocus = true;
    this.close.addEventListener('click', () => this.dialog.close());
    this.status.setAttribute('role', 'status');
    this.preview.id = `${id}-preview`;
    this.preview.className = 'postcard-preview';
    this.save.id = `${id}-download`;
    this.save.className = 'postcard-download';
    this.dialog.addEventListener('close', () => {
      if (this.dialog.open) return;
      this.request++;
      this.clearPreview();
    });
    const header = document.createElement('header');
    header.append(this.title, this.close);
    this.dialog.append(header, this.status, this.preview, this.save);
    document.body.append(this.dialog);
  }

  async open(lang: Lang, postcard: Postcard) {
    if (this.dialog.open) return;
    this.clearPreview();
    const request = ++this.request;
    this.dialog.lang = lang;
    this.title.textContent = postcard.title;
    this.close.textContent = t('sp.closeCard', lang);
    this.status.hidden = false;
    this.status.textContent = t('postcard.loading', lang);
    this.save.textContent = t('postcard.download', lang);
    this.dialog.showModal();
    try {
      const blob = await postcard.render();
      if (request !== this.request || !this.dialog.open) return;
      this.url = URL.createObjectURL(blob);
      this.preview.alt = postcard.description;
      this.preview.src = this.url;
      this.save.href = this.url;
      this.save.download = postcard.filename;
      this.preview.hidden = this.save.hidden = false;
      this.status.hidden = true;
    } catch {
      if (request === this.request && this.dialog.open) this.status.textContent = t('postcard.error', lang);
    }
  }

  private clearPreview() {
    this.preview.hidden = this.save.hidden = true;
    this.preview.removeAttribute('src');
    this.save.removeAttribute('href');
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }
}
