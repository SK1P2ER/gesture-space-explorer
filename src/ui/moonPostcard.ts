import { MOON_OBSERVATION_NAME, type MoonObservationId } from '../app/moonObservations';
import type { Lang } from '../data/bodies';
import { t } from './i18n';
import { myanmarFontReady } from './myanmarFont';
import { photoFileName, toPng } from './photo';
import { PostcardDialog } from './postcardDialog';
import { dateLabel } from './timeFormat';

async function renderMoonPostcard(source: HTMLCanvasElement, title: string, place: string, date: string, lang: Lang) {
  const card = document.createElement('canvas');
  const scale = 1280 / Math.max(source.width, source.height);
  const width = card.width = Math.round(source.width * scale);
  const sceneHeight = Math.round(source.height * scale);
  const footer = Math.max(120, Math.round(width * .19));
  card.height = sceneHeight + footer;
  const ctx = card.getContext('2d');
  if (!ctx) throw new Error('Postcard canvas is unavailable');
  // Copy the WebGL pixels before yielding. The full frame keeps the selected target in view on narrow screens.
  ctx.drawImage(source, 0, 0, width, sceneHeight);
  await myanmarFontReady(lang);
  await document.fonts.ready;

  ctx.fillStyle = '#101c2e';
  ctx.fillRect(0, sceneHeight, width, footer);
  ctx.fillStyle = '#9fe3f5';
  ctx.fillRect(0, sceneHeight, width, 4);
  const inset = Math.round(width * .065);
  const font = lang === 'my' ? '"Noto Sans Myanmar", "Myanmar Text", sans-serif' : 'system-ui, "Yu Gothic UI", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(footer * .25)}px ${font}`;
  ctx.fillStyle = '#f0f7ff';
  ctx.fillText(title, inset, sceneHeight + footer * .37, width - 2 * inset);
  ctx.font = `500 ${Math.round(footer * .13)}px ${font}`;
  ctx.fillStyle = '#bcd4e8';
  ctx.fillText(`${place} · ${date}`, inset, sceneHeight + footer * .72, width - 2 * inset);
  return toPng(card);
}

export class MoonPostcard {
  private dialog?: PostcardDialog;

  open(canvas: HTMLCanvasElement, id: MoonObservationId, at: Date, lang: Lang) {
    const title = t(MOON_OBSERVATION_NAME[id], lang);
    const place = t('journey.moonLookout', lang);
    const date = dateLabel(at.getTime(), Infinity, lang);
    this.dialog ??= new PostcardDialog('moon-postcard');
    return this.dialog.open(lang, {
      title: t('moon.postcardTitle', lang),
      description: [title, place, date].join('. '),
      filename: photoFileName(`moon-postcard-${id}`, at),
      render: () => renderMoonPostcard(canvas, title, place, date, lang),
    });
  }
}
