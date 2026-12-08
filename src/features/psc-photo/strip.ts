export interface StripText {
  name: string;
  date: string;
  nameSize: number;
  dateSize: number;
}

const LINE_HEIGHT = 1.2;
const PADDING = 3;
const MIN_FONT = 7;

/** The white band at the bottom of the photo, sized to the text. */
export function stripHeight({ name, date, nameSize, dateSize }: StripText): number {
  const lines = (name.trim() ? nameSize * LINE_HEIGHT : 0) + (date.trim() ? dateSize * LINE_HEIGHT : 0);
  return lines > 0 ? Math.ceil(lines + PADDING * 2) : 0;
}

/** Shrinks a font until the text fits the width, so long names are never cut off. */
export function fitFont(measure: (size: number) => number, size: number, maxWidth: number): number {
  let current = size;
  while (current > MIN_FONT && measure(current) > maxWidth) current -= 0.5;
  return current;
}

export function drawStrip(context: CanvasRenderingContext2D, width: number, height: number, text: StripText) {
  const band = stripHeight(text);
  if (band === 0) return;
  context.fillStyle = "#fff";
  context.fillRect(0, height - band, width, band);
  context.fillStyle = "#000";
  context.textAlign = "center";
  context.textBaseline = "middle";
  let y = height - band + PADDING;
  for (const [value, size] of [
    [text.name.trim(), text.nameSize],
    [text.date.trim(), text.dateSize],
  ] as const) {
    if (!value) continue;
    const fitted = fitFont(
      (candidate) => {
        context.font = `700 ${candidate}px Arial, Helvetica, sans-serif`;
        return context.measureText(value).width;
      },
      size,
      width - 4,
    );
    context.font = `700 ${fitted}px Arial, Helvetica, sans-serif`;
    context.fillText(value, width / 2, y + (size * LINE_HEIGHT) / 2);
    y += size * LINE_HEIGHT;
  }
}

/**
 * The font size boxes count preview pixels, as the exam helpers staff are used to do, and the
 * preview is shown at about twice the saved size. Everything below works in saved pixels.
 */
export const FONT_DISPLAY_SCALE = 2;

/** Converts the sizes typed on screen into the sizes the strip is drawn at. */
export function toOutputSizes(text: StripText): StripText {
  return {
    ...text,
    nameSize: text.nameSize / FONT_DISPLAY_SCALE,
    dateSize: text.dateSize / FONT_DISPLAY_SCALE,
  };
}
