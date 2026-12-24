// Served at /static/qr.js and loaded only when someone asks for a QR code.
import { renderSVG } from "uqr";

/** Dark modules on white; border 4 is the quiet zone the QR spec asks for. */
export function renderQr(url: string): string {
  return renderSVG(url, { ecc: "M", border: 4, pixelSize: 4 });
}
