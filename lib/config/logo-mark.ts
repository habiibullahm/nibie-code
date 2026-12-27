// Geometry for the approved Nibie Chat Cadence mark (Brand System v2): two dialogue forms on a 64x64 square.
// In-app, favicon, Apple icon, and share art all use the same geometry.
import { darkPalette } from "@/lib/theme/palette";

export const logoViewBox = "0 0 64 64";

export const logoBodyPath =
  "M3.5 41.84C3.5 21.26 13.3 9.5 29.96 8.52C29.96 17.34 19.18 19.3 18.2 28.12C27.02 27.14 33.88 33.51 33.88 42.82C33.88 52.62 27.51 58.5 18.69 58.5C9.38 58.5 3.5 51.64 3.5 41.84Z";

export const logoFoldPath =
  "M38.68 46.6C38.68 31.9 45.68 23.5 57.58 22.8C57.58 29.1 49.88 30.5 49.18 36.8C55.48 36.1 60.38 40.65 60.38 47.3C60.38 54.3 55.83 58.5 49.53 58.5C42.88 58.5 38.68 53.6 38.68 46.6Z";

export const logoBodyColor = darkPalette.logoBody;
export const logoFoldColor = darkPalette.chatAccent;
export const logoBodyOnLight = darkPalette.logoBodyOnLight;
export const logoFoldOnLight = darkPalette.chatAccentOnLight;
